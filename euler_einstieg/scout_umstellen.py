"""Erzeugt eine neue Scout-Datei fuer 00. Kein In-place-Schreiben und kein Dienststart.

python -I -B scout_umstellen.py <aktuelle scout_fetch.py> <neue Kopie>
Einbau: euler_feed.py (02, mit on_rooms) neben die neue scout_fetch.py legen.
Nur der bisherige Scout-Task ruft sie auf. Keine zweite Feed-Aufgabe einrichten.
"""
import argparse
from hashlib import sha256
from pathlib import Path

BASE = "1bf5afed764e15b0e82db8248e53b2f8972a713ecb3a1f0107f424b06ab075d2"

ABRUF = '''
    # Der Euler-Feed schreibt die Tagesdateien. Dieselbe Antwort liefert die Kandidaten.
    import euler_feed as feed
    import tempfile
    from datetime import timezone
    key = os.environ.get(feed.SCHLUESSEL_ENV)
    if not key:
        raise SystemExit(2)
    schritt("Euler-Feed DE und FR")
    all_rooms = []
    def kandidaten(market, raeume):
        jetzt = datetime.now(timezone.utc)
        for raum in raeume:
            zeile = feed.zeile(raum, market, jetzt)
            if not zeile or zeile.get("host_widerspruch"):
                continue
            try:
                meta = extract_room(raum)
                meta["room_id"] = zeile["room_id"]
                meta["username"] = zeile["username"]
                meta["sec_uid"] = zeile["sec_uid"]
                if not all(isinstance(meta[k], str) for k in ("nickname", "bio", "stream_beschreibung")):
                    continue
            except (TypeError, ValueError, AttributeError, OverflowError):
                continue
            all_rooms.append(meta)

    def lesen(ziel):
        return feed.lauf(ziel, key, maerkte=("DE", "FR"),
                         stichproben=min(max(1, args.calls), feed.STICHPROBEN), on_rooms=kandidaten)
    if args.dry_run:
        with tempfile.TemporaryDirectory() as tmp:
            code = lesen(Path(tmp))
    else:
        code = lesen(FEED_LIVE_DIR)
    if code != 0:
        raise SystemExit(code)
    if not args.dry_run:
        alte_tage_bereinigen()

'''


def umstellen(raw: bytes) -> str:
    if sha256(raw).hexdigest() != BASE:
        raise ValueError("Scout-Basis geaendert. Abgleich vor dem Einbau erforderlich.")
    s = raw.decode("utf-8-sig").replace("\r\n", "\n")

    def ersetze(von, bis, text):
        nonlocal s
        start = s.index(von)
        s = s[:start] + text + s[s.index(bis, start):]

    ersetze(s[:40], "from __future__ import annotations",
            '"""Euler LIVE DE/FR. Feed-Mitschrift und Backstage-Kandidaten in einem Lauf."""\n')
    ersetze("FEED_URL = ", "SKIP_TITLE_KEYWORDS =", "")
    ersetze("def build_url(", "def extract_room(", "")
    ersetze("def feed_live_mitschreiben(", "    # Alte Tagesdateien", "def alte_tage_bereinigen():\n")
    # Gleiche 14 Tage fuer neue FR-Mitschriften. Alte und gemischte FR-Dateien
    # anderer Schreiber bleiben unangetastet.
    ersetze('            if not re.fullmatch(r"feed_live_seen_', "            except ValueError:", r'''            treffer = re.fullmatch(r"feed_live_seen_(fr_)?([0-9]{4}-[0-9]{2}-[0-9]{2})\.jsonl", p.name)
            if not treffer or p.is_symlink() or not p.is_file():
                continue
            try:
                tag = datetime.strptime(treffer[2], "%Y-%m-%d").date()
                if treffer[1] and tag.toordinal() < grenze:
                    with p.open(encoding="utf-8") as datei:
                        if not all(isinstance(z, dict) and z.get("source") == "euler" and z.get("market") == "FR"
                                   for z in (json.loads(line) for line in datei)):
                            continue
''')
    ersetze('    print(f"[1/3]', "    # Cross-Run-Dedup", ABRUF)
    ersetze("    # 2. Inbox + Done", "    return known", '''    # Drive enthaelt zehntausende kleine Dateien. Nur lokale Batch-Lesezugriffe
    # ueberlappen. Kein weiterer Feed-Abruf und keine zweite Scout-Instanz.
    from concurrent.futures import ThreadPoolExecutor
    from itertools import islice
    def batch_namen(batch):
        namen = set()
        try:
            entries = json.loads(batch.read_text(encoding="utf-8"))
            if isinstance(entries, list):
                for e in entries:
                    if not isinstance(e, dict):
                        continue
                    u = str(e.get("username", "")).strip().lstrip("@").lower()
                    if u:
                        namen.add(u)
        except Exception:  # Einzelne defekte Batches wie bisher isolieren.
            pass
        return namen

    with ThreadPoolExecutor(max_workers=6) as pool:
        for d in (INBOX, DONE):
            if not d.exists():
                continue
            dateien = iter(d.glob("batch-*.json"))
            while block := list(islice(dateien, 256)):
                for namen in pool.map(batch_namen, block):
                    known.update(namen)
''')
    ersetze("    for outer in all_rooms:", '        u = meta["username"]', "    for meta in all_rooms:\n")
    ersetze('        r["_source"] = ', "    # 23.12.2026: atomar", '''        r["_source"] = f"Euler LIVE {now.strftime('%Y-%m-%d %H:%M')}"\n''')
    ersetze('        print("\\n--dry-run Top 10:', "    now = datetime.now()", "        return\n\n")
    s = s.replace("import urllib.parse\n", "").replace("import urllib.request\n", "")
    compile(s, "scout_fetch.py", "exec")
    return s


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("basis", type=Path)
    cli.add_argument("ziel", type=Path)
    args = cli.parse_args()
    result = umstellen(args.basis.read_bytes())
    with args.ziel.open("x", encoding="utf-8", newline="") as out:
        out.write(result)
