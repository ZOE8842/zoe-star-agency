// Tests der ZOE-UI-Adapter-Logik (lib/zoe-ui/model.ts) ohne Netz, Datenbank
// oder Next-Server. Aufruf aus dem Projektstamm:
//   node --test tests/zoe-ui-adapter.test.cjs
// Muster wie tests/live-selection.test.cjs (stripTypeScriptTypes, keine Imports).

const { readFileSync } = require("node:fs");
const { stripTypeScriptTypes } = require("node:module");
const { test } = require("node:test");
const assert = require("node:assert/strict");

const code = stripTypeScriptTypes(readFileSync("lib/zoe-ui/model.ts", "utf8"))
  .replace(/^import .*$/gm, "")
  .replace(/^export /gm, "");
const M = new Function(
  code +
    "\nreturn { inView, istFreiLive, countsFor, queryProfiles, compareProfiles, buildCandidates, planDecision," +
    " mapDecideResult, statusFromDb, hasStableId, planWeek, slotKey, cleanSlots, normalizeSearch, PAGE_SIZE };",
)();

const now = 1783000000000;
const TTL = 7 * 60_000;
const CHECK = 5 * 60_000;

function room(id, extra = {}) {
  return {
    id, market: "DE", room: "9" + String(id).length + "1", handle: "h_" + id, status: "live",
    at: now - 1000, start: now - 600_000, startKnown: true, inMaster: true, isTeam: false,
    diamonds: 100, viewersNow: 10, viewersTotal: 50, likes: 5, ...extra,
  };
}
function input(rooms, extra = {}) {
  return {
    now, rooms, checks: [], freeIds: { DE: new Set(), FR: new Set() }, decisions: [], watch: new Map(),
    own: [], ownStale: { DE: false, FR: false }, roomTTL: TTL, checkTTL: CHECK, ...extra,
  };
}
const ids = (list) => list.map((p) => p.id);
const req = (view, extra = {}) => ({ market: "DE", view, search: "", only: false, order: "diamonds", offset: 0, limit: 24, ...extra });

// ── Filter: frei / gebunden / unklar / eigen / rot ─────────────────────────

test("frei: nur bestaetigt freie im Scouting, offene nur als Zahl 'in Pruefung' (Update 7)", () => {
  const all = M.buildCandidates(input([room("free1"), room("pend1")], { freeIds: { DE: new Set(["free1"]), FR: new Set() } }));
  const live = M.queryProfiles(all, req("live"));
  assert.deepEqual(ids(live.items), ["free1"]);
  assert.deepEqual(all.filter(M.istFreiLive).map((p) => p.id), ["free1"]);
  assert.equal(M.countsFor(all, "DE").pruefung, 1);
  assert.equal(all.find((p) => p.id === "free1").quelle, "master");
  const pend = all.find((p) => p.id === "pend1");
  assert.equal(pend.eligible, "unknown"); // ohne Pruefung nie frei
  assert.equal(pend.live, true);
});

test("gebunden: frische negative Pruefung im selben Raum = 'bound', nicht im Scouting", () => {
  const r = room("b1");
  const all = M.buildCandidates(input([r], { checks: [{ id: "b1", market: "DE", room: r.room, eligible: false, at: now - 10_000 }] }));
  assert.equal(all[0].eligible, "bound");
  // Update 7: nicht frei erscheint gar nicht (auch nicht als "in Pruefung")
  assert.equal(M.queryProfiles(all, req("live")).total, 0);
  assert.equal(M.countsFor(all, "DE").pruefung, 0);
  assert.equal(M.queryProfiles(all, req("master")).total, 1);
  // alte negative Pruefung: unklar statt gebunden
  const old = M.buildCandidates(input([r], { checks: [{ id: "b1", market: "DE", room: r.room, eligible: false, at: now - CHECK - 1 }] }));
  assert.equal(old[0].eligible, "unknown");
});

test("unklar: Status unknown/error oder alte LIVE-Meldung = live null (weder frei noch offline)", () => {
  const all = M.buildCandidates(
    input([room("u1", { status: "unknown" }), room("e1", { status: "error" }), room("s1", { at: now - TTL - 1 }), room("x1", { status: "ended" })],
      { freeIds: { DE: new Set(["u1", "e1", "s1"]), FR: new Set() } }),
  );
  const by = Object.fromEntries(all.map((p) => [p.id, p]));
  assert.equal(by.u1.live, null);
  assert.equal(by.e1.live, null);
  assert.equal(by.s1.live, null);
  assert.equal(by.x1.live, false);
  for (const p of all) assert.notEqual(p.eligible, "free");
  assert.equal(M.queryProfiles(all, req("live")).total, 0);
  // Messwerte nur bei laufendem LIVE, sonst null (keine alten Zahlen als Istwert)
  assert.equal(by.u1.diamonds, null);
});

test("eigen: eigene Creator nie im Scouting, auch nicht im anderen Markt", () => {
  const rooms = [room("t1", { isTeam: true }), room("t1", { market: "FR", isTeam: false, room: "777" })];
  const all = M.buildCandidates(input(rooms, { freeIds: { DE: new Set(["t1"]), FR: new Set(["t1"]) } }));
  assert.equal(all.filter((p) => p.id === "t1").length, 0);
  const own = M.buildCandidates(input([], { own: [{ handle: "star", market: "DE", listed: true, diamonds: 5 }] }));
  assert.equal(own[0].own, true);
  assert.equal(own[0].eligible, "own");
  assert.equal(own[0].id, "bs:DE:star");
  assert.equal(M.queryProfiles(own, req("live")).total, 0);
  assert.equal(M.queryProfiles(own, req("today")).total, 1);
});

test("eigen: veralteter Backstage-Stand ist nicht 'jetzt LIVE'", () => {
  const own = M.buildCandidates(input([], { own: [{ handle: "star", market: "DE", listed: true, diamonds: 5 }], ownStale: { DE: true, FR: false } }));
  assert.equal(own[0].live, null);
  assert.equal(M.queryProfiles(own, req("today")).total, 0);
  assert.equal(M.queryProfiles(own, req("own")).total, 1);
});

test("rot: dauerhaft ausgeschlossen ueber die stabile ID, auch mit neuem Handle und neuem Raum", () => {
  const dec = [{ id: "r1", handle: "alt_name", market: "DE", state: "red", version: 3 }];
  const fresh = room("r1", { handle: "neuer_name", room: "5551" });
  const all = M.buildCandidates(input([fresh], { decisions: dec, freeIds: { DE: new Set(["r1"]), FR: new Set() } }));
  assert.equal(all.length, 1);
  assert.equal(all[0].status, "off");
  assert.equal(all[0].version, 3);
  assert.equal(M.queryProfiles(all, req("live")).total, 0);
  assert.equal(M.queryProfiles(all, req("master")).total, 0);
  assert.deepEqual(ids(M.queryProfiles(all, req("off")).items), ["r1"]);
  // ohne aktuellen Raum bleibt die Entscheidung sichtbar
  const gone = M.buildCandidates(input([], { decisions: dec }));
  assert.deepEqual(ids(M.queryProfiles(gone, req("off")).items), ["r1"]);
  assert.equal(gone[0].live, null);
});

test("gruen: zugeordnet erscheint in 'mine', nicht im Scouting", () => {
  const all = M.buildCandidates(input([room("g1")], {
    decisions: [{ id: "g1", handle: "h_g1", market: "DE", state: "green", version: 1 }],
    freeIds: { DE: new Set(["g1"]), FR: new Set() },
  }));
  assert.equal(M.queryProfiles(all, req("live")).total, 0);
  assert.equal(M.queryProfiles(all, req("mine")).total, 1);
});

test("ZOE 1.1: Gruen eines anderen = reserviert, weder frei noch in 'mine'; auch im anderen Markt", () => {
  const decisions = [{ id: "g1", handle: "h_g1", market: "FR", state: "green", version: 1, by: "user-a" }];
  const freeIds = { DE: new Set(["g1"]), FR: new Set() };
  const other = M.buildCandidates(input([room("g1")], { decisions, freeIds, viewer: "user-b" }));
  assert.equal(M.queryProfiles(other, req("live")).total, 0);
  assert.equal(M.queryProfiles(other, req("mine")).total, 0);
  assert.equal(other.find((p) => p.id === "g1" && p.market === "DE").status, "taken");
  const owner = M.buildCandidates(input([room("g1")], { decisions, freeIds, viewer: "user-a" }));
  assert.equal(M.queryProfiles(owner, req("mine")).total, 1);
  assert.equal(M.countsFor(owner, "DE").mine, 1);
  assert.equal(M.countsFor(other, "DE").mine, 0);
});

test("ZOE 1.1: persoenlich ausgeblendet nur fuer den Betrachter, andere sehen das Profil weiter", () => {
  const freeIds = { DE: new Set(["f1"]), FR: new Set() };
  const me = M.buildCandidates(input([room("f1")], { freeIds, viewer: "user-a", hidden: new Set(["f1"]) }));
  assert.equal(M.queryProfiles(me, req("live")).total, 0);
  assert.equal(M.queryProfiles(me, req("master")).total, 0);
  assert.equal(M.queryProfiles(me, req("off")).total, 0); // kein globaler Ausschluss
  const other = M.buildCandidates(input([room("f1")], { freeIds, viewer: "user-b", hidden: new Set() }));
  assert.equal(M.queryProfiles(other, req("live")).total, 1);
});

test("ohne sec_uid: weder Kandidat noch entscheidbar", () => {
  const all = M.buildCandidates(input([room(null)], { freeIds: { DE: new Set([null]), FR: new Set() } }));
  assert.equal(all.length, 0);
  assert.equal(M.hasStableId("open:DE:123"), false);
  assert.equal(M.planDecision("open:DE:123", null, "off", 0).reason, "no_stable_id");
});

test("markierter Supporter nur bei laufendem LIVE, 'only' filtert darauf", () => {
  const all = M.buildCandidates(input([room("w1"), room("w2")], {
    freeIds: { DE: new Set(["w1", "w2"]), FR: new Set() },
    watch: new Map([["w1", "Markiert #abc123"]]),
  }));
  assert.deepEqual(ids(M.queryProfiles(all, req("live", { only: true })).items), ["w1"]);
  assert.equal(M.countsFor(all, "DE").watch, 1);
});

// ── Paging, stabile Reihenfolge, Zaehler ───────────────────────────────────

function many(n, diamonds = () => 7) {
  return Array.from({ length: n }, (_, i) => ({
    id: "id" + String(i).padStart(5, "0"), version: 0, handle: "c" + i, market: i % 3 === 0 ? "FR" : "DE", own: false,
    live: true, status: "active", eligible: "free", diamonds: diamonds(i), eyes: null, minutes: null, days: null,
    sessions: null, likes: null, views: null, watch: null, gift: null, history: [],
  }));
}

test("Paging 24: alle Treffer genau einmal, stabile Reihenfolge bei Gleichstand ueber ID", () => {
  const all = many(50_000).reverse(); // Eingabereihenfolge darf keine Rolle spielen
  const first = M.queryProfiles(all, req("live"));
  const total = all.filter((p) => p.market === "DE").length;
  assert.equal(first.total, total);
  assert.equal(first.items.length, M.PAGE_SIZE);
  const seen = new Set();
  let prevLast = null;
  for (let off = 0; off < Math.min(total, 24 * 40); off += 24) {
    const page = M.queryProfiles(all, req("live", { offset: off }));
    for (const p of page.items) {
      assert.ok(!seen.has(p.id), "doppelt: " + p.id);
      seen.add(p.id);
    }
    if (prevLast) assert.ok(prevLast < page.items[0].id, "Reihenfolge ueber Seiten");
    prevLast = page.items[page.items.length - 1].id;
  }
  // zweiter Aufruf liefert dieselbe Seite
  assert.deepEqual(ids(M.queryProfiles(all, req("live", { offset: 48 })).items), ids(M.queryProfiles([...all].reverse(), req("live", { offset: 48 })).items));
});

test("Sortierung: echte 0 vor fehlendem Wert, laufende zuerst, Name A-Z", () => {
  const list = many(4, (i) => [0, null, 5, 5][i]).map((p, i) => ({ ...p, market: "DE", live: i !== 3 }));
  assert.deepEqual(ids(M.queryProfiles(list, req("master")).items), ["id00002", "id00000", "id00001", "id00003"]);
  assert.deepEqual(M.queryProfiles(list, req("master", { order: "name" })).items.map((p) => p.handle), ["c0", "c1", "c2", "c3"]);
});

test("Zaehler gelten fuer alle Treffer der Region, nicht nur die Seite", () => {
  const all = many(1000);
  const de = all.filter((p) => p.market === "DE").length;
  const c = M.countsFor(all, "DE");
  assert.equal(c.live, de);
  assert.equal(c.master, de);
  assert.equal(M.countsFor(all, "DE", 7).own, 7);
  assert.equal(M.countsFor(all, "DE", null).own, null);
});

test("Suche: @ und Grossschreibung egal; Offset hinter dem Ende springt auf Seite 1", () => {
  const all = many(100);
  assert.deepEqual(M.queryProfiles(all, req("live", { search: "  @C10 " })).items.map((p) => p.handle), ["c10"]);
  const r = M.queryProfiles(all, req("live", { offset: 99_999 }));
  assert.equal(r.offset, 0);
  assert.equal(r.items.length, 24);
  assert.equal(M.queryProfiles(all, req("live", { limit: 5000 })).items.length, 48);
});

test("Push: alle Empfaenger ohne Seitenlimit", () => {
  const own = Array.from({ length: 60 }, (_, i) => ({ handle: "own" + i, market: "DE", listed: false, diamonds: null }));
  const all = M.buildCandidates(input([], { own }));
  assert.equal(M.queryProfiles(all, req("push")).items.length, 60);
});

// ── Entscheidungen: Abbildung auf live_decide ──────────────────────────────

test("Abbildung decide (ZOE 1.1): Rot = nur fuer mich ausblenden, Gruen, Zurueck, Global aktivieren", () => {
  // Rot erzeugt nie mehr eine globale Deaktivierung
  assert.deepEqual(M.planDecision("a1", null, "off", 0), { ok: true, action: "hide", expectedVersion: 0, previous: "active" });
  assert.deepEqual(M.planDecision("a1", null, "off", 0, { hidden: true }).reason, "nothing_to_do");
  assert.deepEqual(M.planDecision("a1", null, "active", 0, { hidden: true }), { ok: true, action: "unhide", expectedVersion: 0, previous: "off" });
  assert.deepEqual(M.planDecision("a1", null, "mine", 0), { ok: true, action: "green", expectedVersion: 0, previous: "active" });
  // vorhandener globaler Ausschluss: nur bestaetigtes Aktivieren (undo)
  assert.deepEqual(M.planDecision("a1", { state: "red", version: 1 }, "active", 1), { ok: true, action: "undo", expectedVersion: 1, previous: "off" });
  assert.deepEqual(M.planDecision("a1", { state: "green", version: 4 }, "active", 4), { ok: true, action: "undo", expectedVersion: 4, previous: "mine" });
  // nach Zuruecknahme (withdrawn) wieder Gruen mit der Version der Zuruecknahme
  assert.deepEqual(M.planDecision("a1", { state: "withdrawn", version: 2 }, "mine", 2), { ok: true, action: "green", expectedVersion: 2, previous: "active" });
});

test("Gruen gehoert dem Besitzer: andere sehen 'reserviert' und koennen weder zuruecknehmen noch nehmen", () => {
  const g = { state: "green", version: 3, by: "user-a" };
  assert.equal(M.statusFromDb("green", "user-a", "user-a"), "mine");
  assert.equal(M.statusFromDb("green", "user-a", "user-b"), "taken");
  assert.equal(M.statusFromDb("green", null, "user-b"), "taken");
  assert.deepEqual(M.planDecision("a1", g, "active", 3, { viewer: "user-a" }), { ok: true, action: "undo", expectedVersion: 3, previous: "mine" });
  assert.equal(M.planDecision("a1", g, "active", 3, { viewer: "user-b" }).reason, "not_owner");
  assert.equal(M.planDecision("a1", g, "mine", 3, { viewer: "user-b" }).reason, "taken");
  // Ausblenden einer fremden Reservierung ist erlaubt (rein persoenlich)
  assert.equal(M.planDecision("a1", g, "off", 3, { viewer: "user-b" }).action, "hide");
  // eigene Reservierung erst zurueckgeben
  assert.equal(M.planDecision("a1", g, "off", 3, { viewer: "user-a" }).reason, "undo_first");
});

test("Versionskonflikt: anderes Geraet hat inzwischen entschieden", () => {
  assert.equal(M.planDecision("a1", { state: "red", version: 1 }, "active", 0).reason, "version_conflict");
  assert.equal(M.planDecision("a1", { state: "withdrawn", version: 2 }, "mine", 0).reason, "version_conflict");
  // ZOE 1.1: persoenliches Ausblenden/Einblenden haengt nicht an der globalen Version
  assert.equal(M.planDecision("a1", null, "off", 3).action, "hide");
  assert.equal(M.planDecision("a1", { state: "green", version: 1, by: "x" }, "active", 0, { viewer: "me", hidden: true }).action, "unhide");
});

test("ZOE 1.1: 'Fuer mich ausgeblendet' als eigene Ansicht, auch ohne aktuellen Raum", () => {
  const hidden = new Set(["h1", "h2"]);
  const hiddenInfo = new Map([["h2", { handle: "alt_h2", market: "DE" }]]);
  const all = M.buildCandidates(input([room("h1")], { viewer: "me", hidden, hiddenInfo }));
  assert.deepEqual(ids(M.queryProfiles(all, req("hidden")).items).sort(), ["h1", "h2"]);
  assert.equal(M.countsFor(all, "DE").hidden, 2);
  assert.equal(M.queryProfiles(all, req("master")).total, 0);
});

test("Gruen <-> Rot nie in einem Schritt; gleicher Zustand und Unsinn abgelehnt", () => {
  assert.equal(M.planDecision("a1", { state: "green", version: 1 }, "off", 1).reason, "undo_first");
  assert.equal(M.planDecision("a1", { state: "red", version: 1 }, "mine", 1).reason, "undo_first");
  // global ausgeschlossen + persoenlich ausblenden: erlaubt, aendert global nichts
  assert.equal(M.planDecision("a1", { state: "red", version: 1 }, "off", 1).action, "hide");
  assert.equal(M.planDecision("a1", null, "active", 0).reason, "nothing_to_do");
  assert.equal(M.planDecision("a1", null, "delete", 0).reason, "bad_request");
  assert.equal(M.planDecision("a1", null, "off", -1).reason, "bad_request");
  assert.equal(M.planDecision("a1", null, "off", 1.5).reason, "bad_request");
});

test("Antwort von live_decide: Revision fuer Rueckgaengig, Ablehnung als Text", () => {
  assert.deepEqual(M.mapDecideResult({ ok: true, version: 5, state: "red" }, "active"), { ok: true, revision: 5, previous: "active" });
  const c = M.mapDecideResult({ ok: false, reason: "version_conflict" }, "active");
  assert.equal(c.ok, false);
  assert.match(c.message, /geändert/);
  assert.equal(M.mapDecideResult({ ok: false, reason: "???" }, "active").message, "Abgelehnt.");
  assert.equal(M.mapDecideResult({ ok: true }, "active").ok, false);
  assert.equal(M.mapDecideResult(null, "active").ok, false);
});

// ── Push-Entwurf ───────────────────────────────────────────────────────────

test("Planwoche: Sa-Di = kommender Mittwoch, Mi-Fr = Mittwoch der Folgewoche (Europe/Berlin)", () => {
  const at = (iso) => M.planWeek(Date.parse(iso));
  assert.equal(at("2026-12-19T12:00:00+01:00"), "2026-12-23"); // Samstag
  assert.equal(at("2026-12-20T23:30:00+01:00"), "2026-12-23"); // Sonntagabend
  assert.equal(at("2026-12-21T09:00:00+01:00"), "2026-12-23"); // Montag
  assert.equal(at("2026-12-22T09:00:00+01:00"), "2026-12-23"); // Dienstag
  assert.equal(at("2026-12-23T09:00:00+01:00"), "2026-12-30"); // Mittwoch
  assert.equal(at("2026-12-25T23:59:00+01:00"), "2026-12-30"); // Freitag
  assert.equal(at("2026-12-19T23:30:00Z"), "2026-12-23"); // UTC Sa = Berlin So 00:30
  assert.equal(M.slotKey("2026-12-23", "bs:DE:star"), "zoe.push.v1.2026-12-23.bs:DE:star");
});

test("Slots: nur Mi-So mit gueltiger Uhrzeit, je Tag einer", () => {
  assert.deepEqual(M.cleanSlots(["Mi 18:30", "Mo 10:00", "Mi 19:00", "So 20:00", "Do 25:00", 7, "<b>x</b>"]), ["Mi 18:30", "So 20:00"]);
  assert.deepEqual(M.cleanSlots("nope"), []);
});
test("Prüfungen werden pro Land einmal gelesen, bei Zeitgleichheit bleibt der erste Eintrag maßgeblich",()=>{
 let reads=0;
 const rooms=Array.from({length:500},(_,i)=>room("id"+i));
 const checks=rooms.flatMap(r=>[false,true].map(eligible=>({id:r.id,room:r.room,at:now,eligible,get market(){reads++;return 'DE'}})));
 const list=M.buildCandidates(input(rooms,{checks}));
 assert.equal(list.length,500);
 assert.ok(list.every(p=>p.eligible==="bound"));
 assert.equal(reads,checks.length*2);
});
