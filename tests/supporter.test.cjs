// Tests Supporter 1.4 (lib/supporter/events.ts, Filter in lib/zoe-ui/model.ts,
// Anzeige vendor/zoe-ui/src/supporter.js). Nur Testdaten, kein Netz, keine Datenbank.
// Aufruf aus dem Projektstamm:
//   node --test tests/supporter.test.cjs

const { readFileSync } = require("node:fs");
const { stripTypeScriptTypes } = require("node:module");
const { test } = require("node:test");
const assert = require("node:assert/strict");

// TypeScript ohne Build laden (Muster wie tests/zoe-ui-adapter.test.cjs)
function load(file, names) {
  const code = stripTypeScriptTypes(readFileSync(file, "utf8"))
    .replace(/^import .*$/gm, "")
    .replace(/^export \{[^}]*\};?$/gm, "")
    .replace(/^export /gm, "");
  return new Function(code + "\nreturn {" + names.join(",") + "};")();
}
const S = load("lib/supporter/events.ts", [
  "attributeEvents", "supportFor", "missingSupport", "tileHint", "markingsFor", "supporterLabel",
  "isStableCreatorId", "CATALOG_UNIT", "SUPPORT_SOURCE_LIVE", "SUPPORT_SOURCE_LATE", "alertState",
]);
const M = load("lib/zoe-ui/model.ts", ["supportMatches", "queryProfiles", "buildCandidates", "giftOf"]);

// Anzeige: supporter.js mit denselben Helfern wie im Bundle (ui.js)
const helpers = `
const fmt=n=>n==null?'–':Number(n).toLocaleString('de-DE');
const esc=x=>String(x??'').replace(/[<>"'&]/g,k=>({'<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;','&':'&amp;'}[k]));
const ic=()=>'';const btn=(a,h,c='')=>'<button data-a="'+a+'" class="'+c+'">'+h+'</button>';`;
const UI = new Function(helpers + readFileSync("vendor/zoe-ui/src/supporter.js", "utf8") + "\nreturn {supportBlock, supportSheet, supporterPanel};")();

// ── Testdaten (Pseudonyme, keine echten Konten) ───────────────────────────
const now = Date.parse("2026-12-20T20:00:00Z");
const iso = (min) => new Date(now - min * 60_000).toISOString();
const HOST_A = "MS4wLjABAAAA_testHostA_000000000001";
const HOST_B = "MS4wLjABAAAA_testHostB_000000000002";
const rooms = [
  { market: "DE", room: "7001", creatorId: HOST_A, handle: "test_host_a", start: now - 120 * 60_000 },
  { market: "DE", room: "7002", creatorId: HOST_B, handle: "test_host_b", start: now - 60 * 60_000 },
  { market: "DE", room: "7003", creatorId: null, handle: "test_offen", start: now - 60 * 60_000 },
];
function ev(id, extra = {}) {
  return {
    market: "DE", room_id: "7001", event_id: "g:7001:" + id + ":m_s1", kind: "gift", occurred_at: iso(10),
    recipient_role: "host", gift_name: "Rose", gift_count: 5, diamonds: 5, final: true, realtime: true,
    supporter_ref: "m:s1", supporter_marked: true, ...extra,
  };
}
const rows = [
  ev("1"), // zugeordnet an A
  ev("1"), // Doppelmeldung, zaehlt einmal
  ev("2", { recipient_role: "guest", gift_name: "Lion", diamonds: 29999 }), // Gast ohne ID
  ev("3", { recipient_role: "unknown" }), // Empfaenger leer
  ev("4", { final: false }), // Serie offen
  ev("5", { occurred_at: iso(200) }), // vor Raumstart
  ev("6", { occurred_at: new Date(now + 10 * 60_000).toISOString() }), // Zukunft
  ev("7", { room_id: "7003", event_id: "g:7003:7:m_s1" }), // Host ohne stabile ID
  ev("8", { realtime: false, diamonds: 100, gift_name: "GG", gift_count: 1, occurred_at: iso(5) }), // Nachlauf
  ev("9", { supporter_ref: "h:abcdef0123456789", room_id: "7002", event_id: "g:7002:9:h_abc", occurred_at: iso(3), diamonds: null }),
  ev("10", { kind: "visit", event_id: "v:7001:10:m_s2", supporter_ref: "m:s2", recipient_role: "unknown", gift_name: null, gift_count: null, diamonds: null }),
  ev("11", { supporter_ref: "Klarname Mit Leerzeichen" }), // kaputte Referenz
  ev("12", { kind: "agency_hint", event_id: "a:7001:12" }), // nie als Geschenk
  ev("13", { supporter_marked: false }),
  ev("14", { gift_count: 0 }),
];

test("nur Geschenke an den Host mit stabiler ID werden zugeordnet", () => {
  const att = S.attributeEvents(rows, rooms, now);
  assert.deepEqual(att.gifts.map((g) => g.eventId).sort(), ["g:7001:1:m_s1", "g:7001:8:m_s1", "g:7002:9:h_abc"]);
  for (const g of att.gifts) assert.ok([HOST_A, HOST_B].includes(g.recipientId));
  assert.equal(att.skipped.guest, 1);
  assert.equal(att.skipped.unknown, 1);
  assert.equal(att.skipped.host_without_id, 1);
  assert.equal(att.skipped.open_series, 1);
  assert.equal(att.skipped.before_start, 1);
  assert.equal(att.skipped.future, 1);
  assert.equal(att.skipped.duplicate, 1);
  assert.equal(att.skipped.not_marked, 1);
  assert.equal(att.skipped.invalid, 3); // kaputte Ref, agency_hint, Menge 0
});

test("gleiche Ereignis-ID mit abweichendem Inhalt: Ereignis faellt ganz weg", () => {
  const att = S.attributeEvents([ev("50"), ev("50", { gift_count: 99 }), ev("51"), ev("51", { final: false, gift_count: 2 })], rooms, now);
  assert.deepEqual(att.gifts.map((g) => g.eventId), ["g:7001:51:m_s1"]);
  assert.equal(att.skipped.conflict, 1);
});

test("Anwesenheit getrennt vom Geschenk", () => {
  const att = S.attributeEvents(rows, rooms, now);
  assert.equal(att.visits.length, 1);
  assert.equal(att.visits[0].hostId, HOST_A);
  assert.ok(!att.gifts.some((g) => g.supporterRef === "m:s2"));
});

test("Wert nur bei live empfangenem Ereignis, als Katalogwert gekennzeichnet", () => {
  const att = S.attributeEvents(rows, rooms, now);
  const live = att.gifts.find((g) => g.eventId === "g:7001:1:m_s1");
  const late = att.gifts.find((g) => g.eventId === "g:7001:8:m_s1");
  assert.equal(live.catalogDiamonds, 5);
  assert.equal(live.source, S.SUPPORT_SOURCE_LIVE);
  assert.equal(late.catalogDiamonds, null);
  assert.equal(late.source, S.SUPPORT_SOURCE_LATE);
  const s = S.supportFor(HOST_A, "DE", att, ["7001"], now);
  assert.equal(s.gifts[0].unit, S.CATALOG_UNIT);
});

test("Profilblock je Creator: wer, wem, Geschenk, Menge, Zeit, Quelle; Gast nur als Zahl", () => {
  const att = S.attributeEvents(rows, rooms, now);
  const s = S.supportFor(HOST_A, "DE", att, ["7001"], now);
  assert.equal(s.giftTotal, 2);
  assert.equal(s.supporters, 1);
  assert.deepEqual(s.unassigned, { guest: 1, unknown: 1, hostWithoutId: 0 });
  assert.equal(s.visitTotal, 1);
  assert.equal(s.agency, null);
  const g = s.gifts.find((x) => x.eventId === "g:7001:1:m_s1");
  assert.deepEqual(
    { supporter: g.supporter, recipient: g.recipient, gift: g.gift, count: g.count, at: g.at },
    { supporter: "Markiert s1", recipient: "@test_host_a", gift: "Rose", count: 5, at: iso(10) },
  );
  // Raum ohne stabile ID: kein Creator bekommt das Geschenk
  const b = S.supportFor(HOST_B, "DE", att, ["7002"], now);
  assert.equal(b.giftTotal, 1);
  assert.equal(b.gifts[0].supporter, "Markiert #abcdef");
});

test("Kachel-Hinweis nur bei zugeordnetem Geschenk", () => {
  const att = S.attributeEvents(rows.filter((r) => r.recipient_role !== "host"), rooms, now);
  const s = S.supportFor(HOST_A, "DE", att, ["7001"], now);
  assert.equal(s.giftTotal, 0);
  assert.equal(S.tileHint(s), null);
  assert.equal(S.tileHint(S.missingSupport(now)), null);
  const full = S.supportFor(HOST_A, "DE", S.attributeEvents(rows, rooms, now), ["7001"], now);
  assert.equal(S.tileHint(full), "Markiert s1");
});

test("Markierungen ohne Klarnamen, Geschenk und Anwesenheit getrennt gezaehlt", () => {
  const m = S.markingsFor(S.attributeEvents(rows, rooms, now), "DE");
  assert.deepEqual(m.map((x) => [x.supporter, x.creatorsWithGift, x.gifts, x.visits]), [
    ["Markiert s1", 1, 2, 0],
    ["Markiert #abcdef", 1, 1, 0],
    ["Markiert s2", 0, 0, 1],
  ]);
  assert.equal(S.markingsFor(S.attributeEvents(rows, rooms, now), "FR").length, 0);
});

test("Watchlist-Markierung wl:<id> wird angezeigt und zugeordnet", () => {
  assert.equal(S.supporterLabel("wl:42"), "Watchlist #42");
  const att = S.attributeEvents([ev("60", { supporter_ref: "wl:42", event_id: "g:7001:60:wl_42" })], rooms, now);
  assert.equal(att.gifts.length, 1);
  assert.equal(att.gifts[0].supporter, "Watchlist #42");
});

test("Platzhalter-IDs sind keine stabile Creator-ID", () => {
  assert.equal(S.isStableCreatorId("open:DE:abc"), false);
  assert.equal(S.isStableCreatorId("bs:DE:abc"), false);
  assert.equal(S.isStableCreatorId(HOST_A), true);
});

// ── Filter im Modell ───────────────────────────────────────────────────────
function prof(id, extra = {}) {
  return {
    id, version: 0, handle: "h_" + id, market: "DE", own: false, live: true, status: "active", eligible: "free",
    diamonds: 1, eyes: 1, minutes: 1, days: null, sessions: null, likes: null, views: null, history: [], ...extra,
  };
}
const req = (extra) => ({ market: "DE", view: "live", search: "", only: false, order: "diamonds", offset: 0, limit: 24, ...extra });

test("Filter gift/visit/all und only", () => {
  const att = S.attributeEvents(rows, rooms, now);
  const sA = S.supportFor(HOST_A, "DE", att, ["7001"], now);
  const visitOnly = { ...S.supportFor("X", "DE", att, [], now), visitTotal: 1, visits: [{ at: iso(1), supporter: "Markiert s2" }] };
  const list = [prof("A", { watch: "Markiert s1", supporter: sA }), prof("B", { supporter: visitOnly }), prof("C")];
  const ids = (r) => M.queryProfiles(list, r).items.map((p) => p.id).sort();
  assert.deepEqual(ids(req({})), ["A", "B", "C"]);
  assert.deepEqual(ids(req({ support: "gift" })), ["A"]);
  assert.deepEqual(ids(req({ only: true })), ["A"]);
  assert.deepEqual(ids(req({ support: "visit" })), ["A", "B"]);
  // Quelle fehlt: kein Treffer im Geschenkfilter
  assert.deepEqual(ids({ ...req({ support: "gift" }) }).length, 1);
  assert.equal(M.supportMatches(prof("D", { watch: "x", supporter: S.missingSupport(now) }), req({ support: "gift" })), false);
  // Codex P2: beendetes Live (watch leer) mit zugeordnetem Geschenk bleibt im Geschenkfilter
  assert.equal(M.supportMatches(prof("E", { live: false, watch: null, supporter: sA }), req({ view: "master", support: "gift" })), true);
});

test("buildCandidates haengt Supporter-Block und Kurzform an", () => {
  const att = S.attributeEvents(rows, rooms, now);
  const sA = S.supportFor(HOST_A, "DE", att, ["7001"], now);
  const out = M.buildCandidates({
    now,
    rooms: [{ id: HOST_A, market: "DE", room: "7001", handle: "test_host_a", status: "live", at: now - 1000,
      start: now - 3600_000, startKnown: true, inMaster: true, isTeam: false, diamonds: 1, viewersNow: 1, viewersTotal: 1, likes: 1 }],
    checks: [], freeIds: { DE: new Set([HOST_A]), FR: new Set() }, decisions: [],
    watch: new Map([[HOST_A, "Markiert s1"]]), support: new Map([[HOST_A, sA]]),
    own: [], ownStale: { DE: false, FR: false }, roomTTL: 7 * 60_000, checkTTL: 5 * 60_000,
  });
  assert.equal(out[0].supporter, sA);
  assert.deepEqual(out[0].gift, { name: sA.gifts[0].gift, amount: sA.gifts[0].count, unit: "×" });
});

// ── Anzeige ────────────────────────────────────────────────────────────────
test("Profilblock: Zuordnung sichtbar, Gast nicht dem Host zugerechnet, Daten fehlen bei Ausfall", () => {
  const att = S.attributeEvents(rows, rooms, now);
  const html = UI.supportBlock({ handle: "test_host_a", supporter: S.supportFor(HOST_A, "DE", att, ["7001"], now) }, "ok");
  assert.match(html, /Markiert s1 → @test_host_a/);
  assert.match(html, /Rose · 5× ·/);
  assert.match(html, /5 Diamanten Katalogwert/);
  assert.match(html, /kein belastbares Feld/);
  assert.match(html, /1 Geschenk markierter Supporter im Raum nicht zugeordnet \(an Gäste\)/);
  assert.match(html, /Markiert s1 hat im Raum von @test_host_a geschenkt/); // Weg A
  assert.match(html, /Nicht @test_host_a zugerechnet/);
  assert.match(html, /Besuche \(Eintritt, kein Geschenk\)/);   // HISTORIE-1015b: nur Eintritt belegt
  assert.doesNotMatch(html, /Anwesenheit/);
  assert.match(html, /Wird nie aus Geschenken abgeleitet/);
  assert.match(UI.supportBlock({ handle: "x", supporter: null }, "missing"), /Daten fehlen/);
  // HTML wird escaped
  const evil = S.supportFor(HOST_A, "DE", S.attributeEvents([ev("99", { gift_name: "<img src=x>" })], rooms, now), ["7001"], now);
  assert.doesNotMatch(UI.supportBlock({ handle: "a", supporter: evil }, "ok"), /<img/);
});

test("Filterdialog: drei Filter, Markierungen, Hinweis auf fehlende Vollstaendigkeit", () => {
  const html = UI.supportSheet({ markings: S.markingsFor(S.attributeEvents(rows, rooms, now), "DE"), supportState: "ok" }, "gift");
  assert.match(html, /data-a="sup-all"/);
  assert.match(html, /data-a="sup-gift" class="supopt on"/);
  assert.match(html, /data-a="sup-visit"/);
  assert.match(html, /Markiert s2.*0 Ereignisse · 1× eingetreten/s);   // HISTORIE-1015b
  assert.match(html, /Mit Besuch eines markierten Supporters/);
  assert.doesNotMatch(html, /anwesend|Anwesenheit/);
  assert.match(html, /keine Vollständigkeit für fremde Räume/);
  assert.doesNotMatch(UI.supportSheet({ markings: [], supportState: "ok" }, "all"), /Watchlist leer/);
});

test("Watchlist bleibt unabhängig von Ereignissen erreichbar, Sperre ist keine Null", () => {
  const link = 'href="/portal/admin/scouting#supporter-watchlist"';
  assert.match(readFileSync("app/portal/admin/scouting/page.tsx","utf8"), /id="supporter-watchlist"/);
  for (const supportState of ["ok","inactive","missing"]) {
    const html = UI.supportSheet({markings:[], supportState, supportRoomWs:"blocked",supportDays:30},"all");
    assert.ok(html.includes(link));
    assert.match(html,/Besuche und Geschenke · 30 Tage/);
    assert.doesNotMatch(html,/Watchlist leer/);
    if (supportState === "inactive") assert.match(html,/Erfassung gesperrt/);
    if (supportState === "missing") assert.doesNotMatch(html,/Keine Besuche/);
  }
  for(const [state,alerts] of [["nicht_scharf",null],["aktiv",[]]]){
    const html = UI.supporterPanel(alerts,"DE",false,{state, roomWs:"blocked",gifts:0,visits:0});
    assert.match(html,/Erfassung gesperrt/);
    assert.ok(html.includes(link));
    assert.doesNotMatch(html,/0 abgeschlossene|0 Besuche|blocked/);
    if (state === "nicht_scharf") assert.match(html,/nicht scharfgeschaltet/);
  }
});

// ── Abgleich 1.7 (AN_CLAUDE_ZOE_ABGLEICH_00_BIS_21, 03/04/12) ─────────────
const UNKNOWN = "MS4wLjABAAAA_unbekannterHost_000000009";
const roomsKnown = [
  { market: "DE", room: "7001", creatorId: HOST_A, handle: "test_host_a", start: now - 120 * 60_000, known: "master" },
  { market: "DE", room: "7009", creatorId: UNKNOWN, handle: "fremd_host", start: now - 30 * 60_000, known: null },
];

test("1.7: Supporter auch ausserhalb der Masterliste, unbekannter Host nur als Hinweis", () => {
  const rows2 = [ev("70"), ev("71", { room_id: "7009", event_id: "g:7009:71:m_s1", occurred_at: iso(2), gift_name: "Lion", gift_count: 1, diamonds: 29999 })];
  const att = S.attributeEvents(rows2, roomsKnown, now);
  // Zuordnung haengt nicht an der Masterliste: Raum berechtigt erfasst, Host mit stabiler ID
  const g = att.gifts.find((x) => x.room === "7009");
  assert.equal(g.recipientId, UNKNOWN);
  assert.equal(g.recipientKnown, null);
  const m = S.markingsFor(att, "DE")[0];
  assert.deepEqual(m.recipients.map((r) => [r.handle, r.known, r.gifts]), [["@fremd_host", null, 1], ["@test_host_a", "master", 1]]);
  const html = UI.supportSheet({ markings: S.markingsFor(att, "DE"), supportState: "ok" }, "all");
  assert.match(html, /@fremd_host · 1 Ereignis · 1 Geschenk · .* · in unseren Listen nicht gefunden · nur Hinweis/);   // Oberchat 24.12.
  assert.match(html, /@test_host_a · 1 Ereignis · 5 Geschenke · .* · Masterliste/);
  // ins freie Raster erst mit Bestand + frischer positiver Pruefung: unbekannter Host -> kein Kandidat
  const support = new Map([[UNKNOWN, S.supportFor(UNKNOWN, "DE", att, ["7009"], now)]]);
  const out = M.buildCandidates({
    now, rooms: [{ id: UNKNOWN, market: "DE", room: "7009", handle: "fremd_host", status: "live", at: now - 1000,
      start: now - 30 * 60_000, startKnown: true, inMaster: false, isTeam: false, diamonds: 1, viewersNow: 1, viewersTotal: 1, likes: 1 }],
    checks: [], freeIds: { DE: new Set([UNKNOWN]), FR: new Set() }, decisions: [], watch: new Map([[UNKNOWN, "Markiert s1"]]), support,
    own: [], ownStale: { DE: false, FR: false }, roomTTL: 7 * 60_000, checkTTL: 5 * 60_000,
  });
  assert.equal(out.length, 0);
});

test("1.7: bestaetigtes Geschenk genau einmal, mit Empfaenger, Raum, Zeit, Geschenk, Menge; Wert nur mit Einheit und Quelle", () => {
  const att = S.attributeEvents([ev("80"), ev("80"), ev("80", { final: false })], roomsKnown, now);
  const s = S.supportFor(HOST_A, "DE", att, ["7001"], now);
  assert.equal(s.giftTotal, 1);
  const g = s.gifts[0];
  assert.deepEqual([g.recipient, g.room, g.at, g.gift, g.count, g.value, g.unit, g.source],
    ["@test_host_a", "7001", iso(10), "Rose", 5, 5, S.CATALOG_UNIT, S.SUPPORT_SOURCE_LIVE]);
  const html = UI.supportBlock({ handle: "test_host_a", supporter: s }, "ok");
  assert.equal((html.match(/data-event=/g) || []).length, 1);
  assert.match(html, /Rose · 5× · .* · Raum 7001/);
  assert.match(html, /Wert: 5 Diamanten Katalogwert · Quelle: Raumverbindung Haupt-PC \(live\)/);
});

test("1.7: Wechsel Supporter -> Empfaenger und Creator -> Supporter", () => {
  const att = S.attributeEvents([ev("90"), ev("91", { supporter_ref: "wl:7", event_id: "g:7001:91:wl_7", occurred_at: iso(3) })], roomsKnown, now);
  // Creator -> seine Supporter
  const s = S.supportFor(HOST_A, "DE", att, ["7001"], now);
  assert.deepEqual(s.gifts.map((g) => g.supporter).sort(), ["Markiert s1", "Watchlist #7"]);
  // Supporter -> Empfaengerhistorie
  const wl = S.markingsFor(att, "DE").find((m) => m.supporter === "Watchlist #7");
  assert.deepEqual(wl.recipients.map((r) => r.handle), ["@test_host_a"]);
});

test("1.7: fehlende oder inaktive Erfassung klar ausgewiesen, keine falsche Null", () => {
  const html = UI.supportBlock({ handle: "x", supporter: null }, "inactive");
  assert.match(html, /Erfassung unklar · Der Status der Raumverbindung fehlt\. Keine bestätigte Null/);
  assert.doesNotMatch(html, /Erfassung aus|ist aus/);
  assert.match(UI.supportSheet({ markings: [], supportState: "inactive" }, "all"), /Erfassung unklar/);
  // Hotfix 7.1.11: Grund statt pauschal "aus"
  for (const [rw, k, t] of [["blocked", "gesperrt", /Sperre/], ["stale", "veraltet", /zu alt/], ["unreachable", "unvollständig", /Euler bestätigt/],
    ["outside_window", "unvollständig", /Euler bestätigt/], ["not_connected", "noch nicht verbunden", /Raumdaten über Euler, noch nicht verbunden/ /* Aura 26.12.: nur Euler */]]) {
    const b = UI.supportBlock({ handle: "x", supporter: null }, "inactive", rw);
    assert.match(b, new RegExp("Erfassung " + k + " · "), rw);
    assert.match(b, t, rw);
    assert.match(b, /Keine bestätigte Null/, rw);
    assert.doesNotMatch(b, /Erfassung aus/, rw);
    assert.match(UI.supportSheet({ markings: [], supportState: "inactive", supportRoomWs: rw }, "all"), new RegExp("Erfassung " + k), rw);
  }
  assert.doesNotMatch(UI.supportBlock({ handle: "x", supporter: null }, "ok", "ok"), /Erfassung/);
  assert.match(UI.supportBlock({ handle: "x", supporter: null }, "missing"), /Daten fehlen/);
});

test("1.7: Anwesenheit ist kein Geschenk, keine Agenturbindung daraus", () => {
  const att = S.attributeEvents([ev("95", { kind: "visit", event_id: "v:7001:95", recipient_role: "unknown", gift_name: null, gift_count: null })], roomsKnown, now);
  const s = S.supportFor(HOST_A, "DE", att, ["7001"], now);
  assert.equal(s.giftTotal, 0);
  assert.equal(s.visitTotal, 1);
  assert.equal(s.agency, null);
  assert.equal(S.tileHint(s), null);
  const html = UI.supportBlock({ handle: "test_host_a", supporter: s }, "ok");
  assert.match(html, /Besuche \(Eintritt, kein Geschenk\)/);
  assert.match(html, /Wird nie aus Geschenken abgeleitet/);
});

test("Vorgabe Nesip: zwei Konten derselben Agentur bleiben getrennt (je eigene Geschenke und Empfaenger)", () => {
  const att = S.attributeEvents([
    ev("a1", { supporter_ref: "wl:21", event_id: "g:7001:a1:wl_21" }),
    ev("b1", { supporter_ref: "wl:22", event_id: "g:7009:b1:wl_22", room_id: "7009", occurred_at: iso(2) }),
  ], roomsKnown, now);
  const m = S.markingsFor(att, "DE");
  assert.deepEqual(m.map((x) => [x.supporter, x.gifts, x.recipients.map((r) => r.handle)]).sort(),
    [["Watchlist #21", 1, ["@test_host_a"]], ["Watchlist #22", 1, ["@fremd_host"]]]);
  // keine Agentur-Buendelung im Ergebnis
  assert.doesNotMatch(JSON.stringify(m), /agentur|agency|compass/i);
});

// ── R2 §3 (AN_CLAUDE_DIREKT_P0-1133_U2-0605_LIVE): Markt, stabile ID, Raum ─────
test("R2: zwei Raeume desselben Kontos - Geschenk im ersten, Besuch im zweiten, je einmal, kein Gastgeschenk beim Host", () => {
  const raeume = [
    { market: "DE", room: "8001", creatorId: HOST_A, handle: "test_host_a", start: now - 120 * 60_000, known: "master" },
    { market: "DE", room: "8002", creatorId: HOST_A, handle: "test_host_a", start: now - 20 * 60_000, known: "master" },
  ];
  const rows = [
    ev("r1", { room_id: "8001", event_id: "g:8001:r1:wl_5", supporter_ref: "wl:5" }),
    ev("r1", { room_id: "8001", event_id: "g:8001:r1:wl_5", supporter_ref: "wl:5" }), // Doppelmeldung
    ev("r2", { room_id: "8001", event_id: "g:8001:r2:wl_5", supporter_ref: "wl:5", recipient_role: "guest" }), // Gast
    ev("r3", { room_id: "8002", event_id: "v:8002:wl_5", supporter_ref: "wl:5", kind: "visit", recipient_role: "unknown",
      gift_name: null, gift_count: null, diamonds: null, occurred_at: iso(5) }),
    ev("r4", { market: "FR", room_id: "8001", event_id: "g:8001:r4:wl_5", supporter_ref: "wl:5" }), // anderer Markt
  ];
  const att = S.attributeEvents(rows, raeume, now);
  const s = S.supportFor(HOST_A, "DE", att, ["8001", "8002"], now);
  assert.equal(s.giftTotal, 1); // genau einmal
  assert.equal(s.gifts[0].room, "8001"); // Geschenk im ersten Raum
  assert.equal(s.visitTotal, 1); // Besuch im zweiten Raum, getrennt
  assert.deepEqual(s.unassigned, { guest: 1, unknown: 0, hostWithoutId: 0 }); // Gast nicht beim Host
  assert.equal(s.agency, null); // keine Agenturbindung aus einem Geschenk
  const m = S.markingsFor(att, "DE");
  assert.deepEqual(m.map((x) => [x.supporter, x.gifts, x.visits, x.recipients.length]), [["Watchlist #5", 1, 1, 1]]);
  assert.equal(S.markingsFor(att, "FR").length, 0); // FR-Raum ohne bekannten Raum im Markt -> nichts
});

test("R2: Glocke nennt den belegten Grund statt pauschal 'deaktiviert'", () => {
  const rows = [ev("z1"), ev("z1"), ev("z2", { final: false }), ev("z3", { kind: "visit", event_id: "v:7001:z3" })];
  const st = S.alertState(true, null, "ok", rows, "DE", now);
  assert.deepEqual(st, { state: "nicht_scharf", roomWs: "ok", gifts: 1, visits: 1 });
  const html = UI.supporterPanel(null, "DE", false, st);
  assert.match(html, /noch nicht freigegeben \(nicht scharfgeschaltet\)/);
  assert.match(html, /1 abgeschlossenes Geschenk · 1 Besuch · Raum verbunden/);
  assert.doesNotMatch(html, /deaktiviert oder die Verbindung fehlt/);
  assert.match(UI.supporterPanel(null, "DE", false, S.alertState(false, null, null, [], "DE", now)), /LIVE-Daten nicht lesbar/);
  assert.equal(S.alertState(true, now - 1000, "ok", [], "DE", now).state, "aktiv");
  // Codex P2: Zukunft = nicht scharf; gestoerte Raumverbindung -> keine "keine Geschenke"-Aussage
  assert.equal(S.alertState(true, now + 60_000, "ok", [], "DE", now).state, "nicht_scharf");
  const gestört = UI.supporterPanel([], "DE", false, S.alertState(true, now - 1000, "stale", [], "DE", now));
  assert.match(gestört, /Erfassung gestört.*zu alt.*können fehlen/);
  assert.doesNotMatch(gestört, /Aktuell keine bestätigten Geschenke/);
});

test("Korrektur Nesip: eigene Creator bekommen denselben Supporter-Block wie alle anderen", () => {
  const leer = UI.supportBlock({ handle: "eigen", own: true, supporter: null }, "ok");
  assert.match(leer, /Keine markierten Ereignisse im Datenfenster/); // Hotfix 7.1.5: gekuerzt
  assert.doesNotMatch(leer, /nicht verbunden \(Entscheidung/);
  const att = S.attributeEvents([ev("own1")], rooms, now);
  const voll = UI.supportBlock({ handle: "test_host_a", own: true, supporter: S.supportFor(HOST_A, "DE", att, ["7001"], now) }, "ok");
  assert.match(voll, /Markiert s1 → @test_host_a/);
});

// ── Weg A (Entscheidung Nesip 22.12.2026): Empfaenger nicht belegt ─────────
test("Weg A: unbekannter Empfaenger wird als 'im Raum geschenkt' gezeigt, nie dem Host zugeordnet", () => {
  const att = S.attributeEvents([
    ev("wa1", { recipient_role: "unknown", supporter_ref: "wl:3", event_id: "g:7001:wa1:wl_3" }),
    ev("wa2", { recipient_role: "host", room_id: "7003", event_id: "g:7003:wa2:wl_3", supporter_ref: "wl:3", occurred_at: iso(4) }), // Raum ohne ID
    ev("wa3", { recipient_role: "guest", event_id: "g:7001:wa3:wl_3", supporter_ref: "wl:3" }), // Gast: nur Zahl
    ev("wa1", { recipient_role: "unknown", supporter_ref: "wl:3", event_id: "g:7001:wa1:wl_3" }), // Doppel
  ], rooms, now);
  assert.equal(att.gifts.length, 0); // keine Zuordnung
  assert.deepEqual(att.roomGifts.map((g) => [g.room, g.roomHandle, g.roomCreatorId]).sort(),
    [["7001", "test_host_a", HOST_A], ["7003", "test_offen", null]]);
  const s = S.supportFor(HOST_A, "DE", att, ["7001"], now);
  assert.equal(s.giftTotal, 0);
  assert.equal(s.inRoomTotal, 1);
  assert.equal(S.tileHint(s), null); // kein Stern an der Kachel
  const html = UI.supportBlock({ handle: "test_host_a", supporter: s }, "ok");
  assert.match(html, /Watchlist #3 hat im Raum von @test_host_a geschenkt/);
  assert.match(html, /Empfänger nicht belegt/);
  assert.match(html, /1 Geschenk markierter Supporter im Raum nicht zugeordnet \(an Gäste\)/);
  assert.doesNotMatch(html, /Watchlist #3 → @test_host_a/);
  const m = S.markingsFor(att, "DE")[0];
  assert.deepEqual([m.gifts, m.roomGifts, m.recipients.length, m.inRooms.map((r) => r.handle).sort()],
    [0, 2, 0, ["@test_host_a", "@test_offen"]]);
  const sheet = UI.supportSheet({ markings: S.markingsFor(att, "DE"), supportState: "ok" }, "all");
  assert.match(sheet, /Im Raum geschenkt, Empfänger nicht belegt \(2\)/);
});

test("HISTORIE-1015b: handle im Gast-Hinweis wird escaped, Einzahl und Mehrzahl stimmen", () => {
  const sup = (n) => ({ giftTotal: 0, unassigned: { guest: n }, visits: [], visitTotal: 0 });
  const evil = UI.supportBlock({ handle: '<img src=x onerror=alert(1)>"&', supporter: sup(1) }, "ok");
  assert.doesNotMatch(evil, /<img/);
  assert.match(evil, /Nicht @&lt;img src=x onerror=alert\(1\)&gt;&quot;&amp; zugerechnet\./);
  assert.match(evil, /1 Geschenk markierter Supporter im Raum nicht zugeordnet \(an Gäste\)\./);
  assert.match(UI.supportBlock({ handle: "a", supporter: sup(2) }, "ok"), /2 Geschenke markierter Supporter/);
  // ohne handle: fester Text, kein "@"
  assert.match(UI.supportBlock({ supporter: sup(1) }, "ok"), /Nicht diesem Creator zugerechnet\./);
});

// BESUCHE-1201 (Codex 23.12.): je Markierung bis zu 20 neueste erfasste Eintritte mit Host und Berliner Zeit.
// attributeEvents sortiert att.visits nach Zeit absteigend; markingsFor uebernimmt die ersten 20.
test("BESUCHE-1201: Besuchsverlauf trennt Markt, Besuch und Geschenk, ohne interne Kennungen", () => {
  for (const market of ["DE", "FR"]) {
    const sites = rooms.map((r) => ({ ...r, market }));
    const row = (n, room) => ev("visit" + n, { kind: "visit", market, room_id: room, occurred_at: iso(n), supporter_ref: "wl:19" });
    const first = row(5, "7001");
    const att = S.attributeEvents([first, first, row(1, "7002"), row(3, "7003")], sites, now);
    const m = S.markingsFor(att, market)[0];
    assert.equal(m.gifts, 0);
    assert.equal(m.visits, 3);
    assert.deepEqual(m.recipients, []);
    assert.deepEqual(m.visitHistory, [{ handle: "@test_host_b", at: iso(1) }, { handle: null, at: iso(3) }, { handle: "@test_host_a", at: iso(5) }]);
    assert.deepEqual(S.markingsFor(att, market === "DE" ? "FR" : "DE"), []);
    assert.doesNotMatch(JSON.stringify(m.visitHistory), /wl:|MS4w|7001|7002|7003|test_offen|visit\d/);
    const html = UI.supportSheet({ markings: [m], supportState: "inactive", supportRoomWs: "blocked" }, "visit");
    assert.match(html, /@test_host_b.*20\.12\.2026, 20:59 Uhr.*Host nicht belegt.*@test_host_a/s);
    assert.doesNotMatch(html, /Empfänger \(|im Raum seit|test_offen/);
    assert.match(html, /Erfassung gesperrt/);
    m.visitHistory[0].handle = "<img src=x>";
    assert.doesNotMatch(UI.supportSheet({ markings: [m] }, "visit"), /<img/);
  }
});

test("BESUCHE-1201: Liste begrenzt die Ausgabe auf 20, nicht die Gesamtzahl", () => {
  const visits = Array.from({ length: 21 }, (_, i) => ({ market: "DE", hostId: HOST_A, hostHandle: "test_host_a", supporter: "Watchlist #19", supporterRef: "wl:19", at: now - i * 60000 }));
  const m = S.markingsFor({ gifts: [], visits }, "DE")[0];
  assert.equal(m.visitHistory.length, 20);
  assert.equal(m.visits, 21);
  assert.match(UI.supportSheet({ markings: [m] }, "all"), /Erfasste Eintritte \(20 von 21\)/);
});

test("BESUCHE-1201 (00): ohne Eintritt kein Verlauf; Geschenk-lastAt bleibt getrennt", () => {
  const att = S.attributeEvents(rows, rooms, now);
  for (const m of S.markingsFor(att, "DE")) {
    if (m.visits === 0) assert.equal(m.visitHistory, undefined);
    else assert.equal(m.visitHistory.length, Math.min(m.visits, 20));
  }
});

test("BESUCHE-1201: Hinweiszeile abgesetzt, Gleichstand ueber attributeEvents fest", () => {
  const visits = Array.from({ length: 3 }, (_, i) => ({ market: "DE", hostId: HOST_A, hostHandle: "test_host_a", supporter: "Watchlist #19", supporterRef: "wl:19", at: now - i * 60000 }));
  const html = UI.supportSheet({ markings: S.markingsFor({ gifts: [], visits }, "DE") }, "all");
  assert.match(html, /<small class="supnote">Der Eintritt belegt weder ein Geschenk noch die Aufenthaltsdauer\.<\/small>/);
  // gleiche Zeit: attributeEvents ordnet nach eventId, unabhaengig von der Eingabereihenfolge
  const sites = rooms.map((r) => ({ ...r, market: "DE" }));
  const e = (id, room) => ev(id, { kind: "visit", room_id: room, occurred_at: iso(2), supporter_ref: "wl:19" });
  const r1 = S.markingsFor(S.attributeEvents([e("va", "7001"), e("vb", "7002")], sites, now), "DE")[0].visitHistory;
  const r2 = S.markingsFor(S.attributeEvents([e("vb", "7002"), e("va", "7001")], sites, now), "DE")[0].visitHistory;
  assert.deepEqual(r1, r2);
});

test("Raumübersicht trennt Ereignisse und Stückzahlen auch bei Serien, Dubletten und Altdaten", () => {
  const gift = (id, gift_count) => ev(id, { recipient_role: "unknown", gift_count });
  const a = gift("serie1", 5);
  const single = S.markingsFor(S.attributeEvents([a, a], rooms, now), "DE")[0];
  const html = m => UI.supportSheet({ markings: [m], supportState: "ok" }, "all");
  assert.match(html(single), /1 Ereignis · 5 Geschenke/);
  const both = S.markingsFor(S.attributeEvents([a, a, gift("serie2", 3)], rooms, now), "DE")[0];
  assert.deepEqual([both.roomGifts,both.gifts,both.inRooms[0].units,both.recipients.length], [2,0,8,0]);
  assert.match(html(both), /2 Ereignisse · 8 Geschenke/);
  delete both.inRooms[0].units;
  assert.match(html(both), /2 Ereignisse · Stückzahl unbekannt/);
  const big = S.markingsFor(S.attributeEvents([gift("max", Number.MAX_SAFE_INTEGER), a, gift("last", 1)], rooms, now), "DE")[0];
  assert.equal(big.inRooms[0].units, null);
  assert.match(html(big), /Stückzahl unbekannt/);
});

test("Alarme und Raumverbindung bleiben getrennt, Liste ist direkt erreichbar", () => {
  for (const roomWs of ["ok","unreachable","blocked","stale","not_connected","outside_window"]) {
    const st = { state:"aktiv", roomWs, gifts:0, visits:0 };
    for (const alerts of [null, [], [{creatorId: "test", supporter: "Test", handle:"test", count:1, at:now}]]) {
      const html = UI.supporterPanel(alerts, "FR", false, st);
      assert.match(html, /Alarme aktiv/);
      assert.match(html, /#supporter-watchlist/);
      assert.doesNotMatch(html, /deaktiviert|unreachable|outside_window|not_connected/);
      if (roomWs!=="ok") assert.doesNotMatch(html, /0 abgeschlossene|0 Besuche|Aktuell keine/);
    }
    assert.doesNotMatch(UI.supporterPanel([], "FR", true, st), /Alarme aktiv/);
  }
});

function scoutShortRenderer() {
  const ui=readFileSync("vendor/zoe-ui/src/ui.js","utf8");
  const code=ui.slice(ui.indexOf("function currentAlertState("),ui.indexOf("function today(){"));
  const supporter=readFileSync("vendor/zoe-ui/src/supporter.js","utf8");
  return new Function("result","api", helpers+supporter+"\nconst line=(a,k,title,sub)=>btn(a,title+' '+sub); const stale=false,bgFailed=false,market='DE',lastOk=Date.now(); "+code+";return scoutShort()");
}

test("Auf dem Dashboard bleibt der Hinweiszugang auch bei scharfen Alarmen erhalten", () => {
  const render=scoutShortRenderer();
  for (const roomWs of ["ok","unreachable"]) {
    const html=render({alerts:[],counts:{watch:0},feedOK:true,alertState:{state:"aktiv",roomWs}},{demo:false});
    assert.match(html,/data-a="alerts"/);
    assert.match(html,/data-a="showwatch"/);
    assert.match(html,/<a class="line" href="\/portal\/admin\/scouting#supporter-watchlist">[^]*?Meine Supporter-Liste[^]*?<\/a>/);
    assert.match(html,/Geschenke von Supportern/);
    assert.doesNotMatch(html,/Markierte Supporter/);
    assert.match(html,roomWs==="ok"?/Raum verbunden/:/Erfassung prüfen/);
    if(roomWs!=="ok") assert.doesNotMatch(html,/0 Profile mit Geschenken/);
  }
  const missing={alerts:null,counts:{watch:0},feedOK:false,supportState:"missing"};
  assert.match(render(missing,{demo:false}),/#supporter-watchlist/);
  assert.doesNotMatch(render(missing,{demo:true}),/#supporter-watchlist/);
});

test("Scouting-Kachel zählt freie LIVEs und Profile mit Geschenken unabhängig", () => {
  const render=scoutShortRenderer();
  const show=(live,watch,feedOK=true)=>render({alerts:[],counts:{live,watch},feedOK,alertState:{state:"aktiv",roomWs:"ok"}},{demo:false});
  assert.match(show(1,2),/1 freies LIVE-Profil\b/);
  assert.match(show(1,2),/2 Profile mit Geschenken/);
  assert.match(show(2,1),/2 freie LIVE-Profile/);
  assert.match(show(2,1),/1 Profil mit Geschenken/);
  assert.match(show(0,0),/0 freie LIVE-Profile/);
  assert.match(show(null,0),/Stand unklar/);
  assert.doesNotMatch(show(1,1,false),/1 freies LIVE-Profil/);
});
