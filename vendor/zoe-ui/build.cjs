// Baut public/zoe-ui/zoe.js aus vendor/zoe-ui/src (ZOE-UI 1.0, Designuebergabe 19.12.2026).
// Aufruf aus dem Projektstamm: node vendor/zoe-ui/build.cjs
//
// Gleiche Verkettung wie build.cjs im Originalpaket. Das Original-dist/zoe.js
// wurde vor dem Einbau aus den Originalquellen nachgebaut (SHA-256 identisch:
// 774444679C27131A14E741467757F869B11A06451164ADD79F506B60CC3F6BFC).
// Die Quellen hier enthalten lokale Patches, alle markiert mit "ZOE-Patch"
// (Liste oben in src/ui.js und am Ende von src/ui.css). icons.js ist unveraendert.
// Keine Pakete noetig, kein Netz.

const fs = require("node:fs");
const path = require("node:path");

const dir = path.join(__dirname, "src");
// Integration 1.4: Zeilenenden vereinheitlichen, damit das Bundle auf Windows (CRLF-Checkout)
// und Vercel/Linux bytegleich entsteht
const read = (f) => fs.readFileSync(path.join(dir, f), "utf8").replace(/\r\n/g, "\n");
const out = path.join(__dirname, "..", "..", "public", "zoe-ui", "zoe.js");

// ZOE 1.1: brand.js (Marke/Modus, aus brand.mjs) vor ui.js; CSS-Reihenfolge
// ui.css -> design-1.1.css -> theme.css (theme.css laut Uebergabe nach dem bisherigen CSS).
// Die drei neuen Dateien teilt sich scout-1.1 (vendor/scout-1.1/build.cjs).
// ZOE 1.4: dashboard-1.4.css (Kacheln, Kennzeichnung Ist/Prognose, Bonusarten) vor theme.css.
// Integration 1.4: supporter.css direkt nach ui.css, damit 1.1-Design und theme.css die Farben setzen.
const css = read("ui.css") + "\n" + read("supporter.css") + "\n" + read("design-1.1.css") + "\n" + read("dashboard-1.4.css") + "\n" + read("creator-detail.css") + "\n" + read("meine-creator.css") + "\n" + read("theme.css") + "\n" + read("inbox.css");
fs.writeFileSync(
  out,
  // Supporter 1.4: supporter.js nach ui.js (gleicher Gueltigkeitsbereich)
  // ZOE 1.7: live-links.js vor ui.js; Meine Creator 1.4: meine-creator.js nach supporter.js
  '(()=>{\n"use strict";\n' + read("icons.js") + read("brand.js") + read("live-links.js") + "const styles=" + JSON.stringify(css) + ";\n" + read("inbox-core.js") + "\n" + read("inbox.js") + "\n" + read("creator-detail.js") + "\n" + read("ui.js") + "\n" + read("supporter.js") + "\n" + read("meine-creator.js") + "\n})();\n",
);
console.log("geschrieben:", path.relative(process.cwd(), out));
