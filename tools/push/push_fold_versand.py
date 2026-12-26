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

26.12.2026 (Erstlauf KW 53 "Eingabefeld nicht gefunden"): Nach dem Kopieren über Chrome holte "monkey … LAUNCHER"
die STARTAUFGABE von TikTok nach vorne, nicht die per Deep-Link geöffnete Chat-Ansicht. Seitdem wird der Chat nach
JEDEM Kopieren über denselben geprüften Weg neu geöffnet (chat_zurueck: Handle + Kopfzeile erneut geprüft, höchstens
ein Wiedereinstieg), vor dem Einfügen des Texts und vor dem Bild. Scheitert das, wird ein inhaltsfreier
Fehlerbefund gesichert (Vordergrund-Activity + Elemente ohne Text, kein Screenshot).

Nesip 26.12. 13:30 („er muss doch nicht immer ins Chrome wechseln … er hat doch die Zwischenspeicher-Logik“):
Der feste Textteil (ohne Link) ist je Woche und Sprache für alle gleich. Er wird nur EINMAL je Sprache über die
Kopier-Seite in die Zwischenablage gelegt; danach wird in jedem Chat nur eingefügt, ohne TikTok zu verlassen.
Der Link (ASCII) kommt per "input text" ins Feld. Vor dem Senden wird der GANZE Feldinhalt geprüft. Zeigt das
Einfügen einen anderen Text (Ablage inzwischen überschrieben), einmal neu kopieren und neu einfügen.
Die Zwischenablage enthält nie einen Link und wird deshalb nicht mehr je Person überschrieben.

26.12. 18:35 (Oberchat): Liefert die Profilseite zweimal hintereinander eine LEERE Elementliste (typisch für
LIVE-Profile, uiautomator liest dort nichts), wird der Auftrag sofort als „LIVE, später“ übersprungen: kein
LIVE-Notweg (Tipp an fester Stelle), kein Screenshot, nichts gesendet, kein Link ausgestellt. Zählt nicht zu den
„4 nicht eindeutigen Chats in Folge“. Ist die Migration push_auftrag_live_spaeter eingespielt, stellt der Worker
DENSELBEN Auftrag einmal zurück (push_send_requeue_live, Status wieder „wartet“, kommt am Ende des Laufs dran).
Beim zweiten LIVE oder ohne Migration: „uebersprungen“, Nachsenden nur über neue Bestätigung in der App (Regel F).

Aufrufe:
  python -I -B push_fold_versand.py --woche 2026-12-23 --plan
  python -I -B push_fold_versand.py --feld-test <handle>   (nur Gerät: Chat öffnen, Kopieren, Rückweg, Feld prüfen;
                                                            KEIN claim/issue, nichts eingefügt, nichts gesendet)
  python -I -B push_fold_versand.py --worker [--max N]          (FOLD_ADB = Adresse des DE-Folds)
  Unklare Fälle löst Nesip in der Planung (Admin), nicht das Skript.
Konfiguration (nicht im Repo): C:\ZOE_RUNTIME\pushold_versand\konfig.json
  {"absender": "<DE-Absender-Handle>", "skripte": "G:\Meine Ablage\Onboarding Streamer\03_Skripte",
   "origin": "https://www.zoe-star.de", "supabase_url": "https://<projekt>.supabase.co"}
Schlüssel: SUPABASE_SERVICE_ROLE_KEY aus Umgebung oder secrets.env, nie ausgegeben.

BILDSCHRITT (optional, 26.12.2026): steht in konfig.json ein Eintrag
  "bild": {"album": "ZOE Push", "datei": "push_info.jpg", "groesse": <Bytes>, "sha256": "<64 hex>"}
schickt der Worker NACH Text und Link dasselbe Bild an dieselbe Person, im selben Auftrag und Chat.
Ohne "bild" verhält er sich wie bisher. Das Bild muss auf dem Fold als EINZIGE Datei im Album
/sdcard/Pictures/<album>/ liegen (Größe und SHA-256 werden vor dem ersten Auftrag geprüft, sonst Stopp).
Kein Bild ohne vorher gesendeten Text. Je Woche + Person höchstens ein Bildversuch (bild_status.json, lokal).
Fehler vor dem Senden-Tipp = Bild nicht gesendet (Lauf geht weiter); danach = Bild UNKLAR (Lauf stoppt).
Die Datenbank kennt den Bildschritt nicht (keine Migration): Nachweis nur im lokalen Protokoll.
"""
import argparse, json, os, re, sys, time, urllib.error, urllib.request
from pathlib import Path

LAUFZEIT = Path(r"C:\ZOE_RUNTIME\push\fold_versand")
KONFIG = LAUFZEIT / "konfig.json"
PROTOKOLL = LAUFZEIT / "versand.log"
FEHLERBILDER = LAUFZEIT / "fehlerbilder"   # nur inhaltsfreie Befunde (Activity, Elemente ohne Text), kein Screenshot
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
# Bildschritt: nur einfache Namen (gehen in adb-Shell-Befehle), lokaler Zustand je Woche + Person
BILD_ALBUM_RE = re.compile(r"^[A-Za-z0-9 _-]{1,40}$")
BILD_DATEI_RE = re.compile(r"^[A-Za-z0-9_-]{1,60}\.(jpg|jpeg|png)$")
BILD_STATUS = LAUFZEIT / "bild_status.json"
BILD_WARTEN = 10   # Sekunden nach dem Bild-Senden bis zur Zustellprüfung (wie Schulungsversand)
# TikTok-Hinweise, dass ein Medium nicht zugestellt wurde
BILD_FEHL_RE = re.compile(r"nicht gesendet|erneut senden|senden fehlgeschlagen|upload fehlgeschlagen|tippe, um es erneut|failed to send|tap to retry", re.I)


class Stopp(Exception):
    """Ganzer Lauf endet sofort (falscher Absender, unklare Identität, Sperre)."""


class LiveSpaeter(Exception):
    """Profilseite nicht lesbar (vermutlich LIVE): sofort überspringen, später neu beauftragen.
    00 NIEDRIG: Zwei leere Elementlisten sind kein Beweis für LIVE (auch ein sehr langsam ladendes Profil sieht so
    aus). Das ist gewollt vorsichtig: Es wird nichts gesendet und nichts geht verloren, der Auftrag kommt später."""


class VorDemSenden(Exception):
    """Nachweislich nichts gesendet (Fehler vor dem Senden-Tipp)."""


class LiveBeimRueckweg(VorDemSenden):
    """00 MITTEL (26.12.): Profil erst beim Rückweg nach dem Kopieren nicht lesbar (vermutlich LIVE). Nichts
    eingefügt, nichts gesendet; der Auftrag wird (mit 0104) einmal auf „wartet“ zurückgestellt statt „fehlgeschlagen“."""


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

    def auftrag_zurueckstellen(self, auftrag_id, token, note) -> bool:
        """Nur LIVE: denselben Auftrag einmal auf „wartet“ zurück. Fehlt die Funktion (Migration nicht eingespielt)
        oder lehnt die Datenbank ab: False -> der Auftrag wird wie bisher „uebersprungen“."""
        try:
            return self._rpc("push_send_requeue_live", {"p_id": auftrag_id, "p_token": token,
                                                        "p_note": sicher(note)[:300]}).get("ok") is True
        except Exception:  # noqa: BLE001
            return False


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


def bild_konfig(konf: dict) -> dict | None:
    """Bildschritt aus konfig.json; None = kein Bild (Verhalten wie bisher). Ungültiger Eintrag = Stopp."""
    b = konf.get("bild")
    if not b:
        return None
    try:
        album, datei, groesse, sha = b["album"], b["datei"], int(b["groesse"]), str(b["sha256"]).lower()
    except Exception:
        raise Stopp("Bild-Konfiguration unvollständig") from None
    if not BILD_ALBUM_RE.match(album) or not BILD_DATEI_RE.match(datei) or groesse <= 0 \
            or not re.fullmatch(r"[0-9a-f]{64}", sha):
        raise Stopp("Bild-Konfiguration ungültig")
    return {"album": album, "datei": datei, "groesse": groesse, "sha256": sha,
            "ordner": f"/sdcard/Pictures/{album}", "pfad": f"/sdcard/Pictures/{album}/{datei}"}


def _bild_zustand() -> dict:
    try:
        return json.loads(BILD_STATUS.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {}
    except Exception:
        raise Stopp("bild_status.json nicht lesbar (Doppelversand nicht ausschließbar)") from None


def _bild_merken(schluessel: str, zustand: str) -> None:
    d = _bild_zustand()
    d[schluessel] = {"zustand": zustand, "zeit": time.strftime("%Y-%m-%d %H:%M:%S")}
    BILD_STATUS.parent.mkdir(parents=True, exist_ok=True)
    tmp = BILD_STATUS.with_name(BILD_STATUS.name + ".tmp")
    tmp.write_text(json.dumps(d, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(tmp, BILD_STATUS)                             # atomar, nie halb geschrieben


def bild_versenden(geraet, row: dict, bild: dict, herzschlag, woche: str) -> str:
    """Bild an dieselbe Person, direkt nach dem Text. Rückgabe beginnt mit 'Bild gesendet', 'Bild nicht gesendet',
    'Bild übersprungen' oder 'Bild UNKLAR'. 'gesendet_unbestaetigt' = Tipp erfolgt, Sichtprüfung im Chat nötig. Je Woche + Person höchstens EIN Versuch, der das Senden erreicht."""
    schluessel = f"{woche}|{row['creator_id']}"
    alt = _bild_zustand().get(schluessel, {}).get("zustand")
    if alt in ("begonnen", "gesendet_unbestaetigt", "unklar"):
        return f"Bild übersprungen: schon {alt}"
    if not herzschlag():
        return "Bild nicht gesendet: Auftrag nicht mehr gültig"
    _bild_merken(schluessel, "begonnen")                     # vor dem Gerät: ein Absturz führt nie zum Doppelversand
    try:
        geraet.chat_erneut_pruefen(row["handle"])            # gleicher Chat direkt nach dem Text, kein App-Wechsel
        geraet.bild_senden(bild)
    except VorDemSenden as e:
        _bild_merken(schluessel, "nicht_gesendet")
        return "Bild nicht gesendet: " + sicher(e)
    except Exception as e:  # noqa: BLE001 - nach dem Senden-Tipp oder unbekannt = unklar
        _bild_merken(schluessel, "unklar")
        return "Bild UNKLAR (Sichtprüfung nötig): " + sicher(e)
    _bild_merken(schluessel, "gesendet_unbestaetigt")
    return "Bild gesendet_unbestaetigt"


def person_versenden(api, geraet, row: dict, absender: str, herzschlag=None, bild=None, woche=None) -> str:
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
        geraet.chat_erneut_pruefen(row["handle"])             # unmittelbar vor dem Einfügen
        geraet.text_senden(nachricht)                         # Link nur per input text, nie in der Zwischenablage
    except LiveBeimRueckweg as e:
        # Gerätestand freigeben (Link unbenutzt), damit derselbe Auftrag später neu beansprucht werden kann
        api.mark(row["creator_id"], "fehlgeschlagen", "LIVE beim Rückweg, nichts gesendet")
        return "LIVE, später (Rückweg): " + sicher(e)
    except VorDemSenden as e:
        api.mark(row["creator_id"], "fehlgeschlagen", sicher(e)[:200])
        return "fehlgeschlagen (nicht gesendet): " + sicher(e)
    except Exception as e:  # noqa: BLE001 - jeder andere Fehler ist ein unklarer Versand
        api.mark(row["creator_id"], "unklar", sicher(e)[:200])
        return "UNKLAR (keine Wiederholung, Sichtprüfung nötig): " + sicher(e)
    finally:
        nachricht = None  # noqa: F841 - Text nicht länger im Speicher halten
    m = api.mark(row["creator_id"], "gesendet_unbestaetigt")
    if not m.get("ok"):
        return "UNKLAR: Status nicht gesetzt (" + str(m.get("reason")) + ")"
    if not bild:
        return "gesendet_unbestaetigt"
    if not woche:
        return "gesendet_unbestaetigt · Bild nicht gesendet: Woche fehlt"
    return "gesendet_unbestaetigt · " + bild_versenden(geraet, row, bild, herzschlag, woche)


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
        self._ablage = None          # Textkörper (ohne Link), der zuletzt bestätigt in der Zwischenablage liegt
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
        ui = self.ui
        orig = ui.profil_username
        leer = {"n": 0}

        def wache():
            # 26.12. 18:35: zweimal leere Elementliste auf der Profilseite = LIVE -> sofort abbrechen, bevor der
            # Notweg (Tipp an fester Stelle + Screenshot) beginnt. Ein gelesener Name setzt den Zähler zurück.
            # Codex P2: Name und Leerzustand aus DERSELBEN Elementliste (gleiche Regel wie tiktok_ui.profil_username)
            k = ui.knoten()
            name = next((e["text"].strip() for e in k if e.get("text", "").startswith("@") and " " not in e["text"].strip()), "")
            if name:
                leer["n"] = 0
                return name
            leer["n"] = leer["n"] + 1 if not k else 0
            if leer["n"] >= 2:
                raise LiveSpaeter("Profil nicht lesbar (vermutlich LIVE)")
            return name

        ui.profil_username = wache
        try:
            user = self.ss.chat_oeffnen(p)          # Profil per Link, @Benutzername == Liste, Chat, Kopfzeile
        except LiveSpaeter as e:
            raise Stopp("LIVE, später: " + str(e) + ", nichts gesendet") from None
        except RuntimeError as e:
            raise Stopp("Chat nicht eindeutig geöffnet: " + str(e)) from None
        finally:
            ui.profil_username = orig
        self._profilname = p.get("profilname", "")
        self._handle = handle
        return (user or "").lstrip("@")

    def _im_chat(self, handle: str) -> bool:
        try:
            return bool(self.ss.chat_pruefen(self._profilname or handle, self._profilname))   # Kopfzeile + Eingabefeld
        except Exception:  # noqa: BLE001
            return False

    def fehlerbild(self, anlass: str) -> None:
        """Inhaltsfreier Fehlerbefund: Vordergrund-Ansicht (Activity) + Elementliste OHNE Texte (Klasse, id, Rahmen).
        Codex P2 (26.12.): KEIN Screenshot, weil Chatverlauf oder Feld persönliche Links zeigen können."""
        try:
            FEHLERBILDER.mkdir(parents=True, exist_ok=True)
            stempel = time.strftime("%Y%m%d_%H%M%S")
            fokus = [z.strip() for z in self.ui.adb("shell", "dumpsys window").splitlines()
                     if "mCurrentFocus" in z or "mFocusedApp" in z][:2]
            zeilen = [f'{e.get("cls")} | {e.get("id", "")} | {e.get("b")}' for e in self.ui.knoten()]
            (FEHLERBILDER / f"{anlass}_{stempel}.txt").write_text("\n".join(fokus + ["---"] + zeilen), encoding="utf-8")
            log(f"Fehlerbefund gesichert: {anlass}_{stempel} ({fokus[0][:80] if fokus else 'Fokus unbekannt'})")
        except Exception:  # noqa: BLE001 - Sichern darf den Ablauf nie verändern
            log("Hinweis: Fehlerbefund nicht gesichert")

    def chat_zurueck(self, handle: str) -> None:
        """Nach dem Kopieren (Chrome vorne) zurück in GENAU diesen Chat: einmal über den geprüften Weg neu öffnen
        (Profil per Link, @Benutzername exakt, Kopfzeile).
        Scheitert das: Fehlerbild + VorDemSenden (nichts eingefügt, nichts gesendet)."""
        # Codex P1 (26.12.): KEIN Schnellweg über die Kopfzeile (Anzeigenamen sind nicht eindeutig). Immer über den
        # geprüften Weg neu öffnen: Profil per Link, @Benutzername exakt gleich, danach Kopfzeile + Eingabefeld.
        try:
            user = self.chat_oeffnen(handle)
        except Stopp as e:
            if str(e).startswith("LIVE, später"):
                raise LiveBeimRueckweg(str(e)) from None     # 00 MITTEL: gesondert, kein Fehlerbefund nötig
            self.fehlerbild("chat_zurueck")
            raise VorDemSenden("Chat nach dem Kopieren nicht wieder geöffnet: " + sicher(e)) from None
        if user.lower() != handle.lower() or not self._im_chat(handle):
            self.fehlerbild("chat_zurueck")
            raise VorDemSenden("Chat nach dem Kopieren nicht eindeutig wieder geöffnet")

    def chat_erneut_pruefen(self, handle: str) -> None:
        if not self.ss.chat_pruefen(self._profilname or handle, self._profilname):
            raise VorDemSenden("Kopfzeile passt vor dem Einfügen nicht mehr")

    def _feld(self):
        f = [e for e in self.ui.knoten() if e["cls"] == "EditText"]
        if not f:
            self.fehlerbild("feld")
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
            for versuch in range(2):
                if versuch or getattr(self, "_ablage", None) != koerper:
                    # einmal je Sprache (oder nach überschriebener Ablage): Kopier-Seite, dann geprüfter Rückweg
                    self._ablage = None
                    ui.text_kopieren(koerper + "\n\n", erzwingen=True)
                    self._ablage = koerper
                    self.chat_zurueck(getattr(self, "_handle", ""))
                f = self._feld()
                ui.tippe_b(f["b"], 1)
                if f["text"].strip() not in ("", "Schreib etwas"):          # Reste löschen (Strg+A, Entf)
                    ui.adb("shell", "input keycombination 113 29"); ui.adb("shell", "input keyevent 67"); time.sleep(0.8)
                ui.adb("shell", "input keycombination 113 50"); time.sleep(1.5)   # Strg+V: Textkörper
                if self._feld()["text"].strip() == koerper.strip():
                    break
                # Ablage enthielt etwas anderes: Feld leeren, beim zweiten Durchgang neu kopieren
                ui.adb("shell", "input keycombination 113 29"); ui.adb("shell", "input keyevent 67"); time.sleep(0.8)
                if versuch:
                    raise VorDemSenden("eingefügter Text stimmt nicht")
            ui.adb("shell", "input keyevent 123")                              # Cursor ans Ende
            ui.adb("shell", f"input text '{link}'"); time.sleep(1.5)         # Link nur ASCII, keine Shell-Sonderzeichen
            f = self._feld()
            if f["text"].strip() != text.strip():
                raise VorDemSenden("eingefügter Text stimmt nicht")
            w = self.warnung()                       # Codex P1: unmittelbar vor dem Senden-Tipp
            if w:
                raise VorDemSenden("Warnhinweis: " + w)
        except LiveBeimRueckweg:
            # Codex P2 (0104): LIVE beim Rückweg tritt VOR jedem Einfügen auf (Feld leer, im zweiten Durchgang schon
            # geleert). Unverändert weiterreichen, sonst könnte ein Fehler beim Leeren daraus „unklar“ machen.
            raise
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

    def bild_pruefen(self, bild: dict) -> None:
        """Vor dem ersten Auftrag: Bild liegt als einzige Datei im Album, Größe und SHA-256 stimmen. Sonst Stopp."""
        ui = self.ui
        dateien = [z.strip() for z in ui.adb("shell", f"ls -1 '{bild['ordner']}' 2>/dev/null").splitlines() if z.strip()]
        if dateien != [bild["datei"]]:
            raise Stopp(f"Album {bild['album']} enthält nicht genau das Bild ({len(dateien)} Dateien)")
        if ui.adb("shell", f"stat -c %s '{bild['pfad']}' 2>/dev/null").strip() != str(bild["groesse"]):
            raise Stopp("Bild auf dem Fold hat nicht die erwartete Größe")
        if ui.adb("shell", f"sha256sum '{bild['pfad']}' 2>/dev/null").strip().split(" ")[0].lower() != bild["sha256"]:
            raise Stopp("Bild auf dem Fold ist nicht die freigegebene Datei (SHA-256)")
        log("Bild geprüft: " + bild["album"])

    def _auswahl_schliessen(self) -> None:
        try:
            z = self.ui.auswahl_zu()
            if z:
                self.ui.tippe_b(z["b"], 1.5)
        except Exception:  # noqa: BLE001
            pass

    @staticmethod
    def _bildbeitraege(k) -> list:
        """Große Bildflächen im Chatverlauf (Bildbeiträge), oberhalb des Eingabefelds, als Rahmen-Tupel."""
        feld = [e for e in k if e["cls"] == "EditText"]
        oben = feld[0]["b"][1] if feld else 10 ** 6
        return sorted(tuple(e["b"]) for e in k if e["cls"].endswith("ImageView")
                      and e["b"][2] - e["b"][0] >= 300 and e["b"][3] - e["b"][1] >= 300 and e["b"][3] <= oben)

    def bild_senden(self, bild: dict) -> None:
        """Medienauswahl -> Album -> genau Zelle 1 markieren ('Senden (1)') -> Herzschlag -> Senden-Tipp ->
        Zustellprüfung (Auswahl zu, kein Warn-/Fehlerhinweis, Eingabefeld leer, Kopfzeile noch der Empfänger)."""
        ui = self.ui
        try:
            w = self.warnung()
            if w:
                raise VorDemSenden("Warnhinweis vor dem Bild: " + w)
            k0 = ui.knoten()                             # Stand des Chats vor dem Bild (Zustellnachweis)
            if not any(e["cls"] == "EditText" for e in k0):
                raise VorDemSenden("Chat vor dem Bild nicht lesbar")   # Codex R2: lesbarer Ausgangszustand Pflicht
            vorher = self._bildbeitraege(k0)
            ui.medien_oeffnen()
            ui.album_waehlen(bild["album"])
            knopf = ui.markiere([1], 1)                  # prüft selbst "Senden (1)"
            if not self.herzschlag():
                raise VorDemSenden("Auftrag nicht mehr gültig (Lease)")
        except Exception as e:  # noqa: BLE001 - alles vor dem Tipp = nicht gesendet
            self._auswahl_schliessen()
            if isinstance(e, VorDemSenden):
                raise
            raise VorDemSenden(type(e).__name__ + ": " + str(e)) from None
        ui.tippe_b(knopf["b"], 2)                         # ab hier: Fehler = unklar
        time.sleep(BILD_WARTEN)
        w = self.warnung()
        if w:
            raise RuntimeError("Warnhinweis nach dem Bild: " + w)
        k = ui.knoten()
        if not k:
            raise RuntimeError("Bildschirm nach dem Bild nicht lesbar")
        if ui.auswahl_zu(k):
            raise RuntimeError("Medienauswahl nach dem Senden noch offen")
        for e in k:
            t = ((e.get("text") or "") + " " + (e.get("desc") or "")).strip()
            if BILD_FEHL_RE.search(t):
                raise RuntimeError("Bild nicht zugestellt: " + sicher(t)[:80])
        if [e["text"] for e in k if e["cls"] == "EditText"] != ["Schreib etwas"]:
            raise RuntimeError("Eingabefeld nach dem Bild nicht leer")
        if not self.ss.chat_pruefen(self._profilname or "", self._profilname or ""):
            raise RuntimeError("Kopfzeile nach dem Bild nicht mehr der Empfänger")
        # Codex P2: positiver Nachweis. Der unterste Bildbeitrag muss NEU sein (nicht schon vorher an dieser Stelle)
        # und unmittelbar über dem Eingabefeld enden; ein Lade-/Upload-Kreis darf nicht mehr sichtbar sein.
        # Fehlt der Nachweis -> unklar (Stopp, keine Wiederholung). Am Gerät noch nicht erprobt.
        # Grenze (Codex R2): Der Vergleich nutzt Bildschirmrahmen; ein verschobenes altes Bild kann als neu gelten.
        # Deshalb heißt das Ergebnis "gesendet_unbestaetigt" (wie beim Text), nie "zugestellt".
        if any(e["cls"].endswith("ProgressBar") for e in k):
            raise RuntimeError("Bild lädt noch hoch (Zustellung nicht nachgewiesen)")
        nachher = self._bildbeitraege(k)
        feld = [e for e in k if e["cls"] == "EditText"][0]
        if not nachher:
            raise RuntimeError("kein Bildbeitrag im Chat sichtbar (Zustellung nicht nachgewiesen)")
        unterster = max(nachher, key=lambda b: b[3])
        if unterster in vorher or feld["b"][1] - unterster[3] > 600:
            raise RuntimeError("kein neuer Bildbeitrag am Chatende (Zustellung nicht nachgewiesen)")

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
    if ergebnis.startswith(("übersprungen", "nicht beansprucht", "LIVE, später")):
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
    bild = bild_konfig(konf)                                  # None = kein Bildschritt (wie bisher)
    bild_geprueft = False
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
            if bild and not bild_geprueft:
                geraet.bild_pruefen(bild)                     # Stopp, bevor irgendetwas gesendet wird
                bild_geprueft = True
            geraet.zur_uebersicht()
            w = geraet.warnung(voll=True)
            if w:
                raise Stopp("Warnhinweis: " + w)
            ergebnis = person_versenden(api, geraet, row, absender, beat, bild=bild, woche=o["week_start"])
            status, notiz = ergebnis_status(ergebnis), ergebnis
        except Stopp as e:
            notiz = str(e)
            if notiz.startswith("Chat nicht eindeutig geöffnet") or notiz.startswith("LIVE, später"):
                status = "uebersprungen"
            else:
                status, stopp = "fehler", notiz
        finally:
            api.issue = roh_issue
        folge_chat = folge_chat + 1 if notiz.startswith("Chat nicht eindeutig geöffnet") else 0
        zurueck = getattr(api, "auftrag_zurueckstellen", None)
        if notiz.startswith("LIVE, später") and status == "uebersprungen" and callable(zurueck) and zurueck(aid, tok, notiz):
            status = "zurueckgestellt"                         # derselbe Auftrag, kommt am Ende des Laufs wieder
        else:
            # 00 MITTEL: LIVE erst beim Rückweg (claim/issue schon erfolgt) ohne Zurückstellen bleibt „fehler“ wie
            # bisher und zählt zur Drei-Fehler-Stoppregel; nur LIVE VOR claim gilt als „uebersprungen“.
            if notiz.startswith("LIVE, später (Rückweg)"):
                status = "fehler"
            api.auftrag_abschliessen(aid, tok, status, notiz)
        api.auftrag = None
        zahl[status] = zahl.get(status, 0) + 1
        log(f"Auftrag {aid} {o['handle']}: {status} ({sicher(notiz)[:120]})")
        folge = 0 if status in ("gesendet", "uebersprungen", "zurueckgestellt") else folge + 1
        if status == "unklar":
            stopp = stopp or "unklarer Versand – Sichtprüfung nötig"
        if "Warnhinweis" in notiz:
            stopp = stopp or "Warnhinweis"
        if "Bild nicht gesendet" in notiz and "Auftrag nicht mehr gültig" in notiz:
            stopp = stopp or "Auftrag ungültig im Bildschritt"
        if "Bild UNKLAR" in notiz:
            stopp = stopp or "Bild unklar – Sichtprüfung nötig"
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


def feld_test(konf, handle: str, geraet_fabrik=None, vorbereitung=None) -> int:
    """Nur zur Fehlersuche am Gerät, ohne Versandauftrag: Absender prüfen, Chat per geprüftem Weg öffnen,
    "." über die Kopier-Seite kopieren, geprüfter Rückweg, Eingabefeld suchen. KEIN claim, KEIN issue, es wird nichts
    eingefügt und nichts gesendet. Nimmt die geräteweite Fold-Sperre wie der Worker."""
    if not HANDLE_RE.match(handle or ""):
        log("Feldtest: Handle ungültig"); return 2
    sperre = (vorbereitung or vorbereiten)(konf)
    try:
        g = (geraet_fabrik or (lambda sp: FoldGeraet(konf["skripte"], lambda: True, sp)))(sperre)
        g.zur_uebersicht()
        w = g.warnung(voll=True)
        if w:
            log("Feldtest STOPP: Warnhinweis " + w); return 3
        g.absender_pruefen(konf["absender"])
        if (g.chat_oeffnen(handle) or "").lower() != handle.lower():
            log("Feldtest: Chat-Handle stimmt nicht"); return 3
        g.ui.text_kopieren(".", erzwingen=True)
        g.chat_zurueck(handle)
        g._feld()
        log(f"Feldtest bestanden: nach dem Kopieren wieder im Chat @{handle}, Eingabefeld erreichbar (nichts gesendet)")
        g.zur_uebersicht()
        return 0
    except (Stopp, VorDemSenden) as e:
        log("Feldtest fehlgeschlagen: " + sicher(e)); return 3
    finally:
        sperre_freigeben(sperre)


# ---------------------------------------------------------------- Hauptprogramm
def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--woche", default="")
    ap.add_argument("--plan", action="store_true")
    ap.add_argument("--worker", action="store_true")      # Aufträge aus der App abholen und senden
    ap.add_argument("--max", type=int, default=0)         # höchstens so viele Aufträge in diesem Lauf (0 = alle)
    ap.add_argument("--test-praefix", action="store_true")
    ap.add_argument("--feld-test", default="")            # nur Fehlersuche am Gerät, ohne Auftrag, sendet nichts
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
        if a.feld_test:
            return feld_test(konf, a.feld_test.lstrip("@"))
        if a.worker:
            return worker(api, konf, absender, a.test_praefix, a.max)
        log("Nichts zu tun: --plan oder --worker. Gesendet wird nur über Aufträge aus der App; Auflösen unklarer Fälle in der Planung.")
        return 2
    except Stopp as e:
        log(f"STOPP: {e}"); return 3


if __name__ == "__main__":
    sys.exit(main())
