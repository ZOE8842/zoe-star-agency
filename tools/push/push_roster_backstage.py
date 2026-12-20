r"""
Gruppenstand aus Backstage · Wochenempfänger OHNE Z Fold (Aura, 20.12.2026).

Quelle: Backstage DE "Creator*innen verwalten" (vorhandener Export von creator81_liste.py,
C:/ZOE_RUNTIME/creator81/creator81_<datum>.json) und die stündliche Backstage-Übersicht
(TikTok Agency/04_Assets/overview_snapshots, Feld live_total = Gesamtzahl im Team).
Nesip 19.12.: "wir haben 81 Leute in der Agentur" -> für den Push gilt die Backstage-Teamliste.
Dokumentierte Push-Ausschlüsse (ZOE 01.11., Nesip 19.12.) werden als NICHT berechtigt mitgeschickt.

Nur lesen: Es wird nichts in Backstage geöffnet, kein Fold, kein Versand.
Vollständig nur, wenn die Anzahl der Liste der Teamgesamtzahl aus einer Übersicht entspricht,
die höchstens 24 h neben dem Listenabruf liegt. Alter des Abgleichs = Zeitpunkt des Listenabrufs.

Ausgabe: C:\ZOE_RUNTIME\push\Planung_Snapshot_Backstage.json (Standard-Datenstand von push_roster_sync.py),
nur Zähler auf dem Bildschirm. Enthält Creator-Handles -> nie nach Drive, nie ins Repo (Hinweis 00, 20.12.).
Aufruf: python push_roster_backstage.py
"""
import json, sys
from datetime import datetime, timedelta
from pathlib import Path

HIER = Path(__file__).parent
LISTEN = Path(r"C:\ZOE_RUNTIME\creator81")
UEBERSICHT = Path(r"G:\Meine Ablage\TikTok Agency\04_Assets\overview_snapshots")
VERSAND = Path(r"G:\Meine Ablage\Onboarding Streamer\03_Skripte")
ZIEL = Path(r"C:\ZOE_RUNTIME\push\Planung_Snapshot_Backstage.json")  # lokal am Haupt-PC, nie Drive, nie Repo
QUELLE = "backstage-teamliste"
LABEL = "Gruppenstand aus Backstage"
HANDLE_OK = __import__("re").compile(r"^[a-zA-Z0-9._]{1,24}$")

# gleiche dokumentierte Ausschlüsse wie push_woche_entwurf.py (ohne @)
AUSSCHLUSS = {
    "marijapinjuh": "Entscheidung Nesip 19.12.",
    "unknownuser253881": "ZOE 01.11.: kein Push",
    "unbekanntundalleine": "ZOE 01.11.: kein Push",
    "ba_miranda": "ZOE 01.11.: kein Push",
    "maximalanders777": "ZOE 01.11.: kein Push",
    "padronaoffiziell": "ZOE 01.11.: kein Push",
    "l.123578": "ZOE 01.11.: kein Push",
}


# ohne Benutzername in Backstage, ausdrücklich dokumentiert (Push-Woche v0.3, 19.12.); andere ohne Handle = unklar
AUSSCHLUSS_IDS = {"7364070119821230096": "kein Benutzername in Backstage (dokumentiert 19.12.)"}


def neueste_liste():
    """Neuester Tagesstand, der nicht als unvollständig markiert ist."""
    kandidaten = [f for f in LISTEN.glob("creator81_20*.json") if "unvollstaendig" not in f.name.lower()]
    if not kandidaten:
        sys.exit("Keine Backstage-Teamliste gefunden")
    f = max(kandidaten, key=lambda x: x.stat().st_mtime)
    return f, json.loads(f.read_text(encoding="utf-8")), datetime.fromtimestamp(f.stat().st_mtime).astimezone()


def teamgroesse_nahe(zeit: datetime):
    """Teamgesamtzahl (live_total) aus der Übersicht, die dem Listenabruf am nächsten liegt (max. 24 h)."""
    best = None
    for f in UEBERSICHT.glob("overview_*.json"):
        try:
            d = json.loads(f.read_text(encoding="utf-8"))
            t = datetime.fromisoformat(d["scraped_at"]).astimezone()
            total = d.get("live_total")
        except Exception:
            continue
        if not isinstance(total, int):
            continue
        abstand = abs((t - zeit).total_seconds())
        if best is None or abstand < best[0]:
            best = (abstand, total, t)
    if best is None or best[0] > 24 * 3600:
        return None, None
    return best[1], best[2]


def sprachen():
    """Sprache je @Benutzername aus der Schulungs-Versandliste (nur lesen)."""
    sys.path.insert(0, str(VERSAND))
    try:
        import versand_liste as vl
        return {p["user"].lstrip("@").lower(): p["sprache"] for p in vl.empfaenger() if p["user"] and p["aktiv"]}
    except Exception:
        return {}


def beste_liste():
    """Neueste VOLLSTÄNDIGE Liste (Anzahl = Teamgröße aus naher Übersicht); sonst die neueste (dann unvollständig)."""
    kandidaten = sorted((f for f in LISTEN.glob("creator81_20*.json") if "unvollstaendig" not in f.name.lower()),
                        key=lambda x: x.stat().st_mtime, reverse=True)
    if not kandidaten:
        sys.exit("Keine Backstage-Teamliste gefunden")
    erste = None
    for f in kandidaten:
        liste = json.loads(f.read_text(encoding="utf-8"))
        abruf = datetime.fromtimestamp(f.stat().st_mtime).astimezone()
        total, zeit = teamgroesse_nahe(abruf)
        ids = {str(e.get("creator_id")) for e in liste if str(e.get("creator_id") or "").isdigit()}
        kand = (f, liste, abruf, total, zeit)
        erste = erste or kand
        if total is not None and len(ids) == total:
            if f is not kandidaten[0]:
                print(f"  Hinweis: neuerer Abruf {kandidaten[0].name} unvollständig, verwende {f.name}")
            return kand
    return erste


def main():
    f, liste, abruf, total, uebersicht_zeit = beste_liste()
    spr = sprachen()
    people, ids, ohne_handle, ausgeschlossen, unklar = [], [], 0, 0, 0
    nach_id: dict[str, list[dict]] = {}
    for e in liste:
        cid = str(e.get("creator_id") or "")
        if cid.isdigit():
            nach_id.setdefault(cid, []).append(e)
        else:
            unklar += 1               # Eintrag ohne stabile ID: Abgleich unvollständig
    gesehen = set(nach_id)
    for cid, eintraege in nach_id.items():
        users = {(e.get("user") or "") for e in eintraege}
        user = next(iter(users)) if len(users) == 1 else ""
        if not HANDLE_OK.match(user):
            if cid in AUSSCHLUSS_IDS:
                ohne_handle += 1      # dokumentierter Ausschluss
            else:
                unklar += 1           # Handle fehlt oder widersprüchlich: nicht still ausschließen
            continue
        # Dubletten konservativ: irgendein inaktiver Eintrag oder ein Ausschluss sperrt
        grund = AUSSCHLUSS.get(user.lower())
        aktiv = all(e.get("status") == 1 for e in eintraege)
        if grund or not aktiv:
            ausgeschlossen += 1
        people.append({"market": "DE", "id": cid, "handle": user, "active": aktiv, "blocked": bool(grund),
                       "tier": "Creator", "days": None, "minutes": None, "diamonds": None, "agency": None,
                       "sent": None, "language": spr.get(user.lower(), "DE")})
        ids.append(cid)
    vollstaendig = total is not None and len(gesehen) == total and unklar == 0
    snap = {
        "today": datetime.now().astimezone().date().isoformat(),
        "asOf": f"{LABEL} · Liste {abruf:%d.%m.%Y %H:%M} · Team laut Übersicht {total if total is not None else '–'}",
        "market": "DE", "rosterAt": abruf.isoformat(timespec="seconds"), "rosterSource": QUELLE,
        "groups": [{"market": "DE", "label": LABEL, "current": True, "ids": ids}],
        "people": people, "lessons": [], "plans": {},
        "rosterCheck": {LABEL: {"members": len(gesehen), "inSnapshot": len(ids), "unresolved": unklar,
                                "teamTotal": total, "withoutHandle": ohne_handle,
                                "overviewAt": uebersicht_zeit.isoformat(timespec="seconds") if uebersicht_zeit else None}},
        "rosterComplete": bool(vollstaendig),
    }
    ZIEL.write_text(json.dumps(snap, ensure_ascii=False, indent=1), encoding="utf-8")
    alter = datetime.now().astimezone() - abruf
    print(f"{LABEL}: Liste {f.name} vom {abruf:%d.%m. %H:%M} ({alter.total_seconds() / 3600:.0f} h alt) · "
          f"{len(gesehen)} Creator, Team laut Übersicht {total} ({uebersicht_zeit:%d.%m. %H:%M})" if total else
          f"{LABEL}: Liste {f.name} · {len(gesehen)} Creator · keine Übersicht innerhalb 24 h")
    print(f"  im Datenstand {len(ids)}, davon nicht berechtigt {ausgeschlossen}, ohne Handle {ohne_handle} · "
          f"vollständig {'ja' if vollstaendig else 'nein'} · {'zu alt für das Speichern (über 48 h)' if alter > timedelta(hours=48) else 'frisch genug'}")
    print(f"  geschrieben: {ZIEL.name}")


if __name__ == "__main__":
    main()
