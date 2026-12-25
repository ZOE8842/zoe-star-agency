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
// Nur für künstliche Fehlerantworten nach dem Abruf. In 0001 ist start_at NOT NULL.
function syntheticResponse(data, error = null) {
  const query = {
    from() { return this; }, select() { return this; }, eq() { return this; },
    gte() { return this; }, order() { return this; }, limit() { return { data, error }; },
  };
  return mod.eventCard(query, now);
}
function eventQuery(rows) {
  const steps = [];
  let matches = [...rows];
  const query = {
    from(table) { steps.push(table); return this; },
    select(fields) { steps.push(fields.replaceAll(" ", "")); return this; },
    eq(field, value) {
      steps.push([field, value]);
      matches = matches.filter(r => r[field] === value);
      return this;
    },
    gte(field, value) {
      steps.push([field, value]);
      matches = matches.filter(r => Date.parse(r[field]) >= Date.parse(value));
      return this;
    },
    order(field, { ascending }) {
      steps.push([field, ascending]);
      matches.sort((a, b) => (Date.parse(a[field]) - Date.parse(b[field])) * (ascending ? 1 : -1));
      return this;
    },
    limit(n) {
      steps.push(n);
      return { data: matches.slice(0, n).map(({ title, start_at }) => ({ title, start_at })), error: null };
    },
  };
  return { query, steps };
}
test("Heute: nächstes offenes Event ab jetzt, Berliner Startzeit und keine erfundene Frist", async () => {
  const rows = [
    { title: "Später", status: "open", start_at: "2026-12-29T11:00:00Z" },
    { title: "Vorbei", status: "open", start_at: "2026-12-25T09:59:59Z" },
    { title: "Entwurf", status: "draft", start_at: "2026-12-25T13:00:00Z" },
    { title: "Winterabend", status: "open", start_at: "2026-12-28T17:00:00Z" },
  ];
  const { query, steps } = eventQuery(rows);
  const event = await mod.eventCard(query, now);
  assert.deepEqual(steps, ["events", "title,start_at", ["status","open"], ["start_at",now.toISOString()], ["start_at",true], 1]);
  assert.match(event.detail, /Winterabend.*18:00/);
  assert.match(event.detail, /Berliner Zeit/);
  assert.match(event.title, /alle Märkte/i);
  assert.doesNotMatch(event.title, /Frist/i);
  assert.equal(event.href, "/portal/admin/events");
  const exact = eventQuery([...rows, { title: "Jetzt", status: "open", start_at: now.toISOString() }]);
  assert.match((await mod.eventCard(exact.query, now)).detail, /Jetzt/);
});
test("Heute: keine Daten sind kein erfolgreich gelesener Leerstand", async () => {
  const empty = await mod.eventCard(eventQuery([]).query, now);
  const missing = await syntheticResponse(null);
  const failed = await syntheticResponse(null, { code: "TEST" });
  for (const card of [empty, missing, failed]) assert.match(card.title, /alle Märkte/i);
  assert.notEqual(missing.detail, empty.detail);
  assert.equal(missing.detail, failed.detail);
});
test("Heute: rein defensive Behandlung einer schemaverletzenden Antwort nach dem Filter", async () => {
  for (const start_at of ["ungueltig", null, undefined]) {
    const invalid = await syntheticResponse([{ title: "Winterabend", start_at }]);
    assert.match(invalid.detail, /Winterabend/);
    assert.match(invalid.detail, /Startzeit|Beginn/i);
    assert.notEqual(invalid.detail, tasks.eventTask(null, true).detail);
  }
});
