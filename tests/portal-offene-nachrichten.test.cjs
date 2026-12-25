const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const root = path.join(__dirname, "..");
const load = require("jiti")(__filename, { alias: { "@": root } });
const { loadDashboardData } = load(path.join(root, "lib/dashboard/aggregator.ts"));

async function dashboard(unread, ack) {
  const calls = [];
  const db = require("@supabase/supabase-js").createClient("https://local.invalid", "fixture", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: async (url, init) => {
      const u = new URL(url), table = u.pathname.split("/").pop();
      calls.push({ table, method: init.method, q: u.searchParams, prefer: new Headers(init.headers).get("prefer") });
      if (table !== "messages") return new Response("[]");
      const head = init.method === "HEAD";
      const n = head ? unread : ack;
      return new Response(head ? null : JSON.stringify(n ? [{ id: "latest" }] : []),
        { status: n === null ? 403 : 200, headers: { "Content-Range": "*/" + n } });
    } },
  });
  const result = await loadDashboardData(db, { id: "me" });
  assert.equal(result.unreadCount, unread);
  assert.ok(!calls.some(c => c.table === "message_reads"));
  const messages = calls.filter(c => c.table === "messages");
  assert.equal(messages.length, 2);
  for (const { q, prefer } of messages) {
    assert.equal(prefer, "count=exact");
    assert.equal(q.get("message_reads.reader_id"), "eq.me");
    assert.equal(q.get("message_reads"), "is.null");
    assert.deepEqual(q.getAll("or"), ["(recipient_id.eq.me,recipient_group.eq.all_creators)", "(sender_id.neq.me,sender_id.is.null)"]);
  }
  const q = messages.find(c => c.method === "GET").q;
  assert.equal(q.get("message_reads.acknowledged_at"), "not.is.null");
  assert.equal(q.get("requires_ack"), "eq.true");
  assert.equal(q.get("limit"), "1");
  assert.equal(q.get("order"), "sent_at.desc,id.desc");
  return result.queue.filter(item => item.id.startsWith("inbox"));
}
test("Gelesen ist nicht bestätigt, offene Bestätigungen auch über 20 hinaus", async () => {
  const queue = await dashboard(0, 29);
  assert.equal(queue.length, 1);
  assert.equal(queue[0].headline, "29 Bestätigungen offen");
  assert.equal(queue[0].href, "/portal/inbox/latest");
});
test("Eigene offene Post und leere Inbox", async () => {
  assert.deepEqual(await dashboard(0, 0), []);
  assert.equal((await dashboard(1, 0))[0].headline, "1 Nachricht ungelesen");
});
test("Bei Teilausfall kein falscher Abschluss und keine erfundene Zahl", async () => {
  for (const args of [[0, null], [null, 0], [null, null]]) {
    assert.deepEqual((await dashboard(...args)).map(i => i.id), ["inbox-incomplete"]);
  }
});
