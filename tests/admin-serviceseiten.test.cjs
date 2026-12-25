const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const ts = require("typescript");
const root = path.join(__dirname, "../app/portal/admin/services");
const { renderToStaticMarkup } = require("react-dom/server");
const react = require("react");
function component(file, deps) {
  const fileName = path.join(root, file);
  const { outputText } = ts.transpileModule(require("node:fs").readFileSync(fileName, "utf8"), {
    fileName, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const modules = {
    "react/jsx-runtime": require("react/jsx-runtime"),
    "next/link": { __esModule: true, default: ({ prefetch, ...props }) => react.createElement("a", props) },
    ...deps,
  };
  const out = {};
  new Function("exports", "require", outputText)(out, k => { assert.ok(k in modules, k); return modules[k]; });
  return out;
}
const service = component("ServicePage.tsx");
async function render(area, status, params, fault) {
  const calls = [];
  const db = require("@supabase/supabase-js").createClient("https://local.invalid", "fixture", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: async (url, init) => {
      const u = new URL(url), q = u.searchParams;
      const table = u.pathname.split("/").pop();
      calls.push({ q, table, method: init.method });
      if (table === "profiles") return Response.json(fault === "label" ? [] : [{ id: "p", display_name: "Test" }]);
      const n = Number(q.get("offset"));
      if (fault === "gone") return Response.json({ code: "PGRST103" }, { status: 416 });
      if (fault === "load") return Response.json({ message: "private" }, { status: 403 });
      const limit = Number(q.get("limit"));
      const total = fault === "empty" ? 0 : 212;
      const rows = Array.from({ length: Math.min(total - n, limit) }, (_, i) => ({
        id: "x" + (n + i), status, profile_id: "p", created_at: "2026-01-01", requested_slots: [],
      }));
      if (fault === "short") rows.pop();
      return new Response(init.method === "HEAD" ? null : JSON.stringify(rows), { headers: { "Content-Range": "*/" + total } });
    } },
  });
  const table = ({ rows }) => rows.map(r => r.id + " ").join("");
  const page = component(area + "/page.tsx", {
    "@/lib/supabase/auth-helpers": { requireAdmin: async () => ({ supabase: db, profile: { id: "me" } }) },
    "@/components/PortalNav": { PortalNav: () => null },
    "./AdminRow": { AdminControls: ({ row }) => row.id },
    "@/lib/a11y/entry-label": { entryRef: (n, u) => n || u || "" },
    "./AdminTable": { AdminPhoneTable: table, AdminPushTable: table, AdminAbsenceTable: table },
    "../ServicePage": service,
  });
  const html = renderToStaticMarkup(await page.default({ searchParams: Promise.resolve(params) }));
  return { html, calls };
}
for (const [area, status] of [["tiktok-push", "submitted"], ["phone-requests", "planned"], ["live-absences", "seen"],
  ["big-match", "in_review"], ["content-helper", "in_review"]]) {
  test(area + " erreicht offene Einträge nach 200 und behält Filter", async () => {
    const { html, calls } = await render(area, status, { seite: "5", filter: "offen" });
    assert.match(html, /x211/);
    assert.match(html, /Seite 5 von 5/);
    assert.match(html, /seite=4&amp;filter=offen/);
    const q = calls[0].q;
    assert.ok(q.get("status").includes(status));
    assert.match(q.get("order"), /created_at.desc,id.desc$/);
    assert.equal(q.get("offset"), "200");
    assert.equal(calls.find(c => c.table === "profiles").q.get("id"), "in.(p)");
  });
}
test("Gesamtzahl der offenen Anfragen unabhängig von der Seite", async () => {
  const { html, calls } = await render("phone-requests", "open", { seite: ["2","3"] });
  assert.equal(calls.find(c => c.method === "HEAD").q.get("status"), "in.(open,planned)");
  assert.match(html, /Offen 212/);
  assert.match(html, /Seite 1 von 5/);
  assert.match(html, /seite=2/);
});
test("Keine leere oder bearbeitbare Liste bei Teilfehlern", async () => {
  for (const fault of ["load","label","short"]) {
    const { html } = await render("phone-requests", "open", {}, fault);
    assert.match(html, /nicht vollständig/);
    assert.doesNotMatch(html, /Keine Termin|private|x12 /);
  }
  assert.match((await render("phone-requests", "open", { seite: "9" }, "gone")).html, /Zur ersten Seite/);
  assert.match((await render("phone-requests", "open", {}, "empty")).html, /Keine Termin/);
});
