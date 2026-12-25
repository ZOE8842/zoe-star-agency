// ZOE 1.4 · Zaehlerfolge der Admin-Diagnose (Ursache der "52"), ohne Build.
// Nachgestellt wird der Produktionsstand 19.12.2026 22:00 (nur Zahlen, keine
// echten IDs): 59 Raumzeilen, 58 sec_uid, 1 eigener Creator, 5 ohne Masterlisten-
// Markierung, keine Pruefung, keine Entscheidung -> 52 Master-Kandidaten, 0 sichtbar.
// Aufruf: node --test tests/zoe-funnel.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

const js = stripTypeScriptTypes(readFileSync(new URL('../lib/zoe-ui/model.ts', import.meta.url), 'utf8'))
const M = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'))

// 23:30 Berlin am 19.12. (vor dem Tageswechsel)
const NOW = Date.parse('2026-12-19T22:30:00Z')
const room = (i, over = {}) => ({
  id: `sec${i}`, market: 'DE', room: String(1000 + i), handle: `h${i}`, status: 'live',
  at: Date.parse('2026-12-19T21:00:20Z'), start: Date.parse('2026-12-19T20:00:00Z'), startKnown: true,
  inMaster: true, isTeam: false, diamonds: null, viewersNow: null, viewersTotal: null, likes: null, ...over,
})

function input(rooms, extra = {}) {
  return {
    now: NOW, rooms, checks: [], freeIds: {DE: new Set(), FR: new Set()}, decisions: [],
    watch: new Map(), own: [], ownStale: {DE: true, FR: true},
    roomTTL: 7 * 60_000, checkTTL: 5 * 60_000, viewer: 'u-a', hidden: new Set(), ...extra,
  }
}

test('Stand 22:00: 59 Zeilen -> 52 Master-Kandidaten, 0 sichtbar', () => {
  const rooms = []
  for (let i = 0; i < 58; i++) rooms.push(room(i, {inMaster: i >= 5, isTeam: i === 57}))
  // ein Creator in zwei Raeumen (aelterer Raum)
  rooms.push(room(10, {room: '2010', at: Date.parse('2026-12-19T19:00:00Z')}))
  const inp = input(rooms)
  const all = M.buildCandidates(inp)
  const f = M.funnelFor(inp, all, 'DE')
  assert.deepEqual(
    {rows: f.rows, rooms: f.rooms, ids: f.ids, team: f.team, notMaster: f.notMaster, master: f.master},
    {rows: 59, rooms: 59, ids: 58, team: 1, notMaster: 5, master: 52},
  )
  // alter Stand: nicht frisch, nicht frei, nichts sichtbar
  assert.equal(f.liveFresh, 0)
  assert.equal(f.freeFresh, 0)
  assert.equal(f.visible, 0)
  // gleicher Wert wie der Zaehler der Ansicht "master" (frueher "Masterliste")
  assert.equal(M.countsFor(all, 'DE').master, 52)
  assert.equal(M.countsFor(all, 'DE').live, 0)
  // nach Mitternacht (00:10 Berlin) zaehlen dieselben Zeilen als Vortag: 0 Kandidaten
  const late = input(rooms, {now: Date.parse('2026-12-19T23:10:00Z')})
  const f2 = M.funnelFor(late, M.buildCandidates(late), 'DE')
  assert.equal(f2.previousDay, 59)
  assert.equal(f2.master, 0)
})

test('frisch, frei, reserviert, global aus, persoenlich ausgeblendet', () => {
  const at = NOW - 60_000
  const rooms = [1, 2, 3, 4, 5].map((i) => room(i, {at}))
  // Pruefungen wie in der Produktion: positiv, gleicher Raum, frisch. freeIds wie
  // select() sie liefert: OHNE Reservierte und global Ausgeschlossene.
  const checks = [1, 2, 3, 4].map((i) => ({id: `sec${i}`, market: 'DE', room: String(1000 + i), eligible: true, at: NOW - 30_000}))
  const inp = input(rooms, {
    checks,
    freeIds: {DE: new Set(['sec1', 'sec4']), FR: new Set()},
    decisions: [
      {id: 'sec2', handle: 'h2', market: 'DE', state: 'green', version: 1, by: 'u-b'},
      {id: 'sec3', handle: 'h3', market: 'DE', state: 'red', version: 1, by: 'u-b'},
    ],
    hidden: new Set(['sec4']),
  })
  const all = M.buildCandidates(inp)
  const f = M.funnelFor(inp, all, 'DE')
  assert.equal(f.master, 5)
  assert.equal(f.liveFresh, 5)
  assert.equal(f.freeFresh, 4)
  assert.equal(f.reserved, 1)
  assert.equal(f.globalOff, 1)
  assert.equal(f.hiddenMine, 1)
  // sichtbar nur sec1: frei, nicht reserviert, nicht aus, nicht ausgeblendet
  assert.equal(f.visible, 1)
  assert.equal(M.funnelFor(inp, all, 'FR').master, 0)
})

// ── ABNAHME_SCOUT_0003: Tageswechsel je Land, vor und nach Mitternacht ──────
for (const market of ['DE', 'FR']) {
  test(`Tageswechsel ${market}: Vortag ausblenden, frische Meldung desselben Raums einmal zeigen`, () => {
    const before = Date.parse('2026-12-19T22:58:00Z') // 23:58 Berlin
    const after = Date.parse('2026-12-19T23:03:00Z') // 00:03 Berlin (20.12.)
    const r = (at, over = {}) => room(1, {market, at, start: Date.parse('2026-12-19T22:00:00Z'), ...over})
    const fresh = {[market]: new Set(['sec1']), [market === 'DE' ? 'FR' : 'DE']: new Set()}
    const checks = (at) => [{id: 'sec1', market, room: '1001', eligible: true, at}]
    // vor Mitternacht: sichtbar
    let inp = input([r(before - 30_000)], {now: before, freeIds: fresh, checks: checks(before - 20_000)})
    let all = M.buildCandidates(inp)
    let f = M.funnelFor(inp, all, market)
    assert.equal(f.visible, 1)
    assert.equal(f.previousDay, 0)
    // nach Mitternacht ohne neue Meldung: ausgeblendet, als Vortag gezaehlt
    inp = input([r(before - 30_000)], {now: after, freeIds: fresh, checks: checks(before - 20_000)})
    all = M.buildCandidates(inp)
    f = M.funnelFor(inp, all, market)
    assert.equal(all.filter((p) => p.market === market && !p.own).length, 0)
    assert.equal(f.previousDay, 1)
    assert.equal(f.visible, 0)
    // frische Meldung DESSELBEN Raums nach Mitternacht (gleiche room_id): genau ein Profil
    inp = input([r(after - 20_000)], {now: after, freeIds: fresh, checks: checks(after - 10_000)})
    all = M.buildCandidates(inp)
    f = M.funnelFor(inp, all, market)
    assert.equal(all.filter((p) => p.market === market && !p.own).length, 1)
    assert.equal(f.visible, 1)
  })
}

test('Tagesbeginn Berlin auch bei Sommerzeit', () => {
  assert.equal(new Date(M.berlinDayStart(Date.parse('2026-12-20T10:00:00Z'))).toISOString(), '2026-12-19T23:00:00.000Z')
  assert.equal(new Date(M.berlinDayStart(Date.parse('2026-07-01T10:00:00Z'))).toISOString(), '2026-06-30T22:00:00.000Z')
  // Tag der Umstellung (29.03.2026): Mitternacht noch Winterzeit
  assert.equal(new Date(M.berlinDayStart(Date.parse('2026-03-29T12:00:00Z'))).toISOString(), '2026-03-28T23:00:00.000Z')
})

test('Leeres Scouting: nie stille Null', () => {
  const base = {market: 'FR', rows: 0, previousDay: 0, rooms: 0, noId: 0, ids: 0, team: 0, notMaster: 0, master: 0,
    liveFresh: 0, freeFresh: 0, reserved: 0, globalOff: 0, hiddenMine: 0, visible: 0}
  assert.match(M.scoutEmptyText(base, {ok: false, label: 'Außerhalb Scout-Fenster · nächstes ab 02:00'}, 0), /^Außerhalb Scout-Fenster.*kein Nullwert/)
  assert.match(M.scoutEmptyText({...base, liveFresh: 1}, {ok: true, label: 'ok'}, 1), /^1 LIVE-Profil ohne frische/)
  assert.match(M.scoutEmptyText({...base, liveFresh: 3}, {ok: true, label: 'ok'}, 3), /^3 LIVE-Profile ohne frische Einladbarkeitsprüfung/)
  // P0-1133: eine Feed-Stichprobe ohne LIVE-Treffer beweist keine Null, also kein "keiner LIVE"
  assert.match(M.scoutEmptyText({...base, master: 4}, {ok: true, label: 'ok'}, 0), /^Für die 4 gesichteten Master-Kandidaten fehlt ein aktueller LIVE-Nachweis/)
  assert.match(M.funnelText({...base, rows: 3, previousDay: 1}), /^Zählerfolge FR: 3 Raumzeilen \(davon 1 vom Vortag/)
})

// ZOE 1.6: gemeinsame Tagesregel fuer ZOE-Ansicht, LIVE-Raster und Scout 1.1
test('todayOnly: Vortag raus, heute bleibt, ungueltige Zeit raus', () => {
  const now = Date.parse('2026-12-19T23:10:00Z') // 00:10 Berlin, 20.12.
  const rows = [
    {id: 'a', at: Date.parse('2026-12-19T22:58:00Z')}, // 23:58 Vortag
    {id: 'b', at: Date.parse('2026-12-19T23:02:00Z')}, // 00:02 heute
    {id: 'c', at: Number.NaN},
  ]
  assert.deepEqual(M.todayOnly(rows, now, (r) => r.at).map((r) => r.id), ['b'])
  // gleiche Grenze wie buildCandidates/funnelFor
  assert.equal(M.berlinDayStart(now), Date.parse('2026-12-19T23:00:00Z'))
})

// ZOE 1.6: vorbereitete Weiterleitung der alten Scouting-Seiten
test('Weiterleitung alte Scouting-Seiten nur Vorschau oder Schalter, Rueckweg ?ansicht=alt', async () => {
  const src = stripTypeScriptTypes(readFileSync(new URL('../lib/zoe-ui/legacy.ts', import.meta.url), 'utf8'))
  const L = await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'))
  assert.equal(L.legacyScoutRedirect(undefined, undefined), false)
  assert.equal(L.legacyScoutRedirect('0', undefined), false)
  assert.equal(L.legacyScoutRedirect('1', undefined), true)
  assert.equal(L.legacyScoutRedirect('1', 'alt'), false)
  assert.equal(L.legacyScoutRedirect('1', ['alt', 'x']), false)
  // ohne Schalter: nur Vercel-Vorschau, nie Produktion oder lokal
  assert.equal(L.legacyScoutRedirect(undefined, undefined, 'preview'), true)
  assert.equal(L.legacyScoutRedirect(undefined, undefined, 'production'), false)
  assert.equal(L.legacyScoutRedirect(undefined, undefined, undefined), false)
  assert.equal(L.legacyScoutRedirect('0', undefined, 'preview'), false)
  assert.equal(L.legacyScoutRedirect(undefined, 'alt', 'preview'), false)
  assert.equal(L.ZOE_SCOUTING, '/portal/admin/zoe/scouting')
})

// ZOE 1.6: Alarmstatus und "Identitaet offen" in der Diagnose (aus dem alten LIVE-Raster)
test('Diagnose nennt Identitaet offen und Alarmstatus', () => {
  const base = {market: 'DE', rows: 5, previousDay: 0, rooms: 5, noId: 2, ids: 3, team: 0, notMaster: 0, master: 3,
    liveFresh: 0, freeFresh: 0, reserved: 0, globalOff: 0, hiddenMine: 0, visible: 0}
  assert.match(M.funnelText(base), /Identität offen \(ohne stabile ID, nie entscheidbar\): 2 Raumzeilen\.$/)
  assert.match(M.funnelText({...base, alertsArmed: true, alertsOpen: 4}), /Raumalarme aktiv · DE und FR · letzte 24 Stunden · 4 offen\.$/)
  assert.match(M.funnelText({...base, alertsArmed: false, alertsOpen: 0}), /Raumalarme für DE und FR sind ausgeschaltet\.$/)
  assert.match(M.funnelText({...base, alertsArmed: null, alertsOpen: null}), /Status der Raumalarme ist unbekannt\.$/)
  assert.match(M.funnelText({...base, alertsArmed: true, alertsOpen: null}), /Anzahl unbekannt\.$/)
  assert.match(M.funnelText({...base, alertsArmed: true, alertsOpen: 1}), /1 offen\.$/)
  assert.match(M.funnelText({...base, alertsArmed: true, alertsOpen: 0}), /0 offen\.$/)
  // noId zaehlt Raumzeilen ohne sec_uid
  const inp = input([room(1), room(2, {id: null}), room(3, {id: 'bad id!'})], {now: Date.parse('2026-12-19T21:01:00Z')})
  assert.equal(M.funnelFor(inp, M.buildCandidates(inp), 'DE').noId, 2)
})

// ZOE 1.6 (Raumtest): Link-Regel wie scoutLiveUrl aus der Uebergabe, ueber tiktokLiveUrl
test('LIVE-Link nur fuer gueltige Handles (scoutLiveUrl-Regel)', async () => {
  const src = stripTypeScriptTypes(readFileSync(new URL('../lib/live/view.ts', import.meta.url), 'utf8'))
  const V = await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'))
  assert.equal(V.tiktokLiveUrl('@max.mustermann_1'), 'https://www.tiktok.com/@max.mustermann_1/live')
  assert.equal(V.tiktokLiveUrl(' max '), 'https://www.tiktok.com/@max/live')
  // Leerzeichen entfernt normalizeLiveHandle (Backstage-Anzeige), Handles aus live_rooms sind schon geprueft
  for (const bad of ['max.', 'max/../x', '', null, 'a"b', '<x>', 'x?y']) assert.equal(V.tiktokLiveUrl(bad), null)
})
