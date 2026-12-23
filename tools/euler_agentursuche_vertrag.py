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
"""
from __future__ import annotations

import secrets
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timedelta

GUELTIG = timedelta(minutes=15)
UEBERNAHME_FRIST = timedelta(minutes=3)
MAX_OFFEN_JE_ADMIN = 5

ENDZUSTAENDE = frozenset({"ok", "leer", "abgelehnt", "limitiert", "unklar", "gesperrt", "fehler", "ungueltig",
                          "abgelaufen"})
MELDBARE = ENDZUSTAENDE - {"abgelaufen"}  # was der Haupt-PC melden darf


def norm(query: str) -> str:
    return query.strip().lower()


@dataclass
class Auftrag:
    id: str
    query: str
    query_norm: str
    angefragt_von: str
    angefragt_at: datetime
    gueltig_bis: datetime
    status: str = "offen"
    grund: str | None = None
    uebernahme_token: str | None = None
    uebernommen_at: datetime | None = None
    ergebnis: dict | None = None
    spaet_uebernommen: bool = False  # einmaliger Uebergang unklar(uebernahme_frist) -> Endzustand verbraucht
    verlauf: list = field(default_factory=list)


class Warteschlange:
    def __init__(self):
        self.auftraege: dict[str, Auftrag] = {}

    # -- Admin ---------------------------------------------------------------------------------
    def anfragen(self, admin: str, query: str, jetzt: datetime) -> Auftrag:
        """Neuer Admin-Klick. Laeuft zur selben Suche noch ein Auftrag (offen/in_arbeit), wird DIESER zurueck-
        gegeben (Dedup, kein zweiter Auftrag). Sonst entsteht ein neuer Auftrag mit neuer id."""
        q = query.strip()
        if not (3 <= len(q) <= 128) or not q.isprintable():
            a = self._neu(admin, q, jetzt)
            self._setze(a, "ungueltig", "parameter_ungueltig")
            return a
        for a in self.auftraege.values():
            if a.query_norm == norm(q) and a.status in ("offen", "in_arbeit"):
                return a  # alter Auftrag ist noch nicht im Endzustand -> keine Neuanfrage
        offen = sum(1 for a in self.auftraege.values() if a.angefragt_von == admin and a.status == "offen")
        if offen >= MAX_OFFEN_JE_ADMIN:
            raise ValueError("zu_viele_offene")
        return self._neu(admin, q, jetzt)

    def _neu(self, admin, q, jetzt):
        a = Auftrag(id=str(uuid.uuid4()), query=q, query_norm=norm(q), angefragt_von=admin, angefragt_at=jetzt,
                    gueltig_bis=jetzt + GUELTIG)
        self.auftraege[a.id] = a
        return a

    # -- Haupt-PC ------------------------------------------------------------------------------
    def offen(self, jetzt: datetime, limit: int = 3) -> list[Auftrag]:
        self.fristen(jetzt)
        liste = sorted((a for a in self.auftraege.values() if a.status == "offen"), key=lambda a: a.angefragt_at)
        return liste[:limit]

    def uebernehmen(self, auftrag_id: str, jetzt: datetime) -> str | None:
        """Atomar: nur offen und gueltig -> in_arbeit mit neuem Token. Sonst None (409)."""
        self.fristen(jetzt)
        a = self.auftraege.get(auftrag_id)
        if a is None or a.status != "offen" or jetzt > a.gueltig_bis:
            return None
        a.status = "in_arbeit"
        a.uebernahme_token = secrets.token_urlsafe(24)
        a.uebernommen_at = jetzt
        a.verlauf.append(("in_arbeit", jetzt))
        return a.uebernahme_token

    def ergebnis(self, auftrag_id: str, token: str, status: str, jetzt: datetime, *, grund=None, treffer=None,
                 has_more=None) -> int:
        """200 bei Uebernahme oder identischer Wiederholung, 409 sonst. Nur mit passendem Token DIESES Auftrags.
        Erlaubt: in_arbeit -> Endzustand; einmalig unklar(uebernahme_frist) -> Endzustand."""
        self.fristen(jetzt)
        a = self.auftraege.get(auftrag_id)
        if a is None or status not in MELDBARE or not token or token != a.uebernahme_token:
            return 409
        neu = {"status": status, "grund": grund, "treffer": treffer, "has_more": has_more}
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

    # -- Server: Fristen -----------------------------------------------------------------------
    def fristen(self, jetzt: datetime) -> None:
        """Nie zurueck auf offen (kein automatischer zweiter Versuch)."""
        for a in self.auftraege.values():
            if a.status == "offen" and jetzt > a.gueltig_bis:
                self._setze(a, "abgelaufen", None)
            elif a.status == "in_arbeit" and jetzt > a.uebernommen_at + UEBERNAHME_FRIST:
                self._setze(a, "unklar", "uebernahme_frist")

    def _abschluss(self, a: Auftrag, neu: dict, jetzt: datetime) -> None:
        a.status, a.grund = neu["status"], neu["grund"]
        a.ergebnis = neu
        a.verlauf.append((neu["status"], jetzt))

    def _setze(self, a: Auftrag, status: str, grund: str | None) -> None:
        a.status, a.grund = status, grund
        a.verlauf.append((status, a.angefragt_at))
