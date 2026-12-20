// Baut public/zoe-plan/zoe-plan.js aus vendor/zoe-planung-1.0/src (ZOE Planung 1.0, Übergabe 19.12.2026).
// Aufruf aus dem Projektstamm: node vendor/zoe-planung-1.0/build.cjs
//
// Gleiche Verkettung wie build.cjs im Originalpaket (ZOE-Planung-1.0.zip,
// SHA-256 0aebaaf3cc69eea508a9659632cfb375efc42b2ceae5488c9b9ca9170e163982).
// Das Original-zoe-plan.js wurde vor dem Einbau aus den Originalquellen nachgebaut
// (SHA-256 identisch: b1e6b51e22b9efcf61f71cba79d9541019d55f94f15c64121aef666e268479c8).
// Lokale Änderungen sind mit "ZOE-Patch" markiert:
//   P1 logic.js  Yang-Zeilen im echten Format handle+TT.MM.JJJJ+HH:MM (Yang-DM 12.10.2026)
//   P2 view.js   FR-Schalter nur mit data.allowFR === true (Nesip 19.12.: FR keine Pushes)
//   P3 view.js   Abfrage einzeln mit Texten aus data.texts; Gruppenhinweis nur als Option, standardmäßig aus
//   P4 view.js   Logo der App (data.logo) statt Demo-Wortmarke
//   P5/P6        Speichern-Hinweis (data.savedText) und Fußzeile (data.note)
// icons.js und ui.css sind unverändert. Kein demo.js, keine HTML-Demo, keine Beispieldaten.

const fs = require("node:fs");
const path = require("node:path");

const dir = path.join(__dirname, "src");
// Integration 1.4: Zeilenenden vereinheitlichen (Windows-Checkout mit CRLF), wie vendor/zoe-ui/build.cjs
const read = (f) => fs.readFileSync(path.join(dir, f), "utf8").replace(/\r\n/g, "\n");
const out = path.join(__dirname, "..", "..", "public", "zoe-plan", "zoe-plan.js");

fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(
  out,
  "(()=>{\n" + read("icons.js") + "\n" + read("logic.js") + "\nconst css=" + JSON.stringify(read("ui.css")) + ";\n" + read("view.js") + "\n})();",
);
console.log("geschrieben:", path.relative(process.cwd(), out));
