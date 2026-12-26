// Komplettcheck 97 (Rio): S6 aria-current, S7 Berliner Zeit mit Datum, S3 eindeutige Begriffe.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ui = fs.readFileSync("vendor/zoe-ui/src/ui.js", "utf8");

test("S6: aktiver Menüpunkt trägt aria-current (Seitenleiste und untere Leiste, Mehr = true)", () => {
  assert.match(ui, /root\.querySelectorAll\('aside \.navitem, nav button'\)\.forEach\(b=>\{if\(b\.classList&&b\.classList\.contains\('on'\)\)b\.setAttribute\('aria-current',b\.dataset&&b\.dataset\.a==='more'\?'true':'page'\)/);
  // die Zuweisung steht direkt nach dem Aufbau der unteren Leiste, läuft also bei jedem Neuaufbau
  const nav = ui.indexOf(" $('nav').innerHTML=[['today'");
  const cur = ui.indexOf("aria-current", nav);
  assert.ok(nav > 0 && cur > nav && cur - nav < 900);
});
