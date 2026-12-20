// Tests Meine Creator 1.4 (lib/zoe-ui/model.ts ownMetrics/ownListState/roomIdText,
// buildCandidates fuer eigene Creator, vendor/zoe-ui/src/meine-creator.js).
// Nur synthetische Daten, kein Netz. Aufruf: node --test tests/meine-creator.test.cjs

const { readFileSync } = require("node:fs");
const { stripTypeScriptTypes } = require("node:module");
const { test } = require("node:test");
const assert = require("node:assert/strict");

const code = stripTypeScriptTypes(readFileSync("lib/zoe-ui/model.ts", "utf8"))
  .replace(/^import .*$/gm, "")
  .replace(/^export \{[^}]*\};?$/gm, "")
  .replace(/^export /gm, "");
const M = new Function(code + "\nreturn { ownMetrics, ownListState, roomIdText, buildCandidates, queryProfiles };")();

const helpers = `
const fmt=n=>n==null?'–':Number(n).toLocaleString('de-DE');
const esc=x=>String(x??'').replace(/[<>"'&]/g,k=>({'<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;','&':'&amp;'}[k]));
const ic=()=>'';const btn=(a,h,c='')=>'<button data-a="'+a+'" class="'+c+'">'+h+'</button>';
const time=n=>n==null?'–':n<60?n+' min':Math.floor(n/60)+'h '+String(n%60).padStart(2,'0')+'m';
const stone=()=>'';`;
const UI = new Function(helpers + readFileSync("vendor/zoe-ui/src/meine-creator.js", "utf8") +
  "\nreturn { backstageRoomUrl, ownBanner, ownRow, ownTable, backstagePanel };")();

const now = Date.parse("2026-12-20T21:00:00Z");
const BIG_ROOM = "7721115309029034785"; // groesser als Number.MAX_SAFE_INTEGER
function room(handle, extra = {}) {
  return {
    id: null, market: "DE", room: BIG_ROOM, handle, status: "live", at: now - 30_000, start: now - 95 * 60_000,
    startKnown: true, inMaster: false, isTeam: true, diamonds: 900, viewersNow: 41, viewersTotal: 1300, likes: 7,
    diamondsPartial: true, ...extra,
  };
}
function input(own, rooms, extra = {}) {
  return {
    now, rooms, checks: [], freeIds: { DE: new Set(), FR: new Set() }, decisions: [], watch: new Map(),
    own, ownStale: { DE: false, FR: false }, roomTTL: 7 * 60_000, checkTTL: 5 * 60_000, ...extra,
  };
}

// ── Raum-ID als Text ───────────────────────────────────────────────────────
test("backstageRoomUrl: nur Ziffern-Text, keine Zahl, exakte Zieladresse", () => {
  assert.equal(
    UI.backstageRoomUrl(BIG_ROOM),
    "https://live-backstage.tiktok.com/portal/anchor/live/room?id=7721115309029034785&enter_from=live_list",
  );
  for (const bad of [7721115309029034785, "0123", "", "12a", "1".repeat(21), "1 2", null, undefined, "-1", "1e5", "javascript:alert(1)"]) {
    assert.equal(UI.backstageRoomUrl(bad), null, String(bad));
  }
  assert.equal(M.roomIdText(BIG_ROOM), BIG_ROOM);
  assert.equal(M.roomIdText(Number(BIG_ROOM)), null);
});

// ── Werte mit Grund ────────────────────────────────────────────────────────
test("Backstage-Diamanten gewinnen, Raum liefert Dauer/Zuschauer/Aufrufe", () => {
  const m = M.ownMetrics({ handle: "a", market: "DE", listed: true, diamonds: 1234, roomId: null }, true, room("a"), now);
  assert.deepEqual([m.diamonds, m.minutes, m.eyes, m.views, m.roomId], [1234, 95, 41, 1300, BIG_ROOM]);
  assert.deepEqual(m.notes, {});
});

test("ohne Raum: '–' mit Grund, keine stille 0", () => {
  const m = M.ownMetrics({ handle: "b", market: "DE", listed: true, diamonds: 50 }, true, undefined, now);
  assert.deepEqual([m.minutes, m.eyes, m.views, m.roomId], [null, null, null, null]);
  assert.match(m.notes.minutes, /kein Raum/);
  assert.match(m.notes.eyes, /kein Raum/);
  assert.match(m.notes.views, /kein Raum/);
  assert.equal(m.notes.diamonds, undefined);
});

test("Backstage ohne Diamanten: Raumwert nur mit Kennzeichnung, sonst Grund", () => {
  const a = M.ownMetrics({ handle: "c", market: "DE", listed: true, diamonds: null }, true, room("c"), now);
  assert.equal(a.diamonds, 900);
  assert.match(a.notes.diamonds, /ab Beobachtungsbeginn/);
  const b = M.ownMetrics({ handle: "c", market: "DE", listed: true, diamonds: null }, true, room("c", { diamonds: null }), now);
  assert.equal(b.diamonds, null);
  assert.match(b.notes.diamonds, /ohne Diamantenwert/);
  const c = M.ownMetrics({ handle: "c", market: "DE", listed: true, diamonds: 5 }, true, room("c", { startKnown: false, viewersTotal: null }), now);
  assert.match(c.notes.minutes, /Startzeit unbekannt/);
  assert.match(c.notes.views, /nur mit Raumverbindung/);
});

test("Raum-ID aus der Backstage-Liste hat Vorrang vor dem Feed-Raum", () => {
  const m = M.ownMetrics({ handle: "d", market: "DE", listed: true, diamonds: 1, roomId: "7721115309029034999" }, true, room("d"), now);
  assert.equal(m.roomId, "7721115309029034999");
});

test("LIVE unklar: alles '–' mit Grund, keine Raum-ID", () => {
  const m = M.ownMetrics({ handle: "e", market: "DE", listed: true, diamonds: 9 }, null, room("e"), now);
  assert.deepEqual([m.diamonds, m.minutes, m.roomId], [null, null, null]);
  assert.match(m.notes.diamonds, /unklar/);
});

// ── Listenzustand ──────────────────────────────────────────────────────────
test("Listenzustand: vollstaendig, unvollstaendig, bestaetigt leer, unklar", () => {
  assert.equal(M.ownListState(12, 12, false, "").state, "complete");
  const inc = M.ownListState(8, 17, false, "");
  assert.deepEqual([inc.state, inc.shown, inc.total], ["incomplete", 8, 17]);
  assert.match(inc.note, /8 von 17/);
  assert.deepEqual([M.ownListState(0, 0, false, "").state, M.ownListState(0, 0, false, "").total], ["empty", 0]);
  // keine 0 ohne Bestaetigung
  for (const [s, t, st] of [[0, null, false], [0, 0, true], [3, 0, false], [20, 17, false]]) {
    const r = M.ownListState(s, t, st, "Stand alt");
    assert.equal(r.state, "unclear");
    assert.equal(r.total, null);
  }
});

// ── Liste: alle laufenden eigenen LIVEs, nach Diamanten je LIVE ──────────────
test("buildCandidates + queryProfiles: alle eigenen LIVEs, Diamanten absteigend, fehlender Wert zuletzt", () => {
  const own = [
    { handle: "klein", market: "DE", listed: true, diamonds: 10 },
    { handle: "gross", market: "DE", listed: true, diamonds: 50000 },
    { handle: "ohne", market: "DE", listed: true, diamonds: null },
    { handle: "mittel", market: "DE", listed: true, diamonds: 700 },
    { handle: "weg", market: "DE", listed: false, diamonds: null },
    { handle: "fr", market: "FR", listed: true, diamonds: 99999 },
  ];
  const all = M.buildCandidates(input(own, [room("gross"), room("ohne", { room: "7721115309029030001", diamonds: null })]));
  const res = M.queryProfiles(all, { market: "DE", view: "today", search: "", only: false, order: "diamonds", offset: 0, limit: 24 });
  assert.deepEqual(res.items.map((p) => p.handle), ["gross", "mittel", "klein", "ohne"]);
  assert.equal(res.total, 4); // keine Begrenzung, kein FR, kein beendeter
  const gross = res.items[0];
  assert.deepEqual([gross.minutes, gross.eyes, gross.views, gross.roomId], [95, 41, 1300, BIG_ROOM]);
  assert.equal(typeof gross.roomId, "string");
  assert.match(res.items[3].notes.diamonds, /ohne Diamantenwert/);
  // 30 eigene LIVEs: alle auf einer Seite (kein Abschneiden bei 8 oder 24)
  const many = Array.from({ length: 30 }, (_, i) => ({ handle: "c" + i, market: "DE", listed: true, diamonds: i }));
  const r30 = M.queryProfiles(M.buildCandidates(input(many, [])), { market: "DE", view: "today", search: "", only: false, order: "diamonds", offset: 0, limit: 24 });
  assert.equal(r30.items.length, 30);
});

// ── Anzeige ────────────────────────────────────────────────────────────────
test("Anzeige: Banner unvollstaendig, '–' mit Grund, Backstage-Knopf nur mit Raum-ID", () => {
  const res = {
    ownList: M.ownListState(2, 3, false, ""),
    items: [
      { id: "bs:DE:a", handle: "a", live: true, diamonds: 1234, minutes: 95, eyes: 41, views: 1300, notes: {}, roomId: BIG_ROOM },
      { id: "bs:DE:b", handle: "b", live: true, diamonds: 50, minutes: null, eyes: null, views: null,
        notes: { minutes: "kein Raum im Feed oder in der Raumverbindung" }, roomId: null },
    ],
  };
  const html = UI.ownTable(res);
  assert.match(html, /ownlist warn/);
  assert.match(html, /Unvollständig · 2 von 3/);
  assert.match(html, /data-a="bs-open"/);
  assert.equal((html.match(/data-a="bs-open"/g) || []).length, 1);
  assert.match(html, /Raum-ID fehlt/);
  assert.match(html, /<strong>–<\/strong><span class="ownnote">kein Raum im Feed/);
  assert.match(UI.ownBanner(M.ownListState(0, 0, false, "")), /Niemand LIVE · 0 von 0/);
  assert.match(UI.ownBanner(M.ownListState(0, null, true, "Backstage veraltet")), /Stand unklar · 0 geladen, Gesamtzahl unbekannt/);
});

test("Backstage-Panel: Schliessen zuerst, Direktlink, Frame nur mit gueltiger Raum-ID, escaped", () => {
  const html = UI.backstagePanel({ handle: "a<b", roomId: BIG_ROOM });
  assert.ok(html.indexOf('data-a="close"') < html.indexOf("<iframe"));
  assert.match(html, /target="_blank" rel="noopener noreferrer"/);
  assert.match(html, /<iframe src="https:\/\/live-backstage\.tiktok\.com\/portal\/anchor\/live\/room\?id=7721115309029034785&amp;enter_from=live_list"/);
  assert.match(html, /referrerpolicy="no-referrer"/);
  assert.match(html, /data-room="7721115309029034785"/);
  assert.doesNotMatch(html, /a<b/);
  assert.equal(UI.backstagePanel({ handle: "x", roomId: "abc" }), "<p>Aktuelle Raum-ID fehlt.</p>");
});

// ── Codex P2 (Runde 1) ─────────────────────────────────────────────────────
test("Backstage-Raum-ID ungleich Feed-Raum: keine Kennzahlen aus dem anderen LIVE", () => {
  const m = M.ownMetrics({ handle: "x", market: "DE", listed: true, diamonds: null, roomId: "7721115309029030777" }, true, room("x"), now);
  assert.equal(m.roomId, "7721115309029030777");
  assert.deepEqual([m.diamonds, m.minutes, m.eyes, m.views], [null, null, null, null]);
  assert.match(m.notes.minutes, /anderen Raum/);
  assert.match(m.notes.diamonds, /Feed-Raum passt nicht/);
  // gleiche ID: Werte werden uebernommen
  const ok = M.ownMetrics({ handle: "x", market: "DE", listed: true, diamonds: 3, roomId: BIG_ROOM }, true, room("x"), now);
  assert.deepEqual([ok.minutes, ok.eyes], [95, 41]);
});

test("Doppelte Eintraege: nie 'vollstaendig'", () => {
  const r = M.ownListState(1, 2, false, "", 1);
  assert.equal(r.state, "unclear");
  assert.equal(r.total, null);
  assert.match(r.note, /doppelte/);
});
