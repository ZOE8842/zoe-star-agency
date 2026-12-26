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

test("S7: Uhrzeiten in Berliner Zeit, ab Tageswechsel mit Datum, unabhängig von der Gerätezeit", () => {
  const i = ui.indexOf(" const berlinTag=");
  const j = ui.indexOf("\n", ui.indexOf(" const hhmm=", i));
  const code = ui.slice(i, j).replace(/\r/g, "");
  assert.match(code, /timeZone:'Europe\/Berlin'/);
  // Ausführen mit fester "jetzt"-Zeit: 26.12.2026 07:30 UTC = 08:30 Berlin
  const NOW = Date.parse("2026-12-26T07:30:00Z");
  const RealDate = Date;
  class FakeDate extends RealDate { constructor(...a) { super(...(a.length ? a : [NOW])); } static now() { return NOW; } }
  const hhmm = new Function("Date", code + "\nreturn hhmm;")(FakeDate);
  assert.equal(hhmm(Date.parse("2026-12-26T06:10:00Z")), "07:10", "heute: nur Uhrzeit, Berliner Zeit");
  assert.equal(hhmm(Date.parse("2026-12-25T21:12:00Z")), "25.12. 22:12", "gestern: mit Datum");
  assert.equal(hhmm(Date.parse("2026-12-25T23:30:00Z")), "00:30", "nach Mitternacht Berlin: heute");
  assert.equal(hhmm(NaN), "–");
  // Sommerzeit und Jahreswechsel (mit eigener "jetzt"-Zeit)
  const mit = now => { class D extends RealDate { constructor(...a) { super(...(a.length ? a : [now])); } static now() { return now; } } return new Function("Date", code + "\nreturn hhmm;")(D); };
  const sommer = mit(Date.parse("2027-07-01T10:00:00Z"));
  assert.equal(sommer(Date.parse("2027-07-01T06:15:00Z")), "08:15", "MESZ +2");
  assert.equal(sommer(Date.parse("2027-06-30T22:30:00Z")), "00:30", "nach Mitternacht MESZ: heute");
  const neujahr = mit(Date.parse("2027-01-01T08:00:00Z"));
  assert.equal(neujahr(Date.parse("2026-12-31T22:00:00Z")), "31.12. 23:00", "Vorjahr: mit Datum");
  assert.match(ui, /const bhm=t=>Number\.isFinite\(t\)\?hhmm\(t\):'–';/);
});

test("S3: \"Gespeichert\" steht nicht mehr für vier Dinge", () => {
  const sup = fs.readFileSync("vendor/zoe-ui/src/supporter.js", "utf8");
  for (const [src, s] of [[sup, ">Meine Supporter-Liste öffnen</a>"], [sup, "Frühere Treffer (24 Std.)"], [sup, "Erfasst in den letzten 6 Std."],
    [ui, "'Erfasste LIVEs'"], [ui, "<strong>Meine Supporter-Liste</strong>"]]) assert.ok(src.includes(s), s);
  assert.doesNotMatch(sup + ui, /Gespeicherte Supporter|Gespeicherte Treffer|Gespeichert in den letzten|Gespeicherte LIVEs|gespeicherte Liste/);
});

test("Codex out67: Messzeit in Meine Creator (standText) mit Datum ab Tageswechsel, Berliner Zeit", () => {
  const mc = fs.readFileSync("vendor/zoe-ui/src/meine-creator.js", "utf8").replace(/\r/g, "");
  const i = mc.indexOf("function berlinHm(t)"); const j = mc.indexOf("\n", i);
  const NOW = Date.parse("2026-12-26T07:30:00Z");
  const RealDate = Date;
  class D extends RealDate { constructor(...a) { super(...(a.length ? a : [NOW])); } static now() { return NOW; } }
  const berlinHm = new Function("Date", mc.slice(i, j) + "\nreturn berlinHm;")(D);
  assert.equal(berlinHm(Date.parse("2026-12-26T06:10:00Z")), "07:10");
  assert.equal(berlinHm(Date.parse("2026-12-25T21:12:00Z")), "25.12. 22:12");
  assert.match(mc, /const hm=Number\.isFinite\(s\.at\)\?berlinHm\(s\.at\):'unbekannt';/);
});
