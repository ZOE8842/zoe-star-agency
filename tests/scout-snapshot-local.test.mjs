// Tests des lokalen Snapshot-Builders (tools/scout-snapshot-local.mjs) mit
// synthetischen Daten. Kein Netz, keine Datenbank, keine Drive-Dateien.
// Aufruf aus dem Projektstamm: node --test tests/scout-snapshot-local.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  berlinToUtcMs,
  buildSnapshots,
  countMarket,
  currentRooms,
  currentWindow,
  deriveFeedHealth,
  FeedError,
  indexMaster,
  liveDiamonds,
  measureCadence,
  parseFeedText,
  parseOverview,
  parseScoutLog,
  inviteClass,
  parseBackstageState,
  creatorInvite,
  inviteSummary,
  inviteCounts,
  pathsFromEnv,
  talentsucheChecks,
  PATHS,
} from "../tools/scout-snapshot-local.mjs";

const line = (o) => JSON.stringify(o) + "\r\n";
const sighting = (patch = {}) => ({
  seen_at: "2026-12-19T19:30:19",
  username: "anna.live",
  room_id: "7400000000000000001",
  sec_uid: "MS4wLjABAAAA_anna",
  zuschauer: 42,
  channel: 86,
  ...patch,
});
const master = (rows) => indexMaster({ rows });
const noOwn = { DE: { handles: new Set(), overview: null }, FR: { handles: new Set(), overview: null } };

// ── Zeitzone ────────────────────────────────────────────────────────────────

test("Zeitzone: Winterzeit, Sommerzeit, Mikrosekunden, Zone, ungueltig", () => {
  assert.equal(berlinToUtcMs("2026-12-19T19:30:19").ms, Date.parse("2026-12-19T18:30:19Z"));
  assert.equal(berlinToUtcMs("2026-07-01T12:00:00").ms, Date.parse("2026-07-01T10:00:00Z"));
  assert.equal(berlinToUtcMs("2026-12-19T18:59:00.878439").ms, Date.parse("2026-12-19T17:59:00.878Z"));
  assert.equal(berlinToUtcMs("2026-12-19T00:00:00").ms, Date.parse("2026-12-18T23:00:00Z"));
  assert.equal(berlinToUtcMs("2026-12-19T18:00:00Z").ms, Date.parse("2026-12-19T18:00:00Z"));
  for (const bad of ["2026-02-30T10:00:00", "2026-12-19T24:00:00", "19.12.2026 19:30", "", null]) {
    assert.throws(() => berlinToUtcMs(bad), FeedError);
  }
});

test("Zeitzone: Zeitumstellung Maerz (Luecke) und Oktober (doppelt)", () => {
  // 29.03.2026 02:30 gibt es in Berlin nicht
  assert.throws(() => berlinToUtcMs("2026-03-29T02:30:00"), FeedError);
  // 25.10.2026 02:30 gibt es zweimal → frueherer Zeitpunkt (MESZ), markiert
  const t = berlinToUtcMs("2026-10-25T02:30:00");
  assert.equal(t.ambiguous, true);
  assert.equal(t.ms, Date.parse("2026-10-25T00:30:00Z"));
  assert.equal(berlinToUtcMs("2026-10-25T03:30:00").ambiguous, false);
});

// Hotfix 7.1.10 (Nesip 23.12.2026): 24 Std. Betrieb, ein Fenster 00-00 ueber den ganzen Berliner Tag
test("Feed-Fenster Dauerbetrieb: jede Uhrzeit im Fenster, auch bei Zeitumstellung", () => {
  const w = currentWindow(Date.parse("2026-12-19T18:31:00Z")); // 19:31 Berlin
  assert.equal(w.label, "0-00");
  assert.equal(w.from, Date.parse("2026-12-18T23:00:00Z"));
  assert.equal(w.to, Date.parse("2026-12-19T23:00:00Z"));
  for (const s of ["2026-12-19T23:00:00Z", "2026-12-20T00:59:00Z", "2026-12-20T01:00:00Z", "2026-12-20T04:00:00Z",
    "2026-12-20T06:59:00Z", "2026-12-20T07:00:00Z", "2026-12-19T22:59:59Z",
    "2026-03-29T00:59:00Z", "2026-03-29T01:00:00Z", "2026-03-29T01:30:00Z", // Sommerzeit-Beginn (02:00 faellt aus)
    "2026-10-25T00:30:00Z", "2026-10-25T01:30:00Z", "2026-10-25T02:30:00Z"]) { // Sommerzeit-Ende (doppelte Stunde)
    assert.notEqual(currentWindow(Date.parse(s)), null, s);
  }
  // Umstellungstage: Fenster 23 bzw. 25 Stunden lang
  const m = currentWindow(Date.parse("2026-03-29T10:00:00Z"));
  assert.equal(m.to - m.from, 23 * 3_600_000);
  const o = currentWindow(Date.parse("2026-10-25T10:00:00Z"));
  assert.equal(o.to - o.from, 25 * 3_600_000);
});

// ── Kaputte Zeilen ──────────────────────────────────────────────────────────

test("Feed: CRLF und BOM ok, kaputte Zeilen werden uebersprungen und gezaehlt, letzte unvollstaendige ignoriert", () => {
  const ok = parseFeedText("\uFEFF" + line(sighting()) + "\r\n" + line(sighting({ room_id: "7400000000000000002" })));
  assert.equal(ok.rows.length, 2);
  assert.equal(ok.skipped, 0);
  assert.equal(ok.tailPending, false);
  assert.equal(ok.rows[0].at, Date.parse("2026-12-19T18:30:19Z"));
  assert.equal(ok.rows[0].eyes, 42);
  assert.equal(ok.rows[0].room_id, "7400000000000000001"); // lange ID bleibt String
  // jede kaputte Zeile: uebersprungen, die gute Zeile davor bleibt
  const broken = [
    "{\n",
    line(sighting({ room_id: 7400000000000000001 })),
    line(sighting({ sec_uid: "" })),
    line(sighting({ username: "bad name!" })),
    line(sighting({ seen_at: undefined })),
    line(sighting({ seen_at: "2026-03-29T02:30:00" })),
    "[1,2]\n",
  ];
  for (const bad of broken) {
    const r = parseFeedText(line(sighting()) + bad + line(sighting({ room_id: "5" })));
    assert.deepEqual([r.rows.length, r.skipped, r.tailPending], [2, 1, false]);
  }
  // Gruende ohne Rohdaten
  const r = parseFeedText(line(sighting()) + line(sighting({ username: "secret/handle" })) + "{\n");
  assert.deepEqual(r.reasons, { "Feld username fehlt oder ungültig": 1, "Zeile kein gültiges JSON": 1 });
  assert(!JSON.stringify(r.reasons).includes("secret"));
  // letzte Zeile ohne Zeilenende (Schreibvorgang): ignoriert, NICHT gezaehlt, naechstes Lesen holt sie
  const partial = line(sighting()) + '{"seen_at":"2026-12-19T19:35:';
  const p = parseFeedText(partial);
  assert.deepEqual([p.rows.length, p.skipped, p.tailPending], [1, 0, true]);
  const complete = parseFeedText(line(sighting()) + line(sighting({ seen_at: "2026-12-19T19:35:19", room_id: "6" })));
  assert.deepEqual([complete.rows.length, complete.skipped, complete.tailPending], [2, 0, false]);
  // auch eine vollstaendige JSON-Zeile ohne Zeilenende wartet auf das Zeilenende
  assert.equal(parseFeedText(line(sighting()) + JSON.stringify(sighting({ room_id: "7" }))).rows.length, 1);
  // seen_at_utc (Herzschlag-Patch) hat Vorrang
  const u = parseFeedText(line(sighting({ seen_at_utc: "2026-12-19T18:30:19Z", seen_at: "2026-12-19T19:30:19" })));
  assert.equal(u.rows[0].at, Date.parse("2026-12-19T18:30:19Z"));
});

test("Uebersprungene Zeilen bis zur Antwort sichtbar, Stand bleibt nutzbar", async () => {
  const at = Date.parse("2026-12-19T18:30:19Z");
  const parsed = parseFeedText(line(sighting()) + "{\n" + "kaputt\n");
  const s = buildSnapshots({ feedRows: parsed.rows, master: master([["anna.live", "de", true, ""]]), own: noOwn, feedSkipped: parsed.skipped, feedHealth: { ok: true, at, state: "ok" } });
  assert.equal(s.DE.feed.skipped, 2);
  assert.equal(s.DE.scope, "im Feed gesichtet (heute/gestern)");
  const c = await countMarket(s, "DE", { now: at + 60_000, liveMs: 360_000 });
  assert.deepEqual([c.sourceOK, c.pending, c.feedSkipped, c.feedState], [true, 1, 2, "ok"]);
});

// ── Herzschlag aus dem Scout-Log ────────────────────────────────────────────

const LOG = [
  "[19.12.2026 13:55:01,09] scout_fetch.py --calls 20 ",
  "[SKIP] Scout inaktiv: außerhalb Scout-Fenster (13:55, Fenster: 07-12 / 14-16 / 18-00 / 02-03)",
  "[19.12.2026 13:55:01,23] Exit: 0 ",
  "[19.12.2026 15:00:01,00] scout_fetch.py --calls 20 ",
  "Traceback (most recent call last):",
  "OSError: [WinError 1450] Nicht genügend Systemressourcen",
  "[19.12.2026 15:00:03,04] Exit: 1 ",
  "[19.12.2026 19:30:01,58] scout_fetch.py --calls 20 ",
  "[1/3] 20 Feed-Calls auf channel_id=86…",
  "  [feed-live] 140 Raeume mitgeschrieben",
  "[19.12.2026 19:31:28,30] Exit: 0 ",
  "[19.12.2026 19:35:01,59] scout_fetch.py --calls 20 ",
  "  Call 1 FAIL: timeout",
  "[19.12.2026 19:35:03,00] Exit: 0 ",
  "[19.12.2026 19:40:01,58] scout_fetch.py --calls 20 ",
  "  [feed-live] 180 Raeume mitgeschrieben",
].join("\r\n");

test("Scout-Log: Laeufe, Fenster-SKIP, Ausfall, laufender Lauf, einstellige Stunde", () => {
  const runs = parseScoutLog(LOG + "\r\n[20.12.2026  0:00:01,43] scout_fetch.py --calls 20 \r\n[SKIP] Scout inaktiv: PAUSE.txt aktiv\r\n[20.12.2026  0:00:01,65] Exit: 0 ");
  assert.deepEqual(runs.map((r) => r.state), ["outside_window", "failure", "ok", "failure", "ok", "paused"]);
  assert.equal(runs[0].start, Date.parse("2026-12-19T12:55:01.090Z"));
  assert.equal(runs[2].rooms, 140);
  assert.equal(runs[5].start, Date.parse("2026-12-19T23:00:01.430Z")); // " 0:00" = 00:00 Berlin
});

test("Feed-Gesundheit: ok, Ausfall, ausserhalb Fenster, pausiert, ohne Log", () => {
  const runs = parseScoutLog(LOG);
  const rows = parseFeedText(line(sighting({ seen_at: "2026-12-19T19:30:19" })) + line(sighting({ seen_at: "2026-12-19T19:40:19", room_id: "2" }))).rows;
  const t = (s) => Date.parse(s);
  // 19:41: letzter Lauf hat geschrieben (Exit fehlt noch) → ok, at = Schreibzeit 19:40:19
  let h = deriveFeedHealth({ runs, feedRows: rows, now: t("2026-12-19T18:41:00Z") });
  assert.deepEqual([h.state, h.ok, h.at], ["ok", true, t("2026-12-19T18:40:19Z")]);
  // 19:36: letzter abgeschlossener Lauf 19:35 ohne Feed-Zeilen → Ausfall, at = letzter Erfolg 19:30:19
  h = deriveFeedHealth({ runs: runs.slice(0, 4), feedRows: rows.slice(0, 1), now: t("2026-12-19T18:36:00Z") });
  assert.deepEqual([h.state, h.ok, h.at], ["failure", false, t("2026-12-19T18:30:19Z")]);
  // 19:55 im Fenster 18-00, seit > 6 min kein Lauf im Log → Ausfall
  h = deriveFeedHealth({ runs, feedRows: rows, now: t("2026-12-19T18:55:00Z") });
  assert.deepEqual([h.state, h.ok], ["failure", false]);
  // Dauerbetrieb: ein Fenster-SKIP im Log ist ein Ausfall, keine geplante Ruhe
  h = deriveFeedHealth({ runs: runs.slice(0, 1), feedRows: [], now: t("2026-12-19T12:56:00Z") });
  assert.deepEqual([h.state, h.ok], ["failure", false]);
  // nachts (00:30, 03:30, 05:00, 08:05 Berlin) ohne Lauf im Log: immer Ausfall
  for (const s of ["2026-12-19T23:30:00Z", "2026-12-20T02:30:00Z", "2026-12-20T04:00:00Z", "2026-12-20T07:05:00Z"]) {
    assert.equal(deriveFeedHealth({ runs, feedRows: rows, now: t(s) }).state, "failure", s);
  }
  // Pause
  const paused = parseScoutLog("[19.12.2026 19:45:01,00] scout_fetch.py --calls 20\n[SKIP] Scout inaktiv: Pause bis 22:00\n[19.12.2026 19:45:01,10] Exit: 0\n");
  assert.equal(deriveFeedHealth({ runs: paused, feedRows: rows, now: t("2026-12-19T18:46:00Z") }).state, "paused");
  // Datei aelter als der angeblich geschriebene Lauf → nicht vertrauen
  h = deriveFeedHealth({ runs, feedRows: rows, now: t("2026-12-19T18:41:00Z"), feedMtime: t("2026-12-19T18:20:00Z") });
  assert.equal(h.state, "failure");
  // API-Fehler im ersten Call: "0 Raeume mitgeschrieben" + Exit 0 ist KEIN Erfolg (Codex-Befund)
  const api = parseScoutLog(LOG + "\n[19.12.2026 19:45:01,00] scout_fetch.py --calls 20\n  Call 1: status_code=4 → Abbruch\n  [feed-live] 0 Raeume mitgeschrieben\n[19.12.2026 19:45:20,00] Exit: 0\n");
  assert.equal(api[api.length - 1].state, "failure");
  assert.equal(deriveFeedHealth({ runs: api, feedRows: rows, now: t("2026-12-19T18:46:00Z") }).state, "failure");
  // haengende Starts ohne Ergebnis verdecken keinen Ausfall (Codex-Befund)
  const stuck = parseScoutLog(LOG + "\n[19.12.2026 19:45:01,00] scout_fetch.py --calls 20\n[19.12.2026 19:50:01,00] scout_fetch.py --calls 20\n");
  h = deriveFeedHealth({ runs: stuck, feedRows: rows, now: t("2026-12-19T18:51:00Z") });
  assert.deepEqual([h.state, h.ok], ["failure", false]);
  // ein gerade gestarteter Lauf (unter 3 min) ohne Ergebnis aendert den letzten Zustand nicht
  h = deriveFeedHealth({ runs: stuck.slice(0, -1), feedRows: rows, now: t("2026-12-19T18:46:00Z") });
  assert.equal(h.state, "ok");
  // ohne Log: unbekannt, ok nur mit Sichtungen
  h = deriveFeedHealth({ runs: [], feedRows: rows, now: t("2026-12-19T18:41:00Z") });
  assert.deepEqual([h.state, h.ok, h.at], ["unknown", true, t("2026-12-19T18:40:19Z")]);
});

test("Ausserhalb Fenster und Ausfall kommen bis zur Antwort durch", async () => {
  const at = Date.parse("2026-12-19T18:30:19Z");
  const rows = parseFeedText(line(sighting())).rows;
  // Dauerbetrieb (7.1.10): eine gemeldete Fensterpause kommt als Ausfall an, nie als "Kein Ausfall"
  for (const [state, want] of [["outside_window", "failure"], ["failure", "failure"], ["paused", "paused"]]) {
    const s = buildSnapshots({ feedRows: rows, master: master([["anna.live", "de", true, ""]]), own: noOwn, feedHealth: { ok: false, at, state, next: at + 3_600_000, since: at - 60_000 } });
    const c = await countMarket(s, "DE", { now: at + 60_000, liveMs: 360_000 });
    assert.deepEqual([c.sourceOK, c.pending, c.feedState], [false, 0, want]);
    if (state === "outside_window") assert.deepEqual([c.feedNext ?? null, c.feedSince ?? null], [null, null]);
  }
});

// ── Markt und Handle-Abgleich ───────────────────────────────────────────────

test("Markt aus Sprache, Handle-Abgleich, aktiv wie hard_filter, ohne Marktzuordnung", () => {
  const rows = parseFeedText(
    line(sighting()) +
      line(sighting({ username: "fr.one", sec_uid: "sid_fr", room_id: "2" })) +
      line(sighting({ username: "hu.one", sec_uid: "sid_hu", room_id: "3" })) +
      line(sighting({ username: "nobody", sec_uid: "sid_x", room_id: "4" })) +
      line(sighting({ username: "kontakt", sec_uid: "sid_k", room_id: "5" })),
  ).rows;
  const m = master([
    ["@Anna.Live ", "de", true, ""],
    ["fr.one", "FR", true, ""],
    ["hu.one", "hu", true, ""],
    ["kontakt", "de", true, "kontaktiert"],
  ]);
  const s = buildSnapshots({ feedRows: rows, master: m, own: noOwn });
  assert.deepEqual(s.DE.profiles.map((p) => [p.sec_uid, p.active]), [["MS4wLjABAAAA_anna", true], ["sid_k", false]]);
  assert.deepEqual(s.FR.profiles.map((p) => p.sec_uid), ["sid_fr"]);
  assert.equal(s.stats.noMarket, 1);
  assert.equal(s.stats.notInMaster, 1);
  assert.equal(s.DE.rooms[0].source, "feed");
  assert.equal(s.DE.rooms[0].market, "DE");
  assert.equal(s.DE.checks.length, 0); // kein Pruefdienst
  assert.equal(s.DE.decisions.length, 0); // lesender Test ohne DB
});

test("Uneindeutige Identitaet und doppelte Masterzeile werden ausgelassen", () => {
  const rows = parseFeedText(
    line(sighting()) +
      line(sighting({ sec_uid: "other_sid", room_id: "9" })) + // gleiches Handle, andere sec_uid
      line(sighting({ username: "renamed", sec_uid: "sid_r", room_id: "10" })) +
      line(sighting({ username: "renamed2", sec_uid: "sid_r", room_id: "10", seen_at: "2026-12-19T19:35:19" })) +
      line(sighting({ username: "dup", sec_uid: "sid_d", room_id: "11" })),
  ).rows;
  const m = master([
    ["anna.live", "de", true, ""],
    ["renamed", "de", true, ""],
    ["renamed2", "de", true, ""],
    ["dup", "de", true, ""],
    ["DUP", "de", true, ""],
  ]);
  const s = buildSnapshots({ feedRows: rows, master: m, own: noOwn });
  assert.equal(s.DE.profiles.length, 0);
  assert.equal(s.stats.identityUnclear, 3); // anna (2 sec_uid), other_sid, sid_r (2 Handles)
  assert.equal(s.stats.masterDupHandles, 1);
});

// ── Eigene Creator haben Vorrang ────────────────────────────────────────────

test("Eigene Creator: Vorrang in beiden Maerkten, sec_uid aus Feed, sonst bs:-ID", () => {
  const rows = parseFeedText(
    line(sighting({ username: "team.de", sec_uid: "sid_team", room_id: "20" })) +
      line(sighting({ username: "team.fr", sec_uid: "sid_tfr", room_id: "21" })),
  ).rows;
  const m = master([
    ["team.de", "de", true, ""],
    ["team.fr", "de", true, ""], // FR-Creator in DE-Masterliste: trotzdem kein Scouting
  ]);
  const ovDE = parseOverview({ scraped_at: "2026-12-19T18:59:00.878439", live_count: 2, live_now: [{ username: "team.de", diamonds: "1,234" }, { username: "solo", diamonds: "12,5K" }] });
  const ovFR = parseOverview({ scraped_at: "2026-12-19T18:55:30.648409", live_count: 0, live_now: [] });
  const s = buildSnapshots({
    feedRows: rows,
    master: m,
    own: { DE: { handles: new Set(["team.de", "offline"]), overview: ovDE }, FR: { handles: new Set(["team.fr"]), overview: ovFR } },
  });
  assert.equal(s.DE.profiles.filter((p) => !p.own).length, 0);
  const de = Object.fromEntries(s.DE.profiles.map((p) => [p.handle, p.sec_uid]));
  assert.equal(de["team.de"], "sid_team");
  assert.equal(de["solo"], "bs:DE:solo");
  assert.equal(de["offline"], "bs:DE:offline");
  assert.equal(s.FR.profiles[0].sec_uid, "sid_tfr");
  // LIVE fuer eigene nur aus Backstage, Diamanten nur bei eindeutiger Zahl
  const bs = s.DE.rooms.filter((r) => r.source === "backstage");
  assert.deepEqual(bs.map((r) => [r.sec_uid, r.diamonds]), [["sid_team", 1234], ["bs:DE:solo", undefined]]);
  assert.equal(s.DE.rooms.some((r) => r.source === "feed"), false);
  assert.equal(s.DE.team.at, Date.parse("2026-12-19T17:59:00.878Z"));
  assert.equal(s.stats.ownExcluded, 2);
  assert.equal(liveDiamonds("12,5K"), undefined);
});

// ── Zaehlung mit scout.mjs ──────────────────────────────────────────────────

test("Zaehlung: offen statt frei, TTL 90 s gegen Vorschlag, Ende des Feeds", async () => {
  const at = Date.parse("2026-12-19T18:30:19Z");
  const rows = parseFeedText(line(sighting())).rows;
  const s = buildSnapshots({ feedRows: rows, master: master([["anna.live", "de", true, ""]]), own: noOwn });
  const c60 = await countMarket(s, "DE", { now: at + 60_000, liveMs: 90_000 });
  assert.deepEqual([c60.sourceOK, c60.master, c60.pending, c60.free, c60.tilesLive], [true, 1, 1, 0, 0]);
  const c120 = await countMarket(s, "DE", { now: at + 120_000, liveMs: 90_000 });
  assert.deepEqual([c120.sourceOK, c120.pending], [true, 0]);
  const p120 = await countMarket(s, "DE", { now: at + 120_000, liveMs: 360_000 });
  assert.equal(p120.pending, 1);
  // kein neuer Lauf: nach feedMs (6 min) gilt der Stand als veraltet, nicht als leer
  const stale = await countMarket(s, "DE", { now: at + 361_000, liveMs: 360_000 });
  assert.deepEqual([stale.sourceOK, stale.pending], [false, 0]);
  assert.equal(currentRooms(rows, at + 60_000, 90_000), 1);
  assert.equal(currentRooms(rows, at + 120_000, 90_000), 0);
});

test("Takt-Messung: Laeufe, Folgesichtungen, Luecken", () => {
  const t = (min) => `2026-12-19T19:${String(min).padStart(2, "0")}:19`;
  const rows = parseFeedText(
    [0, 5, 10, 15].map((m) => line(sighting({ seen_at: t(m), room_id: "1" }))).join("") +
      line(sighting({ seen_at: t(0), room_id: "2", sec_uid: "b", username: "b" })) +
      line(sighting({ seen_at: t(15), room_id: "2", sec_uid: "b", username: "b" })) +
      line(sighting({ seen_at: t(5), room_id: "3", sec_uid: "c", username: "c" })),
  ).rows;
  const c = measureCadence(rows);
  assert.equal(c.runs, 4);
  assert.equal(c.runGapMedianS, 300);
  assert.equal(c.rooms, 3);
  assert.equal(c.roomsSingle, 1);
  assert.equal(c.pairs, 4); // Raum 1: 3 Folgen, Raum 2: 1 Folge
  assert.equal(c.gaps, 1); // Raum 2: 15 min
  assert.equal(c.followMedianS, 300);
});

// ── Einladbarkeit je Creator (Regel Nesip 19.12.), fiktive Handles ───────────

const NOW = Date.parse("2026-12-19T19:00:00Z"); // 20:00 Berlin
const DAY = 86_400_000;

test("Einladbarkeit: Status vor Einladungsart, Zeichensalat, unklar", () => {
  assert.equal(inviteClass("Verfügbar", "Regular"), "berechtigt");
  assert.equal(inviteClass("Verf\uFFFDgbar", "Regul\uFFFDr"), "berechtigt");
  assert.equal(inviteClass("verf\uFFFDgbar", "Premium"), "berechtigt");
  assert.equal(inviteClass("Verf\u00c3\u00bcgbar", "Regul\u00c3\u00a4r"), "berechtigt");
  assert.equal(inviteClass("available", "Elite"), "berechtigt");
  assert.equal(inviteClass(" Verfügbar ", "Regulaer"), "berechtigt");
  // nur bekannte Schreibweisen von Verfuegbar (Codex-Befund)
  assert.equal(inviteClass("Verfahren läuft", "Elite"), "unklar");
  assert.equal(inviteClass("available soon", "Elite"), "unklar");
  // Kalenderdatum auch mit Zone pruefen (Codex-Befund)
  assert.throws(() => berlinToUtcMs("2026-02-30T12:00:00Z"), FeedError);
  assert.equal(parseBackstageState({ "datum.falsch": { status: "Verfügbar", einladungsart: "Regular", checked_at: "2026-02-30T12:00:00+01:00" } }).map.get("datum.falsch").at, null);
  // Ablehnung mit gesetzter Einladungsart ist NIE berechtigt (Parser-Fehler)
  for (const st of ["Region nicht unterst\uFFFDtzt", "Region nicht unterstützt", "Unzul\uFFFDssig", "ineligible", "region_blocked", "Creator Network"]) {
    for (const art of ["Elite", "Regular", "Premium", null]) assert.equal(inviteClass(st, art), "abgelehnt");
  }
  // Verfuegbar ohne bekannte Art, unbekannter Status → unklar
  for (const [st, art] of [["Verfügbar", null], ["Verfügbar", "Gold"], ["not-found-in-modal", null], ["unknown", "Regular"], ["risiko.test", "Regular"], [null, "Regular"]]) {
    assert.equal(inviteClass(st, art), "unklar");
  }
});

test("Einladbarkeit: Fallunterscheidung frei / nicht frei / Widerspruch / ohne Datum", () => {
  const at = NOW - 5 * DAY;
  assert.deepEqual(creatorInvite({ cls: "berechtigt", at }, true), { free: true, at, reason: "frei" });
  assert.equal(creatorInvite({ cls: "berechtigt", at }, false).free, null); // ohne Master-True offen
  assert.deepEqual([creatorInvite({ cls: "abgelehnt", at }, false).free, creatorInvite({ cls: "abgelehnt", at }, false).at], [false, at]);
  // Master True: Ablehnung juenger als Import = nicht frei, aelter oder ohne Import = Widerspruch
  assert.equal(creatorInvite({ cls: "abgelehnt", at }, true, at - DAY).free, false);
  assert.equal(creatorInvite({ cls: "abgelehnt", at }, true, at + DAY).free, null);
  assert.equal(creatorInvite({ cls: "abgelehnt", at }, true, at).free, null); // gleicher Zeitpunkt = nicht juenger
  assert.deepEqual(creatorInvite({ cls: "abgelehnt", at }, true), { free: null, at, reason: "Widerspruch ohne Importdatum" });
  assert.deepEqual(creatorInvite({ cls: "berechtigt", at: null }, true), { free: null, at: null, reason: "ohne Pruefdatum" });
  assert.equal(creatorInvite({ cls: "abgelehnt", at: null }, true, at - DAY).at, null);
  assert.equal(creatorInvite({ cls: "abgelehnt", at: null }, false).at, null);
  assert.equal(creatorInvite({ cls: "unklar", at }, true).free, null);
  assert.equal(creatorInvite(undefined, true).at, null);
  assert.deepEqual(talentsucheChecks(), []); // Talentsuche ohne Freistatus
});

test("Statusdatei: Handle normalisiert, Datum Ortszeit Berlin, Duplikate: neueste Pruefung gewinnt", () => {
  const st = parseBackstageState({
    "@Frei.Eins": { status: "Verf�gbar", einladungsart: "Regular", checked_at: "2026-11-12T20:47:23.221983" },
    "ohne.datum": { status: "Verfügbar", einladungsart: "Regular", checked_at: "kaputt" },
    // gleicher Zeitpunkt, anderes Ergebnis → unklar mit diesem Zeitpunkt
    "dop.pelt": { status: "Verfügbar", einladungsart: "Regular", checked_at: "2026-12-01T10:00:00" },
    "DOP.PELT": { status: "Unzulässig", einladungsart: null, checked_at: "2026-12-01T10:00:00" },
    // neueste gueltige Pruefung gewinnt, unabhaengig von der Reihenfolge (Codex-Gate P2)
    "neu.alt": { status: "Verfügbar", einladungsart: "Regular", checked_at: "2026-12-01T10:00:00" },
    "NEU.ALT": { status: "Unzulässig", einladungsart: null, checked_at: "2026-12-05T10:00:00" },
    "@Alt.Neu": { status: "Unzulässig", einladungsart: null, checked_at: "2026-12-05T10:00:00" },
    "alt.neu": { status: "Verfügbar", einladungsart: "Regular", checked_at: "2026-12-01T10:00:00" },
    // datiert schlaegt undatiert
    "mit.datum": { status: "Verfügbar", einladungsart: "Regular", checked_at: "2026-12-02T10:00:00" },
    "MIT.DATUM": { status: "Unzulässig", einladungsart: null, checked_at: null },
    // Zeitstempel 0 (1970) ist ungueltig wie in scout.mjs → ohne Datum (Codex-Gate P1)
    "epoch.eins": { status: "Verfügbar", einladungsart: "Regular", checked_at: "1970-01-01T00:00:00Z" },
    "bad name!": { status: "Verfügbar" },
    "kein.objekt": "Verfügbar",
  });
  const t = (s) => berlinToUtcMs(s).ms;
  assert.deepEqual(st.map.get("frei.eins"), { cls: "berechtigt", at: Date.parse("2026-11-12T19:47:23.221Z") });
  assert.equal(st.map.get("ohne.datum").at, null);
  assert.deepEqual(st.map.get("dop.pelt"), { cls: "unklar", at: t("2026-12-01T10:00:00") });
  assert.deepEqual(st.map.get("neu.alt"), { cls: "abgelehnt", at: t("2026-12-05T10:00:00") });
  assert.deepEqual(st.map.get("alt.neu"), { cls: "abgelehnt", at: t("2026-12-05T10:00:00") });
  assert.deepEqual(st.map.get("mit.datum"), { cls: "berechtigt", at: t("2026-12-02T10:00:00") });
  assert.deepEqual(st.map.get("epoch.eins"), { cls: "berechtigt", at: null });
  assert.deepEqual([st.rows, st.invalid, st.undated, st.dup], [13, 2, 3, 4]);
});

test("Einladbarkeit bis zur Antwort: frei, frei alt, nicht frei nach Import, Widerspruch, ohne Datum, Zeichensalat", async () => {
  const seen = "2026-12-19T19:58:00"; // 2 min vor NOW, Ortszeit Berlin
  const names = ["frei.eins", "frei.salat", "frei.grenze", "nein.alt", "nein.art", "nein.nach", "nein.vor", "wider.spruch", "ohne.datum", "ohne.eintrag", "unklar.eins", "epoch.null"];
  const rows = parseFeedText(names.map((u, i) => line(sighting({ username: u, sec_uid: "sid_" + i, room_id: String(100 + i), seen_at: seen }))).join("")).rows;
  // Spalten: Username, Sprache, Scoring_Active, Outreach_Status, Backstage_Status, Creator_Type, First_Seen
  // nein.alt: alter Export (4 Spalten, Backstage_Status fehlt = nicht True)
  const m = master([
    ["frei.eins", "de", true, "", true, "Regular", "2026-10-01T10:00:00"],
    ["frei.salat", "de", true, "", true, "Regular", "2026-10-01T10:00:00"],
    ["frei.grenze", "de", true, "", true, "Regular", "2026-10-01T10:00:00"],
    ["nein.alt", "de", true, ""],
    ["nein.art", "de", true, "", false, "Regular", ""],
    ["nein.nach", "de", true, "", true, "Regular", "2026-11-01T10:00:00"],
    ["nein.vor", "de", true, "", true, "Regular", "2026-12-15T10:00:00"],
    ["wider.spruch", "de", true, "", true, "Regular", ""],
    ["ohne.datum", "de", true, "", true, "Regular", "2026-10-01T10:00:00"],
    ["ohne.eintrag", "de", true, "", true, "Regular", "2026-10-01T10:00:00"],
    ["unklar.eins", "de", true, "", true, "Regular", "2026-10-01T10:00:00"],
    ["epoch.null", "de", true, "", true, "Regular", "2026-10-01T10:00:00"],
  ]);
  const st = parseBackstageState({
    "frei.eins": { status: "Verfügbar", einladungsart: "Regular", checked_at: "2026-11-12T20:00:00.000001" }, // 37 T
    "frei.salat": { status: "Verf�gbar", einladungsart: "Regul�r", checked_at: "2026-12-18T20:00:00" }, // 1 T
    "frei.grenze": { status: "Verfügbar", einladungsart: "Premium", checked_at: "2026-12-05T20:00:00" }, // genau 14 T
    "nein.alt": { status: "Unzul�ssig", einladungsart: null, checked_at: "2026-10-01T12:00:00" },
    "nein.art": { status: "Region nicht unterst�tzt", einladungsart: "Elite", checked_at: "2026-12-10T12:00:00" },
    "nein.nach": { status: "ineligible", einladungsart: null, checked_at: "2026-12-10T12:00:00" }, // nach Import
    "nein.vor": { status: "ineligible", einladungsart: null, checked_at: "2026-12-10T12:00:00" }, // vor Import
    "wider.spruch": { status: "ineligible", einladungsart: null, checked_at: "2026-12-10T12:00:00" }, // ohne Import
    "ohne.datum": { status: "Verfügbar", einladungsart: "Regular", checked_at: null },
    "unklar.eins": { status: "not-found-in-modal", einladungsart: null, checked_at: "2026-12-10T12:00:00" },
    "epoch.null": { status: "Verfügbar", einladungsart: "Regular", checked_at: "1970-01-01T00:00:00Z" },
  });
  const s = buildSnapshots({ feedRows: rows, master: m, own: noOwn, inviteState: st, feedHealth: { ok: true, at: NOW - 120_000, state: "ok" } });
  // ohne Datum, ohne Eintrag, Zeitstempel 0: keine Pruefung (kein Abbruch)
  assert.equal(s.DE.checks.length, 9);
  assert(s.DE.checks.every((c) => c.scope === "creator" && c.source === "master" && c.room_id === undefined && c.at > 0));
  assert.equal(s.stats.markets.DE.checks, 9);

  const svc = await countMarket(s, "DE", { now: NOW, liveMs: 360_000 });
  assert.deepEqual([svc.free, svc.freeOld, svc.pending], [2, 1, 6]); // free_old ist kein Scout-Treffer und nicht offen
  const c = await inviteCounts(s, "DE", { now: NOW, liveMs: 360_000 });
  assert.deepEqual(c.live, { frei: 2, freiAlt: 1, offen: 6, nichtFrei: 3, ohnePruefung: 3 });
  assert.deepEqual(c.gesamt, c.live);

  // Datum und Alter je Eintrag
  const { createScout } = await import("../lib/scout/scout.mjs");
  const api = createScout({ requireAdmin: async () => ({ id: "t", isAllowedAdmin: true }), load: async () => s.DE, clock: () => NOW, ttl: { liveMs: 360_000 } });
  const all = await api.query({ market: "DE", view: "master", search: "", only: false, order: "name", offset: 0, limit: 24 });
  const by = Object.fromEntries(all.items.map((p) => [p.handle, p]));
  assert.deepEqual([by["frei.eins"].eligible, by["frei.eins"].checkedAt, by["frei.eins"].checkSource], ["free_old", Date.parse("2026-11-12T19:00:00Z"), "master"]);
  assert.equal(Math.floor((NOW - by["frei.eins"].checkedAt) / DAY), 37);
  assert.equal(by["frei.salat"].eligible, "free");
  assert.equal(by["frei.grenze"].eligible, "free"); // 14 Tage = noch frei
  assert.equal(by["nein.alt"].eligible, "bound");
  assert.equal(by["nein.art"].eligible, "bound"); // Ablehnung mit Einladungsart nie frei
  assert.equal(by["nein.nach"].eligible, "bound"); // Ablehnung juenger als Import
  assert.deepEqual([by["nein.vor"].eligible, by["nein.vor"].checkedAt !== null], ["unknown", true]); // aelter als Import
  assert.deepEqual([by["wider.spruch"].eligible, by["wider.spruch"].checkedAt !== null], ["unknown", true]);
  assert.deepEqual([by["ohne.datum"].eligible, by["ohne.datum"].checkedAt], ["unknown", null]);
  assert.deepEqual([by["ohne.eintrag"].eligible, by["ohne.eintrag"].checkSource], ["unknown", null]);
  assert.equal(by["unklar.eins"].eligible, "unknown");
  assert.deepEqual([by["epoch.null"].eligible, by["epoch.null"].checkedAt], ["unknown", null]);
  // LIVE-Raster nur frei (free_old nicht)
  const liveView = await api.query({ market: "DE", view: "live", search: "", only: false, order: "name", offset: 0, limit: 24 });
  assert.deepEqual(liveView.items.map((p) => p.handle).sort(), ["frei.grenze", "frei.salat"]);

  // Gesamt ueber die Masterliste (unabhaengig vom Feed), gleiche 14-Tage-Grenze
  const sum = inviteSummary(m, st, NOW).DE;
  assert.deepEqual([sum.gesamt, sum.frei, sum.freiAlt, sum.nichtFrei, sum.offen], [12, 2, 1, 3, 6]);
  assert.deepEqual(sum.alterFreigabe, { "<=14 T": 2, "15-60 T": 1, ">60 T": 0 });
  assert.deepEqual(sum.offenGruende, { "Widerspruch Masterliste/Pruefung": 1, "Widerspruch ohne Importdatum": 1, "ohne Pruefdatum": 2, "keine Pruefung": 1, "Status unklar": 1 });
});

test("Einladbarkeit: uneindeutige Identitaet bekommt keine Pruefung, ohne Statusdatei keine", () => {
  const rows = parseFeedText(line(sighting({ username: "zwei.ids", sec_uid: "a" })) + line(sighting({ username: "zwei.ids", sec_uid: "b", room_id: "2" }))).rows;
  const m = master([["zwei.ids", "de", true, "", true, "Regular"], ["anna.live", "de", true, "", true, "Regular"]]);
  const st = parseBackstageState({ "zwei.ids": { status: "Verfügbar", einladungsart: "Regular", checked_at: "2026-12-18T10:00:00" } });
  assert.equal(buildSnapshots({ feedRows: rows, master: m, own: noOwn, inviteState: st }).DE.checks.length, 0);
  const one = parseFeedText(line(sighting())).rows;
  assert.equal(buildSnapshots({ feedRows: one, master: m, own: noOwn }).DE.checks.length, 0);
});

test("Pfade fuer Kopien per Umgebungsvariable, Standard bleibt Original", () => {
  assert.equal(pathsFromEnv({}).backstageState, PATHS.backstageState);
  assert.equal(pathsFromEnv({}).masterExport, PATHS.masterExport);
  const p = pathsFromEnv({ SCOUT_BACKSTAGE_STATE: " C:\\kopie\\state.json ", SCOUT_MASTER_EXPORT: "C:\\kopie\\m.json" });
  assert.deepEqual([p.backstageState, p.masterExport, p.feedDir], ["C:\\kopie\\state.json", "C:\\kopie\\m.json", PATHS.feedDir]);
});
