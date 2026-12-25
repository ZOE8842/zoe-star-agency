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
// P0-1133: ownTable ist nach ui.js umgezogen (Liste/Raster), ownRow(p, room, url) bekommt Raumziel
// und LIVE-Link von dort. Der Test baut die Liste wie ui.js: Banner + Zeilen der laufenden LIVEs.
const UI = new Function(helpers + readFileSync("vendor/zoe-ui/src/live-links.js", "utf8") +
  readFileSync("vendor/zoe-ui/src/meine-creator.js", "utf8") +
  "\nreturn { ownBanner, ownRow, ownTable: (res) => ownBanner(res.ownList) + '<div class=\"ownrows\">' +" +
  " res.items.filter((p) => p.live !== false).map((p) => ownRow(p, p.backstageRoomId ? 'room:' + p.backstageRoomId : '', p.liveUrl || '')).join('') + '</div>' };")();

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
// Die Backstage-URL baut seit ZOE 1.7 roomTestURL (live-links.js), getestet in zoe-wege-161.
test("roomIdText: nur Ziffern-Text, keine Zahl", () => {
  assert.equal(M.roomIdText(BIG_ROOM), BIG_ROOM);
  for (const bad of [Number(BIG_ROOM), "0123", "", "12a", "1".repeat(21), "1 2", null, undefined, "-1", "1e5", "1&token=x"]) {
    assert.equal(M.roomIdText(bad), null, String(bad));
  }
});

// ── Werte mit Grund ────────────────────────────────────────────────────────
test("Backstage-Diamanten gewinnen, Raum liefert Dauer/Zuschauer/Aufrufe", () => {
  const m = M.ownMetrics({ handle: "a", market: "DE", listed: true, diamonds: 1234, roomId: null }, true, room("a"), now);
  assert.deepEqual([m.diamonds, m.minutes, m.eyes, m.views, m.backstageRoomId], [1234, 95, 41, 1300, BIG_ROOM]);
  assert.deepEqual(m.notes, {});
});

test("ohne Raum: '–' mit Grund, keine stille 0", () => {
  const m = M.ownMetrics({ handle: "b", market: "DE", listed: true, diamonds: 50 }, true, undefined, now);
  assert.deepEqual([m.minutes, m.eyes, m.views, m.backstageRoomId], [null, null, null, undefined]);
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
  // Hotfix 7.1.7 (Team-Messwerte aus Backstage): echter Grund statt Verweis auf die Raumverbindung
  assert.match(c.notes.views, /Gesamtzuschauer nicht gemeldet/);
});

test("Raum-ID aus der Backstage-Liste hat Vorrang vor dem Feed-Raum", () => {
  const m = M.ownMetrics({ handle: "d", market: "DE", listed: true, diamonds: 1, roomId: "7721115309029034999" }, true, room("d"), now);
  assert.equal(m.backstageRoomId, "7721115309029034999");
});

test("LIVE unklar: alles '–' mit Grund, keine Raum-ID", () => {
  const m = M.ownMetrics({ handle: "e", market: "DE", listed: true, diamonds: 9 }, null, room("e"), now);
  assert.deepEqual([m.diamonds, m.minutes, m.backstageRoomId], [null, null, undefined]);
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
  assert.deepEqual([gross.minutes, gross.eyes, gross.views, gross.backstageRoomId], [95, 41, 1300, BIG_ROOM]);
  assert.equal(typeof gross.backstageRoomId, "string");
  assert.match(res.items[3].notes.diamonds, /ohne Diamantenwert/);
  // 30 eigene LIVEs: alle auf einer Seite (kein Abschneiden bei 8 oder 24)
  const many = Array.from({ length: 30 }, (_, i) => ({ handle: "c" + i, market: "DE", listed: true, diamonds: i }));
  const r30 = M.queryProfiles(M.buildCandidates(input(many, [])), { market: "DE", view: "today", search: "", only: false, order: "diamonds", offset: 0, limit: 24 });
  assert.equal(r30.items.length, 30);
});

// ── Anzeige ────────────────────────────────────────────────────────────────
test("Anzeige: Banner unvollstaendig, '–' mit Grund, keine LIVE-Aktion bei eigenen Creatorn", () => {
  const res = {
    ownList: M.ownListState(2, 3, false, ""),
    items: [
      { id: "bs:DE:a", handle: "a", live: true, diamonds: 1234, minutes: 95, eyes: 41, views: 1300, notes: {}, backstageRoomId: BIG_ROOM,
        liveUrl: "https://www.tiktok.com/@a/live" },
      { id: "bs:DE:b", handle: "b", live: true, diamonds: 50, minutes: null, eyes: null, views: null,
        notes: { minutes: "kein Raum im Feed oder in der Raumverbindung" }, backstageRoomId: undefined,
        liveUrl: "https://www.tiktok.com/@b/live" },
    ],
  };
  const html = UI.ownTable(res);
  assert.match(html, /ownlist warn/);
  assert.match(html, /Quelle unvollständig · 2 von 3/);
  // Update 3 (Nesip 20.12., Korrektur 13:05): keine Wiedergabe eigener LIVEs in ZOE (kein Rahmen,
  // kein "LIVE ansehen"), der externe TikTok-Link bleibt.
  assert.doesNotMatch(html, /bs-open|iframe|room-test|LIVE ansehen|Kein Bild in ZOE/);
  assert.equal((html.match(/zoe-live-link/g) || []).length, 2);
  assert.match(html, /<strong>–<\/strong><span class="ownnote">kein Raum im Feed/);
  assert.match(UI.ownBanner(M.ownListState(0, 0, false, "")), /Niemand LIVE · 0 von 0/);
  assert.match(UI.ownBanner(M.ownListState(0, null, true, "Backstage veraltet")), /Stand unklar · 0 geladen, Gesamtzahl unbekannt/);
});

// ── Codex P2 (Runde 1) ─────────────────────────────────────────────────────
test("Backstage-Raum-ID ungleich Feed-Raum: keine Kennzahlen aus dem anderen LIVE", () => {
  const m = M.ownMetrics({ handle: "x", market: "DE", listed: true, diamonds: null, roomId: "7721115309029030777" }, true, room("x"), now);
  assert.equal(m.backstageRoomId, "7721115309029030777");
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

// B4 (AUFTEILUNG-2212): Vollständigkeit nur einmal nennen; Notiz nur, wenn sie etwas hinzufügt.
test("B4: Banner nennt Zustand und Zahl einmal, Grund bzw. Bestätigung bleiben", () => {
  const count = (html, re) => (html.match(re) || []).length;
  const voll = UI.ownBanner(M.ownListState(3, 3, false, ""));
  assert.match(voll, /Quelle vollständig · 3 von 3 LIVE/);
  assert.equal(count(voll, /3 von 3/g), 1, "Zahl nicht doppelt");
  assert.equal(count(voll, /[Vv]ollständig/g), 1, "Zustand nicht doppelt");
  const teil = UI.ownBanner(M.ownListState(8, 17, false, ""));
  assert.match(teil, /Quelle unvollständig · 8 von 17 geladen/);
  assert.equal(count(teil, /8 von 17/g), 1);
  // unklarer Stand: der Grund bleibt sichtbar (REGEL-0646 und Warnungen inhaltlich gleich)
  assert.match(UI.ownBanner(M.ownListState(2, 3, true, "Stand 12:00 veraltet")), /Stand unklar[^]*<small>Stand 12:00 veraltet<\/small>/);
  assert.match(UI.ownBanner(M.ownListState(3, 2, false, "")), /Mehr Profile gelistet/);
  // leere Liste: "bestätigt" bleibt
  assert.match(UI.ownBanner(M.ownListState(0, 0, false, "")), /Niemand LIVE · 0 von 0[^]*Bestätigt: gerade niemand LIVE/);
});
