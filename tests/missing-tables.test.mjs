// Fehlende Tabellen in der Vorschau (19.12.2026, Ergaenzung Nesip):
// In der Vercel-Vorschau existieren die Tabellen aus 0069 (recruit_*) NICHT.
// Alle Lese- und Schreibwege der Recruiting-Zentrale, des Profils, der
// Watchlist und der Akte muessen dann "Noch nicht eingerichtet" bzw. eine
// verstaendliche Ablehnung liefern, nie eine Ausnahme (Fehler-Screen / 500).
// Zusaetzlich: die neuen ZOE-UI-Aktionen bei fehlenden 0067/0068-Tabellen.
//
// Aufruf aus dem Projektstamm: node --test tests/missing-tables.test.mjs
// Laedt die ECHTEN .ts-Dateien (Node 24 Type-Stripping). Ersetzt werden nur:
//   @/lib/supabase/auth-helpers  -> requireAdmin liefert einen Fake-Client
//   next/cache                   -> revalidatePath ohne Wirkung
// Kein Netz, keine Datenbank.

import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
import { resolve as pathResolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";

const root = pathResolve(dirname(fileURLToPath(import.meta.url)), "..");

const STUBS = {
  "@/lib/supabase/auth-helpers":
    // ZOE 1.1: requireAdmin liefert wie im Original auch user (Betrachter fuer Gruen/Ausblenden)
    "export async function requireAdmin(){ return { supabase: globalThis.__fakeSb, user: { id: 'test-user' }, profile: { id: 'test' } }; }",
  "next/cache": "export function revalidatePath(){}",
};

function tsFile(base) {
  for (const ext of [".ts", ".tsx", "/index.ts"]) if (existsSync(base + ext)) return base + ext;
  return null;
}

registerHooks({
  resolve(specifier, context, next) {
    if (STUBS[specifier]) return { url: "stub:" + specifier, shortCircuit: true };
    let base = null;
    if (specifier.startsWith("@/")) base = pathResolve(root, specifier.slice(2));
    else if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:")) {
      base = pathResolve(dirname(fileURLToPath(context.parentURL)), specifier);
    }
    if (base && !/\.[cm]?[jt]sx?$/.test(base)) {
      const f = tsFile(base);
      if (f) return { url: pathToFileURL(f).href, shortCircuit: true };
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url.startsWith("stub:")) return { format: "module", source: STUBS[url.slice(5)], shortCircuit: true };
    return next(url, context);
  },
});

// ── Fake-Supabase ─────────────────────────────────────────────────────────
// missing: Menge der Tabellen/Funktionen, die "nicht existieren".

function fakeClient(missing, code) {
  const err = (name) =>
    code === "42P01"
      ? { code: "42P01", message: `relation "public.${name}" does not exist` }
      : code === "PGRST202"
        ? { code: "PGRST202", message: `Could not find the function public.${name} in the schema cache` }
        : { code: "PGRST205", message: `Could not find the table 'public.${name}' in the schema cache` };
  const chain = (result) => {
    const b = new Proxy(function () {}, {
      get(_t, p) {
        if (p === "then") return (res, rej) => Promise.resolve(result).then(res, rej);
        // wie PostgREST: maybeSingle auf leerer Menge = null (ZOE 1.1)
        if (p === "maybeSingle") return () => chain({ ...result, data: Array.isArray(result.data) && !result.data.length ? null : result.data });
        return () => b;
      },
    });
    return b;
  };
  const calls = [];
  return {
    calls,
    from(name) {
      calls.push("from:" + name);
      return chain(missing.has(name) ? { data: null, error: err(name), count: null } : { data: [], error: null, count: 0 });
    },
    rpc(name) {
      calls.push("rpc:" + name);
      if (name === "portal_is_allowed_admin") return chain({ data: true, error: null });
      if (missing.has(name)) return chain({ data: null, error: code === "42P01" ? err(name) : { code: "PGRST202", message: `Could not find the function public.${name}` } });
      return chain({ data: { ok: false, reason: "bad_request" }, error: null });
    },
  };
}

const R0069 = ["recruit_watchlist", "recruit_watchlist_log", "recruit_profiles", "recruit_profile_log",
  "recruit_watch_add", "recruit_watch_set_active", "recruit_set_profile"];
const L0068 = ["live_rooms", "live_room_metrics", "live_room_events", "live_eligibility_checks", "live_decisions",
  "live_decision_log", "live_alerts", "live_alert_settings", "live_source_health", "live_team_backstage",
  "live_decide", "live_request_check", "live_mark_alert_seen"];
const B0067 = ["backstage_overview_snapshots"];

const data = await import(pathToFileURL(pathResolve(root, "lib/recruiting/data.ts")).href);
const actions = await import(pathToFileURL(pathResolve(root, "app/portal/admin/scouting/actions.ts")).href);
const zoe = await import(pathToFileURL(pathResolve(root, "app/portal/admin/zoe/actions.ts")).href);
const SEC = "MS4wLjABAAAAtest_sec_uid";

for (const code of ["42P01", "PGRST205"]) {
  test(`Recruiting-Zentrale ohne 0069 (${code}): Abschnitte "not_connected", keine Ausnahme`, async () => {
    const sb = fakeClient(new Set(R0069), code);
    const view = await data.loadCentral(sb, Date.now(), null);
    assert.equal(view.profiles.state, "not_connected");
    assert.equal(view.watchlist.state, "not_connected");
    // 0068 vorhanden: LIVE-Teile bleiben lesbar
    assert.equal(view.live.connected, true);
    assert.equal(view.openChecks.state, "ok");
  });

  test(`Creator-Profil ohne 0069 (${code}): Akte "not_connected", LIVE-Teil ok`, async () => {
    const sb = fakeClient(new Set(R0069), code);
    const view = await data.loadCreatorProfile(sb, SEC, Date.now());
    assert.equal(view.akte.state, "not_connected");
    assert.equal(view.live.state, "ok");
    assert.equal(view.hints.state, "ok");
  });

  test(`Recruiting-Zentrale ohne 0068 und 0069 (${code}): alles "nicht verbunden"`, async () => {
    const sb = fakeClient(new Set([...R0069, ...L0068]), code);
    const view = await data.loadCentral(sb, Date.now(), null);
    assert.equal(view.live.connected, false);
    assert.equal(view.alerts.state, "not_connected");
    assert.equal(view.openChecks.state, "not_connected");
    assert.equal(view.profiles.state, "not_connected");
    const prof = await data.loadCreatorProfile(sb, SEC, Date.now());
    assert.equal(prof.live.state, "not_connected");
    assert.equal(prof.akte.state, "not_connected");
  });
}

for (const code of ["42P01", "PGRST202"]) {
  test(`Akte/Watchlist schreiben ohne 0069 (${code}): verstaendliche Ablehnung`, async () => {
    globalThis.__fakeSb = fakeClient(new Set(R0069), code);
    const a = await actions.saveRecruitProfile({ creatorId: SEC, status: "beobachten", note: null, expectedVersion: 0 })
      .catch((e) => ({ thrown: e }));
    // Status-Liste kann sich aendern: ungueltiger Status waere "bad_request", sonst NOT_CONNECTED
    assert.ok(!("thrown" in a), "keine Ausnahme");
    assert.equal(a.ok, false);
    const b = await actions.addWatch({ supporterId: SEC, label: null });
    assert.deepEqual([b.ok, b.message], [false, "Noch nicht eingerichtet (Migration 0069 fehlt)."]);
    const c = await actions.setWatchActive({ id: 1, active: false, expectedVersion: 1 });
    assert.deepEqual([c.ok, c.message], [false, "Noch nicht eingerichtet (Migration 0069 fehlt)."]);
  });
}

test("Akte speichern mit gueltigem Status ohne 0069: Text 'Noch nicht eingerichtet'", async () => {
  const { RECRUIT_STATUSES } = await import(pathToFileURL(pathResolve(root, "lib/recruiting/status.ts")).href);
  globalThis.__fakeSb = fakeClient(new Set(R0069), "PGRST202");
  const a = await actions.saveRecruitProfile({ creatorId: SEC, status: RECRUIT_STATUSES[0], note: null, expectedVersion: 0 });
  assert.deepEqual([a.ok, a.message], [false, "Noch nicht eingerichtet (Migration 0069 fehlt)."]);
});

test("ZOE-UI ohne 0068: Scouting meldet 'noch nicht verbunden', keine Demo-Daten", async () => {
  globalThis.__fakeSb = fakeClient(new Set(L0068), "PGRST205");
  for (const view of ["live", "master", "mine", "off"]) {
    const r = await zoe.zoeQuery({ market: "DE", view, search: "", only: false, order: "diamonds", offset: 0, limit: 24 });
    assert.equal(r.ok, false);
    assert.match(r.message, /nicht verbunden/);
  }
  const d = await zoe.zoeDecide({ id: SEC, state: "off", version: 0, market: "DE" });
  assert.deepEqual([d.ok, d.message], [false, "Noch nicht verbunden."]);
});

test("ZOE 1.1 ohne 0071: Rot speichert nichts und ruft keine globale Deaktivierung auf", async () => {
  const sb = fakeClient(new Set(["live_personal_hides", "live_hide_for_me", "live_unhide_for_me"]), "PGRST205");
  globalThis.__fakeSb = sb;
  const d = await zoe.zoeDecide({ id: SEC, state: "off", version: 0, market: "DE" });
  assert.equal(d.ok, false);
  assert.match(d.message, /Migration 0071/);
  assert.ok(!sb.calls.includes("rpc:live_decide"), "kein live_decide");
  assert.ok(!sb.calls.includes("rpc:live_hide_for_me"), "ohne Tabelle kein Schreibversuch");
});

test("ZOE 1.1 mit 0071: Rot ruft nur live_hide_for_me, nie live_decide", async () => {
  const sb = fakeClient(new Set(), "PGRST205");
  globalThis.__fakeSb = sb;
  await zoe.zoeDecide({ id: SEC, state: "off", version: 0, market: "DE" });
  assert.ok(sb.calls.includes("rpc:live_hide_for_me"));
  assert.ok(!sb.calls.includes("rpc:live_decide"));
});

test("ZOE-UI ohne 0067: Heute meldet fehlende Tabelle, keine Zahlen", async () => {
  globalThis.__fakeSb = fakeClient(new Set(B0067), "42P01");
  const r = await zoe.zoeQuery({ market: "FR", view: "today", search: "", only: false, order: "diamonds", offset: 0, limit: 24 });
  assert.equal(r.ok, false);
  assert.match(r.message, /noch nicht verbunden/);
});

test("ZOE-UI mit leeren Tabellen: leere Listen, LIVE-Zaehler unklar (null), Prognose null", async () => {
  globalThis.__fakeSb = fakeClient(new Set(), "42P01");
  const r = await zoe.zoeQuery({ market: "DE", view: "live", search: "", only: false, order: "diamonds", offset: 0, limit: 24 });
  assert.equal(r.ok, true);
  assert.equal(r.data.total, 0);
  // B3 (20.12.): ohne Feed-Stand keine 0, sondern unklar
  assert.equal(r.data.counts.live, null);
  assert.equal(r.data.summary.forecast, null);
  assert.equal(r.data.summary.bonus, null);
  assert.equal(typeof r.data.notice, "string");
});

test("ZOE-UI: ungueltige Eingaben werden abgelehnt", async () => {
  globalThis.__fakeSb = fakeClient(new Set(), "42P01");
  const q = await zoe.zoeQuery({ market: "XX", view: "live" });
  assert.equal(q.ok, false);
  const d = await zoe.zoeDecide({ id: "open:DE:123", state: "off", version: 0, market: "DE" });
  assert.equal(d.ok, false);
  assert.match(d.message, /sec_uid/);
});
