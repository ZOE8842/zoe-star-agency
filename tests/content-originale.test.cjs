const { files, image, test, assert, localModule, fakeDb } = require("./content-fixtures.cjs");
test("Datei muss zu Einreichung und Profil passen", () => {
  assert.ok(files.ownContentFile("me", "image", image));
  assert.ok(!files.ownContentFile("other", "image", image));
  assert.ok(!files.ownContentFile("me", "video_file", image));
  assert.ok(files.ownContentFile("me", "video_file", image.replace(".jpg", ".mp4")));
  assert.ok(!files.ownContentFile("me", "image", null));
});
async function cleanup(mode) {
  const row = { id: "job", profile_id: "me", kind: "image", status: "done", created_at: "2020-01-01", video_storage_path: image };
  const calls = [], removals = [];
  // Zustand der Referenz: nach bestätigtem Lösen zeigt keine Zeile mehr auf die Datei.
  let cleared = false;
  if (mode === "owner") row.profile_id = "other";
  const db = fakeDb(async (url, init) => {
    const u = new URL(url), q = u.searchParams;
    calls.push({ method: init.method, q });
    if (init.method === "POST") return Response.json({});
    if (init.method === "PATCH") {
      const body = JSON.parse(init.body);
      if (body.video_storage_path === null && mode !== "stale") cleared = true;
      if (body.video_storage_path === image) cleared = false;
      return Response.json(mode === "stale" ? [] : [{ id: row.id }]);
    }
    if (!q.get("video_storage_path")?.startsWith("eq.")) return Response.json([row]);
    const refs = cleared ? [] : [row];
    if (cleared && mode === "late") refs.push({ ...row, id: "new", status: "queued" });
    if (mode === "active") refs.push({ ...row, id: "new", status: "in_review" });
    if (mode === "recent") refs.push({ ...row, id: "new", created_at: new Date().toISOString() });
    if (mode === "race") refs[0] = { ...row, status: "queued" };
    return Response.json(refs, { headers: { "Content-Range": "*/" + (mode === "short" ? 9 : refs.length) } });
  });
  const mock = { from: db.from.bind(db), storage: { from: () => ({ remove: async keys => {
    removals.push(...keys);
    return { error: null };
  } }) } };
  const route = localModule("app/api/cron/content-cleanup/route.ts", {
    "@supabase/supabase-js": { createClient: () => mock },
    "next/server": { NextResponse: { json: x => x } },
    "@/lib/security/cron-auth": { checkCronAuth: () => null },
  });
  const result = await route.GET({});
  assert.equal(calls[0].q.get("status"), "in.(done,reviewed,failed)");
  assert.ok(!JSON.stringify(result).includes(image));
  return { calls, removals, result };
}
test("Laufende, jüngere, fremde und unvollständig geladene Zuordnungen schützen", async () => {
  for (const mode of ["active","race","recent","owner","short"]) {
    const { removals, result } = await cleanup(mode);
    assert.deepEqual(removals, []);
    assert.equal(result.success, false);
  }
});
test("Nur rückbestätigte Änderung zählt, sämtliche Speicheroperationen simuliert", async () => {
  for (const mode of ["ok","stale"]) {
    const { removals, result, calls } = await cleanup(mode);
    // Datei erst nach bestätigtem Lösen der Referenz entfernen.
    assert.deepEqual(removals, mode === "ok" ? [image] : []);
    assert.equal(result.cleaned, mode === "ok" ? 1 : 0);
    const q = calls.find(c => c.method === "PATCH").q;
    assert.equal(q.get("profile_id"), "eq.me");
    assert.equal(q.get("status"), "eq.done");
    assert.equal(q.get("video_storage_path"), "eq." + image);
  }
});
test("Weitere Referenz nach dem Lösen: Datei bleibt, keine Wiederherstellung", async () => {
  const { removals, result, calls } = await cleanup("late");
  assert.deepEqual(removals, []);
  assert.equal(result.cleaned, 0);
  // Nur das statusgebundene Lösen, keine erneute Referenz (sonst Wettlauf mit Parallelläufen).
  assert.equal(calls.filter(c => c.method === "PATCH").length, 1);
});
