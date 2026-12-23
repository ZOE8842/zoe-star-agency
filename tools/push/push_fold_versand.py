r"""
Push 1.9.4 · Geräteversand der persönlichen Wochenlinks über den Z-Fold DE · ENTWURF (Aura/05, 20.12.2026)

STATUS: Konzept + Code. NICHT am Gerät getestet. Die Z-Folds sind gesperrt (flotte.json, Gedächtnisregel
"Z Folds nur auf Nesips Anweisung"). Ohne --freigabe "<JJJJ-MM-TT Anlass>" startet KEIN Geräteweg.

Ablauf je Person (immer nur EINE Person pro Lauf, --nur <handle>):
  1. Plan von www lesen (ohne Kennungen): berechtigt, keine Antwort, kein laufender/unklarer Geräteversand.
  2. Gerät: Absender prüfen (eigenes Profil == konfigurierter DE-Account), sonst STOPP.
  3. Gerät: Profil per @handle öffnen, @Benutzername EXAKT prüfen, Chat öffnen, Kopfzeile prüfen (schulung_senden).
  4. Server: claim (Absender + geprüfter Chat-Handle; Server vergleicht mit dem bestätigten Handle des Empfängers).
  5. Server: issue -> Link + Text entstehen erst jetzt, nur im Speicher.
  6. Gerät: Kopfzeile direkt vor dem Einfügen erneut prüfen, Text einfügen, Inhalt prüfen, senden.
  7. Server: gesendet_unbestaetigt. Zustellung (Teilen-Pfeil statt rotem "!") per Sichtprüfung, dann --bestaetigen.
Fehler VOR dem Senden-Tipp -> fehlgeschlagen (neuer Versuch erlaubt, neuer Link ersetzt den alten).
Alles andere (Abbruch nach/um den Senden-Tipp, unbekannte Fehler) -> unklar: KEINE automatische Wiederholung,
erst nach Sichtprüfung durch einen Menschen (Admin-Freigabe in 0077).
Links und Texte werden nie protokolliert, nie gespeichert, nie fotografiert. Die Zwischenablage wird überschrieben.

Aufrufe:
  python -I push_fold_versand.py --woche 2026-12-23 --plan
  python -I push_fold_versand.py --woche 2026-12-23 --nur <handle> --freigabe "2026-12-20 Nesip: Fold freigegeben"
  python -I push_fold_versand.py --woche 2026-12-23 --bestaetigen <handle> --zustand zugestellt|unklar
Konfiguration (nicht im Repo): C:\ZOE_RUNTIME\push\fold_versand\konfig.json
  {"absender": "<DE-Absender-Handle>", "skripte": "G:\\Meine Ablage\\Onboarding Streamer\\03_Skripte",
   "basis": "https://www.zoe-star.de"}
Schlüssel: PUSH_SYNC_BEARER aus Umgebung oder Benutzerprofil (wie push_roster_sync.py), nie ausgegeben.
"""
import argparse, json, os, re, sys, time, urllib.error, urllib.request
from pathlib import Path

LAUFZEIT = Path(r"C:\ZOE_RUNTIME\push\fold_versand")
KONFIG = LAUFZEIT / "konfig.json"
PROTOKOLL = LAUFZEIT / "versand.log"
HANDLE_RE = re.compile(r"^[a-zA-Z0-9._]{1,24}$")
FREIGABE_RE = re.compile(r"^\d{4}-\d{2}-\d{2} .{5,}$")
# Warn-/Sperrhinweise von TikTok (Stopp des ganzen Laufs)
WARN_RE = re.compile(r"captcha|schieberegler|drag the slider|zu schnell|zu viele|vorübergehend|eingeschränkt|gesperrt|spam|verifizier|nachrichtenlimit|kannst (derzeit|keine) nachrichten|limit erreicht|ungewöhnliche aktivität", re.I)
# Harte TikTok-Sperrtexte (Oberchat 20.12.): immer erkennen, unabhängig von der Länge (außer in Chatblasen)
SPERR_RE = re.compile(r"vorübergehend eingeschränkt|zu schnell|verifizierung|verifiziere|captcha|konto gesperrt|account (is )?(suspended|banned)|temporarily (restricted|limited)|too fast", re.I)
# Link am Nachrichtenende: nur feste Herkunft + Kennung (sicher für "input text", keine Shell-Sonderzeichen)
LINK_RE = re.compile(r"^https://[a-z0-9.-]+/push#[A-Za-z0-9_-]{20,100}$")


class Stopp(Exception):
    """Ganzer Lauf endet sofort (falscher Absender, unklare Identität, Sperre)."""


class VorDemSenden(Exception):
    """Nachweislich nichts gesendet (Fehler vor dem Senden-Tipp)."""


def sicher(text: str) -> str:
    """Kennungen/Links aus jedem Protokolltext entfernen."""
    return re.sub(r"/push#[A-Za-z0-9_\-]+", "/push#<kennung>", re.sub(r"https?://\S+", "<link>", str(text)))


def log(text: str) -> None:
    zeile = time.strftime("%Y-%m-%d %H:%M:%S ") + sicher(text)
    print(zeile)
    try:
        LAUFZEIT.mkdir(parents=True, exist_ok=True)
        with open(PROTOKOLL, "a", encoding="utf-8") as f:
            f.write(zeile + "\n")
    except OSError:
        pass


# ---------------------------------------------------------------- Server (www)
class KeineWeiterleitung(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise urllib.error.HTTPError(req.full_url, code, "Weiterleitung", headers, fp)


def schluessel():
    k = os.environ.get("PUSH_SYNC_BEARER")
    if k:
        return k
    try:
        import winreg
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, "Environment") as h:
            return winreg.QueryValueEx(h, "PUSH_SYNC_BEARER")[0] or None
    except Exception:
        return None


class Api:
    def __init__(self, basis: str, woche: str):
        if not basis.startswith("https://"):
            raise Stopp("Basis muss https sein")
        self.url = basis.rstrip("/") + "/api/sync/push-device"
        self.woche = woche
        self.key = schluessel()
        if not self.key:
            raise Stopp("PUSH_SYNC_BEARER fehlt")
        self.opener = urllib.request.build_opener(KeineWeiterleitung)

    def _post(self, body: dict) -> dict:
        body = {"week_start": self.woche, **body}
        req = urllib.request.Request(self.url, data=json.dumps(body).encode(), method="POST",
                                     headers={"Content-Type": "application/json", "Authorization": f"Bearer {self.key}"})
        try:
            with self.opener.open(req, timeout=30) as r:
                return json.loads(r.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            try:
                return json.loads(e.read().decode("utf-8"))
            except Exception:
                return {"ok": False, "reason": f"http_{e.code}"}

    def plan(self): return self._post({"op": "plan"})
    def claim(self, cid, absender, chat): return self._post({"op": "claim", "creator_id": cid, "sender_handle": absender, "chat_handle": chat})
    def issue(self, cid, rev): return self._post({"op": "issue", "creator_id": cid, "expected_revision": rev})
    def mark(self, cid, status, note=None): return self._post({"op": "mark", "creator_id": cid, "status": status, **({"note": note} if note else {})})


class DbApi:
    """Direkt gegen die Datenbankfunktionen aus 0077 (Supabase RPC mit Service-Schlüssel vom PC), ohne Deploy.
    Gleiche Schnittstelle wie Api. Kennung entsteht hier (secrets), in die DB geht nur die Prüfsumme.
    Nachrichtentext über tools/push/push_nachricht.mjs (gleicher Code wie die App), Link nur über stdin."""

    def __init__(self, supabase_url: str, origin: str, woche: str):
        if not supabase_url.startswith("https://") or not origin.startswith("https://"):
            raise Stopp("Supabase-Adresse und Linkursprung müssen https sein")
        self.rpc = supabase_url.rstrip("/") + "/rest/v1/rpc/"
        self.origin = origin.rstrip("/")
        self.woche = woche
        self.key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY") or self._aus_datei()
        if not self.key:
            raise Stopp("Service-Schlüssel fehlt")
        self.opener = urllib.request.build_opener(KeineWeiterleitung)
        self.campaign_id = None

    @staticmethod
    def _aus_datei():
        try:
            for z in Path(r"C:\Users\Intel\.claude\secrets.env").read_text(encoding="utf-8").splitlines():
                if z.strip().startswith("SUPABASE_SERVICE_ROLE_KEY="):
                    return z.split("=", 1)[1].strip().strip('"').strip("'") or None
        except OSError:
            return None
        return None

    def _rpc(self, fn: str, args: dict) -> dict:
        req = urllib.request.Request(self.rpc + fn, data=json.dumps(args).encode(), method="POST",
                                     headers={"Content-Type": "application/json", "apikey": self.key,
                                              "Authorization": f"Bearer {self.key}"})
        try:
            with self.opener.open(req, timeout=30) as r:
                return json.loads(r.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            return {"ok": False, "reason": f"http_{e.code}"}
        except Exception as e:  # noqa: BLE001
            return {"ok": False, "reason": type(e).__name__}

    def plan(self):
        p = self._rpc("push_device_plan", {"p_market": "DE", "p_week_start": self.woche})
        if p.get("ok"):
            self.campaign_id = p.get("campaign_id")
        return p

    def _c(self):
        if not self.campaign_id:
            raise Stopp("Plan zuerst lesen")
        return self.campaign_id

    def claim(self, cid, absender, chat):
        return self._rpc("push_device_claim", {"p_campaign_id": self._c(), "p_creator_id": cid,
                                               "p_sender_handle": absender, "p_chat_handle": chat})

    def issue(self, cid, rev):
        import hashlib, secrets, subprocess
        token = secrets.token_urlsafe(32)
        r = self._rpc("push_device_issue", {"p_campaign_id": self._c(), "p_creator_id": cid,
                                            "p_token_hash": hashlib.sha256(token.encode()).hexdigest(), "p_expected_revision": rev})
        if not r.get("ok"):
            return r
        lang = r.get("language") if r.get("language") in ("DE", "FR", "TR") else "DE"
        try:
            out = subprocess.run(["node", "--no-warnings", str(Path(__file__).with_name("push_nachricht.mjs"))],
                                 input=json.dumps({"week": self.woche, "lang": lang, "link": f"{self.origin}/push#{token}"}),
                                 capture_output=True, text=True, encoding="utf-8", timeout=30)
            text = out.stdout if out.returncode == 0 else ""
        except Exception:  # noqa: BLE001
            text = ""
        token = None  # noqa: F841
        return {"ok": bool(text), "reason": None if text else "nachricht", "revision": r.get("revision"),
                "handle": r.get("handle"), "message": text}

    def mark(self, cid, status, note=None):
        return self._rpc("push_device_mark", {"p_campaign_id": self._c(), "p_creator_id": cid, "p_status": status, "p_note": note})


# ---------------------------------------------------------------- Kernlogik (gerätefrei testbar)
def auswaehlen(plan: dict, handle: str) -> dict:
    """Genau eine Zeile per exaktem Handle (Groß/Klein egal). Mehrdeutig oder fehlend -> Stopp."""
    if not plan.get("ok") or not plan.get("roster_complete"):
        raise Stopp("Plan nicht lesbar oder Wochenliste unvollständig")
    treffer = [r for r in plan.get("rows", []) if str(r.get("handle", "")).lower() == handle.lower()]
    if len(treffer) != 1:
        raise Stopp(f"Empfänger nicht eindeutig ({len(treffer)} Treffer)")
    return treffer[0]


def sendbar(row: dict) -> str | None:
    if not row.get("eligible"):
        return "nicht berechtigt"
    if row.get("submitted"):
        return "Antwort schon eingegangen"
    if row.get("device_status") not in (None, "fehlgeschlagen"):
        return f"Geräteversand schon {row.get('device_status')}"
    return None


def person_versenden(api, geraet, row: dict, absender: str) -> str:
    """Ein Versand. Rückgabe = Endzustand für das Protokoll. Text/Link verlassen diese Funktion nie."""
    grund = sendbar(row)
    if grund:
        return "übersprungen: " + grund
    geraet.absender_pruefen(absender)                         # Stopp bei falschem Absender
    chat = geraet.chat_oeffnen(row["handle"])                 # @Benutzername exakt + Kopfzeile, sonst Stopp
    if not HANDLE_RE.match(chat or "") or chat.lower() != row["handle"].lower():
        raise Stopp("Chat-Handle stimmt nicht mit dem Empfänger überein")
    c = api.claim(row["creator_id"], absender, chat)
    if not c.get("ok"):
        return "nicht beansprucht: " + str(c.get("reason"))
    i = api.issue(row["creator_id"], c.get("link_revision"))
    if not i.get("ok") or not i.get("message"):
        api.mark(row["creator_id"], "fehlgeschlagen", "issue: " + str(i.get("reason")))
        return "fehlgeschlagen: kein Link (" + str(i.get("reason")) + ")"
    if str(i.get("handle", "")).lower() != row["handle"].lower():   # Server bestätigt denselben Empfänger
        api.mark(row["creator_id"], "fehlgeschlagen", "issue: handle")
        raise Stopp("Server meldet anderen Empfänger")
    nachricht = i["message"]
    try:
        try:
            geraet.chat_erneut_pruefen(row["handle"])         # unmittelbar vor dem Einfügen
            geraet.text_senden(nachricht)
        finally:
            geraet.zwischenablage_ueberschreiben()
    except VorDemSenden as e:
        api.mark(row["creator_id"], "fehlgeschlagen", sicher(e)[:200])
        return "fehlgeschlagen (nicht gesendet): " + sicher(e)
    except Exception as e:  # noqa: BLE001 - jeder andere Fehler ist ein unklarer Versand
        api.mark(row["creator_id"], "unklar", sicher(e)[:200])
        return "UNKLAR (keine Wiederholung, Sichtprüfung nötig): " + sicher(e)
    finally:
        nachricht = None  # noqa: F841 - Text nicht länger im Speicher halten
    m = api.mark(row["creator_id"], "gesendet_unbestaetigt")
    return "gesendet_unbestaetigt" if m.get("ok") else "UNKLAR: Status nicht gesetzt (" + str(m.get("reason")) + ")"


# ---------------------------------------------------------------- Geräteadapter (nur mit Freigabe)
VOR_DEM_SENDEN = ("Eingabefeld nicht gefunden", "eingefügter Text stimmt nicht", "Senden-Pfeil nicht gefunden")


class FoldGeraet:
    """Nutzt die erprobten Schulungsfunktionen (schulung_senden / tiktok_ui). AM GERÄT NOCH NICHT GETESTET."""

    def __init__(self, skripte: str, freigabe: str):
        if not FREIGABE_RE.match(freigabe or ""):
            raise Stopp("Freigabe fehlt (Format: \"JJJJ-MM-TT Anlass\")")
        sys.path.insert(0, skripte)
        import fold_sperre  # noqa: E402
        import schulung_senden as ss  # noqa: E402
        import tiktok_ui as ui  # noqa: E402
        self.ss, self.ui = ss, ui
        # 20.12.: chat_oeffnen trägt sonst den Benutzernamen in die SCHULUNGS-Liste (Drive-Excel) ein bzw. beendet
        # bei unbekanntem Namen das Programm (sys.exit). Für den Push-Versand abschalten; die Identität sichert der
        # @Benutzername-Abgleich in chat_oeffnen und der Server-Abgleich in claim.
        ss.vl.username_setzen = lambda *a, **k: None
        self._sperre = fold_sperre.holen("Push-Linkversand")   # gerätweite Sperre (kein zweites Sende-Programm)
        log(f"Freigabe: {freigabe}")

    def absender_pruefen(self, absender: str) -> None:
        self.ui.tiktok_vorne()
        # 20.12.: TikTok kommt im zuletzt offenen Chat nach vorne -> mit "Zurück" bis zur unteren Leiste (max. 5)
        for _ in range(5):
            if self.ui.finde("Profil"):
                break
            self.ui.zurueck(1.5)
        try:
            self.ui.tippe("Profil", warten=3)
        except RuntimeError:
            raise Stopp("Profil-Reiter nicht erreichbar, Absender nicht prüfbar") from None
        eigen = (self.ui.profil_username() or "").lstrip("@")
        if eigen.lower() != absender.lower():
            raise Stopp("falscher Absender am Gerät")

    def chat_oeffnen(self, handle: str) -> str:
        p = {"name": handle, "user": handle, "gruppe": "", "sprache": "DE"}
        try:
            user = self.ss.chat_oeffnen(p)          # Profil per Link, @Benutzername == Liste, Chat, Kopfzeile
        except RuntimeError as e:
            raise Stopp("Chat nicht eindeutig geöffnet: " + str(e)) from None
        self._profilname = p.get("profilname", "")
        return (user or "").lstrip("@")

    def chat_erneut_pruefen(self, handle: str) -> None:
        if not self.ss.chat_pruefen(self._profilname or handle, self._profilname):
            raise VorDemSenden("Kopfzeile passt vor dem Einfügen nicht mehr")

    def _feld(self):
        f = [e for e in self.ui.knoten() if e["cls"] == "EditText"]
        if not f:
            raise VorDemSenden("Eingabefeld nicht gefunden")
        return f[0]

    def text_senden(self, text: str) -> None:
        """20.12.: Der Link geht NICHT über die Kopier-Seite (die stünde mit #Text im Chrome-Verlauf des Handys).
        Ablauf: Textkörper (ohne Link) per Kopier-Seite einfügen, Link per 'input text' anhängen, GANZEN Feldinhalt
        gegen die erwartete Nachricht prüfen, erst dann den Senden-Pfeil tippen."""
        ui = self.ui
        koerper, sep, link = text.rpartition("\n\n")
        if not sep or not LINK_RE.match(link):
            raise VorDemSenden("Nachricht ohne gültigen Link am Ende")
        try:
            ui.text_kopieren(koerper + "\n\n", erzwingen=True)
            ui.tiktok_vorne()
            f = self._feld()
            ui.tippe_b(f["b"], 1)
            if f["text"].strip() not in ("", "Schreib etwas"):          # Reste löschen (Strg+A, Entf)
                ui.adb("shell", "input keycombination 113 29"); ui.adb("shell", "input keyevent 67"); time.sleep(0.8)
            ui.adb("shell", "input keycombination 113 50"); time.sleep(1.5)   # Strg+V: Textkörper
            ui.adb("shell", "input keyevent 123")                              # Cursor ans Ende
            ui.adb("shell", f"input text '{link}'"); time.sleep(1.5)         # Link nur ASCII, keine Shell-Sonderzeichen
            f = self._feld()
            if f["text"].strip() != text.strip():
                raise VorDemSenden("eingefügter Text stimmt nicht")
            w = self.warnung()                       # Codex P1: unmittelbar vor dem Senden-Tipp
            if w:
                raise VorDemSenden("Warnhinweis: " + w)
        except Exception as e:  # noqa: BLE001 - Codex P2: JEDER Fehler vor dem Senden-Tipp = nicht gesendet
            try:
                ui.feld_leeren()                     # Link nicht als Entwurf im Feld stehen lassen
            except Exception:
                raise RuntimeError("Feld nach Fehler nicht geleert: " + str(e)) from None  # -> unklar
            if isinstance(e, VorDemSenden):
                raise
            raise VorDemSenden(type(e).__name__ + ": " + str(e)) from None
        try:
            k = ui.knoten()
            send = [e for e in k if e["cls"] == "ImageView" and e["b"][0] >= f["b"][2] + 100
                    and abs(ui.mitte(e["b"])[1] - ui.mitte(f["b"])[1]) < 200]
        except Exception:  # noqa: BLE001 - noch vor dem Tipp
            send = []
        if not send:
            try:
                ui.feld_leeren()
            except Exception:
                raise RuntimeError("Senden-Pfeil fehlt, Feld nicht geleert") from None
            raise VorDemSenden("Senden-Pfeil nicht gefunden")
        ui.tippe_b(send[-1]["b"], 2.5)               # ab hier: Fehler = unklar
        w = self.warnung()                           # Codex P1: direkt danach, vor dem Überschreiben der Ablage
        if w:
            raise RuntimeError("Warnhinweis nach dem Senden: " + w)
        # 20.12.: In Chats mit Serie/animierter Figur liefert der UI-Dump oft nichts -> bis zu 3 Leseversuche
        felder = None
        for _ in range(3):
            k2 = ui.knoten()
            if k2:
                felder = [e["text"] for e in k2 if e["cls"] == "EditText"]
                break
            time.sleep(2)
        if felder is None:
            raise RuntimeError("Bildschirm nach dem Senden nicht lesbar (Sichtprüfung nötig)")
        if felder != ["Schreib etwas"]:
            raise RuntimeError("Text wurde nicht abgeschickt")

    def zur_uebersicht(self) -> None:
        """Oberchat 20.12.: vor jedem Empfänger Chat sicher verlassen (Zurück bis zur unteren Leiste)."""
        self.ui.tiktok_vorne()
        for _ in range(6):
            if self.ui.finde("Profil"):
                return
            self.ui.zurueck(1.5)
        raise Stopp("Übersicht nicht erreichbar (fremder Chat könnte offen sein)")

    def warnung(self, voll: bool = False) -> str:
        """Warn-/Sperrhinweise auf dem Bildschirm (Captcha, Limit, Einschränkung). Leer = nichts gefunden.
        voll=True (Übersicht, keine Chatblasen): jede Länge. Im Chat: kurze Texte allgemein, lange nur harte Sperrtexte."""
        try:
            k = self.ui.knoten()
        except Exception:  # noqa: BLE001
            return "Bildschirm nicht lesbar"
        for e in k:
            t = ((e.get("text") or "") + " " + (e.get("desc") or "")).strip()
            if e.get("cls") == "EditText":
                continue
            if SPERR_RE.search(t) and (voll or len(t) <= 400):
                return sicher(t)[:120]
            # 20.12.: lange Texte im Chat sind Chatnachrichten, keine TikTok-Hinweise
            if not voll and len(t) > 140:
                continue
            if WARN_RE.search(t):
                return sicher(t)[:120]
        return ""

    def zwischenablage_ueberschreiben(self) -> None:
        try:
            self.ui.text_kopieren(".", erzwingen=True)
        except Exception:
            log("Hinweis: Zwischenablage nicht überschrieben")


# ---------------------------------------------------------------- Lauf über alle (einzeln, mit Abstand)
def alle_versenden(api, konf, a, plan, absender) -> int:
    """Jede Person einzeln mit allen Prüfungen; 45–60 s Abstand nach jedem Versand.
    Stopp des ganzen Laufs bei: Stopp-Ausnahme, UNKLAR, Warnhinweis, 3 Fehlschlägen in Folge."""
    import random
    if not plan.get("ok") or not plan.get("roster_complete"):
        raise Stopp("Plan nicht lesbar oder Wochenliste unvollständig")
    zurueck = {h.lower().lstrip("@") for h in (a.ohne or [])}
    offen = [r for r in plan.get("rows", []) if sendbar(r) is None and r.get("origin") != "test"
             and str(r.get("handle", "")).lower() not in zurueck]
    log(f"Lauf über alle: {len(offen)} sendbar")
    geraet = FoldGeraet(konf["skripte"], a.freigabe or "")
    zahl = {"gesendet": 0, "fehlgeschlagen": 0, "übersprungen": 0, "unklar": 0}
    folge = 0
    zurueckgestellt, in_folge_zurueck = [], 0
    for n, row in enumerate(offen, 1):
        if a.max and zahl["gesendet"] >= a.max:
            break
        geraet.zur_uebersicht()                                   # nie ein fremder Chat offen
        w = geraet.warnung(voll=True)
        if w:
            raise Stopp(f"Warnhinweis vor Person {n}: {w}")
        aktuell = auswaehlen(api.plan(), row["handle"])          # frischer Stand (Antwort/Zustand) je Person
        try:
            ergebnis = person_versenden(api, geraet, aktuell, absender)
        except Stopp as e:
            # 20.12.: Chat nicht eindeutig (z. B. Profil gerade LIVE) -> NUR diese Person zurückstellen.
            # Sicher, weil vor claim/issue: kein Link, keine Nachricht. Andere Stopps beenden weiterhin den Lauf.
            if not str(e).startswith("Chat nicht eindeutig geöffnet"):
                raise
            zurueckgestellt.append(aktuell["handle"]); in_folge_zurueck += 1
            log(f"{n}/{len(offen)} {aktuell['handle']}: zurückgestellt ({sicher(e)})")
            if in_folge_zurueck >= 4:
                raise Stopp("4 Personen in Folge nicht eindeutig geöffnet – Lauf angehalten") from None
            time.sleep(5)
            continue
        in_folge_zurueck = 0
        log(f"{n}/{len(offen)} {aktuell['handle']}: {ergebnis}")
        if ergebnis.startswith("gesendet"):
            zahl["gesendet"] += 1; folge = 0
        elif ergebnis.startswith("UNKLAR"):
            zahl["unklar"] += 1
            raise Stopp("unklarer Versand – Lauf angehalten, Sichtprüfung nötig")
        elif ergebnis.startswith(("übersprungen", "nicht beansprucht")):
            zahl["übersprungen"] += 1
            continue
        else:
            zahl["fehlgeschlagen"] += 1; folge += 1
            if "Warnhinweis" in ergebnis:
                raise Stopp("Warnhinweis vor dem Senden – Lauf angehalten")
            if folge >= 3:
                raise Stopp("3 Fehlschläge in Folge")
        w = geraet.warnung()
        if w:
            raise Stopp(f"Warnhinweis nach Person {n}: {w}")
        if n % 20 == 0:
            log(f"FORTSCHRITT {n}/{len(offen)}: " + ", ".join(f"{k} {v}" for k, v in zahl.items()))
        time.sleep(random.uniform(45, 60))
    log("ENDE: " + ", ".join(f"{k} {v}" for k, v in zahl.items()) + f", zurückgestellt {len(zurueckgestellt)}")
    if zurueckgestellt:
        log("ZURÜCKGESTELLT: " + " ".join(zurueckgestellt))
    return 0


# ---------------------------------------------------------------- Hauptprogramm
def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--woche", required=True)
    ap.add_argument("--plan", action="store_true")
    ap.add_argument("--nur")
    ap.add_argument("--freigabe")
    ap.add_argument("--bestaetigen")
    ap.add_argument("--zustand", choices=["zugestellt", "unklar"])
    ap.add_argument("--test-praefix", action="store_true")
    ap.add_argument("--alle", action="store_true")
    ap.add_argument("--ohne", action="append", default=[])   # Handles zurückstellen (z. B. gerade LIVE), später einzeln
    ap.add_argument("--max", type=int, default=0)        # höchstens so viele Versände in diesem Lauf (0 = alle)
    a = ap.parse_args(argv)
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", a.woche):
        log("Woche ungültig"); return 2
    try:
        konf = json.loads(KONFIG.read_text(encoding="utf-8"))
        absender = konf["absender"]
        if not HANDLE_RE.match(absender):
            raise ValueError
    except Exception:
        log(f"Konfiguration fehlt oder ungültig: {KONFIG}"); return 2
    try:
        # 20.12.: direkt gegen 0077 (kein Deploy der Route nötig); Api (Route) bleibt für später
        api = DbApi(konf.get("supabase_url", "https://vvmsftyyijeyshikshsi.supabase.co"),
                    konf.get("origin", "https://www.zoe-star.de"), a.woche)
        plan = api.plan()
        if a.plan:
            rows = plan.get("rows", []) if plan.get("ok") else []
            offen = [r for r in rows if sendbar(r) is None]
            log(f"Plan {a.woche}: {len(rows)} Empfänger, sendbar {len(offen)}, "
                f"Geräteversand {sum(1 for r in rows if r.get('device_status'))}, Antworten {sum(1 for r in rows if r.get('submitted'))}")
            return 0
        if a.bestaetigen:
            if not a.zustand:
                log("--zustand fehlt"); return 2
            row = auswaehlen(plan, a.bestaetigen)
            m = api.mark(row["creator_id"], a.zustand, "Sichtprüfung")
            log(f"{row['handle']}: {a.zustand} -> {m.get('ok')} {m.get('reason') or ''}")
            return 0 if m.get("ok") else 1
        if a.test_praefix and a.alle:
            log("--test-praefix nie zusammen mit --alle (Codex P1)"); return 2
        if a.test_praefix:
            # nur für Testeinträge: Text beginnt klar mit TEST (Nesip 20.12.)
            ziel = [auswaehlen(plan, a.nur)] if a.nur else []
            if not ziel or ziel[0].get("origin") != "test":
                log("--test-praefix nur mit --nur und nur für Testeinträge"); return 2
            roh = api.issue
            api.issue = lambda c, r: (lambda i: {**i, "message": "TEST – bitte ignorieren\n\n" + i["message"]}
                                      if i.get("ok") and i.get("message") else i)(roh(c, r))
        if a.alle:
            return alle_versenden(api, konf, a, plan, absender)
        if not a.nur:
            log("Einzeln: --nur <handle> oder Lauf über alle mit --alle"); return 2
        row = auswaehlen(plan, a.nur)
        geraet = FoldGeraet(konf["skripte"], a.freigabe or "")   # ohne Freigabe: Stopp vor jedem Gerätezugriff
        w = geraet.warnung()
        if w:
            raise Stopp("Warnhinweis am Gerät: " + w)
        ergebnis = person_versenden(api, geraet, row, absender)
        log(f"{row['handle']}: {ergebnis}")
        return 0 if ergebnis.startswith(("gesendet", "übersprungen")) else 1
    except Stopp as e:
        log(f"STOPP: {e}"); return 3


if __name__ == "__main__":
    sys.exit(main())
