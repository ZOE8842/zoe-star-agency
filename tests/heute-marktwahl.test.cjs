// Nur die serverseitige Marktentscheidung, ohne Datenbank, Sitzung oder Netzwerk.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const fileName = "app/portal/admin/heute/page.tsx";
const { outputText } = ts.transpileModule(fs.readFileSync(fileName, "utf8"), {
  fileName, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
});
async function page(region, values, allowed = true) {
  const calls = [];
  const modules = {
    "react/jsx-runtime": require("react/jsx-runtime"),
    "next/headers": { cookies: async () => ({
      get: () => values.length ? { value: values[0] } : undefined,
      getAll: () => values.map(value => ({ name: "zoe_admin_region", value })),
    }) },
    "@/lib/supabase/auth-helpers": { requireAdmin: async () => ({ supabase: {} }) },
    "@/lib/backstage/overview-parse": { METRIC_KEYS: [] },
    "./RegionMemory": { RegionMemory: "aside" },
    "./HeuteView": { REGIONS: ["DE", "FR"], HeuteView: "div" },
    "./OffeneAufgaben": { OffeneAufgaben: "section" },
    "@/lib/live/access-once": { hasLiveAccess: async () => allowed },
    "@/lib/heute/load-aufgaben": { loadAufgaben: async (_, market) => { calls.push(market); return []; } },
  };
  const mod = {};
  new Function("exports","require","process",outputText)(mod, k => modules[k] ?? {}, { env: {} });
  const result = await mod.default({ searchParams: Promise.resolve({ region }) });
  return { calls, result };
}
test("Heute: keine DE-Aufgaben und kein automatisches Merken bei fehlender oder mehrdeutiger Wahl", async () => {
  for (const [region, cookies] of [[undefined, []], [undefined, ["XX"]], [undefined, ["DE","FR"]], ["XX", ["DE"]], [["FR","DE"], ["DE"]]]) {
    const { calls, result } = await page(region, cookies);
    assert.deepEqual(calls, []);
    const html = require("react-dom/server").renderToStaticMarkup(result);
    assert.match(html, /Markt wählen/);
    assert.match(html, /region=DE/);
    assert.match(html, /region=FR/);
    assert.doesNotMatch(html, /<aside|admin\/planung/);
  }
});
test("Heute: gültige Wahl, gültiger Cookie und bestehende Zugriffskontrolle", async () => {
  assert.deepEqual((await page("fr", ["DE"])).calls, ["FR"]);
  assert.deepEqual((await page("DE", [])).calls, ["DE"]);
  assert.deepEqual((await page(undefined, ["FR"])).calls, ["FR"]);
  assert.deepEqual((await page("DE", [], false)).calls, []);
});
