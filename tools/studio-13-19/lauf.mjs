// Lauf für die Bereiche 13, 15, 17, 18, 19 · Aura (13–19), 20.12.2026
// Aufruf: node tools/studio-13-19/lauf.mjs <flotte.json> <statuslog-ordner> <ausgabe-wurzel>
// Schreibt NUR neue Ergebnisdateien in <ausgabe-wurzel>/<Bereich>/ (nie vorhandene überschreiben).
// Nur lesen an den Quellen. Kein adb, kein Netz.

import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import * as cloe from "./cloe.mjs";
import * as ger from "./geraete.mjs";
import * as fo from "./forschung.mjs";
import * as ls from "./live-studio.mjs";
import * as st from "./studio.mjs";

const [flottePfad, logOrdner, wurzel] = process.argv.slice(2);
if (!flottePfad || !logOrdner || !wurzel) {
  console.error("Aufruf: node lauf.mjs <flotte.json> <statuslog-ordner> <ausgabe-wurzel>");
  process.exit(2);
}
const jetzt = new Date();
const berlin = jetzt.toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short" });

// Nie vorhandene Dateien überschreiben: bei Namensgleichheit abbrechen.
function schreibe(bereich, name, inhalt) {
  const ordner = join(wurzel, bereich);
  mkdirSync(ordner, { recursive: true });
  const ziel = join(ordner, name);
  if (existsSync(ziel)) throw new Error(`Datei existiert schon, nicht überschrieben: ${ziel}`);
  writeFileSync(ziel, inhalt);
  return ziel;
}
const json = (o) => JSON.stringify(o, null, 2) + "\n";

const flotte = ger.ladeFlotte(flottePfad);
const log = ger.ladeStatusLog(logOrdner);
const ergebnis = {};

// 13 Cloe: drei Szenarien (verbunden, verzögert, Ausfall) plus Zen-Modus
const hbs = {
  verbunden: { ts: new Date(jetzt - 10e3).toISOString(), bedienungshilfe: true, zen_mode: 0 },
  verzoegert: { ts: new Date(jetzt - 150e3).toISOString(), bedienungshilfe: true, zen_mode: 0 },
  ausfall: { ts: new Date(jetzt - 900e3).toISOString(), bedienungshilfe: true, zen_mode: 0 },
  nichtStoeren: { ts: new Date(jetzt - 10e3).toISOString(), bedienungshilfe: true, zen_mode: 2 },
};
const cloeOut = Object.fromEntries(Object.entries(hbs).map(([k, hb]) => [k, cloe.iphoneAnsicht(hb, jetzt)]));
ergebnis.cloe = schreibe("13_Cloe", "ERGEBNIS_Cloe_Szenarien.json", json({ hinweis: "Beispiel-Heartbeats, keine echten Geräte", szenarien: cloeOut }));

// 17 Geräte: nur lesend aus flotte.json und Statuslog
const uebers = ger.uebersicht(flotte, log, jetzt);
ergebnis.geraete = schreibe("17_Geraeteflotte", "ERGEBNIS_Geraete_Uebersicht.json", json({ erstellt: berlin, quelleLog: "letzter Statuslauf im Ordner flotte_status", uebersicht: uebers }));

// 18 Forschung: Messreihe = jüngste Logdatei
const dateien = readdirSync(logOrdner).filter((f) => f.endsWith(".jsonl")).sort();
if (!dateien.length) throw new Error("kein Statuslog vorhanden");
const messreihe = dateien.at(-1);
const auswertung = fo.auswerten(fo.ladeZeilen(join(logOrdner, messreihe)));
ergebnis.forschung = schreibe("18_Forschung", "ERGEBNIS_Auswertung_Flottenlauf.json", json({ messreihe, auswertung, testgeraete: fo.testgeraete(flotte) }));

// 19 LIVE Studio: isolierte Vorschau
ergebnis.live = schreibe("19_LIVE_Studio", "VORSCHAU_isoliert.html", ls.baueVorschauHtml(ls.beispielSzenarien(jetzt), jetzt));

// 15 Studio: Testclip mit Ton und definierter Abbruch ohne Ton (Ausgabe in den Fachordner)
const repo = resolve(import.meta.dirname, "..", "..");
const studioDir = join(wurzel, "15_Studio", "testclips");
const mit = st.testExport({ markt: "DE", text: "ZOE Star Agency Test", brandOrdner: join(repo, "public", "brand"), schriftPfad: join(repo, "public", "zoe-ui", "DMSans_700Bold.ttf"), ausgabeOrdner: studioDir });
const ohne = st.testExport({ markt: "FR", text: "ZOE Star France Test", brandOrdner: join(repo, "public", "brand"), schriftPfad: join(repo, "public", "zoe-ui", "DMSans_700Bold.ttf"), ausgabeOrdner: studioDir, ton: false });
ergebnis.studio = schreibe("15_Studio", "ERGEBNIS_Testexport.json", json({ mitTon: mit, ohneTon: ohne }));

console.log(json(ergebnis));
