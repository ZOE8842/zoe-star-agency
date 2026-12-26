// Schriften lokal statt next/font/google: kein Build hängt von einem Abruf bei Google ab.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

test("Schriften: next/font/local mit Dateien im Repo, keine Google-Abhängigkeit", () => {
  const src = fs.readFileSync("app/layout.tsx", "utf8");
  assert.doesNotMatch(src, /from "next\/font\/google"/);
  assert.match(src, /import localFont from "next\/font\/local";/);
  for (const f of ["Inter-Variable.woff2", "PlayfairDisplay-Variable.woff2", "PlayfairDisplay-Italic-Variable.woff2"]) {
    assert.ok(src.includes("./fonts/" + f), f);
    const b = fs.readFileSync("app/fonts/" + f);
    assert.equal(b.subarray(0, 4).toString("latin1"), "wOF2", f + " ist woff2");
  }
  for (const l of ["Inter-OFL.txt", "PlayfairDisplay-OFL.txt"]) assert.match(fs.readFileSync("app/fonts/" + l, "utf8"), /SIL OPEN FONT LICENSE/i, l);
});

test("Schriften: gleiche Variablen, Gewichte, Schnitte und display wie vorher", () => {
  const src = fs.readFileSync("app/layout.tsx", "utf8").replace(/\r/g, "");
  assert.match(src, /path: "\.\/fonts\/Inter-Variable\.woff2", weight: "300 700", style: "normal"/);
  assert.match(src, /path: "\.\/fonts\/PlayfairDisplay-Variable\.woff2", weight: "400 900", style: "normal"/);
  assert.match(src, /path: "\.\/fonts\/PlayfairDisplay-Italic-Variable\.woff2", weight: "400 900", style: "italic"/);
  assert.equal((src.match(/variable: "--font-inter",\n  display: "swap"/g) || []).length, 1);
  assert.equal((src.match(/variable: "--font-playfair",\n  display: "swap"/g) || []).length, 1);
  assert.match(src, /className=\{`\$\{inter\.variable\} \$\{playfair\.variable\}`\}/);
});
