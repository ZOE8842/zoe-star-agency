const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const ts = require("typescript");
const root = path.join(__dirname, "..");
const { renderToStaticMarkup } = require("react-dom/server");
const counts = require("jiti")(__filename)(path.join(root, "lib/inbox/counts.ts"));
const fileName = path.join(root, "components/InboxIndicator.tsx");
const { outputText } = ts.transpileModule(require("node:fs").readFileSync(fileName, "utf8"), {
  fileName, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
});

async function bell(messages, system, groups, variant = "bell") {
  const calls = [];
  const db = require("@supabase/supabase-js").createClient("https://local.invalid", "fixture", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: async (url, init) => {
      const u = new URL(url);
      const table = u.pathname.split("/").pop();
      calls.push({ method: init.method, table, q: u.searchParams });
      const n = table === "messages" ? messages : system;
      return new Response(null, { status: n === null ? 403 : 200, headers: { "Content-Range": "*/" + n } });
    } },
  });
  const modules = {
    react: require("react"),
    "react/jsx-runtime": require("react/jsx-runtime"),
    "next/link": { __esModule: true, default: ({ prefetch, ...props }) => require("react").createElement("a", props) },
    "@/lib/supabase/server": { createClient: async () => db },
    "@/lib/inbox/counts": counts,
    "./inbox/GroupConversationList": { inboxGroups: async id => {
      assert.equal(id, "me");
      return groups === null ? null : [{ unread: false }, ...Array.from({ length: groups }, () => ({ unread: true }))];
    } },
  };
  const out = {};
  new Function("exports", "require", outputText)(out, k => { assert.ok(k in modules, k); return modules[k]; });
  const html = renderToStaticMarkup(await out.InboxIndicator({ userId: "me", variant }));
  assert.equal(calls.length, 2);
  assert.ok(calls.every(c => c.method === "HEAD" && !c.q.has("limit")));
  const q = calls.find(c => c.table === "messages").q;
  assert.deepEqual(q.getAll("or"), ["(recipient_id.eq.me,recipient_group.eq.all_creators)", "(sender_id.neq.me,sender_id.is.null)"]);
  assert.equal(q.get("message_reads.reader_id"), "eq.me");
  assert.equal(q.get("message_reads"), "is.null");
  assert.equal(calls.find(c => c.table === "notifications").q.get("user_id"), "eq.me");
  return html;
}
test("Glocke summiert über 200 hinaus und verlinkt den stärksten Tab", async () => {
  const html = await bell(223, 4, 1);
  assert.match(html, /228 ungelesen/);
  assert.match(html, /99\+/);
  assert.match(html, /href="\/portal\/inbox"/);
  assert.match(await bell(0, 0, 3), /tab=groups/);
  assert.match(await bell(1, 3, 1), /tab=system/);
});
test("Null und unvollständige Zahlen sind unterscheidbar", async () => {
  assert.equal(await bell(0, 0, 0, "dot"), "");
  for (const values of [[null, 1, 0], [1, null, 0], [0, 0, null]]) {
    const html = await bell(...values);
    assert.match(html, /Anzahl nicht verfügbar/);
    assert.doesNotMatch(html, /ungelesen/);
  }
});
