# -*- coding: utf-8 -*-
"""Referenzmodell des Schnittstellenvertrags Agentursuche (Weg b, TAKT-1732), Agent 04.

Nur Zustandslogik, kein Netz, keine Datenbank, kein Euler-Abruf. Es beschreibt verbindlich, wie der Server
(Entwurf 00: Migration, Sync-Endpunkte) die Auftraege fuehren muss; die Tests in
test_euler_agentursuche_vertrag.py sind die Vertragstests.

Festlegungen (abgestimmt Oberchat/00, 23.12.2026):
* Laeuft die Uebernahmefrist (3 min) ab, endet der Auftrag als "unklar" mit grund = "uebernahme_frist".
  Einmalig darf danach ein verspaetetes Ergebnis mit dem GUELTIGEN Token dieses Auftrags den Endzustand setzen.
* Eine Neuanfrage entsteht nur durch einen neuen Admin-Klick: neuer Auftrag, neue id, neuer Token bei der
  Uebernahme, normale Budgetbuchung am Haupt-PC. Der alte Auftrag zur selben Suche muss vorher in einem
  Endzustand sein. Es gibt keinen automatischen zweiten Versuch.
* Ein verspaetetes Ergebnis zum alten Token aendert den neuen Auftrag nie.

Entscheidung Bauleitung UI-0514 (25.12.2026):
* Aufbewahrung hoechstens 30 Tage, danach automatisch geloescht.
* Wiederverwendung unter 24 h nur fuer "ok" und "leer", bei gleicher normalisierter Suche im selben
  berechtigten Bereich; die Messzeit ist sichtbar.
* Treffer nur oeffentliche Agenturbezeichnung und Agentur-ID (als Text ausgeben), keine Personen- oder
  Creator-Namen, keine Suchtexte in Protokollen (verlauf enthaelt nur Status und Zeit).
* Treffer sind kein Beleg fuer eine Mitgliedschaft. Daraus folgt keine externe Aktivierung.

Bauleitung DIREKTPRUEFUNG-0545 Punkt 3 (25.12.2026):
* Ergebnis ohne Treffer ist einheitlich eine leere Liste (bei jedem Status ausser "ok").
* Messzeit (vom Haupt-PC gemeldet, wann Euler geantwortet hat) und Eingang (wann der Server das Ergebnis
  erhielt) sind getrennt; Anfragezeit (angefragt_at) ist ein drittes Feld.
* Wiederverwendet wird nur "ok"/"leer" mit gueltiger Messzeit, Alter (ab Messzeit) unter 24 h, selber Bereich.
* Rolle und Markt prueft der Server (Berechtigung). Die Admin-Antwort enthaelt weder Uebernahme-Token noch
  interne Auftragsobjekte, nur die Felder aus ADMIN_FELDER.
* Zulaessige Gruende je Status (GRUENDE). "uebernahme_frist" setzt nur der Server.
* Agenturbezeichnung nur aus TREFFER_QUELLE (oeffentlicher Name im Euler-Agenturkatalog), keine Kontakte,
  keine privaten Namen. Loeschung spaetestens 30 Tage nach der Anfrage, automatisch bei jeder Operation.
"""
from __future__ import annotations

import re
import secrets
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timedelta

GUELTIG = timedelta(minutes=15)
UEBERNAHME_FRIST = timedelta(minutes=3)
MAX_OFFEN_JE_ADMIN = 5
AUFBEWAHRUNG = timedelta(days=30)
# Zeitgesteuerter Loeschlauf (greift auch ohne jede Nutzung): Takt und Schwelle mit Vorlauf, damit die 30 Tage
# auch bei Taktabstand UND einem ausgefallenen Lauf eingehalten werden: Schwelle + 2 Takte + Puffer <= 30 Tage.
LOESCH_TAKT = timedelta(hours=6)
LOESCH_PUFFER = timedelta(hours=1)
LOESCH_SCHWELLE = AUFBEWAHRUNG - 2 * LOESCH_TAKT - LOESCH_PUFFER  # 29 Tage 11 Stunden
WIEDERVERWENDUNG = timedelta(hours=24)
WIEDERVERWENDBAR = frozenset({"ok", "leer"})
MAX_TREFFER = 25
MAX_JE_LAUF = 3  # SCOUTDATUM-0552: serverseitig, unabhaengig vom uebergebenen Limit
TREFFER_QUELLE = "euler_agency_catalog.name"  # oeffentliche Agenturbezeichnung, kein display_name, keine Kontakte

ENDZUSTAENDE = frozenset({"ok", "leer", "abgelehnt", "limitiert", "unklar", "gesperrt", "fehler", "ungueltig",
                          "abgelaufen"})
MELDBARE = ENDZUSTAENDE - {"abgelaufen"}  # was der Haupt-PC melden darf

# Zulaessige Gruende je Status, die der HAUPT-PC melden darf ("uebernahme_frist" setzt nur der Server)
_SPERRGRUENDE = frozenset({
    "aus", "halt", "belegt", "sperre_unmoeglich", "kontingent_erschoepft", "kontingent_unlesbar",
    "kontingent_unschreibbar", "kontrollordner_fehlt", "ohne_sperre", "raum_nicht_zugelassen",
    "route_nicht_freigegeben", "schalter_aus", "schluessel_fehlt", "tls_pflicht", "unverified_code", "unbekannt",
})
GRUENDE = {
    "ok": frozenset({None}),
    "leer": frozenset({None}),
    "abgelehnt": frozenset({"zugang_abgelehnt"}),  # Euler 401/403
    "limitiert": frozenset({"kontingent_euler"}),  # Euler 429
    "unklar": frozenset({"ausgang_unklar"}),  # Haupt-PC: gesendet, Ausgang unbekannt
    "gesperrt": _SPERRGRUENDE,
    "fehler": frozenset({"invalid", "api_error", "http_error", "conflict"}),
    "ungueltig": frozenset({"parameter_ungueltig"}),
}
SERVER_GRUENDE = {"unklar": "uebernahme_frist", "abgelaufen": None}

ADMIN_FELDER = ("id", "status", "grund", "treffer", "has_more", "messzeit", "angefragt_at", "bereich", "hinweis")
HINWEIS = ("Katalogtreffer (Euler), kein Beleg f\u00fcr eine Mitgliedschaft. Ma\u00dfgeblich bleibt Backstage. "
           "Daraus folgt keine Freigabe und keine Aktivierung.")


def norm(query: str) -> str:
    return query.strip().lower()


@dataclass(frozen=True)
class Berechtigung:
    """Serverseitig ermittelt (Sitzung/Rolle), nie vom Client uebernommen."""
    nutzer: str
    rolle: str
    maerkte: frozenset


@dataclass
class Auftrag:
    id: str
    query: str
    query_norm: str
    angefragt_von: str
    bereich: str  # berechtigter Bereich (Markt DE/FR), Wiederverwendung nur innerhalb
    angefragt_at: datetime  # Anfrage
    gueltig_bis: datetime
    status: str = "offen"
    grund: str | None = None
    uebernahme_token: str | None = None
    uebernommen_at: datetime | None = None
    ergebnis: dict | None = None
    messzeit: datetime | None = None  # vom Haupt-PC: wann Euler geantwortet hat (nur gueltig gespeichert)
    eingang_at: datetime | None = None  # Server: wann das Ergebnis einging
    spaet_uebernommen: bool = False  # einmaliger Uebergang unklar(uebernahme_frist) -> Endzustand verbraucht
    verlauf: list = field(default_factory=list)


def _darf(wer, bereich) -> bool:
    return isinstance(wer, Berechtigung) and wer.rolle == "admin" and bereich in wer.maerkte


class Warteschlange:
    def __init__(self):
        self.auftraege: dict[str, Auftrag] = {}
        self.letzter_loeschlauf: datetime | None = None

    # -- Admin ---------------------------------------------------------------------------------
    def anfragen(self, wer: Berechtigung, query: str, jetzt: datetime, bereich: str = "DE") -> Auftrag:
        """Neuer Admin-Klick. Rolle und Markt prueft der Server (PermissionError). Laeuft zur selben Suche im
        selben Bereich noch ein Auftrag (offen/in_arbeit), wird DIESER zurueckgegeben (Dedup). Ein "ok"/"leer"-
        Ergebnis mit gueltiger Messzeit juenger als 24 h zur selben Suche im selben Bereich wird wiederverwendet.
        Sonst entsteht ein neuer Auftrag."""
        if not _darf(wer, bereich):
            raise PermissionError("keine_berechtigung")
        self.fristen(jetzt)
        q = query.strip()
        if not (3 <= len(q) <= 128) or not q.isprintable():
            # wie SQL 0090: ablehnen OHNE Auftrag (kein Abruf, nichts gespeichert)
            raise ValueError("parameter_ungueltig")
        for a in self.auftraege.values():
            if a.query_norm == norm(q) and a.bereich == bereich and a.status in ("offen", "in_arbeit"):
                return a  # alter Auftrag ist noch nicht im Endzustand -> keine Neuanfrage
        wiederverwendbar = [a for a in self.auftraege.values()
                            if a.query_norm == norm(q) and a.bereich == bereich and a.status in WIEDERVERWENDBAR
                            and a.messzeit is not None and timedelta(0) <= jetzt - a.messzeit < WIEDERVERWENDUNG]
        if wiederverwendbar:
            return max(wiederverwendbar, key=lambda a: a.messzeit)  # juengstes Ergebnis, kein neuer Abruf
        offen = sum(1 for a in self.auftraege.values() if a.angefragt_von == wer.nutzer and a.status == "offen")
        if offen >= MAX_OFFEN_JE_ADMIN:
            raise ValueError("zu_viele_offene")
        return self._neu(wer, q, jetzt, bereich)

    def admin_ansicht(self, auftrag_id: str, wer: Berechtigung, jetzt: datetime) -> dict:
        """Antwort an die Admin-Ansicht: nur ADMIN_FELDER, kein Token, keine internen Objekte."""
        self.fristen(jetzt)
        a = self.auftraege[auftrag_id]  # KeyError, wenn nicht (mehr) vorhanden
        if not _darf(wer, a.bereich):
            raise PermissionError("keine_berechtigung")
        erg = a.ergebnis or {}
        return {
            "id": a.id, "status": a.status, "grund": a.grund,
            "treffer": [dict(t) for t in (erg.get("treffer") or [])],
            "has_more": erg.get("has_more"), "messzeit": a.messzeit, "angefragt_at": a.angefragt_at,
            "bereich": a.bereich, "hinweis": HINWEIS,
        }

    def _neu(self, wer, q, jetzt, bereich):
        a = Auftrag(id=str(uuid.uuid4()), query=q, query_norm=norm(q), angefragt_von=wer.nutzer, bereich=bereich,
                    angefragt_at=jetzt, gueltig_bis=jetzt + GUELTIG)
        self.auftraege[a.id] = a
        return a

    # -- Haupt-PC ------------------------------------------------------------------------------
    def offen(self, jetzt: datetime, limit: int = 3) -> list[Auftrag]:
        """SCOUTDATUM-0552: hoechstens drei Auftraege pro Lauf, auch wenn ein anderes Limit uebergeben wird."""
        self.fristen(jetzt)
        n = max(0, min(int(limit) if type(limit) is int else 3, MAX_JE_LAUF))
        liste = sorted((a for a in self.auftraege.values() if a.status == "offen"), key=lambda a: a.angefragt_at)
        return liste[:n]

    def uebernehmen(self, auftrag_id: str, jetzt: datetime) -> str | None:
        """Atomar: nur offen und gueltig -> in_arbeit mit neuem Token. Sonst None (409)."""
        self.fristen(jetzt)
        a = self.auftraege.get(auftrag_id)
        if a is None or a.status != "offen" or jetzt > a.gueltig_bis:
            return None
        if sum(1 for x in self.auftraege.values() if x.status == "in_arbeit") >= MAX_JE_LAUF:
            return None  # hoechstens drei gleichzeitig in Arbeit
        a.status = "in_arbeit"
        a.uebernahme_token = secrets.token_urlsafe(24)
        a.uebernommen_at = jetzt
        a.verlauf.append(("in_arbeit", jetzt))
        return a.uebernahme_token

    def ergebnis(self, auftrag_id: str, token: str, status: str, jetzt: datetime, *, grund=None, treffer=None,
                 has_more=None, messzeit=None) -> int:
        """200 bei Uebernahme oder identischer Wiederholung, 409 sonst. Nur mit passendem Token DIESES Auftrags.
        Erlaubt: in_arbeit -> Endzustand; einmalig unklar(uebernahme_frist) -> Endzustand."""
        self.fristen(jetzt)
        a = self.auftraege.get(auftrag_id)
        if a is None or status not in MELDBARE or not token or token != a.uebernahme_token:
            return 409
        if grund not in GRUENDE[status]:
            return 409  # DIREKTPRUEFUNG-0545: nur zulaessige Gruende; uebernahme_frist nur vom Server
        liste = _treffer_normalisiert(status, treffer, has_more)
        if liste is None:
            return 409  # UI-0514: nur Agentur-ID und oeffentliche Bezeichnung, sonst nichts
        neu = {"status": status, "grund": grund, "treffer": liste,
               "has_more": has_more if status in ("ok", "leer") else None,
               "messzeit": _gueltige_messzeit(messzeit, a, jetzt)}
        if a.status == "in_arbeit":
            self._abschluss(a, neu, jetzt)
            return 200
        if a.status == "unklar" and a.grund == "uebernahme_frist" and not a.spaet_uebernommen:
            a.spaet_uebernommen = True  # nur einmal
            self._abschluss(a, neu, jetzt)
            return 200
        if a.ergebnis == neu:
            return 200  # idempotente Wiederholung desselben Ergebnisses (Sync-Wiederholung)
        return 409

    # -- Server: Aufbewahrung -----------------------------------------------------------------
    def bereinigen(self, jetzt: datetime) -> int:
        """Loeschung spaetestens 30 Tage nach der Anfrage (ab genau 30 Tagen). Laeuft automatisch in fristen(),
        also bei jeder Operation. Rueckgabe: Anzahl geloescht."""
        alt = [k for k, a in self.auftraege.items() if jetzt - a.angefragt_at >= AUFBEWAHRUNG]
        for k in alt:
            del self.auftraege[k]
        return len(alt)

    def loeschlauf(self, jetzt: datetime) -> int:
        """Zeitgesteuerter Serverlauf (Takt LOESCH_TAKT, im Betrieb z. B. als geplanter Job; hier nur Entwurf).
        Loescht alle Auftraege ab LOESCH_SCHWELLE Alter, also mit Vorlauf vor der 30-Tage-Grenze. Greift ohne jede
        Nutzung. Die Loeschung bei jeder Operation (bereinigen) bleibt zusaetzlich."""
        alt = [k for k, a in self.auftraege.items() if jetzt - a.angefragt_at >= LOESCH_SCHWELLE]
        for k in alt:
            del self.auftraege[k]
        self.letzter_loeschlauf = jetzt
        return len(alt)

    def loeschlauf_ueberfaellig(self, jetzt: datetime) -> bool:
        """Ueberwachung: Liegt der letzte Lauf mehr als zwei Takte zurueck, ist der Vorlauf aufgebraucht ->
        sichtbare Warnung in der Admin-Ansicht bzw. im Health des Servers."""
        if self.letzter_loeschlauf is None:
            return False
        return jetzt - self.letzter_loeschlauf > 2 * LOESCH_TAKT

    # -- Server: Fristen -----------------------------------------------------------------------
    def fristen(self, jetzt: datetime) -> None:
        """Nur der Server stellt Fristablaeufe fest. Nie zurueck auf offen (kein automatischer zweiter Versuch)."""
        self.bereinigen(jetzt)
        for a in self.auftraege.values():
            if a.status == "offen" and jetzt > a.gueltig_bis:
                self._setze(a, "abgelaufen", SERVER_GRUENDE["abgelaufen"])
            elif a.status == "in_arbeit" and jetzt > a.uebernommen_at + UEBERNAHME_FRIST:
                self._setze(a, "unklar", SERVER_GRUENDE["unklar"])

    def _abschluss(self, a: Auftrag, neu: dict, jetzt: datetime) -> None:
        a.status, a.grund = neu["status"], neu["grund"]
        a.ergebnis = neu
        a.messzeit = neu["messzeit"]
        a.eingang_at = jetzt  # Eingang beim Server, getrennt von der Messzeit
        a.verlauf.append((neu["status"], jetzt))

    def _setze(self, a: Auftrag, status: str, grund: str | None) -> None:
        a.status, a.grund = status, grund
        if a.ergebnis is None:
            a.ergebnis = {"status": status, "grund": grund, "treffer": [], "has_more": None, "messzeit": None}
        a.verlauf.append((status, a.angefragt_at))


def _gueltige_messzeit(messzeit, a: Auftrag, jetzt: datetime):
    """Gueltig nur: zeitzonenbehaftete Zeit, nicht vor der Anfrage und nicht nach dem Eingang. Sonst None
    (Ergebnis wird angenommen, ist aber nicht wiederverwendbar)."""
    if not isinstance(messzeit, datetime) or messzeit.tzinfo is None:
        return None
    if messzeit < a.angefragt_at or messzeit > jetzt:
        return None
    return messzeit


def _treffer_normalisiert(status, treffer, has_more):
    """"ok": 1..25 Treffer aus genau agency_id (Ziffern) und name (oeffentliche Bezeichnung, druckbarer Text
    1..256) und has_more (bool). Jeder andere Status: einheitlich leere Liste ([] oder None werden zu []);
    "leer" zusaetzlich mit has_more (bool). Rueckgabe: Liste oder None (unzulaessig)."""
    if status == "ok":
        if type(treffer) is not list or not 1 <= len(treffer) <= MAX_TREFFER or type(has_more) is not bool:
            return None
        ids = [t.get("agency_id") if type(t) is dict else None for t in treffer]
        if len(set(map(str, ids))) != len(ids):
            return None  # 00 Punkt 4: doppelte agency_id ablehnen (409)
        for t in treffer:
            if type(t) is not dict or set(t) != {"agency_id", "name"}:
                return None
            if type(t["agency_id"]) is not str or not re.fullmatch(r"[1-9][0-9]{0,19}", t["agency_id"]):
                return None
            name = t["name"]
            if type(name) is not str or not name.strip() or len(name) > 256 or not name.isprintable():
                return None
        return [dict(t) for t in treffer]
    if treffer not in (None, []):
        return None
    if status == "leer" and type(has_more) is not bool:
        return None
    if status != "leer" and has_more is not None:
        return None
    return []
