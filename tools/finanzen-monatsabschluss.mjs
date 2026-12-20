// ZOE Finanzen 1.7 · Monatsabgleich und Monatsabschluss, Probelauf (Agent 07, 20.12.2026).
//
// NUR LESEN: Backstage-Monatscharts (DE und FR, Drive) und eine Creator-Summe als JSON.
// Standard ist der Probelauf: Ergebnis wird nur ausgegeben, nichts geschrieben.
// Mit --speichern wird der Abschluss NUR lokal in eine Ledger-Datei unter C:\ZOE_RUNTIME geschrieben,
// einmalig je Markt und Monat. Keine Datenbank, keine Nachbuchung, keine Verteilung auf Creator.
//
// Aufruf aus dem Projektstamm:
//   node tools/finanzen-monatsabschluss.mjs --monat 2026-11 --creator C:\ZOE_RUNTIME\finanzen\creator_sum_2026-11.json
//   ... --speichern            (lokaler Abschluss, wiederholbar ohne Doppelung)

import { readFileSync, readdirSync, existsSync, writeFileSync, renameSync, mkdirSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { stripTypeScriptTypes } from "node:module";

const here = dirname(fileURLToPath(import.meta.url)); // Codex P2: auch Pfade mit Leerzeichen
const lib = readFileSync(join(here, "..", "lib", "finanzen", "abschluss.ts"), "utf8");
const A = await import("data:text/javascript;base64," + Buffer.from(stripTypeScriptTypes(lib)).toString("base64"));

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf("--" + name);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : def;
};
const month = opt("monat", null);
if (!month || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
  console.error("--monat JJJJ-MM fehlt oder ist ungültig");
  process.exit(2);
}
const DIRS = {
  DE: opt("de", "G:\\Meine Ablage\\TikTok Agency\\04_Assets\\monthly_chart"),
  FR: opt("fr", "G:\\Meine Ablage\\Agentur France\\04_Assets\\backstage_push\\monthly_chart"),
};
const creatorFile = opt("creator", null);
const ledger = opt("ledger", "C:\\ZOE_RUNTIME\\finanzen\\abschluesse.json");
const save = args.includes("--speichern");
// Codex P2: geschrieben wird nur unter C:\ZOE_RUNTIME\finanzen (lokal), nie auf Drive oder Netzwerk
const LEDGER_ROOT = "c:\\zoe_runtime\\finanzen\\";
if (save && !resolve(ledger).toLowerCase().startsWith(LEDGER_ROOT)) {
  console.error("--ledger muss unter C:\\ZOE_RUNTIME\\finanzen liegen");
  process.exit(2);
}

// Dateien des Monats und der ersten drei Tage danach (dort kommt der endgültige Stand an)
const ym = month.replace("-", "");
const next = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 1)).toISOString().slice(0, 7).replace("-", "");
const wanted = (f) => f.startsWith("chart_" + ym) || ["01", "02", "03"].some((d) => f.startsWith("chart_" + next + d));

const points = [];
const counts = {};
for (const market of ["DE", "FR"]) {
  counts[market] = { files: 0, valid: 0 };
  if (!existsSync(DIRS[market])) continue;
  for (const f of readdirSync(DIRS[market]).filter((f) => f.endsWith(".json") && wanted(f)).sort()) {
    counts[market].files++;
    let doc;
    try {
      doc = JSON.parse(readFileSync(join(DIRS[market], f), "utf8"));
    } catch {
      continue;
    }
    const p = A.parseChart(doc, market);
    if (p && p.month === month) {
      points.push({ ...p, file: f });
      counts[market].valid++;
    }
  }
}

const out = { modus: save ? "lokal speichern" : "Probelauf (nichts geschrieben)", monat: month, quellen: counts };

if (creatorFile) {
  const creators = JSON.parse(readFileSync(creatorFile, "utf8"));
  if (creators.month !== month) {
    console.error("Creator-Summe gehört zu einem anderen Monat");
    process.exit(2);
  }
  out.abgleich = A.reconcile(points, creators);
}

const existing = existsSync(ledger) ? JSON.parse(readFileSync(ledger, "utf8")) : [];
const now = new Date().toISOString();
out.abschluss = ["DE", "FR"].map((m) => {
  const src = points.find((p) => p.market === m && A.isFinal(p))?.file ?? "–";
  return { markt: m, ...A.closeMonth(points, m, month, existing, `${DIRS[m]}\\${src}`, now) };
});

if (save) {
  const add = out.abschluss.filter((r) => r.ok && r.created).map((r) => r.closing);
  if (add.length) {
    mkdirSync(dirname(ledger), { recursive: true });
    const tmp = ledger + ".tmp"; // lokales Laufwerk C:, nicht Drive
    writeFileSync(tmp, JSON.stringify([...existing, ...add], null, 1), "utf8");
    renameSync(tmp, ledger);
  }
  out.gespeichert = add.map((c) => c.key);
}

console.log(JSON.stringify(out, null, 1));
