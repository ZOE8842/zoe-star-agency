r"""
Push · Fold-Versand der persönlichen Wochenlinks (DE-Fold) · Aura/05, Stand 23.12.2026

REGEL F: Gesendet wird NUR über Aufträge, die Nesip in der App anlegt (Planung → Push-Runde → „Persönliche Links
per Fold senden …“ mit Bestätigung „SENDEN <Anzahl>“, Migration 0086). Ohne abgeholten Auftrag: kein Gerätezugriff.

Worker (--worker): holt je Durchgang GENAU EINEN Auftrag ab (Lease-Token, 10 Min.), Herzschlag vor Profilprüfung,
vor claim, vor issue und unmittelbar vor dem Senden-Tipp. Ungültiger Auftrag = sofort aufhören, nichts tippen.
Je Auftrag: Übersicht + Warnprüfung, Absender prüfen, Profil per @handle öffnen und @Benutzername EXAKT prüfen,
Chat + Kopfzeile prüfen, claim (0077, Server vergleicht Handle), issue (Link entsteht jetzt, nur im Speicher),
Textkörper per Kopier-Seite + Link per input text, Feldinhalt prüfen, senden. 45–60 s Abstand.
Fehler VOR dem Senden-Tipp -> fehler (Gerät: fehlgeschlagen). Danach -> unklar: keine Wiederholung, Sichtprüfung.
Stopp (übrige Aufträge bleiben wartend): falscher Absender, Warnhinweis, unklarer Versand, 3 Fehler oder 4 nicht
eindeutige Chats in Folge. Links/Texte nie im Protokoll, nie gespeichert; Zwischenablage wird überschrieben.

Aufrufe:
  python -I -B push_fold_versand.py --woche 2026-12-23 --plan
  python -I -B push_fold_versand.py --worker [--max N]          (FOLD_ADB = Adresse des DE-Folds)
  Unklare Fälle löst Nesip in der Planung (Admin), nicht das Skript.
Konfiguration (nicht im Repo): C:\ZOE_RUNTIME\pushold_versand\konfig.json
  {"absender": "<DE-Absender-Handle>", "skripte": "G:\Meine Ablage\Onboarding Streamer\03_Skripte",
   "origin": "https://www.zoe-star.de", "supabase_url": "https://<projekt>.supabase.co"}
Schlüssel: SUPABASE_SERVICE_ROLE_KEY aus Umgebung oder secrets.env, nie ausgegeben.
"""
import argparse, json, os, re, sys, time, urllib.error, urllib.request
from pathlib import Path

LAUFZEIT = Path(r"C:\ZOE_RUNTIME\push\fold_versand")
KONFIG = LAUFZEIT / "konfig.json"
PROTOKOLL = LAUFZEIT / "versand.log"
HANDLE_RE = re.compile(r"^[a-zA-Z0-9._]{1,24}$")
# Codex-P1 Update 7.2: FESTE Allowlist, bewusst nicht über Konfiguration oder Umgebung überschreibbar.
# Nur der DE-Fold (Nesips „Z Fold8 Ultra“, gelesen per adb am 20.12.2026) und nur das DE-Absenderkonto.
DE_FOLD = {"ro.serialno": "R3GL60D0VQV", "ro.product.model": "SM-F976B"}
ABSENDER = "zoelandoo"
# ausdrücklich gesperrt (Gedächtnisregeln): Fold France und alle Stiive-Geräte bzw. das Konto @stiive42
GESPERRTE_SERIEN = {"R3GL708RYXB": "Fold France"}
GESPERRTE_KONTEN = {"stiive42"}


def geraet_pruefen(getprop) -> None:
    """Gerät MUSS genau der DE-Fold sein. getprop(name) -> str (adb getprop). Sonst Stopp."""
    serie = (getprop("ro.serialno") or "").strip()
    if serie in GESPERRTE_SERIEN:
        raise Stopp(f"gesperrtes Gerät ({GESPERRTE_SERIEN[serie]})")
    for k, soll in DE_FOLD.items():
        if (getprop(k) or "").strip() != soll:
            raise Stopp("Gerät ist nicht der freigegebene DE-Fold")


def absender_erlaubt(handle: str) -> bool:
    h = (handle or "").lstrip("@").strip().lower()
    return h == ABSENDER and h not in GESPERRTE_KONTEN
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

    def _auftrag(self):
        a = getattr(self, "auftrag", None)
        if not a or not isinstance(a[0], int) or not a[1]:
            raise Stopp("kein laufender Versandauftrag")         # kein permissiver Standard
        return a

    def claim(self, cid, absender, chat):
        aid, tok = self._auftrag()
        return self._rpc("push_send_device_claim", {"p_id": aid, "p_token": tok,
                                                    "p_sender_handle": absender, "p_chat_handle": chat})

    def issue(self, cid, rev):
        import hashlib, secrets, subprocess
        token = secrets.token_urlsafe(32)
        aid, tok = self._auftrag()
        r = self._rpc("push_send_device_issue", {"p_id": aid, "p_token": tok,
                                                 "p_token_hash": hashlib.sha256(token.encode()).hexdigest(), "p_expected_revision": rev})
        if not r.get("ok"):
            return r
        lang = r.get("language") if r.get("language") in ("DE", "FR", "TR") else "DE"
        try:
            out = subprocess.run(["node", "--no-warnings", str(Path(__file__).with_name("push_nachricht.mjs"))],
                                 input=json.dumps({"week": r.get("week_start") or self.woche, "lang": lang, "link": f"{self.origin}/push#{token}"}),  # Woche aus dem Auftrag
                                 capture_output=True, text=True, encoding="utf-8", timeout=30)
            text = out.stdout if out.returncode == 0 else ""
        except Exception:  # noqa: BLE001
            text = ""
        token = None  # noqa: F841
        return {"ok": bool(text), "reason": None if text else "nachricht", "revision": r.get("revision"),
                "handle": r.get("handle"), "message": text}

    def mark(self, cid, status, note=None):
        aid, tok = self._auftrag()
        return self._rpc("push_send_device_mark", {"p_id": aid, "p_token": tok, "p_status": status, "p_note": note})

    # 0086: Versandaufträge (nur von Nesip in der App angelegt). Ohne gültigen Auftrag kein Versand.
    def auftrag_holen(self):
        return self._rpc("push_send_claim", {})

    def herzschlag(self, auftrag_id, token) -> bool:
        return bool(self._rpc("push_send_heartbeat", {"p_id": auftrag_id, "p_token": token}).get("ok"))

    def auftrag_abschliessen(self, auftrag_id, token, status, note):
        return self._rpc("push_send_finish", {"p_id": auftrag_id, "p_token": token, "p_status": status, "p_note": sicher(note)[:300]})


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


def person_versenden(api, geraet, row: dict, absender: str, herzschlag=None) -> str:
    """Ein Versand. Rückgabe = Endzustand für das Protokoll. Text/Link verlassen diese Funktion nie.
    herzschlag(): Auftrag (0086) noch gültig? Vor jedem Sendeschritt geprüft; False = sofort aufhören."""
    if not callable(herzschlag):
        raise Stopp("kein Auftrags-Herzschlag (Versand nur über Aufträge aus der App)")
    if not absender_erlaubt(absender):
        raise Stopp("Absender nicht freigegeben")
    grund = sendbar(row)
    if grund:
        return "übersprungen: " + grund
    if not herzschlag():
        raise Stopp("Auftrag nicht mehr gültig (vor Profilprüfung)")
    geraet.absender_pruefen(absender)                         # Stopp bei falschem Absender
    chat = geraet.chat_oeffnen(row["handle"])                 # @Benutzername exakt + Kopfzeile, sonst Stopp
    if not HANDLE_RE.match(chat or "") or chat.lower() != row["handle"].lower():
        raise Stopp("Chat-Handle stimmt nicht mit dem Empfänger überein")
    if not herzschlag():
        raise Stopp("Auftrag nicht mehr gültig (vor claim)")
    c = api.claim(row["creator_id"], absender, chat)
    if not c.get("ok"):
        return "nicht beansprucht: " + str(c.get("reason"))
    if not herzschlag():
        api.mark(row["creator_id"], "fehlgeschlagen", "Auftrag ungültig vor issue")
        raise Stopp("Auftrag nicht mehr gültig (vor issue)")
    i = api.issue(row["creator_id"], c.get("link_revision"))
    if not i.get("ok") or not i.get("message"):
        api.mark(row["creator_id"], "fehlgeschlagen", "issue: " + str(i.get("reason")))
        return "fehlgeschlagen: kein Link (" + str(i.get("reason")) + ")"
    if str(i.get("handle", "")).lower() != row["handle"].lower():   # Server bestätigt denselben Empfänger
        api.mark(row["creator_id"], "fehlgeschlagen", "issue: handle")
        raise Stopp("Server meldet anderen Empfänger")
    nachricht = i["message"]
    geraet.herzschlag = herzschlag                            # Prüfung unmittelbar vor dem Senden-Tipp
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

    def __init__(self, skripte: str, pruefung, sperre=None):
        # Codex-P1 7.2: nur mit gültigem, laufendem Auftrag (Herzschlag in der DB), kein Freitext, keine bloße Nummer
        if not callable(pruefung) or pruefung() is not True:
            raise Stopp("kein gültiger Versandauftrag")
        self.herzschlag = pruefung
        sys.path.insert(0, skripte)
        import fold_sperre  # noqa: E402
        import schulung_senden as ss  # noqa: E402
        import tiktok_ui as ui  # noqa: E402
        self.ss, self.ui = ss, ui
        # feste Geräteidentität: genau der DE-Fold (Seriennummer + Modell), sonst Stopp vor jedem weiteren Schritt
        geraet_pruefen(lambda k: ui.adb("shell", "getprop", k))
        # 20.12.: chat_oeffnen trägt sonst den Benutzernamen in die SCHULUNGS-Liste (Drive-Excel) ein bzw. beendet
        # bei unbekanntem Namen das Programm (sys.exit). Für den Push-Versand abschalten; die Identität sichert der
        # @Benutzername-Abgleich in chat_oeffnen und der Server-Abgleich in claim.
        ss.vl.username_setzen = lambda *a, **k: None
        # gerätweite Sperre (kein zweites Sende-Programm). Seit 25.12. nimmt der Worker sie schon VOR dem Abholen.
        self._sperre = sperre if sperre is not None else fold_sperre.holen("Push-Linkversand")
        log("Gerät geprüft: DE-Fold")

    def absender_pruefen(self, absender: str) -> None:
        if not absender_erlaubt(absender):
            raise Stopp("Absender nicht freigegeben")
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
        if eigen.lower() in GESPERRTE_KONTEN or not absender_erlaubt(eigen) or eigen.lower() != absender.lower():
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
        if not self.herzschlag():                   # 0086: Auftrag noch gültig? sonst NICHT tippen
            try:
                ui.feld_leeren()
            except Exception:
                raise RuntimeError("Auftrag ungültig, Feld nicht geleert") from None
            raise VorDemSenden("Auftrag nicht mehr gültig (Lease)")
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


# ---------------------------------------------------------------- Abhol-Worker (nur Nesips Aufträge, 0086)
def ergebnis_status(ergebnis: str) -> str:
    if ergebnis.startswith("gesendet"):
        return "gesendet"
    if ergebnis.startswith("UNKLAR"):
        return "unklar"
    if ergebnis.startswith(("übersprungen", "nicht beansprucht")):
        return "uebersprungen"
    return "fehler"


KOPIERDIENST = ("127.0.0.1", 8765)
KOPIERSEITE = Path(r"C:\ZOE_RUNTIME\kopierseite")


def kopierdienst_bereit(starten: bool = True, warten: float = 3.0) -> bool:
    """25.12.: Der Textkörper geht über die Kopier-Seite (localhost:8765 per adb reverse). Läuft der lokale Dienst
    nicht, scheitert jeder Versand vor dem Senden. Prüfen und bei Bedarf wie R1_SENDEN.bat starten (nur 127.0.0.1)."""
    import subprocess
    def offen():
        # Prüf-Agent P2: nicht nur „Port offen“, sondern wirklich die Kopier-Seite (fremder Dienst auf 8765 zählt nicht)
        try:
            # lokal, nie über einen Proxy, und KEINE Weiterleitung (Codex P2: ein Dienst auf 8765 könnte umleiten)
            ohne_proxy = urllib.request.build_opener(urllib.request.ProxyHandler({}), KeineWeiterleitung())
            with ohne_proxy.open(f"http://{KOPIERDIENST[0]}:{KOPIERDIENST[1]}/k.html", timeout=2) as r:
                return r.status == 200 and b"KOPIEREN" in r.read(4096)
        except Exception:  # noqa: BLE001
            return False
    if offen():
        return True
    if not starten or not (KOPIERSEITE / "k.html").exists():
        return False
    subprocess.Popen([sys.executable, "-m", "http.server", str(KOPIERDIENST[1]), "--bind", KOPIERDIENST[0]],
                     cwd=str(KOPIERSEITE), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                     creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0) | getattr(subprocess, "DETACHED_PROCESS", 0))
    ende = time.time() + warten
    while time.time() < ende:
        if offen():
            return True
        time.sleep(0.3)
    return False


def sperre_freigeben(sperre) -> None:
    """Fold-Sperre sicher freigeben (msvcrt-Byte-Sperre lösen, Handle schließen). Mehrfacher Aufruf ist harmlos."""
    if sperre is None or getattr(sperre, "closed", False):
        return
    try:
        import msvcrt
        sperre.seek(0)
        msvcrt.locking(sperre.fileno(), msvcrt.LK_UNLCK, 1)
    except Exception:  # noqa: BLE001 - Attrappen/andere Systeme: Schließen gibt die Sperre ebenfalls frei
        pass
    try:
        sperre.close()
    except Exception:  # noqa: BLE001
        pass


def vorbereiten(konf):
    """25.12. (Fehlerabschluss): Fold-Sperre und Kopierdienst VOR dem ersten Abholen. Ist etwas nicht bereit,
    wird KEIN Auftrag abgeholt (sonst entstünde nach Lease-Ablauf ein unnötiger Unklar-Fall)."""
    sys.path.insert(0, konf["skripte"])
    import fold_sperre  # noqa: E402
    try:
        sperre = fold_sperre.holen("Push-Linkversand")
    except SystemExit as e:                                   # fold_sperre meldet "belegt" per SystemExit
        raise Stopp("Fold belegt (anderes Sende-Programm): " + str(e)) from None
    try:
        bereit = kopierdienst_bereit()
    except BaseException:
        sperre_freigeben(sperre)                              # Codex P2: auch wenn die Prüfung selbst scheitert
        raise
    if not bereit:
        sperre_freigeben(sperre)                              # Codex P2: Sperre nicht behalten, wenn nichts läuft
        raise Stopp("Kopierdienst 127.0.0.1:8765 nicht erreichbar")
    return sperre


def worker(api, konf, absender, test_praefix=False, max_auftraege=0, schlafen=time.sleep, geraet_fabrik=None,
           vorbereitung=None, kopier_pruefung=None) -> int:
    """Holt nacheinander Aufträge ab, die Nesip in der App angelegt hat (je Auftrag genau eine Person).
    Ohne Auftrag: kein Gerätezugriff, kein Versand. Stopp (übrige Aufträge bleiben "wartet") bei: falschem Absender,
    Warnhinweis, unklarem Versand, 3 Fehlern in Folge, 4 nicht eindeutig geöffneten Chats in Folge."""
    zahl = {"gesendet": 0, "fehler": 0, "uebersprungen": 0, "unklar": 0}
    roh_issue = api.issue
    # erst Fold-Sperre + Kopierdienst, dann (und nur dann) Aufträge abholen. Codex P2: Freigabe in JEDEM Pfad
    sperre = (vorbereitung or vorbereiten)(konf)
    try:
        return _lauf(api, konf, absender, test_praefix, max_auftraege, schlafen, geraet_fabrik, kopier_pruefung,
                     sperre, roh_issue, zahl)
    finally:
        api.issue = roh_issue
        sperre_freigeben(sperre)


def _lauf(api, konf, absender, test_praefix, max_auftraege, schlafen, geraet_fabrik, kopier_pruefung, sperre,
          roh_issue, zahl) -> int:
    import random
    geraet, n, folge, folge_chat = None, 0, 0, 0
    while not max_auftraege or n < max_auftraege:
        # Prüf-Agent P2: Kopierdienst vor JEDEM Abholen erneut prüfen (Ausfall mitten im Lauf -> kein neuer Auftrag)
        if not (kopier_pruefung or kopierdienst_bereit)():
            log("STOPP: Kopierdienst nicht erreichbar. Kein weiterer Auftrag abgeholt.")
            break
        h = api.auftrag_holen()
        o = h.get("order") if h.get("ok") else None
        if not o:
            log("Keine wartenden Aufträge." if h.get("ok") and h.get("reason") != "busy" else f"Nicht abgeholt: {h.get('reason')}")
            break
        n += 1
        aid, tok = int(o["id"]), o["token"]

        def beat(aid=aid, tok=tok):
            return api.herzschlag(aid, tok)

        status, notiz, stopp = "fehler", "", None
        api.issue = roh_issue
        api.auftrag = (aid, tok)                                 # Gerätewege nur mit diesem Auftrag (DB prüft)
        try:
            api.woche, api.campaign_id = o["week_start"], None
            row = auswaehlen(api.plan(), o["handle"])
            if str(row.get("creator_id")) != str(o["creator_id"]):
                raise Stopp("Auftrag passt nicht zum Empfänger (ID)")
            if (row.get("origin") == "test") != bool(test_praefix):
                raise Stopp("Testeintrag nur mit --test-praefix, --test-praefix nur für Testeinträge")
            if test_praefix:
                api.issue = lambda c, r: (lambda i: {**i, "message": "TEST – bitte ignorieren\n\n" + i["message"]}
                                          if i.get("ok") and i.get("message") else i)(roh_issue(c, r))
            if geraet is None:
                geraet = (geraet_fabrik(beat, sperre) if geraet_fabrik else FoldGeraet(konf["skripte"], beat, sperre))
            geraet.zur_uebersicht()
            w = geraet.warnung(voll=True)
            if w:
                raise Stopp("Warnhinweis: " + w)
            ergebnis = person_versenden(api, geraet, row, absender, beat)
            status, notiz = ergebnis_status(ergebnis), ergebnis
        except Stopp as e:
            notiz = str(e)
            if notiz.startswith("Chat nicht eindeutig geöffnet"):
                status = "uebersprungen"
            else:
                status, stopp = "fehler", notiz
        finally:
            api.issue = roh_issue
        folge_chat = folge_chat + 1 if notiz.startswith("Chat nicht eindeutig geöffnet") else 0
        api.auftrag_abschliessen(aid, tok, status, notiz)
        api.auftrag = None
        zahl[status] = zahl.get(status, 0) + 1
        log(f"Auftrag {aid} {o['handle']}: {status} ({sicher(notiz)[:120]})")
        folge = 0 if status in ("gesendet", "uebersprungen") else folge + 1
        if status == "unklar":
            stopp = stopp or "unklarer Versand – Sichtprüfung nötig"
        if "Warnhinweis" in notiz:
            stopp = stopp or "Warnhinweis"
        if folge >= 3:
            stopp = stopp or "3 Fehler in Folge"
        if folge_chat >= 4:
            stopp = stopp or "4 Chats in Folge nicht eindeutig"
        if stopp:
            log(f"STOPP: {stopp}. Übrige Aufträge bleiben wartend.")
            break
        if status == "gesendet":
            schlafen(random.uniform(45, 60))
    log("ENDE: " + ", ".join(f"{k} {v}" for k, v in zahl.items()))
    return 0


# ---------------------------------------------------------------- Hauptprogramm
def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--woche", default="")
    ap.add_argument("--plan", action="store_true")
    ap.add_argument("--worker", action="store_true")      # Aufträge aus der App abholen und senden
    ap.add_argument("--max", type=int, default=0)         # höchstens so viele Aufträge in diesem Lauf (0 = alle)
    ap.add_argument("--test-praefix", action="store_true")
    a = ap.parse_args(argv)
    if a.plan and not re.match(r"^\d{4}-\d{2}-\d{2}$", a.woche):
        log("Woche ungültig"); return 2
    try:
        konf = json.loads(KONFIG.read_text(encoding="utf-8"))
        absender = konf["absender"]
        if not absender_erlaubt(absender):                    # Konfiguration darf nur das feste DE-Konto nennen
            raise ValueError
    except Exception:
        log(f"Konfiguration fehlt oder ungültig: {KONFIG}"); return 2
    try:
        api = DbApi(konf.get("supabase_url", "https://vvmsftyyijeyshikshsi.supabase.co"),
                    konf.get("origin", "https://www.zoe-star.de"), a.woche or "2000-01-05")
        if a.plan:
            plan = api.plan()
            rows = plan.get("rows", []) if plan.get("ok") else []
            offen = [r for r in rows if sendbar(r) is None]
            log(f"Plan {a.woche}: {len(rows)} Empfänger, sendbar {len(offen)}, "
                f"Geräteversand {sum(1 for r in rows if r.get('device_status'))}, Antworten {sum(1 for r in rows if r.get('submitted'))}")
            return 0
        if a.worker:
            return worker(api, konf, absender, a.test_praefix, a.max)
        log("Nichts zu tun: --plan oder --worker. Gesendet wird nur über Aufträge aus der App; Auflösen unklarer Fälle in der Planung.")
        return 2
    except Stopp as e:
        log(f"STOPP: {e}"); return 3


if __name__ == "__main__":
    sys.exit(main())
