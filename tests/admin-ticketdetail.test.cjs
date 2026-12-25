const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const id = "aaaaaaaa-bbbb-4444-8888-cccccccccccc";
const row = { id, subject: "<Test>", body: "Zeile 1\n<script>Probe</script>", status: "open",
  category: "tech", created_at: "2026-01-01T10:00:00Z" };

function fixture(mode, list = false) {
  const fileName = "app/portal/admin/tickets/" + (list ? "" : "[id]/") + "page.tsx";
  const js = ts.transpileModule(fs.readFileSync(fileName, "utf8"), {fileName, compilerOptions: {
    module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022,
  }}).outputText;
  const calls = [];
  const supabase = {
    from(table) { calls.push(table); return this; },
    select(fields) { calls.push(fields); return this; },
    eq(field, value) { calls.push([field, value]); return this; },
    in() { return this; }, order() { return this; }, range() { return { data: [row] }; },
    maybeSingle() {
      if (mode === "throw") throw Error("interner Fehler");
      if (mode === "error") return {error: { message: "interner Fehler" }, data: row};
      return {data: mode === "missing" ? null : row};
    },
  };
  const modules = {
    "@/lib/supabase/auth-helpers": { async requireAdmin() {
      calls.push("admin");
      if (mode === "denied") throw Error("redirect");
      return {supabase};
    } },
    "next/link": { __esModule: true, default: ({prefetch, ...props}) =>
      React.createElement("a", {...props, "data-prefetch": String(prefetch)}) },
    "react/jsx-runtime": require("react/jsx-runtime"),
  };
  const mod = {};
  new Function("exports", "require", js)(mod, k => modules[k]);
  return { calls, render: async (searchParams = {}, key = id) => renderToStaticMarkup(await mod.default({
    params: Promise.resolve({id:key}), searchParams: Promise.resolve(searchParams),
  })) };
}

test("Ticketdetails prüfen die Rolle vor jedem Zugriff und verwerfen ungültige IDs", async () => {
  const denied = fixture("denied");
  await assert.rejects(denied.render(), /redirect/);
  assert.deepEqual(denied.calls, ["admin"]);
  const invalid = fixture();
  assert.match(await invalid.render({}, "kein-ticket"), /nicht verfügbar/);
  assert.deepEqual(invalid.calls, ["admin"]);
});
test("Die Liste lädt keinen Nachrichtentext vor, das Detail erhält Filter und Seite", async () => {
  const params = {status:"offen", seite:"3"};
  const list = fixture("ok", true);
  const links = await list.render(params);
  const link = links.match(/<a\b[^>]*>/g).find(x => x.includes('/tickets/'+id+'?status=offen&amp;seite=3"'));
  assert.ok(link && link.includes('data-prefetch="false"'));
  assert.doesNotMatch(list.calls[2], /body|\*/);
  const view = fixture();
  const html = await view.render(params);
  assert.deepEqual(view.calls, ["admin", "support_tickets", "subject, body, category, status, created_at", ["id", id]]);
  assert.match(html, /href="\/portal\/admin\/tickets\?status=offen&amp;seite=3"/);
  assert.match(html, /Zeile 1\n&lt;script&gt;Probe&lt;\/script&gt;/);
  assert.match(html, /&lt;Test&gt;/);
  assert.match(html, /Technik/);
  assert.match(await view.render({von:"uebersicht"}), /href="\/portal\/admin\?ansicht=klassisch"/);
});
test("Fehler und fehlende Tickets bleiben unterscheidbar, Rückweg bleibt intern", async () => {
  for (const mode of ["missing", "error", "throw"]) {
    const html = await fixture(mode).render({von:"//evil.invalid", status:"fremd", seite:"-5"});
    assert.match(html, mode === "missing" ? /nicht verfügbar/ : /nicht geladen/);
    assert.match(html, /href="\/portal\/admin\/tickets\?seite=1"/);
    assert.doesNotMatch(html, /evil|interner Fehler|Zeile 1/);
  }
});
