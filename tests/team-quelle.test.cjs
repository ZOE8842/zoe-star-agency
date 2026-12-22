// Hotfix 20.12.2026: Teamzustand aus dem Jetzt-LIVE-Leser ("backstage_team_live"),
// Rueckfall auf "backstage_overview"; Team-Handles auch aus live_team_backstage.
const { readFileSync } = require("node:fs");
const { stripTypeScriptTypes } = require("node:module");
const { test } = require("node:test");
const assert = require("node:assert/strict");

const view = stripTypeScriptTypes(readFileSync("lib/live/view.ts", "utf8"))
  .replace(/^import .*$/gm, "")
  .replace(/^export /gm, "");
const L = new Function(view + "\nreturn { sourceState, teamFreshness, TEAM_STALE_MS, TEAM_LIVE_STALE_MS };")();
const now = 1783000000000;
const row = (service, ageMin) => ({ service, market: "DE", state: "ok", lastSuccessAt: now - ageMin * 60000, lastErrorAt: null, lastErrorKind: null });

// gleiche Auswahlregel wie in lib/live/data.ts (buildBoard)
function teamState(health) {
  const tl = L.sourceState(health, "backstage_team_live", "DE", now, L.TEAM_LIVE_STALE_MS);
  return tl !== "not_connected" ? tl : L.sourceState(health, "backstage_overview", "DE", now, L.TEAM_STALE_MS);
}

test("frischer Jetzt-LIVE-Leser gilt, auch wenn die alte Uebersichtszeile veraltet ist", () => {
  assert.equal(teamState([row("backstage_overview", 300), row("backstage_team_live", 5)]), "ok");
});

test("ohne Jetzt-LIVE-Meldung bleibt der bisherige Zustand der Uebersicht", () => {
  assert.equal(teamState([row("backstage_overview", 5)]), "ok");
  assert.equal(teamState([]), "not_connected");
});

test("veralteter Jetzt-LIVE-Leser wird nicht von einer frischen Uebersicht ueberdeckt", () => {
  assert.notEqual(teamState([row("backstage_overview", 5), row("backstage_team_live", 300)]), "ok");
});

test("buildBoard nutzt die Auswahlregel, Team-Handles kommen auch aus live_team_backstage", () => {
  const data = readFileSync("lib/live/data.ts", "utf8");
  assert.match(data, /sourceState\(data\.health, "backstage_team_live", m, now, TEAM_LIVE_STALE_MS\)/);
  assert.match(data, /team: teamState,/);
  const sync = readFileSync("lib/sync/live-rooms.ts", "utf8");
  assert.match(sync, /from\("live_team_backstage"\)\.select\("live_now"\)/);
  assert.match(sync, /profiles\.error \|\| pool\.error \|\| teamLive\.error \|\| roster\.error/);
  // Update 3: Creator-Bestand (creator_backstage_meta) erkennt eigene Creator auch ohne 10-Min.-Leser
  assert.match(sync, /from\("creator_backstage_meta"\)\.select\("tiktok_handle_normalized"\)\.in\("tiktok_handle_normalized", handles\)/);
});

test("Jetzt-LIVE-Liste ist nach 35 Min. veraltet, die Uebersicht erst nach 75 Min.", () => {
  // Update 6: 30-Min.-Grundtakt + 5 Min. Puffer
  assert.equal(L.teamFreshness(now - 34 * 60000, now, L.TEAM_LIVE_STALE_MS), "live");
  assert.equal(L.teamFreshness(now - 36 * 60000, now, L.TEAM_LIVE_STALE_MS), "stale");
  assert.equal(L.teamFreshness(now - 16 * 60000, now), "live");
  assert.equal(L.teamFreshness(now - 76 * 60000, now), "stale");
});

// Update 6: 30-Min.-Grundtakt + 5 Min.; waehrend eines Auftrags "wird aktualisiert …"
test("ZOE-Ansicht: LIVE-Liste aelter als 35 Min. ist nicht 'gerade live' und keine Zahl", () => {
  const s = readFileSync("lib/zoe-ui/server.ts", "utf8");
  assert.match(s, /const LIVE_LIST_STALE_MIN = 35;/);
  assert.match(s, /const own = refreshing \? markRefreshing\(own0\) : own0;/);
  assert.match(s, /listed: !liveFresh\.stale/);
  assert.match(s, /liveCount: fresh\.stale \|\| liveFresh\.stale \|\|/);
});

// Update 3 (Entscheidung Nesip 20.12.2026): keine LIVE-Ansicht eigener Creator mehr
test("Eigene LIVE-Räume: kein Frame, kein roomTest, CSP frame-src überall 'none', Knopf jetzt_live bleibt", () => {
  const cfg = readFileSync("next.config.mjs", "utf8");
  assert.doesNotMatch(cfg, /csp\("https:\/\/live-backstage|BACKSTAGE_FRAME/);
  assert.match(cfg, /value: csp\("'none'"\)/);
  assert.match(readFileSync("components/zoe-ui/ZoeOverlay.tsx", "utf8"), /roomTest: false/);
  const btn = readFileSync("components/zoe-ui/RefreshButton.tsx", "utf8");
  assert.doesNotMatch(btn, /kind: "reloaded"/); // Korrektur 13:05: Auftrag auch fuer jetzt_live
});

// Update 6: waehrend eines Auftrags heisst ein abgelaufener Stand "wird aktualisiert … (Stand HH:MM)"
test("markRefreshing: Text 'wird aktualisiert', Zahl bleibt unklar", () => {
  const s = readFileSync("lib/zoe-ui/server.ts", "utf8");
  const src = s.slice(s.indexOf("export function markRefreshing("), s.indexOf("// Update 6 (0079): Tagesdiamanten-Verlauf lesen"));
  const mark = new Function(stripTypeScriptTypes(src).replace(/^export /m, "") + "\nreturn markRefreshing;")();
  const a = mark({ stale: false, liveCount: null, text: "Backstage DE: Stand 20.12. 10:00 · LIVE-Liste Stand 20.12., 10:00, veraltet (älter als 35 Min.), LIVE-Angaben unklar" });
  assert.match(a.text, /wird aktualisiert … \(LIVE-Liste Stand 20\.12\., 10:00\)/);
  assert.equal(a.liveCount, null);
  const b = mark({ stale: true, liveCount: null, text: "Jetzt LIVE · Team DE · Stand 20.12., 10:00 abgelaufen, LIVE unklar." });
  assert.match(b.text, /wird aktualisiert … \(Stand 20\.12\., 10:00\)/);
  const fresh = { stale: false, liveCount: 3, text: "frisch" };
  assert.equal(mark(fresh), fresh);
});
