// V1-0630 · Zusatzpruefungen des Integrators (00) zum Scout-Vorcheck. Aufruf: node --test tests/scout-precheck-00.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const M = await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(read('lib/zoe-ui/model.ts'))).toString('base64'))

test('Quelle und Bundle: Grund nur in der LIVE-Ansicht, in ui.js UND zoe.js (kein reiner Bundle-Patch)', () => {
  const pat = /view==='live'&&p\.scoutReasons\?\.length\?' &middot; '\+esc\(p\.scoutReasons\.join\(' \/ '\)\):''/
  assert.match(read('vendor/zoe-ui/src/ui.js'), pat)
  assert.match(read('public/zoe-ui/zoe.js'), pat)
})

test('Labels nur aus scout_feed-Zeilen, nie aus room_ws', () => {
  assert.match(read('lib/zoe-ui/server.ts'), /scoutLabels: r\.row\.source === "scout_feed" \? r\.row\.labels : null,/)
})

test('nur exakte Kennzeichen zaehlen, keine Ableitung aus Namen, Titel, Schrift oder alten Tags', () => {
  for (const labels of [['ZOE_GAME_CONFIRMED'], ['zoe_game'], ['gaming'], ['arabisch'], ['zoe_speech_ar'], ['zoe_static'],
    ['zoe_speech_ar_only', 'zoe_speech_de'], ['zoe_speech_ar_only', 'zoe_speech_fr'], ['zoe_speech_ar_only', 'zoe_speech_de', 'zoe_speech_fr']])
    assert.deepEqual(M.scoutReasons(labels), [], JSON.stringify(labels))
  assert.deepEqual(M.scoutReasons(['neu', 'backstage', 'zoe_static_confirmed']), ['Standbild'])
  assert.deepEqual(M.scoutReasons(['zoe_speech_ar_only']), ['Nur Arabisch'])
  assert.deepEqual(M.scoutReasons(undefined), [])
})

for (const market of ['DE', 'FR']) test(market + ': nur LIVE-Scout sortiert um, andere Ansichten, Zahlen und Typ unveraendert', () => {
  const now = Date.parse('2026-12-23T09:00:00Z')
  const rooms = [['zoe_game_confirmed'], ['neu'], ['zoe_speech_ar_only', 'zoe_speech_de'], []].map((scoutLabels, i) => ({
    market, scoutLabels, id: 'sec' + i, room: String(211 + i), handle: 'h' + i, status: 'live', at: now - 1000,
    start: now - 10000, startKnown: true, inMaster: true, isTeam: false, diamonds: 10 - i, viewersNow: null, viewersTotal: null, likes: null}))
  const input = {now, rooms, checks: rooms.map(({id, room}, i) => ({id, room, market, eligible: true, at: now - 2000, invite: i % 2 ? 'regular' : 'premium'})),
    freeIds: {DE: new Set(), FR: new Set(), [market]: new Set(rooms.map((r) => r.id))}, decisions: [], watch: new Map(), own: [],
    ownStale: {DE: true, FR: true}, roomTTL: 60000, checkTTL: 60000}
  const all = M.buildCandidates(input)
  const live = M.queryProfiles(all, {market, view: 'live', search: '', only: false, order: 'diamonds', offset: 0, limit: 10})
  assert.equal(live.total, 4)                                          // niemand ausgeschlossen
  assert.deepEqual(live.items.map((p) => p.id), ['sec1', 'sec2', 'sec3', 'sec0'])  // Mischsprache sec2 neutral
  assert.deepEqual(live.items.at(-1).scoutReasons, ['Gaming'])
  assert.deepEqual(live.items.find((p) => p.id === 'sec0').invitation, 'premium')  // Typ bleibt
  // ohne jedes Signal: Reihenfolge wie bisher (diamonds absteigend)
  const plain = M.buildCandidates({...input, rooms: rooms.map((r) => ({...r, scoutLabels: []}))})
  assert.deepEqual(M.queryProfiles(plain, {market, view: 'live', search: '', only: false, order: 'diamonds', offset: 0, limit: 10}).items.map((p) => p.id),
    ['sec0', 'sec1', 'sec2', 'sec3'])
  // andere Ansichten werden nicht umsortiert
  for (const view of ['master', 'own', 'today']) {
    const a = M.queryProfiles(all, {market, view, search: '', only: false, order: 'diamonds', offset: 0, limit: 10}).items.map((p) => p.id)
    const b = M.queryProfiles(plain, {market, view, search: '', only: false, order: 'diamonds', offset: 0, limit: 10}).items.map((p) => p.id)
    assert.deepEqual(a, b, view)
  }
})
