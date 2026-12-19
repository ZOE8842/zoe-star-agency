// Tests der LIVE-Raster-Logik ohne Netz, Datenbank oder Next-Server.
// Aufruf aus dem Projektstamm: node --test tests/live-selection.test.cjs
// (Node 24, nutzt stripTypeScriptTypes aus node:module wie portal-pause.test.cjs)
//
// Die ersten zehn Tests sind die Faelle aus ZOE-LIVE/selection.test.mjs
// (Referenz), danach die Zusatzfaelle aus dem Auftrag vom 19.12.2026.

const { readFileSync } = require("node:fs");
const { stripTypeScriptTypes } = require("node:module");
const { test } = require("node:test");
const assert = require("node:assert/strict");

const code = ["lib/live/selection.ts", "lib/live/view.ts"]
  .map((p) =>
    stripTypeScriptTypes(readFileSync(p, "utf8"))
      .replace(/^import .*$/gm, "")
      .replace(/^export /gm, ""),
  )
  .join("\n");

const L = new Function(
  code +
    "\nreturn { select, signals, validateTake, nextDecision, TakeError, DecisionConflict," +
    " formatCount, formatDuration, tiktokLiveUrl, sourceState, emptyText, BOARD_ROOM_TTL_MS, teamFreshness, TEAM_STALE_MS };",
)();
const { select, signals, validateTake, nextDecision } = L;

const now = 1783000000000;
const r = { id: "a", market: "DE", room: "R", live: true, at: now, start: now - 600000, diamonds: 42 };
const c = { id: "a", market: "DE", room: "R", eligible: true, at: now };
const ctx = { master: new Set(["a"]), roster: new Map(), blocked: new Set(), decided: new Set(), rooms: [r], checks: [c], now, market: "DE" };
const result = (opts) => select({ ...ctx, ...opts });
const empty = (opts) => assert.deepEqual(result(opts).scout, []);

// ── Referenzfaelle (selection.test.mjs) ───────────────────────────────────
test("scout has no supporter prerequisite", () => assert.equal(result({}).scout.length, 1));
test("unknown, stale or other market eligibility", () => {
  for (const checks of [[], [{ ...c, at: now - 300001 }], [{ ...c, market: "FR" }], [{ ...c, room: "Y" }], [{ ...c, eligible: null }]])
    assert.equal(result({ checks }).pending.length, 1);
});
test("later offline wins", () => empty({ rooms: [{ ...r, at: now - 1 }, { ...r, live: false }] }));
test("stale or future LIVE", () => {
  for (const at of [now - 90001, now + 1]) empty({ rooms: [{ ...r, at }] });
});
test("conflicting check fails closed", () => empty({ checks: [c, { ...c, eligible: false }] }));
test("creator remains excluded across rooms", () => {
  for (const k of ["blocked", "decided"]) empty({ [k]: new Set(["a"]) });
});
test("team does not need free status", () => {
  const x = result({ checks: [], master: new Set(), roster: new Map([["a", "DE"]]) });
  assert.equal(x.team.length, 1);
  assert.equal(x.scout.length, 0);
  empty({ roster: new Map([["a", "FR"]]) });
});
test("take requires both new checks", () => {
  assert.equal(validateTake(ctx, r, now).creator, "a");
  for (const opt of [{ rooms: [{ ...r, at: now - 1 }] }, { checks: [{ ...c, at: now - 1 }] }, { decided: new Set(["a"]) }])
    assert.throws(() => validateTake({ ...ctx, ...opt }, r, now));
});
const g = { market: "DE", room: "R", at: now - 1, sender: "bob", recipient: "a", eventId: "g", count: 3, kind: "gift", final: true, realtime: true };
const sig = (e, s = result({}).scout[0]) => signals(s, e, new Set(["bob"]), now, now - 30000);
test("visits, guest gifts and replay never alert", () => {
  for (const f of [{ kind: "visit" }, { recipient: "guest" }, { recipient: null }, { realtime: false }, { at: now - 31000 }, { final: false }, { market: "FR" }, { room: "other" }])
    assert.equal(sig([{ ...g, ...f }]).alertKey, null);
});
test("dedupe and recheck after support", () => {
  assert.equal(sig([g, g]).hints.length, 1);
  assert.ok(sig([g]).alertKey);
  assert.equal(sig([g], { ...r, checked: now - 2 }).needsCheck, true);
  assert.equal(sig([g], r).alertKey, null);
});

// ── Zusatzfaelle ──────────────────────────────────────────────────────────
test("Fehler ist nicht offline: unklarer Raum bleibt sichtbar, Quelle nicht erreichbar", () => {
  const x = result({ rooms: [{ ...r, at: now - 1 }, { ...r, live: null }] });
  assert.equal(x.scout.length, 0);
  assert.equal(x.unclear.length, 1, "Fehler-Status landet in unclear, nicht beendet");
  const health = [{ service: "scout_feed", market: "DE", state: "error", lastSuccessAt: now - 60000, lastErrorAt: now - 1000, lastErrorKind: "timeout" }];
  const state = L.sourceState(health, "scout_feed", "DE", now);
  assert.equal(state, "unreachable");
  assert.doesNotMatch(L.emptyText(state, "scout"), /Niemand/);
  assert.equal(L.sourceState([], "scout_feed", "DE", now), "not_connected");
  assert.equal(L.sourceState([{ ...health[0], state: "blocked" }], "scout_feed", "DE", now), "blocked");
  const ok = [{ ...health[0], state: "ok", lastErrorAt: null }];
  assert.match(L.emptyText(L.sourceState(ok, "scout_feed", "DE", now), "scout"), /Niemand/);
});

test("Doppeltes Ereignis ergibt genau einen Alarm", () => {
  // gleiche Serie zweimal geliefert (z. B. nach Wiederverbindung) und zweiter Lauf
  const keys = new Set([sig([g]).alertKey, sig([g, { ...g }]).alertKey, sig([g, { ...g, at: now - 2 }]).alertKey]);
  assert.equal(keys.size, 1);
  assert.equal(sig([g, { ...g }]).hints.length, 1);
  // zweite, andere Serie im selben Raum: derselbe Alarm-Schluessel (Markt+Creator+Raum+Start)
  assert.equal(sig([g, { ...g, eventId: "g2" }]).alertKey, sig([g]).alertKey);
});

test("Geschenk an unbekannt loest keinen Alarm aus, bleibt aber Hinweis", () => {
  for (const recipient of [null, "", "  "]) {
    const x = sig([{ ...g, recipient }]);
    assert.equal(x.alertKey, null);
    assert.equal(x.needsCheck, false);
    assert.equal(x.hints[0].role, "unknown");
  }
  // nicht markierter Absender: gar kein Hinweis
  assert.equal(signals(result({}).scout[0], [{ ...g, sender: "x" }], new Set(["bob"]), now, now - 30000).hints.length, 0);
});

test("Ruecknahme: Gruen, Rueckgaengig, erneut moeglich; Doppelklick und alte Version scheitern", () => {
  const green = nextDecision(null, "green", 0);
  assert.deepEqual(green, { state: "green", version: 1 });
  // Doppelklick mit derselben gesehenen Version
  assert.throws(() => nextDecision(green, "green", 0), /already_decided/);
  // paralleles Rot auf anderem Geraet
  assert.throws(() => nextDecision(green, "red", 1), /already_decided/);
  const undone = nextDecision(green, "undo", 1);
  assert.deepEqual(undone, { state: "withdrawn", version: 2 });
  // veraltete Ruecknahme (Geraet kennt noch Version 1)
  assert.throws(() => nextDecision(undone, "undo", 1), /nothing_to_undo/);
  assert.throws(() => nextDecision(undone, "red", 1), /version_conflict/);
  assert.deepEqual(nextDecision(undone, "red", 2), { state: "red", version: 3 });
  // nach Ruecknahme erscheint der Creator wieder im Raster
  empty({ decided: new Set(["a"]) });
  assert.equal(result({ decided: new Set() }).scout.length, 1);
});

test("Uebernehmen ohne frische Pruefung nach Anforderung wird mit Grund abgelehnt", () => {
  const requestTime = now - 10;
  const stale = { ...ctx, checks: [{ ...c, at: now - 20 }] };
  try {
    validateTake(stale, r, requestTime);
    assert.fail("haette abgelehnt werden muessen");
  } catch (e) {
    assert.equal(e.reason, "not_fresh");
  }
  assert.throws(() => validateTake(ctx, r, now + 1), (e) => e.reason === "bad_request_time");
});

test("Sortierung: echte 0 vor fehlendem Wert, Anzeige 0 gegen –", () => {
  const rooms = [
    { ...r, id: "n", diamonds: null },
    { ...r, id: "z", diamonds: 0 },
    { ...r, id: "b", diamonds: 900 },
  ];
  const master = new Set(["n", "z", "b"]);
  const checks = ["n", "z", "b"].map((id) => ({ ...c, id }));
  assert.deepEqual(result({ rooms, master, checks }).scout.map((s) => s.id), ["b", "z", "n"]);
  assert.equal(L.formatCount(0), "0");
  assert.equal(L.formatCount(null), "–");
  assert.equal(L.formatCount(undefined), "–");
  assert.equal(L.formatCount(12800), "12,8k");
  assert.equal(L.formatDuration(52 * 60000), "52m");
});

test("TikTok-Link nur fuer gueltige Handles", () => {
  assert.equal(L.tiktokLiveUrl("@Demo.Name_1"), "https://www.tiktok.com/@demo.name_1/live");
  for (const bad of ["", "a", "x/../y", "javascript:alert(1)", "name?x=1", "a".repeat(25), ".dot"])
    assert.equal(L.tiktokLiveUrl(bad), null, bad);
});

test("Anzeige-Frist: Feed-Takt von 5 Minuten haelt den Raum im Raster", () => {
  const rooms = [{ ...r, at: now - 5 * 60000 }];
  assert.equal(select({ ...ctx, rooms, checks: [{ ...c, at: now - 60000 }], roomTTL: L.BOARD_ROOM_TTL_MS, checkTTL: 300000 }).scout.length, 1);
  assert.equal(result({ rooms }).scout.length, 0, "Referenzfrist 90 s bleibt fuer Tests/Uebernahme");
});

test("Team laut Backstage: ueber 75 Minuten = Stand veraltet, Ausfall nicht = niemand LIVE", () => {
  assert.equal(L.teamFreshness(now - 74 * 60000, now), "live");
  assert.equal(L.teamFreshness(now - 76 * 60000, now), "stale");
  assert.equal(L.teamFreshness(null, now), "none");
  assert.equal(L.teamFreshness(now + 10 * 60000, now), "stale");
  // Scrape um 15:03 ausgefallen: Fehler nach letztem Erfolg → nicht erreichbar
  const h = [{ service: "backstage_overview", market: "DE", state: "error", lastSuccessAt: now - 80 * 60000, lastErrorAt: now - 5 * 60000, lastErrorKind: "chrome_timeout" }];
  const st = L.sourceState(h, "backstage_overview", "DE", now, L.TEAM_STALE_MS);
  assert.equal(st, "unreachable");
  assert.doesNotMatch(L.emptyText(st, "team"), /Niemand/);
  // nur alter Erfolg ohne Fehler → veraltet
  assert.equal(L.sourceState([{ ...h[0], state: "ok", lastErrorAt: null }], "backstage_overview", "DE", now, L.TEAM_STALE_MS), "stale");
});
test("Trigger-Ereignis exakt wie signals: realtime:false verdraengt keinen gueltigen Trigger", () => {
  const late = { ...g, eventId: "late", at: now - 1, realtime: false };
  const ok = { ...g, eventId: "ok", at: now - 5 };
  const x = sig([ok, late]);
  assert.equal(x.triggerEventId, "ok");
  assert.ok(x.alertKey);
  assert.equal(sig([late]).triggerEventId, null);
  // Geschenk an Gast oder unbekannt ist nie Trigger
  assert.equal(sig([{ ...g, recipient: "guest" }]).triggerEventId, null);
  assert.equal(sig([{ ...g, recipient: null }]).triggerEventId, null);
});test("GELB 2: spaeterer ok-Bericht nach Ausfall gilt als erholt (last_ok_at > last_error_at)", () => {
  // Nachgestellt wie im Test 19.12.: Daten 20:55, Fehlerbericht 20:56:58, ok-Bericht 21:00:57
  const t = (hhmmss) => Date.parse(`2026-12-19T${hhmmss}Z`);
  const nowT = t("21:01:30");
  const base = { service: "backstage_overview", market: "FR", lastSuccessAt: t("20:55:30"), lastErrorAt: t("20:56:58"), lastErrorKind: "file_missing" };
  // Fehlerbericht selbst: nicht erreichbar
  assert.equal(L.sourceState([{ ...base, state: "error", reportedAt: t("20:56:58") }], "backstage_overview", "FR", nowT, L.TEAM_STALE_MS), "unreachable");
  // Spaeterer ok-Bericht, Datenzeit liegt aber vor dem Fehler: trotzdem erholt
  assert.equal(L.sourceState([{ ...base, state: "ok", reportedAt: t("21:00:57") }], "backstage_overview", "FR", nowT, L.TEAM_STALE_MS), "ok");
  // degraded ohne eigenen Fehler (Stand > 45 min) zaehlt ebenfalls als fehlerfreier Bericht
  assert.equal(L.sourceState([{ ...base, state: "degraded", reportedAt: t("21:00:57") }], "backstage_overview", "FR", nowT, L.TEAM_STALE_MS), "ok");
  // ok-Bericht ohne reported_at (alte Zeilen): wie bisher nicht erreichbar
  assert.equal(L.sourceState([{ ...base, state: "ok" }], "backstage_overview", "FR", nowT, L.TEAM_STALE_MS), "unreachable");
  // Bericht traegt selbst den Fehler (last_error_at == reported_at): kein Erholungsfall
  assert.equal(L.sourceState([{ ...base, state: "degraded", lastErrorAt: t("21:00:57"), reportedAt: t("21:00:57") }], "backstage_overview", "FR", nowT, L.TEAM_STALE_MS), "unreachable");
  // erholt, aber Datenstand zu alt: veraltet statt ok
  assert.equal(L.sourceState([{ ...base, state: "ok", reportedAt: t("21:00:57") }], "backstage_overview", "FR", t("22:20:00"), L.TEAM_STALE_MS), "stale");
  // Feed: Erholung mit Datenzeit nach dem Fehler bleibt ok
  const feed = { service: "scout_feed", market: "DE", state: "ok", lastSuccessAt: t("21:00:20"), lastErrorAt: t("20:56:58"), lastErrorKind: "feed_file_missing", reportedAt: t("21:00:57") };
  assert.equal(L.sourceState([feed], "scout_feed", "DE", nowT), "ok");
});
