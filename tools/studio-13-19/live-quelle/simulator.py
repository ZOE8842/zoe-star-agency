"""Simulator: erzeugt Test-Events ohne echtes LIVE (Testmodus).

zufall(): endlose Zufalls-Events. szenario(name): feste Abläufe für Tests und Vorführung.
Cloud-Kategorie / ENV / Logs: keine eigenen (Hilfsmodul von server.py).
"""
import asyncio
import random

from ereignis import mache_event

# Name im Datenstrom, Münzen pro Stück, Gewicht für die Zufallsauswahl
GESCHENKE = [
    ("Rose", 1, 50), ("TikTok", 1, 30), ("Heart Me", 1, 10), ("Perfume", 20, 6), ("Doughnut", 30, 4),
    ("Hand Heart", 100, 4), ("Mishka Bear", 100, 4), ("Confetti", 100, 2), ("Hearts", 199, 3),
    ("Rose Bear", 214, 2), ("Swan", 699, 2), ("Fireworks", 1088, 1), ("Whale diving", 2150, 0.6),
    ("Ellie the Elephant", 5000, 0.4), ("Star Hunting", 12000, 0.15),
]
KOMMENTARE = ["Wie schön!", "Glückwunsch!", "!kleid", "!anzug", "Ich will auch tanzen",
              "Hallo zusammen", "Die Braut ist so hübsch", "Musik lauter!"]
VORNAMEN = ["Lena", "Mia", "Can", "Elif", "Tom", "Sara", "Ali", "Nina",
            "Jonas", "Aylin", "Ben", "Lea", "Deniz", "Emma", "Luca", "Zoe"]
# Je Show einmal: klein (Herzen, Torte), mittel (Schwiegermutter, Entführung, Brunnen), groß (Kutsche, Feuerwerk)
SZENARIO_GESCHENKE = [("Rose Bear", 214), ("Swan", 699), ("Fireworks", 1088), ("Car Drifting", 3000),
                      ("Whale diving", 2150), ("Ellie the Elephant", 5000), ("Star Hunting", 12000)]
# IDs der Rollen-Geschenke (wie im echten Datenstrom). 5924 heißt auch „Hand Heart“, ist aber ein anderes Geschenk.
ID_HERZ_IN_HAENDEN, ID_BRUDERHERZ, ID_ANDERES_HAND_HEART = 5660, 5582, 5924


def _nutzer(n: int):
    return f"sim{n}", f"{VORNAMEN[n % len(VORNAMEN)]}{n}"


def zufalls_event(rng: random.Random, anzahl_nutzer: int = 300) -> dict:
    uid, name = _nutzer(rng.randrange(anzahl_nutzer))
    typ = rng.choices(["follow", "like", "geschenk", "kommentar", "beitritt", "teilen"], weights=[15, 40, 25, 10, 10, 3])[0]
    if typ == "teilen":
        return mache_event("teilen", uid, name)
    if typ == "beitritt":
        return mache_event("beitritt", uid, name, schenker_level=rng.choice([0, 3, 8, 15, 22, 35, 41, 48]))
    if typ == "like":
        return mache_event("like", uid, name, like_anzahl=rng.choice([15, 30, 60, 100]))
    if typ == "geschenk":
        g, m, _ = rng.choices(GESCHENKE, weights=[x[2] for x in GESCHENKE])[0]
        anzahl = rng.choice([1, 1, 1, 5, 10]) if m == 1 else 1
        return mache_event("geschenk", uid, name, geschenk=g, muenzen_einzeln=m, anzahl=anzahl)
    if typ == "kommentar":
        return mache_event("kommentar", uid, name, text=rng.choice(KOMMENTARE))
    return mache_event("follow", uid, name)


async def zufall(tempo: float = 3.0, seed=None):
    rng = random.Random(seed)
    while True:
        yield zufalls_event(rng)
        await asyncio.sleep(1 / tempo)


def szenario(name: str) -> list:
    """'brautpaar': 40 Gäste + Brautpaar. 'alles': dazu jede Aktion einmal + Finale. 'finale': Brautpaar + Finale."""
    # Eigene Kopie (Aura 13–19): "vorfuehrung" entfernt, braucht spiel/einstellungen.json aus dem Hochzeits-LIVE-Paket
    if name not in ("brautpaar", "alles", "finale"):
        raise ValueError(f"unbekanntes Szenario: {name}")
    ev = [mache_event("follow", f"s{i}", f"{VORNAMEN[i % 16]}{i}") for i in range(40)]
    ev.append(mache_event("geschenk", "s3", "Elif3", geschenk="Hand Heart", geschenk_id=ID_ANDERES_HAND_HEART, muenzen_einzeln=100))
    ev.append(mache_event("geschenk", "s1", "Mia1", geschenk="Hand Heart", geschenk_id=ID_HERZ_IN_HAENDEN, muenzen_einzeln=100))
    ev.append(mache_event("geschenk", "s2", "Can2", geschenk="Mishka Bear", geschenk_id=ID_BRUDERHERZ, muenzen_einzeln=100))
    ev.append(mache_event("kommentar", "s5", "Sara5", text="Glückwunsch ihr zwei!"))
    ev.append(mache_event("like", "s50", "Elif50", like_anzahl=300))
    ev.append(mache_event("geschenk", "s51", "Tom51", geschenk="Rose", muenzen_einzeln=1, anzahl=10))
    ev.append(mache_event("beitritt", "s52", "Prinzessin52", schenker_level=40))
    if name == "alles":
        for i, (g, m) in enumerate(SZENARIO_GESCHENKE):
            uid, nick = _nutzer(60 + i)
            ev.append(mache_event("geschenk", uid, nick, geschenk=g, muenzen_einzeln=m))
    if name in ("alles", "finale"):
        ev.append(mache_event("geschenk", "s99", "Zoe99", geschenk="TikTok Universe", muenzen_einzeln=34999))
    return ev
