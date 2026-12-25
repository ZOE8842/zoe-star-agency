// Klassisches Heute mit getrennten DE/FR-Schulungsständen und isolierten Lesern.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const ts = require("typescript");
const root = path.resolve(__dirname, "..");
const load = require("jiti")(__filename, { alias: { "@": root } });
const fileName = path.join(root, "lib/heute/load-aufgaben.ts");
const { outputText } = ts.transpileModule(fs.readFileSync(fileName, "utf8"), {
  fileName, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const now = new Date("2026-12-25T10:00:00Z");
async function cardsFor(market, fail = false) {
  let pushes = 0;
  const previews = [];
  const modules = {
    "./aufgaben": load(path.join(root, "lib/heute/aufgaben.ts")),
    "@/lib/push/time": load(path.join(root, "lib/push/time.ts")),
    "@/lib/push/dates": load(path.join(root, "lib/push/dates.ts")),
    "@/lib/push/admin": { loadWeekOverview: async () => {
      pushes++;
      if (fail) throw Error("synthetic");
      return { state: "vollstaendig", statuses: { demo: "offen" } };
    } },
    "@/lib/akademie/snapshot": { loadAkademie: async () => ({
      kind: "ok", meta: { stale: false, rosterAt: null, unresolved: 5, unresolvedByMarket: { DE: 2, FR: 3 } },
    }) },
    "@/lib/planung/akademie": { academyPreview: (_, m) => {
      previews.push(m);
      return { ok: true, batches: [], held: 0 };
    } },
    "@/lib/akademie/fold": { buildFoldOrder: (_, __, m) => ({ jobs: Array(m === "DE" ? 4 : 7), held: 0 }) },
    "@/lib/live/data": { loadLiveData: async () => ({ connected: false }) },
  };
  const mod = {};
  new Function("exports", "require", outputText)(mod, k => modules[k] ?? {});
  const sb = { from() { return this; }, select() { return this; }, eq() { return this; },
    gte() { return this; }, order() { return this; }, limit: () => ({ data: [], error: null }) };
  const cards = await mod.loadAufgaben(sb, market, now);
  return { pushes, previews, cards };
}
test("FR lädt keine DE-Push-Runde und bietet dafür keine Aktion an", async () => {
  const { pushes, cards } = await cardsFor("FR");
  assert.equal(pushes, 0);
  assert.deepEqual(cards.map(c => c.key), ["schulung", "supporter", "event"]);
});
for (const market of ["DE", "FR"]) test("Heute zählt nur Schulungen und Rückstellungen aus " + market, async () => {
  const { previews, cards } = await cardsFor(market);
  assert.deepEqual(previews, [market]);
  const training = cards.find(c => c.key === "schulung");
  assert.equal(training.href, "/portal/admin/akademie?markt=" + market);
  assert.equal(training.value, market === "DE" ? 4 : 7);
  assert.match(training.detail, market === "DE" ? /2 zurückgestellt/ : /3 zurückgestellt/);
});
test("DE unterscheidet verfügbare Push-Zahl und ungeklärten Abruf", async () => {
  const ok = await cardsFor("DE");
  assert.equal(ok.pushes, 1);
  assert.equal(ok.cards[0].value, 1);
  const failed = await cardsFor("DE", true);
  assert.equal(failed.cards[0].value, null);
  assert.doesNotMatch(failed.cards[0].why, /keine Push-Runde/);
  assert.equal(failed.cards[1].value, 4);
});
