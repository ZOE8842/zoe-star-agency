// Quelltest vor dem gemeinsamen Bundle-Bau. Nur erfundene Zeitpunkte und Namen.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const root = path.resolve(__dirname, "..");
const { leadView } = require("jiti")(__filename)(path.join(root, "lib/zoe-ui/heute.ts"));
const src = fs.readFileSync(path.join(root, "vendor/zoe-ui/src/ui.js"), "utf8");
const detail = src.slice(src.indexOf("function leadDetail("), src.indexOf("function noticesSheet("));
const full = "2026-12-24T09:00:00Z";
function render(last, complete = full, runKnown = true) {
  const l = leadView({ handle: "beispiel", first_seen_at: last, last_seen_at: last, applied_at: null,
    is_applied: null, has_joined_agency: null, invite_check_status: null }, runKnown ? complete : null);
  const html = vm.runInNewContext(detail + "\nleadDetail(l)", {
    l, leadQ: { data: { fullAt: complete ? Date.parse(complete) : null, runKnown } },
    TT: /^$/, btn: () => "", ic: () => "", bar: () => "", esc: String, berlin: String,
  });
  return html.match(/In Backstage<\/small><strong>([^<]+)<\/strong>/)[1];
}
test("Erst nach dem Komplettlauf gefunden ist kein Nachweis im Komplettlauf", () => {
  const text = render("2026-12-24T10:00:00Z");
  assert.match(text, /nach dem letzten vollständigen Abgleich gesehen/);
  assert.doesNotMatch(text, /ja \(letzter vollständiger Abgleich\)/);
});
test("Kein belegtes letztes Vorkommen gibt kein Ja", () => {
  for (const last of [null, "ungültig"]) assert.match(render(last), /unbekannt/);
});
test("Vorkommen im Komplettlauf und zuvor bleiben unterscheidbar", () => {
  assert.equal(render(full), "ja (letzter vollständiger Abgleich)");
  assert.equal(render("2026-12-24T08:00:00Z"), "nicht mehr in Backstage");
});
test("Ohne lesbaren Komplettlauf bleibt der Status unbekannt", () => {
  assert.match(render(full, null), /unbekannt/);
  assert.match(render(full, full, false), /unbekannt/);
});
