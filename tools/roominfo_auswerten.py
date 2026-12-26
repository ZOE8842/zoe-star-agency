"""HOST-1619 Auswertehilfe (Entwurf 02, 25.12.2026): wertet die lokale Felddiagnose roominfo_typen.json aus.

Nur lesen, kein Netz, kein Abruf, schreibt nichts. Die Datei enthaelt nur Feldpfade, Datentypen und Zaehler (nie
Werte); diese Hilfe gibt ebenfalls nur Pfade, Typen und Zaehler aus.

Ergebnis je Markt: welche Host-Kandidatenfelder in JEDER erfassten roomInfo-Nachricht mit genau einem passenden Typ
vorkamen. Erfasst wird je Raum nur die ERSTE roomInfo-Nachricht (zoe_euler); spaetere Nachrichten desselben Raums,
dort fehlende Felder oder Typwechsel sieht diese Auswertung nicht.
WICHTIG: "Feld vorhanden" ist KEIN Beleg, dass der Wert die Host-ID ist. Das klaert erst ein eigener, freigegebener
Abgleich. Bis dahin bleibt jeder Empfaenger "unknown"; diese Hilfe aendert daran nichts und erzeugt keinen host_beleg.

Aufruf: python -I -B roominfo_auswerten.py <pfad zur roominfo_typen.json>
Rueckgabe: 0 = ausgewertet (Ausgabe JSON), 2 = Datei fehlt, unlesbar oder nicht im erwarteten Schema (fail-closed)."""
import json
import sys
from pathlib import Path

MAX_BYTES = 1_000_000
TYPEN = frozenset(("null", "bool", "int", "float", "str", "list", "dict", "anders"))
FORMEN = frozenset(("objekt", "json_text", "objekt_kein_objekt", "json_text_kein_objekt", "zu_gross", "unlesbar",
                    "fehler"))
# Feldnamen, die eine numerische Host-Kennung tragen koennten (letztes Pfadglied, unter owner/anchor/user bzw. direkt)
ID_BLAETTER = frozenset(("id", "id_str", "idStr", "numeric_uid", "numericUid"))
ID_DIREKT = frozenset(("owner_user_id", "ownerUserId"))
SEC_BLAETTER = frozenset(("sec_uid", "secUid"))
PERSONEN = frozenset(("owner", "anchor", "user"))
ID_TYPEN = frozenset(("str", "int"))
HINWEIS = ("Feld vorhanden ist kein Beleg fuer die Host-ID. Empfaenger bleibt unknown, bis ein eigener, freigegebener "
           "Abgleich den Wert bestaetigt (HOST-1619 offen). 'in_jeder_nachricht' meint die erfassten Nachrichten, "
           "je Raum nur die erste roomInfo-Nachricht.")


class Ungueltig(Exception):
    """Datei passt nicht zum Schema; nie teilweise auswerten."""


def _keine_doppelten(paare):
    d = {}
    for k, v in paare:
        if k in d:
            raise Ungueltig("doppelter_schluessel")
        d[k] = v
    return d


def _zahl(x):
    if type(x) is not int or not 0 <= x < 10 ** 9:
        raise Ungueltig("zaehler")
    return x


def art(pfad: str) -> str | None:
    """'host_id', 'host_sec_uid' oder None (kein Kandidat)."""
    teile = pfad.split(".")
    if len(teile) >= 2 and teile[-2] in PERSONEN:
        if teile[-1] in ID_BLAETTER:
            return "host_id"
        if teile[-1] in SEC_BLAETTER:
            return "host_sec_uid"
    if teile[-1] in ID_DIREKT:
        return "host_id"
    return None


def laden(pfad: Path, erlaubte_pfade) -> dict:
    try:
        roh = Path(pfad).read_bytes()
    except FileNotFoundError:
        raise Ungueltig("datei_fehlt") from None
    except OSError:
        raise Ungueltig("unlesbar") from None
    if len(roh) > MAX_BYTES:
        raise Ungueltig("zu_gross")
    try:
        daten = json.loads(roh.decode("ascii"), object_pairs_hook=_keine_doppelten)
    except Ungueltig:
        raise
    except (UnicodeDecodeError, ValueError, RecursionError):
        raise Ungueltig("kein_json") from None
    if not isinstance(daten, dict) or set(daten) != {"v", "maerkte"} or type(daten["v"]) is not int \
            or daten["v"] != 1 \
            or not isinstance(daten["maerkte"], dict) or not set(daten["maerkte"]) <= {"DE", "FR"}:
        raise Ungueltig("schema")
    out = {}
    for markt, mm in daten["maerkte"].items():
        if not isinstance(mm, dict) or set(mm) != {"nachrichten", "formen", "felder"} \
                or not isinstance(mm["formen"], dict) or not isinstance(mm["felder"], dict):
            raise Ungueltig("schema")
        formen = {}
        for k, v in mm["formen"].items():
            if k not in FORMEN:
                raise Ungueltig("form")
            formen[k] = _zahl(v)
        felder = {}
        for k, v in mm["felder"].items():
            p, _, t = k.rpartition("=")
            if p not in erlaubte_pfade or t not in TYPEN:
                raise Ungueltig("feld")
            felder[(p, t)] = _zahl(v)
        n = _zahl(mm["nachrichten"])
        # Codex R1 P2: Felder entstehen nur aus auswertbaren Nachrichten (objekt/json_text), und je Nachricht hat ein
        # Pfad genau einen Typ. Also: Summe je Pfad ueber alle Typen hoechstens die Zahl dieser Nachrichten.
        auswertbar = formen.get("objekt", 0) + formen.get("json_text", 0)
        je_pfad = {}
        for (p, _t), c in felder.items():
            je_pfad[p] = je_pfad.get(p, 0) + c
        if sum(formen.values()) != n or any(c > auswertbar for c in je_pfad.values()):
            raise Ungueltig("zaehler_widerspruch")
        out[markt] = {"nachrichten": n, "formen": formen, "felder": felder}
    return out


def auswerten(maerkte: dict) -> dict:
    ergebnis = {}
    for markt in sorted(maerkte):
        mm = maerkte[markt]
        n = mm["nachrichten"]
        objekte = sum(v for k, v in mm["formen"].items() if k in ("objekt", "json_text"))
        je_pfad = {}
        for (p, t), c in mm["felder"].items():
            je_pfad.setdefault(p, {})[t] = c
        kandidaten = []
        for p in sorted(je_pfad):
            a = art(p)
            if a is None:
                continue
            typen = je_pfad[p]
            stabil = (n > 0 and objekte == n and len(typen) == 1
                      and next(iter(typen)) in ID_TYPEN and next(iter(typen.values())) == n)
            kandidaten.append({"pfad": p, "art": a, "typen": dict(sorted(typen.items())),
                               "in_jeder_nachricht": stabil})
        stabile = [k["pfad"] for k in kandidaten if k["in_jeder_nachricht"]]
        ids = [k for k in kandidaten if k["in_jeder_nachricht"] and k["art"] == "host_id"]
        ergebnis[markt] = {
            "nachrichten": n, "formen": dict(sorted(mm["formen"].items())), "kandidaten": kandidaten,
            "urteil": ("keine_nachricht" if n == 0 else "kandidat_feld" if ids else "kein_kandidat"),
            "stabile_felder": stabile}
    return {"v": 1, "maerkte": ergebnis, "empfaenger": "unknown", "hinweis": HINWEIS}


def erlaubte_pfade_laden():
    """Feste Pfadliste der Felddiagnose aus zoe_euler (gleicher Ordner oder tools/ daneben); ohne sie nie raten."""
    hier = Path(__file__).resolve().parent
    for ordner in (hier, hier / "tools", hier.parent / "tools"):
        if (ordner / "zoe_euler.py").is_file():
            sys.path.insert(0, str(ordner))
            import zoe_euler  # noqa: PLC0415
            return frozenset(zoe_euler.ROOMINFO_PFADE)
    raise Ungueltig("pfadliste_fehlt")


def main(argv=None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    if len(argv) != 1:
        print(json.dumps({"fehler": "aufruf", "hilfe": "roominfo_auswerten.py <pfad>"}))
        return 2
    try:
        aus = auswerten(laden(Path(argv[0]), erlaubte_pfade_laden()))
    except Ungueltig as e:
        print(json.dumps({"fehler": str(e), "empfaenger": "unknown"}))
        return 2
    print(json.dumps(aus, ensure_ascii=True, sort_keys=True, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())
