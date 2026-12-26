// Schriften lokal statt next/font/google: kein Build hängt von einem Abruf bei Google ab.
// Codex out71: volle Originaldateien (keine Teilmenge), OFL öffentlich + Impressum, nur Inter vorgeladen, alte Ausweichmaße.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

const DATEIEN = ["InterVariable.woff2", "PlayfairDisplayVariable.woff2", "PlayfairDisplayItalicVariable.woff2"];

test("Schriften: next/font/local mit Dateien im Repo, keine Google-Abhängigkeit", () => {
  const src = fs.readFileSync("app/layout.tsx", "utf8");
  assert.doesNotMatch(src, /from "next\/font\/google"/);
  assert.match(src, /import localFont from "next\/font\/local";/);
  for (const f of DATEIEN) {
    assert.ok(src.includes("./fonts/" + f), f);
    const b = fs.readFileSync("app/fonts/" + f);
    assert.equal(b.subarray(0, 4).toString("latin1"), "wOF2", f + " ist woff2");
  }
  // alte, zugeschnittene Dateien sind weg
  for (const alt of ["Inter-Variable.woff2", "PlayfairDisplay-Variable.woff2", "PlayfairDisplay-Italic-Variable.woff2"]) {
    assert.ok(!fs.existsSync("app/fonts/" + alt), alt + " entfernt");
  }
});

test("Codex out71 HOCH: volle Originalschriften – unverpackte Größe wie das Original (woff2-Kopf), keine Teilmenge", () => {
  // woff2-Kopf: numTables (uint16 @12), totalSfntSize (uint32 @16) = Größe der unverpackten Originaldatei
  const erwartet = { "InterVariable.woff2": 876576, "PlayfairDisplayVariable.woff2": 300724, "PlayfairDisplayItalicVariable.woff2": 278688 };
  for (const [f, sfnt] of Object.entries(erwartet)) {
    const b = fs.readFileSync("app/fonts/" + f);
    // Prüfsummen-/DSIG-Anpassung schreibt woff2 selbst vor; die Größe bleibt in der Nähe des Originals, nie Teilmenge
    assert.ok(b.readUInt32BE(16) >= sfnt * 0.97, f + ": unverpackt " + b.readUInt32BE(16) + " B, Original " + sfnt + " B");
  }
});

test("Schriften: gleiche Variablen, Gewichte, Schnitte und display wie vorher", () => {
  const src = fs.readFileSync("app/layout.tsx", "utf8").replace(/\r/g, "");
  assert.match(src, /path: "\.\/fonts\/InterVariable\.woff2", weight: "300 700", style: "normal"/);
  assert.match(src, /path: "\.\/fonts\/PlayfairDisplayVariable\.woff2", weight: "400 900", style: "normal"/);
  assert.match(src, /path: "\.\/fonts\/PlayfairDisplayItalicVariable\.woff2", weight: "400 900", style: "italic"/);
  assert.equal((src.match(/variable: "--font-inter",\n  display: "swap"/g) || []).length, 1);
  assert.equal((src.match(/variable: "--font-playfair",\n  display: "swap"/g) || []).length, 1);
  assert.match(src, /className=\{`\$\{inter\.variable\} \$\{playfair\.variable\}`\}/);
});

test("Codex out71 MITTEL: nur Inter vorgeladen, Playfair preload: false", () => {
  const src = fs.readFileSync("app/layout.tsx", "utf8").replace(/\r/g, "");
  const inter = src.slice(src.indexOf("const inter = localFont("), src.indexOf("const playfair = localFont("));
  const playfair = src.slice(src.indexOf("const playfair = localFont("), src.indexOf("export const metadata"));
  assert.doesNotMatch(inter, /preload: false/);
  assert.match(playfair, /preload: false,/);
});

test("Codex out71 MITTEL: OFL-Texte öffentlich unter /fonts und im Impressum verlinkt", () => {
  for (const l of ["Inter-OFL.txt", "PlayfairDisplay-OFL.txt"]) {
    assert.match(fs.readFileSync("public/fonts/" + l, "utf8"), /SIL OPEN FONT LICENSE/i, l);
    assert.match(fs.readFileSync("app/fonts/" + l, "utf8"), /SIL OPEN FONT LICENSE/i, l);
  }
  const imp = fs.readFileSync("app/legal/impressum/page.tsx", "utf8");
  assert.match(imp, /href="\/fonts\/Inter-OFL\.txt"/);
  assert.match(imp, /href="\/fonts\/PlayfairDisplay-OFL\.txt"/);
});

test("Codex out71 NIEDRIG: Ausweichschriften mit den alten Maßen, optische Größe fest", () => {
  const src = fs.readFileSync("app/layout.tsx", "utf8");
  assert.match(src, /fallback: \["Inter Fallback"\],\n?\s*adjustFontFallback: false/);
  assert.match(src, /fallback: \["Playfair Display Fallback"\],\n?\s*adjustFontFallback: false/);
  const css = fs.readFileSync("styles/globals.css", "utf8");
  assert.match(css, /font-family: "Inter Fallback"; src: local\("Arial"\); ascent-override: 90\.44%; descent-override: 22\.52%; line-gap-override: 0%; size-adjust: 107\.12%;/);
  assert.match(css, /font-family: "Playfair Display Fallback"; src: local\("Times New Roman"\); ascent-override: 97\.25%; descent-override: 22\.56%; line-gap-override: 0%; size-adjust: 111\.26%;/);
  assert.match(css, /^\*, ::before, ::after \{ font-optical-sizing: none; \}/m);
});
