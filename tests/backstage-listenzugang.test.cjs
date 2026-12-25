// Das Dashboard lädt Zusatzdaten und Lead-Liste aus getrennten Quellen.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const src = fs.readFileSync(path.resolve(__dirname, "../vendor/zoe-ui/src/ui.js"), "utf8");
const line = key => src.split("\n").find(x => x.trimStart().startsWith("const " + key + "="));
const code = [line("line"), line("xstate"), src.slice(src.indexOf("function backstage("), src.indexOf("function scoutShort(")), "backstage(h)"].join("\n");
function render(extras, leads, connected = true) {
  return vm.runInNewContext(code, {
    h: { extras, leads }, api: connected ? { leads() { throw Error("Keine Abfrage beim Rendern"); } } : {},
    market: "FR", bhm: String, esc: x => String(x).replaceAll("<", "&lt;"), fmt: String,
    btn: (a, html) => '<button data-a="' + a + '">' + html + '</button>', ic: () => "",
  });
}
for (const state of ["failed", "none", "not_connected"]) test("Lead-Liste trotz separatem Backstage-Status " + state, () => {
  const html = render({state, reason: "Extras <fehlen>"}, {state: "ok", total: 51});
  assert.match(html, /data-a="leads"/);
  assert.match(html, /Lead-Liste/);
  assert.match(html, /51/);
  assert.match(html, /Extras &lt;fehlen>/);
  assert.doesNotMatch(html, /<fehlen>|data-a="notices"|data-a="abnormal"/);
});
test("Eine fehlende Gesamtzahl wird nicht zur Null, echte Null bleibt sichtbar", () => {
  const err = { state: "failed" };
  const failed = render(err, { state: "failed", total: null, reason: "Anzahl <unbekannt>" });
  assert.match(failed, /Anzahl &lt;unbekannt>/);
  assert.doesNotMatch(failed, />0|<unbekannt>|null/);
  assert.match(render(err, {state: "none", total: 0}), />0 Leads/);
});
test("Ohne angebundene Liste keine wirkungslose Schaltfläche", () => {
  assert.doesNotMatch(render({state: "failed"}, {state: "ok", total: 5}, false), /data-a="leads"/);
});
test("Mit Zusatzdaten bleibt genau ein Zugang mit eigener Prüfzahl", () => {
  const html = render({ state: "ok", data: { applicants: [], review: 2, at: 1 } }, { state: "ok", total: 51 });
  assert.equal(html.match(/data-a="leads"/g).length, 1);
  assert.match(html, /u7-count">2/);
  assert.match(html, /Lead-Liste 51/);
});
