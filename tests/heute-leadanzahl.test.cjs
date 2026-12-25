const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const root = path.resolve(__dirname, "..");
const fileName = path.join(root, "lib/zoe-ui/heute-load.ts");
const { outputText } = ts.transpileModule(fs.readFileSync(fileName, "utf8") + "\nexport {loadLeadSummary};", {
  fileName, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const mod = {};
new Function("exports", "require", outputText)(mod, k =>
  k === "@/lib/live/data" ? { isMissingRelation: e => e?.code === "42P01" } : {});
const stamp = "2026-12-25T09:00:00Z";
async function summary(count, { error = null, rejectRun = false } = {}) {
  const calls = [];
  const result = await mod.loadLeadSummary({ from(table) {
    return {
      select(fields, opts) { calls.push([table, fields, opts]); return this; },
      eq(field, market) {
        calls.push([field, market]);
        if (table === "backstage_leads") return Promise.resolve({ count, error });
        return { async maybeSingle() {
          if (rejectRun) throw Error("synthetic run failure");
          return { data: { full_at: stamp }, error: null };
        } };
      },
    };
  } }, "FR");
  assert.deepEqual(calls, [
    ["backstage_leads", "handle", { count: "exact", head: true }], ["market", "FR"],
    ["backstage_lead_runs", "full_at", undefined], ["market", "FR"],
  ]);
  return result;
}
test("Heute: unbekannte Lead-Anzahl liefert keinen Leerstand", async () => {
  for (const n of [null, undefined, -1, 0.5, NaN]) {
    const result = await summary(n);
    assert.equal(result.state, "failed");
    assert.equal(result.total, null);
    assert.match(result.reason, /unbekannt/);
    assert.equal(result.fullAt, Date.parse(stamp));
  }
});
test("Heute: ausstehender Laufstand entwertet keinen gültigen Lead-Zähler", async () => {
  for (const n of [0, 9]) {
    const result = await summary(n, { rejectRun: true });
    assert.equal(result.total, n);
    assert.equal(result.state, n === 0 ? "none" : "ok");
    assert.equal(result.fullAt, null);
  }
});
test("Heute: echte Null und fehlende Lead-Tabelle bleiben unterscheidbar", async () => {
  assert.equal((await summary(0)).state, "none");
  assert.equal((await summary(null, { error: { code: "42P01" } })).state, "not_connected");
});
