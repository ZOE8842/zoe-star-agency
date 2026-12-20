// ZOE 1.7 · Abgleich mit ChatGPT-Paket 1.7 (zoe-fix/scout/scout.test.mjs).
// Keine zweite Implementierung: dieselben Faelle laufen gegen die vorhandene Logik
// (lib/live/selection.ts select, lib/zoe-ui/model.ts buildCandidates/queryProfiles,
// gemeinsame Tagesregel todayOnly). Ohne Build, ohne Netz.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

const load = async (p) => import('data:text/javascript;base64,' +
  Buffer.from(stripTypeScriptTypes(readFileSync(new URL('../' + p, import.meta.url), 'utf8'))).toString('base64'))
const S = await load('lib/live/selection.ts')
const M = await load('lib/zoe-ui/model.ts')

const now = Date.parse('2026-12-20T08:30:00Z')
const r = {id: 'x', market: 'DE', at: now - 1500, start: now - 900000, room: '7721115309029034785', live: true, diamonds: 5}
const c = {id: 'x', market: 'DE', room: r.room, at: now - 2000, eligible: true}

// wie lib/live/data.ts selectInput: gemeinsame Tagesregel + Fristen der Anzeige
function sel(p = {}) {
  const t = p.now ?? now
  return S.select({market: 'DE', now: t, master: new Set(['x']), roster: new Map(), decided: new Set(), blocked: new Set(),
    roomTTL: S.BOARD_ROOM_TTL_MS, checkTTL: S.CHECK_TTL_MS, ...p,
    rooms: M.todayOnly(p.rooms ?? [r], t, (x) => x.at), checks: p.checks ?? [c]})
}
const none = (p) => { const x = sel(p); assert.deepEqual([x.scout.length, x.pending.length], [0, 0]) }

test('frisch geprueft, Raum-ID als Text, neueste Sichtung bestimmt den Raum', () => {
  const [v] = sel().scout
  assert.equal(v.room, r.room)
  assert.equal(typeof v.room, 'string')
  assert.equal(sel({rooms: [r, {...r, at: now, handle: 'new_name'}]}).scout[0].handle, 'new_name')
})

test('ungueltige Handles ergeben keine Karte (Regel scoutLiveUrl)', () => {
  for (const h of ['foo#test', 'test/', '@a b', 'a.b.', '@@abc', null, 'x'.repeat(25)]) assert.equal(M.liveHandleOk(h), false, String(h))
  assert.equal(M.liveHandleOk('@Example.test'), true)
  none({rooms: [{...r, id: ''}]})
})

test('Masterliste massgeblich, eigene Creator und Entscheidungen markteuebergreifend raus', () => {
  none({master: new Set()})
  none({roster: new Map([['x', 'FR']])})
  for (const key of ['decided', 'blocked']) none({[key]: new Set(['x']), checks: []})
})

test('veraltete, kuenftige, unklare oder beendete Sichtungen: weder Karte noch Pruefauftrag', () => {
  for (const patch of [{at: now - 360000}, {at: now + 1}, {start: now}, {live: false}, {live: null}, {market: 'FR'}]) {
    const x = sel({rooms: [{...r, ...patch}]})
    assert.equal(x.scout.length, 0, JSON.stringify(patch))
    assert.equal(x.pending.length, 0, JSON.stringify(patch))
  }
  // zwei verschiedene Meldungen zur selben Zeit: gesperrt
  none({rooms: [r, {...r, room: 'other'}]})
  // neuere Ende-Meldung gewinnt
  none({rooms: [r, {...r, at: now, live: false}]})
  // Grenze knapp unter 6 min
  assert.equal(sel({rooms: [{...r, at: now - 359999}]}).scout.length, 1)
})

test('negative Pruefung blockt, alte/unklare/fremde Pruefung nur ein Auftrag', () => {
  const neg = sel({checks: [{...c, eligible: false}]})
  assert.deepEqual([neg.scout.length, neg.pending.length], [0, 0])
  for (const patch of [{eligible: null}, {at: now - 300001}, {at: now + 1}, {room: 'other'}, {market: 'FR'}]) {
    const b = sel({rooms: [r, r], checks: [{...c, ...patch}]})
    assert.equal(b.scout.length, 0, JSON.stringify(patch))
    assert.equal(b.pending.length, 1, JSON.stringify(patch))
  }
  assert.equal(sel({rooms: [{...r, start: now - 1600}]}).pending.length, 1) // Pruefung vor Sitzungsbeginn
  assert.equal(sel({checks: [{...c, at: now - 300000}]}).scout.length, 1)
  // genau ein Auftrag je Raum auch bei mehreren Aufrufen (planCheckRequests)
  const cand = {id: 'x', market: 'DE', room: r.room, handle: 'h', at: r.at, requestedAt: null}
  assert.equal(S.planCheckRequests([cand, cand], 0).length, 1)
  assert.equal(S.planCheckRequests([{...cand, requestedAt: now - 1000}], 0).length, 0)
})

test('kein Rueckfall auf aeltere positive Pruefung, Widerspruch nicht nach Reihenfolge', () => {
  for (const checks of [[c, {...c, eligible: false}], [{...c, eligible: false}, c]]) {
    const b = sel({checks})
    assert.equal(b.scout.length, 0)
    assert.equal(b.pending.length, 1)
  }
  // neuere unklare Pruefung verdraengt die aeltere positive
  const b = sel({checks: [{...c, at: now, eligible: null}, c]})
  assert.equal(b.scout.length, 0)
  assert.equal(b.pending.length, 1)
})

test('DE und FR getrennt', () => {
  const fr = {...r, market: 'FR'}
  assert.equal(sel({market: 'FR', rooms: [r, fr], checks: [c, {...c, market: 'FR'}]}).scout[0].market, 'FR')
  none({market: 'FR'})
})

test('Berliner Mitternacht (Winter und Sommer): neue Sichtung noetig, gleicher Raum darf weiterlaufen', () => {
  for (const iso of ['2026-12-19T23:00:00Z', '2026-07-01T22:00:00Z']) {
    const t = Date.parse(iso)
    const data = {now: t, checks: [{...c, at: t}], rooms: [{...r, at: t - 1, start: t - 1000}]}
    none(data)
    assert.equal(sel({...data, rooms: [{...data.rooms[0], at: t}]}).scout.length, 1)
  }
})

test('keine Kappung auf acht, echte 0 vor fehlendem Wert', () => {
  const now2 = Date.now()
  const rooms = Array.from({length: 64}, (_, i) => ({
    id: 'sec' + i, market: 'DE', room: String(i + 1), handle: 'test' + i, status: 'live', at: now2 - 1000, start: now2 - 60000,
    startKnown: true, inMaster: true, isTeam: false, diamonds: i === 1 ? null : i, viewersNow: null, viewersTotal: null, likes: null}))
  const all = M.buildCandidates({now: now2, rooms, checks: [], freeIds: {DE: new Set(rooms.map((x) => x.id)), FR: new Set()},
    decisions: [], watch: new Map(), own: [], ownStale: {DE: true, FR: true}, roomTTL: S.BOARD_ROOM_TTL_MS, checkTTL: S.CHECK_TTL_MS})
  const page = M.queryProfiles(all, {market: 'DE', view: 'live', search: '', only: false, order: 'diamonds', offset: 0, limit: 48})
  assert.equal(page.total, 64)
  const last = M.queryProfiles(all, {market: 'DE', view: 'live', search: '', only: false, order: 'diamonds', offset: 48, limit: 48})
  assert.deepEqual([page.items[0].diamonds, last.items.at(-2).diamonds, last.items.at(-1).diamonds], [63, 0, null])
})

test('Filter und Pruefliste vor der Seiteneinteilung', () => {
  const now2 = Date.now()
  const rooms = Array.from({length: 30}, (_, i) => ({
    id: 'sec' + i, market: 'DE', room: String(i + 1), handle: (i % 2 ? 'anna' : 'bert') + i, status: 'live', at: now2 - 1000,
    start: now2 - 60000, startKnown: true, inMaster: true, isTeam: false, diamonds: i, viewersNow: null, viewersTotal: null, likes: null}))
  const all = M.buildCandidates({now: now2, rooms, checks: [], freeIds: {DE: new Set(rooms.map((x) => x.id)), FR: new Set()},
    decisions: [], watch: new Map(), own: [], ownStale: {DE: true, FR: true}, roomTTL: S.BOARD_ROOM_TTL_MS, checkTTL: S.CHECK_TTL_MS})
  // Suche wirkt auf alle 30, nicht nur auf die erste Seite
  const q = M.queryProfiles(all, {market: 'DE', view: 'live', search: 'anna', only: false, order: 'diamonds', offset: 0, limit: 5})
  assert.equal(q.total, 15)
  assert.equal(q.items.length, 5)
  assert.ok(q.items.every((p) => p.handle.startsWith('anna')))
  // ungueltiger Handle: keine Karte, auch wenn frei gemeldet
  const bad = M.buildCandidates({now: now2, rooms: [{...rooms[0], handle: 'x'}], checks: [], freeIds: {DE: new Set(['sec0']), FR: new Set()},
    decisions: [], watch: new Map(), own: [], ownStale: {DE: true, FR: true}, roomTTL: S.BOARD_ROOM_TTL_MS, checkTTL: S.CHECK_TTL_MS})
  assert.equal(M.queryProfiles(bad, {market: 'DE', view: 'live', search: '', only: false, order: 'diamonds', offset: 0, limit: 24}).total, 0)
})

// B3 (ChatGPT 20.12.): Anzeige bei nicht aktueller Quelle
test('B3: Oberflaeche zeigt Stand unklar statt 0, Diagnose einklappbar, Supporter aus', () => {
  const ui = readFileSync(new URL('../vendor/zoe-ui/src/ui.js', import.meta.url), 'utf8')
  // Scout 1.9 (Oberchat 20.12.): veraltet, Quelle nicht ok oder Zahl fehlt -> immer "Stand unklar", nie 0
  assert.match(ui, /\(stale\|\|scoutUnavailable\(\)\|\|c\.live==null\)\?'<span class="pill">Stand unklar<\/span>'/)
  assert.doesNotMatch(ui, /<span class="pill">Stand veraltet<\/span>/)
  assert.match(ui, /\(scoutUnavailable\(\)\|\|result\.counts\.live==null\)\?'Stand unklar'/)
  assert.match(ui, /<details class="more-notice"><summary>Diagnose anzeigen<\/summary>\$\{esc\(result\.noticeMore\)\}/)
  // Supporter-Erfassung aus: Zustand 'inactive' (Umsetzung 04, Abgleich 1.7)
  const sup = readFileSync(new URL('../vendor/zoe-ui/src/supporter.js', import.meta.url), 'utf8')
  assert.match(sup, /sourceState==='inactive'/)
  const srv = readFileSync(new URL('../lib/zoe-ui/server.ts', import.meta.url), 'utf8')
  assert.match(srv, /recruiting && feedState !== "ok" \? \{ \.\.\.c, live: null \}/)
  assert.match(srv, /board && hides\.ready && feedState === "ok" && data\.armedAt !== null/ /* Scout 1.9: zusaetzlich nur mit geladener Ausblendliste */)
})

// Abgleich 00-21 (02/03/04): externer Link gekennzeichnet, Abdeckung und Alter im Kurzhinweis
test('Abgleich 00-21: TikTok-Link als extern, Abdeckung und Alter sichtbar', () => {
  const ui = readFileSync(new URL('../vendor/zoe-ui/src/ui.js', import.meta.url), 'utf8')
  assert.equal((ui.match(/LIVE auf TikTok öffnen · extern/g) || []).length, 2)
  assert.doesNotMatch(ui, /LIVE auf TikTok öffnen \$\{ic/)
  const srv = readFileSync(new URL('../lib/zoe-ui/server.ts', import.meta.url), 'utf8')
  assert.match(srv, /letzter Abgleich vor \$\{/)
  assert.match(srv, /Stichprobe, keine vollständige Abdeckung/)
})
