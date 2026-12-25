// A6 (Gesamtcheck 2211): Quellenabhaengige Aktionen nur mit realer Datei bzw. gueltigem Link, sonst begruendet
// deaktiviert. Ergebnisse bleiben, gueltige Links und Dateien weiter zugelassen. Der Rueckweg erhaelt Seite und
// Offen-Filter. Nur synthetische Daten, kein Netz, keine Datenbank, kein Modellaufruf.
// Aufruf: node --test tests/content-quelle-a6.test.cjs
const { test, assert, localModule, fakeDb, files, image } = require("./content-fixtures.cjs");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

const ID = "00000000-0000-4000-8000-0000000000aa";
const video = image.replace(".jpg", ".mp4");

// ── Quelle (reine Funktion) ─────────────────────────────────────────────────
test("Quelle: Datei nur mit eigener Dateizuordnung, Link nur mit sicherem https-Link", () => {
  const job = (o) => ({ profile_id: "me", kind: "image", video_storage_path: null, video_url: null, source_url: null, ...o });
  assert.deepEqual(files.contentSource(job({ video_storage_path: image })), { ok: true, path: image });
  const weg = files.contentSource(job({}));
  assert.equal(weg.ok, false);
  assert.match(weg.reason, /Bereinigung entfernt/);
  assert.equal(files.contentSource(job({ video_storage_path: "other/" + image.split("/")[1] })).ok, false);
  assert.equal(files.contentSource(job({ kind: "video_file", video_storage_path: video })).ok, true);
  assert.deepEqual(files.contentSource(job({ kind: "video_link", video_url: "https://www.tiktok.com/@a/video/1" })),
    { ok: true, url: "https://www.tiktok.com/@a/video/1" });
  assert.deepEqual(files.contentSource(job({ kind: "profile", source_url: "https://www.tiktok.com/@a" })),
    { ok: true, url: "https://www.tiktok.com/@a" });
  for (const url of [null, "http://x.example/a", "https://localhost/a", "javascript:alert(1)", "kein link"]) {
    assert.equal(files.contentSource(job({ kind: "video_link", video_url: url })).ok, false, String(url));
  }
});

test("Rueckweg: Seite und Offen-Filter nur in gueltiger Form", () => {
  assert.equal(files.contentBackQuery({ seite: "2", filter: "offen" }, true), "?seite=2&filter=offen");
  assert.equal(files.contentBackQuery({ seite: "3" }, true), "?seite=3");
  assert.equal(files.contentBackQuery({ seite: "1" }, true), "");
  assert.equal(files.contentBackQuery({ seite: "0", filter: "alle" }, true), "");
  assert.equal(files.contentBackQuery({ seite: ["2", "3"], filter: ["offen"] }, true), "");
  assert.equal(files.contentBackQuery({ seite: "2", filter: "offen" }, false), "?seite=2"); // Creator ohne Filter
  assert.equal(files.contentBackQuery(undefined, true), "");
});

// ── Server-Aktionen ─────────────────────────────────────────────────────────
async function run(action, previous, { stored = true, text = "Test" } = {}) {
  const updates = [], lists = [], scheduled = [];
  const db = fakeDb(async (url, init) => {
    const u = new URL(url);
    if (u.pathname.endsWith("/profiles")) return Response.json({ role: "admin" });
    if (u.pathname.includes("/storage/")) {
      const body = JSON.parse(init.body);
      lists.push({ path: u.pathname, body });
      return Response.json(stored ? [{ name: body.search, id: "x" }] : []);
    }
    const body = JSON.parse(init.body);
    updates.push({ body, q: u.searchParams });
    return Response.json([{ id: "job", status: body.status }]);
  });
  db.auth.getUser = async () => ({ data: { user: { id: "me" } } });
  const actions = localModule("app/portal/services/content-helper/[id]/admin-actions.ts", {
    "next/cache": { revalidatePath: () => {} },
    "next/server": { after: (fn) => scheduled.push(fn) },
    "@/lib/supabase/server": { createClient: async () => db },
    "@supabase/supabase-js": { createClient: () => ({}) },
    "@/lib/analyse/worker": { processContentReview: () => assert.fail("Kein echter Aufruf") },
  });
  const result = await actions[action](previous, text);
  return { result, updates, lists, scheduled };
}
const snap = (o) => ({ id: "job", status: "done", processingStartedAt: null, reviewedAt: null, kind: "image", owner: "me", ...o });

test("Erneut analysieren ohne Quelle: keine Aenderung, keine Hintergrundarbeit, begruendete Meldung", async () => {
  for (const s of [snap({}), snap({ path: null }), snap({ path: "other/x.jpg" }), { id: "job", status: "done", processingStartedAt: null, reviewedAt: null }]) {
    const out = await run("adminTriggerContentReview", s);
    assert.equal(out.result.ok, false);
    assert.match(out.result.error, /Quelle/);
    assert.equal(out.updates.length + out.scheduled.length, 0);
  }
});

test("Datei fehlt im Speicher: keine Aenderung", async () => {
  const out = await run("adminTriggerContentReview", snap({ path: image }), { stored: false });
  assert.equal(out.result.ok, false);
  assert.match(out.result.error, /Quelle/);
  assert.equal(out.lists.length, 1);
  assert.equal(out.updates.length + out.scheduled.length, 0);
});

test("Reale Datei: Aenderung an genau diese Datei und diesen Eigentuemer gebunden", async () => {
  const out = await run("adminTriggerContentReview", snap({ path: image }));
  assert.equal(out.result.ok, true);
  assert.equal(out.lists[0].body.search, image.split("/")[1]);
  assert.equal(out.updates[0].q.get("video_storage_path"), "eq." + image);
  assert.equal(out.updates[0].q.get("profile_id"), "eq.me");
  assert.equal(out.scheduled.length, 1);
});

test("Gueltiger Link: manuelle Pruefung an genau diesen Link gebunden, ohne Speicherabfrage", async () => {
  const url = "https://www.tiktok.com/@a/video/1";
  const out = await run("adminSetInReview", snap({ kind: "video_link", status: "submitted", url }));
  assert.equal(out.result.ok, true);
  assert.equal(out.lists.length, 0);
  assert.equal(out.updates[0].q.get("video_url"), "eq." + url);
  const bad = await run("adminSetInReview", snap({ kind: "video_link", status: "submitted", url: "http://x.example" }));
  assert.equal(bad.result.ok, false);
  assert.equal(bad.updates.length, 0);
});

test("Fehler zuruecksetzen braucht ebenfalls eine Quelle; Ergebnis speichern nicht", async () => {
  const reset = await run("adminResetContentReview", snap({ status: "failed" }));
  assert.equal(reset.result.ok, false);
  assert.equal(reset.updates.length, 0);
  const saved = await run("adminMarkReviewed", snap({ kind: "video_file", status: "in_review", processingStartedAt: "2026-01-01T10:00:00Z" }));
  assert.equal(saved.result.ok, true);   // Ergebnis bleibt speicherbar, auch ohne Original
  assert.equal(saved.updates[0].body.status, "reviewed");
});

// ── Bedienfeld ──────────────────────────────────────────────────────────────
function panel(props) {
  const m = localModule("app/portal/services/content-helper/[id]/AdminTriggerPanel.tsx", {
    "react": React,
    "react/jsx-runtime": require("react/jsx-runtime"),
    "next/navigation": { useRouter: () => ({ refresh() {} }) },
    "./admin-actions": {},
  });
  return renderToStaticMarkup(React.createElement(m.AdminTriggerPanel, {
    id: "job", kind: "image", status: "done", costUsd: null, processingStartedAt: null, reviewedAt: null,
    errorMessage: null, aiProvider: null, aiModel: null, owner: "me", ...props,
  }));
}

test("Bedienfeld: ohne Quelle Aktion deaktiviert und Grund sichtbar, mit Quelle aktiv", () => {
  const off = panel({ source: { ok: false, reason: "Originaldatei nach der Bereinigung entfernt. Das Ergebnis bleibt erhalten." } });
  assert.match(off, /<button[^>]*disabled=""[^>]*>Erneut analysieren/);
  assert.match(off, /nach der Bereinigung entfernt/);
  const on = panel({ source: { ok: true, path: image } });
  assert.doesNotMatch(on, /<button[^>]*disabled=""[^>]*>Erneut analysieren/);
  const failed = panel({ status: "failed", source: { ok: false, reason: "x" } });
  assert.match(failed, /<button[^>]*disabled=""[^>]*>Fehler zurücksetzen/);
  const manual = panel({ kind: "video_file", status: "submitted", source: { ok: false, reason: "x" } });
  assert.match(manual, /<button[^>]*disabled=""[^>]*>Manuelle Prüfung starten/);
});

// ── Detailseite ─────────────────────────────────────────────────────────────
async function detail(row, { role = "admin", search, signFails = false } = {}) {
  let panelProps = null;
  const db = fakeDb(async () => Response.json([{ id: ID, profile_id: "me", created_at: "2026-01-02", status: "done",
    video_storage_path: null, video_url: null, source_url: null, ...row }]));
  const session = { from: db.from.bind(db), storage: { from: () => ({
    createSignedUrl: async () => (signFails ? { error: { message: "Object not found" } } : { data: { signedUrl: "https://local.invalid/p" } }),
  }) } };
  const page = localModule("app/portal/services/content-helper/[id]/page.tsx", {
    "react/jsx-runtime": require("react/jsx-runtime"),
    "next/link": { __esModule: true, default: ({ prefetch, ...props }) => React.createElement("a", props) },
    "next/navigation": { notFound: () => { throw Error("not-found"); } },
    "@/lib/supabase/auth-helpers": { getAuthedProfile: async () => ({ supabase: session, profile: { id: "me", role } }) },
    "@/components/PortalNav": { PortalNav: () => null },
    "@/components/content-helper/SummaryRenderer": { SummaryRenderer: () => null },
    "./AdminTriggerPanel": { AdminTriggerPanel: (p) => { panelProps = p; return null; } },
  });
  const html = renderToStaticMarkup(await page.default({ params: Promise.resolve({ id: ID }),
    ...(search ? { searchParams: Promise.resolve(search) } : {}) }));
  return { html, panelProps };
}

test("Detailseite: nach Bereinigung Ergebnis sichtbar, Aktion mit Grund deaktiviert", async () => {
  const { html, panelProps } = await detail({ kind: "image", summary: { text: "Ergebnis bleibt" } });
  assert.match(html, /Original entfernt/);
  assert.equal(panelProps.source.ok, false);
  assert.match(panelProps.source.reason, /Bereinigung/);
});

test("Detailseite: Datei nicht im Speicher -> Quelle nicht verfuegbar; vorhandene Datei -> gebunden", async () => {
  const miss = await detail({ kind: "image", video_storage_path: image }, { signFails: true });
  assert.equal(miss.panelProps.source.ok, false);
  const ok = await detail({ kind: "image", video_storage_path: image });
  assert.deepEqual(ok.panelProps.source, { ok: true, path: image });
  assert.equal(ok.panelProps.owner, "me");
});

test("Detailseite: nur sichere Links als Link, unsichere nur als Text", async () => {
  const good = await detail({ kind: "video_link", video_url: "https://www.tiktok.com/@a/video/1", source_url: "https://www.tiktok.com/@a/video/1" });
  assert.match(good.html, /href="https:\/\/www\.tiktok\.com\/@a\/video\/1"/);
  assert.equal(good.panelProps.source.ok, true);
  const bad = await detail({ kind: "video_link", video_url: "javascript:alert(1)", source_url: "javascript:alert(1)" });
  assert.doesNotMatch(bad.html, /href="javascript/);
  assert.equal(bad.panelProps.source.ok, false);
});

test("Detailseite: Rueckweg erhaelt Seite und Offen-Filter (Admin), Creator nur Seite", async () => {
  const a = await detail({ kind: "image" }, { search: { seite: "2", filter: "offen" } });
  assert.match(a.html, /href="\/portal\/admin\/services\/content-helper\?seite=2&amp;filter=offen"/);
  const c = await detail({ kind: "image" }, { role: "creator", search: { seite: "3", filter: "offen" } });
  assert.match(c.html, /href="\/portal\/services\/content-helper\?seite=3"/);
  const x = await detail({ kind: "image" }, { search: { seite: "abc", filter: "<x>" } });
  assert.match(x.html, /href="\/portal\/admin\/services\/content-helper"/);
});

// ── Pruefliste ──────────────────────────────────────────────────────────────
test("Pruefliste: Oeffnen-Link traegt Seite und Offen-Filter", async () => {
  const servicePage = async () => ({
    rows: [{ id: ID, profile_id: "me", kind: "image", source_url: null, status: "submitted", manual_note: null, created_at: "2026-01-02", cost_usd: null, ai_provider: null }],
    labels: new Map(), meta: { area: "content-helper", failed: false, gone: false, total: 60, page: 2, filtered: true, openCount: 60 },
  });
  const m = localModule("app/portal/admin/services/content-helper/page.tsx", {
    "react/jsx-runtime": require("react/jsx-runtime"),
    "next/link": { __esModule: true, default: ({ prefetch, ...props }) => React.createElement("a", props) },
    "../ServicePage": { servicePage, ServicePage: ({ children }) => children },
    "@/lib/supabase/auth-helpers": { requireAdmin: async () => ({ supabase: {}, profile: { id: "me" } }) },
    "@/components/PortalNav": { PortalNav: () => null },
  });
  const html = renderToStaticMarkup(await m.default({ searchParams: Promise.resolve({ seite: "2", filter: "offen" }) }));
  assert.match(html, new RegExp(`href="/portal/services/content-helper/${ID}\\?seite=2&amp;filter=offen"`));
});
