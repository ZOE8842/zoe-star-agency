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
const read = (f) => fs.readFileSync(path.join(dir, f), "utf8");
const out = path.join(__dirname, "..", "..", "public", "zoe-ui", "zoe.js");

fs.writeFileSync(
  out,
  // Supporter 1.4: supporter.css an die Styles, supporter.js nach ui.js (gleicher Gueltigkeitsbereich)
  '(()=>{\n"use strict";\n' + read("icons.js") + "const styles=" + JSON.stringify(read("ui.css") + read("supporter.css")) + ";\n" + read("ui.js") + "\n" + read("supporter.js") + "\n})();\n",
);
console.log("geschrieben:", path.relative(process.cwd(), out));
