// Bereich 18 · Forschung · Aura (13–19), 20.12.2026
// Reproduzierbare Auswertung einer vorhandenen Messreihe: Flotten-Statuslauf
// (flotte_status/<datum>.jsonl). Nur lesen, keine neuen externen Aktivitäten.
// Gleiche Eingabe = gleiche Ausgabe: Prüfsumme der Quelle steht im Ergebnis,
// Sortierung ist fest, es gibt keine Zufalls- oder Zeitwerte im Ergebnis.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

export function ladeZeilen(pfad) {
  const roh = readFileSync(pfad);
  const sha256 = createHash("sha256").update(roh).digest("hex");
  const zeilen = [];
  let kaputt = 0;
  for (const z of roh.toString("utf8").split(/\r?\n/)) {
    if (!z.trim()) continue;
    try { zeilen.push(JSON.parse(z)); } catch { kaputt++; }
  }
  return { zeilen, sha256, kaputt };
}

const mittel = (a) => (a.length ? Math.round((a.reduce((s, x) => s + x, 0) / a.length) * 10) / 10 : null);

// Messreihe auswerten. Fragestellung: Wie viele Geräte waren erreichbar, wie war Akku/Temperatur,
// welche Warnungen traten auf.
export function auswerten({ zeilen, sha256, kaputt }) {
  const gueltig = zeilen.filter((z) => z && z.name && z.ts);
  const zeiten = gueltig.map((z) => z.ts).sort();
  const je = new Map();
  for (const z of gueltig) {
    const e = je.get(z.name) ?? { messungen: 0, offline: 0, unbekannt: 0, akku: [], temp: [], warnungen: new Set() };
    // Ohne Verbindungsangabe zählt die Zeile weder als erreichbar noch als offline
    if (typeof z.verbindung !== "string" || !z.verbindung) e.unbekannt++;
    else {
      e.messungen++;
      if (z.verbindung === "offline") e.offline++;
    }
    if (typeof z.akku === "number") e.akku.push(z.akku);
    if (typeof z.temp === "number") e.temp.push(z.temp);
    for (const w of z.warnung ?? []) e.warnungen.add(String(w));
    je.set(z.name, e);
  }
  const geraete = [...je.entries()]
    .sort((a, b) => a[0].localeCompare(b[0], "de"))
    .map(([name, e]) => ({
      name,
      messungen: e.messungen,
      ohneVerbindungsangabe: e.unbekannt,
      erreichbarProzent: e.messungen ? Math.round(((e.messungen - e.offline) / e.messungen) * 100) : null,
      akkuMittel: mittel(e.akku),
      tempMittel: mittel(e.temp),
      warnungen: [...e.warnungen].sort(),
    }));
  const online = geraete.filter((g) => g.erreichbarProzent > 0).length;
  const unklar = geraete.filter((g) => g.erreichbarProzent === null).length;
  return {
    quelle: { sha256, zeilen: zeilen.length, kaputteZeilen: kaputt, von: zeiten[0] ?? null, bis: zeiten.at(-1) ?? null },
    fragestellung: "Wie erreichbar war die Handy-Flotte beim Statuslauf, mit Akku und Temperatur?",
    geraete,
    summe: { geraeteGemessen: geraete.length, geraeteMitVerbindung: online, geraeteOffline: geraete.length - online - unklar, geraeteUnklar: unklar },
    // Wer nur eine Messreihe hat, darf daraus keine Aussage ueber Trend oder Stabilitaet ableiten
    aussage: { zulaessig: false, grund: "Nur eine Messreihe (ein Lauf). Keine Aussage über Trend, Stabilität oder Ursachen ableiten." },
    grenzen: [
      "Eine einzelne Messreihe (ein Lauf), keine Zeitreihe: keine Aussage über Stabilität über Tage.",
      "Das Log enthält keine Speicherwerte.",
    ],
  };
}

// Freie Geräte als mögliche Testgeräte kennzeichnen. Eingabe: Ausgabe von geraete.ladeFlotte().
// Kandidat = nicht in Betrieb, nicht gesperrt, nicht als "weg" vermerkt.
// Eine Kennzeichnung ist keine Freigabe: jeder Test braucht Nesips Wort.
export function testgeraete(flotte) {
  return flotte
    .filter((g) => g.gruppe === "ausser-dienst")
    .map((g) => {
      const weg = /^weg\b/i.test(g.hinweis.trim());
      return {
        name: g.name,
        modell: g.modell,
        kandidat: !weg,
        grund: weg ? "als weg vermerkt" : "nicht in der Flotte, nicht gesperrt",
        freigabe: weg ? "nicht möglich" : "fehlt (nur mit Nesips Wort, Zustand vorher lesend prüfen)",
        hinweis: g.hinweis,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "de"));
}
