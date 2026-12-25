// Quelltest vor dem gemeinsamen Bundle-Bau durch 00.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const src = fs.readFileSync(path.resolve(__dirname, "../vendor/zoe-ui/src/ui.js"), "utf8");
const functions = src.slice(src.indexOf("function focusAction("), src.indexOf("function fokus(h)"));
function render(t, market = "DE") {
  const context = { market, chosenMarket: market, fmt: String, esc: s => String(s).replaceAll("<", "&lt;"), t };
  return vm.runInNewContext(functions + "\nfocusItem(t, false)", context);
}
const event = { key: "events", title: "Events", value: null, due: "Start 18:00 · <Test>", action: "/portal/admin/events" };
test("Fokus: Event ohne Gesamtzahl bleibt mit Start sichtbar", () => {
  const html = render(event);
  assert.match(html, /Anzahl unbekannt/);
  assert.match(html, /Start 18:00 · &lt;Test/);
  assert.doesNotMatch(html, /Erinnerung|Frist:|<Test>/);
});
test("Fokus: Eventbeginn ist keine Frist, andere Erinnerungen behalten ihre Frist", () => {
  const html = render({ ...event, value: 3, unit: "Events" });
  assert.match(html, />3<\/b> Events/);
  assert.doesNotMatch(html, /Frist:|Anzahl unbekannt/);
  const other = render({ key: "push-ruecklauf", title: "Rücklauf", value: null, due: "heute" });
  assert.match(other, /Erinnerung/);
  assert.match(other, /Frist: heute/);
});
test("Fokus: nur die Akademie erhält den ausgewählten Markt", () => {
  for (const market of ["DE", "FR"]) {
    const academy = { key: "akademie", title: "Akademie", action: "/portal/admin/akademie" };
    assert.ok(render(academy, market).includes('href="/portal/admin/akademie?markt=' + market + '"'));
    assert.ok(render(event, market).includes('href="/portal/admin/events"'));
    assert.doesNotMatch(render({ ...academy, action: "/portal/admin/akademie?markt=XX" }, market), /href=/);
  }
});

const load = require("jiti")(__filename, { alias: { "@": path.resolve(__dirname, "..") } });
const { focusTasks } = load(path.resolve(__dirname, "../lib/heute/fokus.ts"));
test("Fokus: Sonntagsfrist erscheint nur einmal", () => {
  const tasks = focusTasks({ market: "DE", now: Date.parse("2026-12-27T09:00:00Z") });
  const html = render(tasks.find(t => t.key === "push-ruecklauf"));
  assert.match(html, /Frist: heute 24:00/);
});
test("Fokus: Anreiznamen sind keine Frist", () => {
  const tasks = focusTasks({ market: "FR", now: Date.parse("2026-12-22T09:00:00Z"),
    incentive: [{rest: 2, label: "Team <Test>", unit: "Minuten"}] });
  const html = render(tasks.find(t => t.key === "anreiz"));
  assert.match(html, /Team &lt;Test>/);
  assert.doesNotMatch(html, /Frist:|<Test>/);
});

// Nr. 59: Cookie und Klick im selben Mount, ohne echtes DOM oder Speicherung.
function academyMount(cookie, market = "DE") {
  const init = src.slice(src.indexOf("/* ZOE-Patch P6, S1 */"), src.indexOf("// Only view names"));
  const click = src.slice(src.indexOf("if(a==='market-DE'||a==='market-FR')"), src.indexOf("/* ZOE-1.1 U6 + 1.3:"));
  const context = {
    market, api: {}, opts: { onMarket() { throw Error("gesperrt"); } }, esc: String,
    document: { get cookie() { if (cookie === null) throw Error("gesperrt"); return cookie; } },
    window: {}, autoTake: null, view: "today", go() {},
  };
  return vm.runInNewContext(init + "\n" + functions + "\n(a) => {if (a) (()=>{" + click +
    "})(); return focusAction({action:'/portal/admin/akademie',actionLabel:'Akademie'});}", context);
}
test("Fokus: Anzeigestandard ohne eindeutiges Cookie setzt keinen Akademiemarkt", () => {
  for (const cookie of ["", null, "zoe_admin_region=DEU", "zoe_admin_region=FR; zoe_admin_region=DE",
    "zoe_admin_region=DE; zoe_admin_region=DE", "zoe_admin_region=XX; zoe_admin_region=FR"]) {
    const link = academyMount(cookie);
    assert.ok(link().includes('href="/portal/admin/akademie"'));
    assert.ok(link("market-DE").includes('href="/portal/admin/akademie?markt=DE"'));
    assert.ok(link("market-FR").includes('href="/portal/admin/akademie?markt=FR"'));
  }
});
test("Fokus: eindeutige gespeicherte Wahl und spätere manuelle Wahl", () => {
  for (const m of ["DE", "FR"]) {
    const other = m === "DE" ? "FR" : "DE";
    const link = academyMount("a=1; zoe_admin_region=" + m + "; b=2", other);
    assert.ok(link().includes('href="/portal/admin/akademie?markt=' + m + '"'));
    assert.ok(link("market-" + other).includes('href="/portal/admin/akademie?markt=' + other + '"'));
  }
});
