// Baut public/zoe-ui/scout-1.1.js aus vendor/scout-1.1/src (ZOE Scout 1.1, Uebergabe 19.12.2026).
// Aufruf aus dem Projektstamm: node vendor/scout-1.1/build.cjs
//
// Gleiche Verkettung wie build.cjs im Originalpaket. Das Original-dist/scout-1.1.js
// wurde vor dem Einbau aus den Originalquellen nachgebaut (SHA-256 identisch:
// BBEF92069D7BBF5677271FDA1DF38E3F4A91F9950068EECB18CE76E1221D3178).
// src/ui.js enthaelt lokale Patches S1-S4 und S6, alle markiert mit "ZOE-Patch"
// (Liste oben in src/ui.js). icons.js und ui.css sind unveraendert.
// Keine Pakete noetig, kein Netz. Das alte Bundle public/zoe-ui/zoe.js (UI 1.0) bleibt.

const fs = require("node:fs");
const path = require("node:path");

const dir = path.join(__dirname, "src");
// Integration 1.4: Zeilenenden vereinheitlichen, damit das Bundle auf Windows (CRLF-Checkout)
// und Vercel/Linux bytegleich entsteht
const read = (f) => fs.readFileSync(path.join(dir, f), "utf8").replace(/\r\n/g, "\n");
const out = path.join(__dirname, "..", "..", "public", "zoe-ui", "scout-1.1.js");

// ZOE 1.1: Marke/Modus und Design teilt sich Scout mit vendor/zoe-ui
// (brand.js, design-1.1.css, theme.css), gleiche Reihenfolge wie dort.
const shared = (f) => fs.readFileSync(path.join(__dirname, "..", "zoe-ui", "src", f), "utf8").replace(/\r\n/g, "\n");
const css = read("ui.css") + "\n" + shared("design-1.1.css") + "\n" + shared("theme.css");
fs.writeFileSync(
  out,
  '(()=>{\n"use strict";\n' + read("icons.js") + shared("brand.js") + shared("live-links.js") + "const styles=" + JSON.stringify(css) + ";\n" + read("ui.js") + "\n})();\n",
);
console.log("geschrieben:", path.relative(process.cwd(), out));
