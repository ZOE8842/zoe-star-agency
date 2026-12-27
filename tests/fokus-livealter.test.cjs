// Quelltest vor dem gemeinsamen Bundle-Bau. Nur erfundene Aufgaben.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const src = fs.readFileSync(path.resolve(__dirname, "../vendor/zoe-ui/src/ui.js"), "utf8");
const focus = src.slice(src.indexOf("function focusAction("), src.indexOf("function backstage("));
function dashboard(keys) {
  const h = { focus: keys.map(key => ({ key, title: key, value: 3, unit: "Beispiel", due: "heute" })) };
  const ctx = vm.createContext({ h, result: { feedOK: true }, stale: false, bgFailed: false,
    moreOpen: false, fmt: String, esc: String, isDone: () => false });
  vm.runInContext(focus, ctx);
  return changes => { Object.assign(ctx, changes); return ctx.fokus(h); };
}
for (const state of [{ stale: true }, { bgFailed: true }, { result: { feedOK: false } }]) {
  test("Fokus: alte LIVE-Aufgaben entfernen und nach Erholung wieder anzeigen " + JSON.stringify(state), () => {
    const render = dashboard(["supporter", "scouting", "akademie"]);
    assert.match(render(), /data-k="supporter"/);
    const old = render(state);
    assert.doesNotMatch(old, /data-k="(?:supporter|scouting)"|Weitere \(/);
    assert.match(old, /data-k="akademie"/);
    assert.match(old, /LIVE-Stand unklar/);
    const fresh = render({ stale: false, bgFailed: false, result: { feedOK: true } });
    assert.match(fresh, /data-k="scouting"/);
    assert.match(fresh, /Weitere \(2\)/);
    assert.doesNotMatch(fresh, /LIVE-Stand unklar/);
  });
}
test("Fokus: kein falscher Leerstand beim Ausblenden der letzten LIVE-Aufgabe", () => {
  const old = dashboard(["supporter"])({ stale: true });
  assert.match(old, /LIVE-Stand unklar/);
  assert.doesNotMatch(old, /nichts fällig|fokus-done/);
});
test("Fokus: bestätigter Leerstand bleibt erhalten", () => {
  assert.match(dashboard([])(), /Heute ist nichts fällig/);
});

test("Fokus: bei fehlendem Feed ist auch eine vom Server leere Liste unbestätigt", () => {
  for (const flags of [{stale:true},{bgFailed:true},{result:{feedOK:false}},{result:{feedOK:true,sourceOK:false}}]) {
    const render=dashboard([]);
    const html=render(flags);
    assert.doesNotMatch(html,/nichts fällig/);
    assert.match(html,/LIVE-Stand unklar/);
    assert.match(render({stale:false,bgFailed:false,result:{feedOK:true}}),/Heute ist nichts fällig/);
    assert.match(dashboard(["akademie"])(flags),/data-k="akademie"/);
  }
});
