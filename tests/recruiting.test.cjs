// Tests der Recruiting-Logik ohne Netz, Datenbank oder Next-Server.
// Aufruf aus dem Projektstamm: node --test tests/recruiting.test.cjs
// (Node 24, stripTypeScriptTypes wie tests/live-selection.test.cjs)
// Nur erfundene Kennungen, keine echten Handles.

const { readFileSync } = require("node:fs");
const { stripTypeScriptTypes } = require("node:module");
const { test } = require("node:test");
const assert = require("node:assert/strict");

const code = ["lib/recruiting/status.ts", "lib/recruiting/handle.ts", "lib/recruiting/activity.ts", "lib/recruiting/hints.ts"]
  .map((p) =>
    stripTypeScriptTypes(readFileSync(p, "utf8"))
      .replace(/^import .*$/gm, "")
      .replace(/^export /gm, ""),
  )
  .join("\n");

const L = new Function(
  code +
    "\nreturn { nextProfile, transitionKind, ProfileConflict, isRecruitStatus, RECRUIT_STATUSES, NOTE_MAX," +
    " normalizeHandle, isValidHandle, tiktokProfileUrl, tiktokLiveLink, isSecUid, isCreatorKey, cleanLabel, shortId," +
    " buildSessions, windowStats, berlinDay, latestValue, latestHandle, coverageText, DAY_MS," +
    " buildHints, groupOf, supporterName, checkSummary, isPositiveCheck };",
)();

const H = 3600_000;
const now = Date.UTC(2026, 11, 19, 18, 0, 0); // 19.12.2026 19:00 Berlin

// ── Status und Versionspruefung ───────────────────────────────────────────
test("neue Akte braucht Version 0, danach zaehlt die Version hoch", () => {
  const a = L.nextProfile(null, { status: "interesting", note: "  " }, 0);
  assert.deepEqual([a.status, a.note, a.version, a.kind], ["interesting", null, 1, "new"]);
  const b = L.nextProfile(a, { status: "contacted", note: "Notiz" }, 1);
  assert.deepEqual([b.version, b.kind], [2, "forward"]);
});

test("Versionskonflikt: zweites Geraet mit alter Version scheitert", () => {
  const cur = { status: "review", note: null, version: 3 };
  assert.throws(() => L.nextProfile(cur, { status: "talk", note: null }, 2), (e) => e.code === "version_conflict");
  assert.throws(() => L.nextProfile(null, { status: "talk", note: null }, 1), (e) => e.code === "version_conflict");
  assert.throws(() => L.nextProfile(cur, { status: "talk", note: null }, 0), (e) => e.code === "version_conflict");
  assert.throws(() => L.nextProfile(cur, { status: "talk", note: null }, -1), (e) => e.code === "bad_version");
});

test("Statusuebergaenge: alle sechs erlaubt, auch zurueck; nichts unbekanntes", () => {
  assert.equal(L.RECRUIT_STATUSES.length, 6);
  for (const from of L.RECRUIT_STATUSES)
    for (const to of L.RECRUIT_STATUSES) {
      const r = L.nextProfile({ status: from, note: "x", version: 1 }, { status: to, note: from === to ? "y" : "x" }, 1);
      assert.equal(r.status, to);
    }
  assert.equal(L.transitionKind("talk", "review"), "back");
  assert.equal(L.transitionKind("review", "invited"), "forward");
  assert.equal(L.transitionKind("invited", "archived"), "archive");
  assert.equal(L.transitionKind("archived", "interesting"), "reopen");
  assert.equal(L.transitionKind("talk", "talk"), "note_only");
  for (const bad of ["neu", "Interessant", "", null, "kontaktiert", "invite"])
    assert.throws(() => L.nextProfile(null, { status: bad, note: null }, 0), (e) => e.code === "bad_status");
});

test("unveraendert und zu lange Notiz werden abgewiesen", () => {
  const cur = { status: "review", note: "a", version: 1 };
  assert.throws(() => L.nextProfile(cur, { status: "review", note: " a " }, 1), (e) => e.code === "unchanged");
  assert.throws(
    () => L.nextProfile(null, { status: "review", note: "x".repeat(L.NOTE_MAX + 1) }, 0),
    (e) => e.code === "note_too_long",
  );
  assert.equal(L.nextProfile(cur, { status: "review", note: "" }, 1).note, null, "Notiz leeren ist eine Aenderung");
});

// ── Handle- und ID-Pruefung ───────────────────────────────────────────────
test("Handle-Validierung und Link", () => {
  assert.equal(L.tiktokProfileUrl(" @Demo.Creator_1 "), "https://www.tiktok.com/@demo.creator_1");
  assert.equal(L.tiktokLiveLink("demo_x"), "https://www.tiktok.com/@demo_x/live");
  for (const bad of ["", "a", ".demo", "demo.", "x".repeat(25), "de/mo", "demo?x=1", "demo#a", "dem%2f", "javascript:alert(1)", "ä_demo", null, undefined])
    assert.equal(L.tiktokProfileUrl(bad), null, String(bad));
  assert.equal(L.normalizeHandle("@@Ab C"), "abc");
});

test("Watchlist nur mit sec_uid, Handle faellt durch", () => {
  const sec = "MS4wLjABAAAAtestOnlyFakeId_0123456789-abc";
  assert.ok(L.isSecUid(sec));
  for (const bad of ["demo.creator", "demo_creator_with_long_name", "abcdefghijklmnopqrstuvwxyz", "MS4wLjABAAAA short", "MS4w", "A".repeat(129), "MS4wLjABAAAA.dots.are.not.allowed", 42, null])
    assert.equal(L.isSecUid(bad), false, String(bad));
  assert.ok(L.isCreatorKey("SECa"));
  assert.equal(L.isCreatorKey("a b"), false);
  assert.equal(L.cleanLabel("  Fan A "), "Fan A");
  assert.equal(L.cleanLabel("x".repeat(41)), null);
  assert.equal(L.cleanLabel("a\u0007b"), null);
  assert.equal(L.shortId(sec), "MS4wLj…89-abc");
});

// ── Sitzungen und 7/30-Tage-Kennzahlen ────────────────────────────────────
const row = (o = {}) => ({
  market: "DE",
  roomId: "100",
  startedAt: now - 2 * H,
  firstSeenAt: now - 1.5 * H,
  status: "ended",
  statusAt: now - H,
  measuredAt: now - 1.1 * H,
  observedSince: now - 2 * H,
  likes: 500,
  diamonds: 0,
  viewersTotal: 30,
  followerCount: 1200,
  handle: "demo.a",
  handleSeenAt: now - H,
  ...o,
});

test("Sichtungen sind keine eigenen Sitzungen; DE+FR desselben Raums = eine Sitzung", () => {
  const rows = [row(), row({ market: "FR" }), row({ roomId: "101", startedAt: now - 30 * H, statusAt: now - 28 * H, measuredAt: now - 28.5 * H })];
  const s = L.buildSessions(rows, now);
  assert.equal(s.length, 2);
  assert.deepEqual(s[0].markets, ["DE", "FR"]);
  const w = L.windowStats(s, now, 7, now - 20 * L.DAY_MS, 250);
  assert.equal(w.sessions, 2, "250 Sichtungen aendern die Sitzungszahl nicht");
  assert.equal(w.sightings, 250);
});

test("7/30 Tage: Fenster, aktive Berliner Tage, Likes mit fehlenden Werten", () => {
  const rows = [
    row({ roomId: "1", startedAt: now - 2 * H }),
    row({ roomId: "2", startedAt: now - 5 * H, likes: null }),
    row({ roomId: "3", startedAt: now - 3 * L.DAY_MS, likes: 0 }),
    row({ roomId: "4", startedAt: now - 20 * L.DAY_MS, likes: 100 }),
    row({ roomId: "5", startedAt: now - 40 * L.DAY_MS }),
  ];
  const s = L.buildSessions(rows, now);
  const w7 = L.windowStats(s, now, 7, now - 60 * L.DAY_MS);
  assert.deepEqual([w7.sessions, w7.activeDays, w7.likesSum, w7.likesMissing, w7.partialWindow], [3, 2, 500, 1, false]);
  const w30 = L.windowStats(s, now, 30, now - 60 * L.DAY_MS);
  assert.deepEqual([w30.sessions, w30.activeDays, w30.likesSum], [4, 3, 600]);
  assert.equal(L.windowStats(s, now, 7, now - 60 * L.DAY_MS).coverageFrom, now - 7 * L.DAY_MS);
});

test("Abdeckung: Erfassung erst seit 10 Tagen -> 30-Tage-Fenster nur teilweise", () => {
  const s = L.buildSessions([row()], now);
  const w = L.windowStats(s, now, 30, now - 10 * L.DAY_MS);
  assert.equal(w.partialWindow, true);
  assert.equal(w.coverageFrom, now - 10 * L.DAY_MS);
  assert.match(L.coverageText(w, () => "09.12."), /mindestens, beobachtet erst seit 09\.12\./);
  const none = L.windowStats([], now, 7, null);
  assert.equal(none.connected, false);
  assert.equal(L.coverageText(none, () => "x"), "Noch nicht verbunden");
  const zero = L.windowStats([], now, 7, now - 60 * L.DAY_MS);
  assert.deepEqual([zero.connected, zero.sessions, zero.likesSum], [true, 0, null], "echte Null, Likes fehlen");
});

test("Berliner Tagesgrenze mit Winterzeit (23:30 UTC = naechster Tag)", () => {
  assert.equal(L.berlinDay(Date.UTC(2026, 11, 18, 23, 30)), "2026-12-19");
  assert.equal(L.berlinDay(Date.UTC(2026, 6, 18, 22, 30)), "2026-07-19", "Sommerzeit");
  const s = L.buildSessions(
    [row({ roomId: "a", startedAt: Date.UTC(2026, 11, 18, 22, 30) }), row({ roomId: "b", startedAt: Date.UTC(2026, 11, 18, 23, 30) })],
    now,
  );
  assert.equal(L.windowStats(s, now, 7, 0).activeDays, 2);
});

test("Start unbekannt: erste Sichtung nur Einordnung, keine Dauer", () => {
  const [s] = L.buildSessions([row({ startedAt: null })], now);
  assert.equal(s.startKnown, false);
  assert.equal(s.start, now - 1.5 * H);
  assert.equal(s.minDurationMs, null);
  assert.equal(s.diamondsPartial, true);
  assert.equal(L.windowStats([s], now, 7, 0).startUnknown, 1);
});

test("Zustand: beendet bleibt beendet, alte LIVE-Meldung ist offen, frische laeuft", () => {
  const [ended] = L.buildSessions([row()], now);
  assert.equal(ended.state, "ended");
  assert.equal(ended.minDurationMs, 0.9 * H, "Dauer mindestens bis zur letzten Messung");
  const [stale] = L.buildSessions([row({ status: "live", statusAt: now - 20 * 60_000 })], now);
  assert.equal(stale.state, "open");
  const [live] = L.buildSessions([row({ status: "live", statusAt: now - 60_000 })], now);
  assert.deepEqual([live.state, live.minDurationMs], ["live", 2 * H]);
  const [err] = L.buildSessions([row({ status: "error", statusAt: now - 60_000 })], now);
  assert.equal(err.state, "open", "Fehler ist nicht offline");
});

test("Follower und Handle: neuester Wert gewinnt, fehlend bleibt null", () => {
  const rows = [row({ followerCount: 10, measuredAt: now - 5 * H }), row({ roomId: "2", followerCount: null, measuredAt: now - H, handle: "neu.name", handleSeenAt: now })];
  assert.deepEqual(L.latestValue(rows, (r) => r.followerCount), { value: 10, at: now - 5 * H });
  assert.equal(L.latestHandle(rows).handle, "neu.name");
  assert.deepEqual(L.latestValue([], (r) => r.followerCount), { value: null, at: null });
});

// ── Hinweise und Pruefungen ───────────────────────────────────────────────
const ev = (o = {}) => ({
  eventId: "g:1",
  market: "DE",
  roomId: "100",
  kind: "gift",
  at: now - H,
  recipientRole: "host",
  giftName: "Rose",
  giftCount: 3,
  final: true,
  realtime: true,
  supporterRef: "wl:7",
  ...o,
});

test("Hinweise: Host, Gast, unbekannt getrennt; Besuch ist kein Geschenk", () => {
  const watch = new Map([[7, { id: 7, label: "Fan A", activatedAt: now - 2 * H, active: true }]]);
  const h = L.buildHints(
    [
      ev(),
      ev(), // Duplikat
      ev({ eventId: "g:2", recipientRole: "guest", at: now - 30 * 60_000 }),
      ev({ eventId: "g:3", recipientRole: "", at: now - 20 * 60_000 }),
      ev({ eventId: "v:1", kind: "visit", at: now - 10 * 60_000 }),
      ev({ eventId: "a:1", kind: "agency_hint", at: now - 5 * 60_000 }),
      ev({ eventId: "g:4", at: now - 3 * H }), // vor Aktivierung
      ev({ eventId: "g:5", at: now + 60_000 }), // Zukunft
      ev({ eventId: "g:6", supporterRef: null }),
    ],
    watch,
    now,
  );
  assert.deepEqual(h.map((x) => x.group), ["agency", "visit", "unknown", "guest", "host", "host"]);
  assert.equal(h[1].giftName, null, "Besuch ohne Geschenkdaten");
  assert.equal(h[4].supporter, "Fan A");
  assert.equal(h[5].beforeActivation, true);
  assert.equal(L.groupOf("gift", "unknown"), "unknown", "unbekannt nie automatisch Host");
  assert.equal(L.supporterName("wl:99", new Map()).name, "Watchlist #99");
  // Watchlist nicht lesbar: Aktivierung unbekannt (null), nie stillschweigend "danach"
  const blind = L.buildHints([ev({ eventId: "g:9", at: now - 3 * H })], null, now);
  assert.deepEqual([blind[0].beforeActivation, blind[0].supporter], [null, "Watchlist #7"]);
  assert.equal(L.buildHints([ev({ eventId: "g:8", supporterRef: "h:abcdef12" })], watch, now)[0].beforeActivation, null);
  // fehlgeschlagene Sichtungszaehlung bleibt null
  assert.equal(L.windowStats([], now, 7, 0, null).sightings, null);
  assert.equal(L.supporterName("h:0123456789", new Map()).name, "Markiert #012345");
});

test("Pruefung: unbekannt, Fehler, alt, anderer Raum und Widerspruch bleiben getrennt", () => {
  const c = (o = {}) => ({ market: "DE", roomId: "100", result: "eligible", at: now - 60_000, ...o });
  const ttl = 5 * 60_000;
  assert.equal(L.isPositiveCheck(L.checkSummary([c()], "DE", "100", now, ttl)), true);
  assert.equal(L.checkSummary([], "DE", "100", now, ttl).state, "missing");
  assert.equal(L.checkSummary([c({ market: "FR" })], "DE", "100", now, ttl).state, "missing");
  assert.equal(L.checkSummary([c({ result: "unknown" })], "DE", "100", now, ttl).state, "unknown");
  assert.equal(L.checkSummary([c({ result: "error" })], "DE", "100", now, ttl).state, "error");
  assert.equal(L.checkSummary([c({ result: "not_eligible" })], "DE", "100", now, ttl).state, "not_eligible");
  const old = L.checkSummary([c({ at: now - 10 * 60_000 })], "DE", "100", now, ttl);
  assert.deepEqual([old.state, old.stale, L.isPositiveCheck(old)], ["eligible", true, false]);
  assert.equal(L.isPositiveCheck(L.checkSummary([c({ roomId: "999" })], "DE", "100", now, ttl)), false);
  assert.equal(L.checkSummary([c(), c({ result: "not_eligible" })], "DE", "100", now, ttl).state, "conflict");
  assert.equal(L.checkSummary([c({ result: "error", at: now - 2 * 60_000 }), c()], "DE", "100", now, ttl).state, "eligible", "neueste zaehlt");
});
