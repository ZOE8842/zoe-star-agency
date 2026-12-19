// Tests der Portalpause ohne Netz, Datenbank oder Next-Server.
// Aufruf aus dem Projektstamm: node --test tests/portal-pause.test.cjs
// (Node 24, nutzt stripTypeScriptTypes aus node:module)
//
// Idee: middleware.ts und lib/portal-window.ts werden als Text geladen, die
// Typen entfernt und mit nachgebauten Supabase- und NextResponse-Objekten
// ausgefuehrt. So pruefen wir genau den Code, der auch ausgeliefert wird.

const { readFileSync } = require("node:fs");
const { stripTypeScriptTypes } = require("node:module");
const { test } = require("node:test");
const assert = require("node:assert/strict");

const code = ["lib/portal-window.ts", "middleware.ts"]
  .map((p) =>
    stripTypeScriptTypes(readFileSync(p, "utf8"))
      .replace(/^import .*$/gm, "")
      .replace(/^export /gm, ""),
  )
  .join("\n");

const NextResponse = {
  next: () => new Response(null, { status: 200 }),
  redirect: (u, s = 307) => new Response(null, { status: s, headers: { Location: String(u) } }),
  json: (body, init) => Response.json(body, init),
};

// user: undefined = nicht angemeldet. allowed: Antwort von portal_is_allowed_admin.
async function run(path, { user, allowed = false, rpcError = false, flag, action = false, form = false } = {}) {
  let rpcCalls = 0;
  const supa = {
    auth: { getUser: async () => ({ data: { user: user ?? null } }) },
    rpc: async (name) => {
      assert.equal(name, "portal_is_allowed_admin");
      rpcCalls++;
      return rpcError ? { data: null, error: { message: "x" } } : { data: allowed, error: null };
    },
  };
  const env = { NEXT_PUBLIC_SUPABASE_URL: "u", NEXT_PUBLIC_SUPABASE_ANON_KEY: "k" };
  if (flag !== undefined) env.ZOE_ADMIN_ONLY = flag;
  const middleware = new Function("createServerClient", "NextResponse", "process", code + "\nreturn middleware")(
    () => supa,
    NextResponse,
    { env },
  );
  const url = new URL(path, "https://example.test");
  url.clone = () => new URL(url);
  const headers = new Headers();
  if (action) headers.set("next-action", "abc123");
  if (form) headers.set("content-type", "multipart/form-data; boundary=x");
  const res = await middleware({ method: form ? "POST" : "GET", nextUrl: url, url: url.href, headers, cookies: { get: () => undefined, getAll: () => [], set() {} } });
  const loc = res.headers.get("Location");
  return { status: res.status, dest: loc ? new URL(loc).pathname : null, rpcCalls };
}

const creator = { id: "creator-1" };
const admin = { id: "admin-1" };

test("Pause: freigegebener Admin kommt ins Admin-Portal", async () => {
  const r = await run("/portal/admin", { user: admin, allowed: true });
  assert.equal(r.status, 200);
});

test("Pause: angemeldeter Creator wird auf Direktlinks umgeleitet", async () => {
  for (const p of ["/portal", "/portal/inbox", "/portal/admin", "/portal/academy/x/y"]) {
    const r = await run(p, { user: creator });
    assert.deepEqual([r.status, r.dest], [303, "/portal-pause"], p);
  }
});

test("Pause: zweites Admin-Konto ohne Freigabe kommt nicht hinein", async () => {
  // Rolle admin, aber nicht in admin_ids → DB liefert false
  const r = await run("/portal/admin", { user: { id: "admin-2" }, allowed: false });
  assert.deepEqual([r.status, r.dest], [303, "/portal-pause"]);
});

test("Pause: Datenbankfehler sperrt (fail-closed)", async () => {
  const r = await run("/portal", { user: admin, rpcError: true });
  assert.equal(r.status, 303);
});

test("Pause: Creator-APIs antworten 403", async () => {
  for (const p of ["/api/messages/upload", "/api/profile/avatar", "/api/notifications/list", "/api/push/subscribe"]) {
    const r = await run(p, { user: creator });
    assert.equal(r.status, 403, p);
  }
});

test("Pause: unangemeldete Creator-APIs antworten 403 statt Login-Umleitung", async () => {
  const r = await run("/api/messages/download");
  assert.equal(r.status, 403);
});

test("Pause: Server Action an oeffentlicher Adresse wird gesperrt", async () => {
  const r = await run("/", { user: creator, action: true });
  assert.equal(r.status, 403);
  const a = await run("/portal/admin/events", { user: admin, allowed: true, action: true });
  assert.equal(a.status, 200);
});

test("Pause: Formular-POST ohne Header (Action ohne JavaScript) wird gesperrt, Logout nicht", async () => {
  const r = await run("/join", { user: creator, form: true });
  assert.equal(r.status, 403);
  const anon = await run("/", { form: true });
  assert.equal(anon.status, 403);
  const out = await run("/portal/logout", { user: creator, form: true });
  assert.equal(out.status, 200);
});

test("Pause: Registrierung ist fuer alle zu", async () => {
  for (const p of ["/portal/signup", "/portal/signup?invite=X"]) {
    const r = await run(p);
    assert.deepEqual([r.status, r.dest], [303, "/portal-pause"], p);
  }
  for (const p of ["/api/check-invite", "/api/signup-profile"]) {
    const r = await run(p);
    assert.equal(r.status, 403, p);
    // auch der freigegebene Admin nicht (Codex-Review P2)
    const a = await run(p, { user: admin, allowed: true });
    assert.equal(a.status, 403, p + " admin");
  }
  const s = await run("/portal/signup", { user: admin, allowed: true });
  assert.equal(s.status, 303);
});

test("Pause: Login, Logout, Passwort und Hinweisseite bleiben offen", async () => {
  for (const p of ["/portal/login", "/portal/forgot-password", "/portal/reset-password"]) {
    const r = await run(p);
    assert.equal(r.status, 200, p);
    assert.equal(r.rpcCalls, 0, p);
  }
  const out = await run("/portal/logout", { user: creator });
  assert.equal(out.status, 200);
  const pause = await run("/portal-pause", { user: creator });
  assert.equal(pause.status, 200);
});

test("Pause: Unangemeldet auf Portal-Seite → Login (damit der Admin sich anmelden kann)", async () => {
  const r = await run("/portal/admin");
  assert.deepEqual([r.status, r.dest], [307, "/portal/login"]);
});

test("Pause: oeffentliche Seiten, oeffentliche APIs, Cron und Sync bleiben offen", async () => {
  for (const p of ["/", "/creator", "/join", "/api/contact", "/api/creator-applications", "/api/cron/send-reminders", "/api/sync/backstage-metrics", "/api/analytics/track"]) {
    const r = await run(p, { user: creator });
    assert.equal(r.status, 200, p);
    assert.equal(r.rpcCalls, 0, p);
  }
});

test("Pause: Pfad-Tricks oeffnen nichts", async () => {
  // Praefix-Aehnlichkeit darf nicht als offener Pfad zaehlen
  for (const p of ["/portal/loginx", "/api/contactx", "/api/cronjob"]) {
    const r = await run(p, { user: creator });
    assert.ok([303, 403].includes(r.status), p + " " + r.status);
  }
});

test("Schalter: ZOE_ADMIN_ONLY=false stellt Normalbetrieb her", async () => {
  const r = await run("/portal", { user: creator, flag: "false" });
  assert.equal(r.status, 200);
  assert.equal(r.rpcCalls, 0);
  const api = await run("/api/messages/upload", { user: creator, flag: "false" });
  assert.equal(api.status, 200);
  const signup = await run("/portal/signup", { flag: "false" });
  assert.equal(signup.status, 200);
});

test("Schalter: jeder andere Wert bedeutet Pause", async () => {
  for (const flag of [undefined, "", "true", "False", "0"]) {
    const r = await run("/portal", { user: creator, flag });
    assert.equal(r.status, 303, String(flag));
  }
});
