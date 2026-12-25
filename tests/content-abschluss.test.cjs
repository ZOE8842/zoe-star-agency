const { test, assert, localModule, fakeDb, image } = require("./content-fixtures.cjs");
async function run(kind, mode = "") {
  const events = [], writes = [], costs = [];
  const db = fakeDb(async (url, init) => {
    const u = new URL(url);
    if (u.pathname.endsWith("/data_source_health")) return Response.json({});
    if (u.pathname.endsWith("/profiles")) return Response.json([{ id: "staff" }]);
    const body = JSON.parse(init.body);
    writes.push({ body, q: u.searchParams });
    if (body.status === "processing") {
      return Response.json(mode === "taken" ? [] : [{
        id: "job", ...body, profile_id: "me", kind, video_storage_path: mode === "file" ? null : image,
      }]);
    }
    if (mode === "stale") return Response.json([]);
    if (mode === "db" && body.status !== "failed") return Response.json({ message: "private" }, { status: 409 });
    return Response.json([{ id: "job", status: body.status }]);
  });
  const mock = {
    from: db.from.bind(db),
    storage: { from: () => ({ download: async () => ({ data: new Blob(["fixture"], { type: "image/jpeg" }) }) }) },
  };
  const ai = async () => {
    costs.push(1);
    return { ok: mode !== "provider", text: "Test", cost_usd: 2, model: "fixture" };
  };
  const notify = async () => {
    events.push("mock");
    if (mode === "notify") throw new Error("offline");
  };
  const worker = localModule("lib/analyse/worker.ts", {
    "./claude": { claudeAnalyze: ai, claudeAnalyzeVision: ai, ANTHROPIC_VISION_MEDIA: ["image/jpeg"] },
    "@/lib/security/safe-fetch": { assertSafeUrl: () => ({ ok: false }) },
    "./prompts": {}, "./content-prompts": {},
    "./parsers": { parseAccountResult: () => ({}), parseLiveResult: () => ({}) },
    "./data-sources": {
      getCreatorSnapshot: async () => ({ tiktok_username: "fixture" }), getMonthlyMetrics: async () => [],
      formatCreatorBlock: () => "", formatMonthlyBlock: () => "", backstageBlock: () => "",
    },
    "./tiktok-public": { getTikTokPublic: async () => ({ ok: false, cost_usd: 1 }) },
    "@/lib/notifications/platform": { queuePlatformNotification: notify },
    "@/lib/notifications/inbox": { queueInboxNotification: notify, pushActivityFeed: notify },
    "@/lib/notifications/center": { createNotification: notify },
  });
  const process = kind === "account" ? worker.processAccountAnalysis :
    kind === "live" ? worker.processLiveReport : worker.processContentReview;
  const result = await process(mock, "job");
  for (const { q } of writes.slice(1)) {
    assert.equal(q.get("id"), "eq.job");
    assert.equal(q.get("status"), "eq.processing");
    assert.equal(q.get("processing_started_at"), "eq." + writes[0].body.processing_started_at);
  }
  return { writes, result, events, costs };
}
for (const kind of ["account", "live", "image", "profile"]) {
  test(kind + " – keine Folgeaktion bei überholtem Stand oder nicht übernommener Prüfung", async () => {
    const taken = await run(kind, "taken");
    assert.equal(taken.costs.length, 0);
    assert.equal(taken.result.ok, false);
    const stale = await run(kind, "stale");
    assert.equal(stale.events.length, 0);
    assert.equal(stale.result.status, "unconfirmed");
    assert.equal(stale.writes.length, 2);
    assert.equal(stale.result.cost_usd, kind === "profile" ? 0 : kind === "image" ? 2 : 3);
  });
  test(kind + " – bestätigter Stand bleibt bei späterem Fehler erhalten", async () => {
    const { result, writes } = await run(kind, "notify");
    assert.equal(result.status, kind === "profile" ? "in_review" : "done");
    assert.ok(result.warning);
    assert.equal(writes.length, 2);
    const failed = await run(kind, "db");
    assert.equal(failed.result.status, "failed");
    assert.equal(failed.events.length, 0);
  });
}
test("Fachlicher Fehler vor Abschluss wird separat behandelt", async () => {
  const { result, events, writes } = await run("image", "provider");
  assert.equal(result.status, "failed");
  assert.equal(writes[1].body.status, "failed");
  assert.equal(events.length, 0);
});
