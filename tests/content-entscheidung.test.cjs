const { test, assert, localModule, fakeDb, image } = require("./content-fixtures.cjs");
// A6: Aktionen brauchen die gesehene Quelle (reale Datei des Eigentuemers)
const base = { id: "job", status: "submitted", reviewedAt: null, processingStartedAt: null, kind: "image", owner: "me", path: image };
async function run(action, previous, mode = "", text = "Test") {
  const calls = [], scheduled = [];
  const db = fakeDb(async (url, init) => {
    const u = new URL(url);
    if (u.pathname.endsWith("/profiles")) return Response.json({ role: mode === "role" ? "creator" : "admin" });
    if (u.pathname.includes("/storage/")) return Response.json([{ name: image.split("/")[1], id: "x" }]);
    const body = JSON.parse(init.body);
    calls.push({ body, q: u.searchParams, method: init.method });
    if (mode === "full") return Response.json({ code: "ZCR01", message: "private" }, { status: 400 });
    if (mode === "error") return Response.json({ message: "private" }, { status: 403 });
    return Response.json(mode === "stale" ? [] : [{ id: "job", status: body.status }]);
  });
  db.auth.getUser = async () => ({ data: { user: { id: "me" } } });
  const actions = localModule("app/portal/services/content-helper/[id]/admin-actions.ts", {
    "next/cache": { revalidatePath: () => {} },
    "next/server": { after: fn => scheduled.push(fn) },
    "@/lib/supabase/server": { createClient: async () => db },
    "@supabase/supabase-js": { createClient: () => ({}) },
    "@/lib/analyse/worker": { processContentReview: () => assert.fail("Kein echter Aufruf") },
  });
  const result = await actions[action](previous, text);
  assert.doesNotMatch(result.error || "", /private/);
  return { calls, scheduled, result };
}
test("Laufende Prüfung bleibt bei Reset, manuellem Eingriff und Doppelstart unberührt", async () => {
  for (const status of ["queued","processing"]) {
    for (const action of ["adminTriggerContentReview","adminResetContentReview","adminSetInReview","adminMarkReviewed"]) {
      const out = await run(action, { ...base, status });
      assert.equal(out.result.ok, false);
      assert.equal(out.calls.length + out.scheduled.length, 0);
    }
  }
});
test("Nur bestätigte Queue-Übernahme der angemeldeten Administration registriert Hintergrundarbeit", async () => {
  for (const mode of ["role","error","stale",""]) {
    const { result, scheduled, calls } = await run("adminTriggerContentReview", base, mode);
    assert.equal(result.ok, !mode);
    assert.equal(scheduled.length, mode ? 0 : 1);
    if (mode === "role") assert.equal(calls.length, 0);
    else {
      assert.equal(calls[0].q.get("kind"), "eq.image");
      assert.equal(calls[0].q.get("status"), "eq.submitted");
      assert.equal(calls[0].q.get("reviewed_at"), "is.null");
      assert.equal(calls[0].q.get("processing_started_at"), "is.null");
    }
  }
});
test("Bei fünf offenen Anfragen wird keine weitere Prüfung gestartet", async () => {
  const out = await run("adminTriggerContentReview", { ...base, status:"failed" }, "full");
  assert.equal(out.result.ok, false);
  assert.match(out.result.error, /fünf Anfragen/);
  assert.equal(out.scheduled.length, 0);
});
test("Manuelle Ergebnisse nur beim passenden Prüfstand, Reset nur nach Fehler", async () => {
  const state = { ...base, status: "in_review", processingStartedAt: "2026-01-01T10:00:00Z" };
  const out = await run("adminMarkReviewed", state);
  assert.equal(out.calls[0].q.get("processing_started_at"), "eq." + state.processingStartedAt);
  assert.equal(out.calls[0].body.status, "reviewed");
  assert.equal((await run("adminMarkReviewed", state, "stale")).result.ok, false);
  assert.equal((await run("adminResetContentReview", { ...base, status: "done" })).result.ok, false);
  assert.equal((await run("adminResetContentReview", { ...base, status: "failed" })).result.ok, true);
});
