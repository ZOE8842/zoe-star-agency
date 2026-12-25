// Isolierter Lesepfad der Eventkarte, ohne Sitzung oder Netzwerk.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const ts = require("typescript");
const root = path.resolve(__dirname, "..");
const load = require("jiti")(__filename, { alias: { "@": root } });
const tasks = load(path.join(root, "lib/heute/aufgaben.ts"));
const fileName = path.join(root, "lib/heute/load-aufgaben.ts");
const { outputText } = ts.transpileModule(fs.readFileSync(fileName, "utf8") + "\nexport {eventCard};", {
  fileName, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const mod = {};
new Function("exports", "require", outputText)(mod, k => k === "./aufgaben" ? tasks : {});
const now = new Date("2026-12-25T10:00:00Z");
function card(data, error = null) {
  const query = {
    from() { return this; }, select() { return this; }, eq() { return this; },
    gte() { return this; }, order() { return this; }, limit() { return { data, error }; },
  };
  return mod.eventCard(query, now);
}
test("Heute: Eventbeginn in Berliner Zeit bleibt vom Anmeldeschluss getrennt", async () => {
  const event = await card([{ title: "Winterabend", start_at: "2026-12-28T17:00:00Z" }]);
  assert.match(event.detail, /Winterabend.*18:00/);
  assert.doesNotMatch(event.title, /Frist/i);
  assert.equal(event.href, "/portal/admin/events");
});
test("Heute: keine Daten sind kein erfolgreich gelesener Leerstand", async () => {
  const empty = await card([]);
  const missing = await card(null);
  const failed = await card(null, { code: "TEST" });
  assert.notEqual(missing.detail, empty.detail);
  assert.equal(missing.detail, failed.detail);
});
test("Heute: vorhandene Events bleiben bei unlesbarer Startzeit erkennbar", async () => {
  for (const start_at of ["ungueltig", null, undefined]) {
    const invalid = await card([{ title: "Winterabend", start_at }]);
    assert.match(invalid.detail, /Winterabend/);
    assert.match(invalid.detail, /Startzeit|Beginn/i);
    assert.notEqual(invalid.detail, (await card([])).detail);
  }
});
