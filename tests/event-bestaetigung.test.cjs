// A2: Serveraktion confirmEventSignup. Nur Attrappen (kein Netz, keine echte Anmeldung, keine Nachricht).
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const ts = require("typescript");
const root = path.join(__dirname, "..");
const fileName = path.join(root, "app/portal/admin/events/[id]/signup-actions.ts");
const { outputText } = ts.transpileModule(fs.readFileSync(fileName, "utf8"), {
  fileName, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const EVENT = "00000000-0000-4000-8000-000000000010";
const SIGNUP = "00000000-0000-4000-8000-000000000099";

async function run(mode, { eventId = EVENT, signupId = SIGNUP } = {}) {
  const calls = [], refresh = [];
  const db = require("@supabase/supabase-js").createClient("https://local.invalid", "fixture", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: async (url, init) => {
      const u = new URL(url);
      calls.push({ table: u.pathname.split("/").pop(), q: u.searchParams, method: init.method, body: init.body });
      if (mode === "error") return Response.json({ message: "private detail" }, { status: 403 });
      if (init.method === "PATCH") {
        return Response.json(mode === "ok" ? [{ id: SIGNUP, status: "confirmed" }]
          : mode === "zwei" ? [{ id: SIGNUP, status: "confirmed" }, { id: "x", status: "confirmed" }] : []);
      }
      // GET nach leerem Update
      if (mode === "doppelt") return Response.json({ status: "confirmed" });
      if (mode === "abgelehnt") return Response.json({ status: "rejected" });
      return new Response(null, { status: 406, headers: { "content-type": "application/json" } });
    } },
  });
  const modules = {
    "next/cache": { revalidatePath: p => refresh.push(p) },
    "@/lib/supabase/auth-helpers": { requireAdmin: async () => {
      if (mode === "kein_admin") throw Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;/portal" });
      return { supabase: db, profile: { id: "admin", role: "admin" } };
    } },
  };
  const out = {};
  new Function("exports", "require", outputText)(out, k => { assert.ok(k in modules, k); return modules[k]; });
  let result, thrown = null;
  try { result = await out.confirmEventSignup(eventId, signupId); } catch (e) { thrown = e; }
  return { result, thrown, calls, refresh };
}

test("Nur der Übergang signed -> confirmed für genau diese Anmeldung, rückbestätigt", async () => {
  const { result, calls, refresh } = await run("ok");
  assert.deepEqual(result, { ok: true });
  assert.equal(calls.length, 1);
  const [c] = calls;
  assert.equal(c.method, "PATCH");
  assert.equal(c.table, "event_signups");
  assert.equal(c.q.get("id"), "eq." + SIGNUP);
  assert.equal(c.q.get("event_id"), "eq." + EVENT);
  assert.equal(c.q.get("status"), "eq.signed");
  assert.equal(c.q.get("select"), "id,status");
  assert.deepEqual(JSON.parse(c.body), { status: "confirmed" });
  assert.deepEqual(refresh, ["/portal/admin/events/" + EVENT, "/portal/events/" + EVENT]);
});

test("Doppelklick: schon bestätigt ist kein Fehler und ändert nichts", async () => {
  const { result, calls, refresh } = await run("doppelt");
  assert.deepEqual(result, { ok: true, bereits: true });
  assert.deepEqual(calls.map(c => c.method), ["PATCH", "GET"]);
  assert.deepEqual(refresh, []);
});

test("Nicht mehr offene Anmeldung (abgelehnt, abgesagt) meldet verständlich, kein Erfolg", async () => {
  for (const mode of ["abgelehnt", "weg"]) {
    const { result, refresh } = await run(mode);
    assert.equal(result.ok, false, mode);
    assert.match(result.error, /nicht mehr offen|nicht gespeichert/, mode);
    assert.deepEqual(refresh, [], mode);
  }
});

test("Fehler der Datenbank: kein Erfolg, keine internen Details", async () => {
  for (const mode of ["error", "zwei"]) {
    const { result, refresh } = await run(mode);
    assert.equal(result.ok, false, mode);
    assert.doesNotMatch(result.error, /private/, mode);
    assert.deepEqual(refresh, [], mode);
  }
});

test("Rechteprüfung auf dem Server: Nicht-Admin wird umgeleitet, keine Anfrage", async () => {
  const { thrown, calls } = await run("kein_admin");
  assert.ok(thrown && /NEXT_REDIRECT/.test(thrown.message), "Umleitung darf nicht verschluckt werden");
  assert.equal(calls.length, 0);
});

test("Ungültige Kennungen: keine Anfrage", async () => {
  for (const ids of [{ eventId: "x" }, { signupId: "1 or 1=1" }, { eventId: "" }, { signupId: null }]) {
    const { result, calls } = await run("ok", ids);
    assert.equal(result.ok, false);
    assert.equal(calls.length, 0);
  }
});
