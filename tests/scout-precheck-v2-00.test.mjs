// V2-0636 · Zusatzpruefungen des Integrators (00): scoutHints sind nur Hinweis.
// Kein Einfluss auf Reihenfolge, Status, Zahl, Einladungstyp oder Ausschluss. Aufruf: node --test tests/scout-precheck-v2-00.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const M = await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(read('lib/zoe-ui/model.ts'))).toString('base64'))

test('scoutHints wird nur angezeigt, nie in Sortierung oder Filter benutzt', () => {
  const model = read('lib/zoe-ui/model.ts')
  // einzige Verwendungen: Typ, Funktion, Zuweisung in buildCandidates
  const uses = model.split('\n').filter((l) => l.includes('scoutHints'))
  assert.equal(uses.length, 3, uses.join('\n'))
  const q = model.indexOf('export function queryProfiles')
  assert.doesNotMatch(model.slice(q, model.indexOf('\n}\n', q)), /scoutHints/)   // nicht in Sortierung/Filter
  for (const f of ['lib/zoe-ui/server.ts', 'lib/zoe-ui/supporter.ts', 'lib/sync/live-rooms.ts', 'lib/live/selection.ts'])
    assert.doesNotMatch(read(f), /scoutHints|zoe_still_review|zoe_ar_sample/, f)
  const pat = /view==='live'&&p\.scoutHints\?\.length\?' &middot; Prüfen: '\+esc\(p\.scoutHints\.join\(' \/ '\)\):''/
  assert.match(read('vendor/zoe-ui/src/ui.js'), pat)
  assert.match(read('public/zoe-ui/zoe.js'), pat)
})

test('Hinweise nur aus exakten Kennzeichen; Arabisch-Probe ist kein Ausschlussgrund', () => {
  assert.deepEqual(M.scoutHints([]), [])
  assert.deepEqual(M.scoutHints(['zoe_black_review', 'zoe_loop_review']), ['Dunkles Bild'])
  assert.deepEqual(M.scoutHints(['zoe_ar_sample']), ['Arabisch in Tonprobe'])
  assert.deepEqual(M.scoutReasons(['zoe_ar_sample', 'zoe_still_review', 'zoe_black_review', 'zoe_loop_review']), [])
})

for (const market of ['DE', 'FR']) test(market + ': Hinweise aendern weder Reihenfolge noch Zahl, Status oder Typ', () => {
  const now = Date.parse('2026-12-23T09:00:00Z')
  const mk = (withHints) => [0, 1, 2, 3].map((i) => ({
    market, scoutLabels: withHints && i < 2 ? ['zoe_still_review', 'zoe_ar_sample'] : [], id: 'sec' + i, room: String(311 + i),
    handle: 'h' + i, status: 'live', at: now - 1000, start: now - 10000, startKnown: true, inMaster: true, isTeam: false,
    diamonds: 10 - i, viewersNow: null, viewersTotal: null, likes: null}))
  const input = (rooms) => ({now, rooms, checks: rooms.map(({id, room}, i) => ({id, room, market, eligible: true, at: now - 2000,
    invite: i % 2 ? 'regular' : 'premium'})), freeIds: {DE: new Set(), FR: new Set(), [market]: new Set(rooms.map((r) => r.id))},
    decisions: [], watch: new Map(), own: [], ownStale: {DE: true, FR: true}, roomTTL: 60000, checkTTL: 60000})
  const a = M.buildCandidates(input(mk(true))), b = M.buildCandidates(input(mk(false)))
  for (const view of ['live', 'master', 'own', 'today']) {
    const pa = M.queryProfiles(a, {market, view, search: '', only: false, order: 'diamonds', offset: 0, limit: 10})
    const pb = M.queryProfiles(b, {market, view, search: '', only: false, order: 'diamonds', offset: 0, limit: 10})
    assert.deepEqual(pa.items.map((p) => p.id), pb.items.map((p) => p.id), view)
    assert.equal(pa.total, pb.total, view)
    assert.deepEqual(pa.items.map((p) => [p.status, p.eligible, p.invitation]), pb.items.map((p) => [p.status, p.eligible, p.invitation]), view)
  }
  assert.deepEqual(a.find((p) => p.id === 'sec0').scoutHints, ['15 s ohne Bildwechsel', 'Arabisch in Tonprobe'])
})

for (const market of ['DE', 'FR']) test(market + ': Tonprobe Deutsch/Franzoesisch ist nur Hinweis, hebt V1 "Nur Arabisch" nicht auf', () => {
  assert.deepEqual(M.scoutReasons(['zoe_speech_ar_only', 'zoe_de_sample']), ['Nur Arabisch'])
  assert.deepEqual(M.scoutReasons(['zoe_speech_ar_only', 'zoe_fr_sample']), ['Nur Arabisch'])
  assert.deepEqual(M.scoutHints(['zoe_de_sample', 'zoe_fr_sample']), ['Deutsch in Tonprobe', 'Französisch in Tonprobe'])
  const now = Date.parse('2026-12-23T09:00:00Z')
  const rooms = [['zoe_speech_ar_only', 'zoe_de_sample'], []].map((scoutLabels, i) => ({market, scoutLabels, id: 's' + i, room: String(911 + i),
    handle: 'h' + i, status: 'live', at: now - 1000, start: now - 10000, startKnown: true, inMaster: true, isTeam: false, diamonds: 10 - i,
    viewersNow: null, viewersTotal: null, likes: null}))
  const all = M.buildCandidates({now, rooms, checks: rooms.map(({id, room}) => ({id, room, market, eligible: true, at: now - 2000})),
    freeIds: {DE: new Set(), FR: new Set(), [market]: new Set(rooms.map((r) => r.id))}, decisions: [], watch: new Map(), own: [],
    ownStale: {DE: true, FR: true}, roomTTL: 60000, checkTTL: 60000})
  const live = M.queryProfiles(all, {market, view: 'live', search: '', only: false, order: 'diamonds', offset: 0, limit: 10})
  assert.deepEqual(live.items.map((p) => p.id), ['s1', 's0'])   // Nur-Arabisch bleibt hinten trotz Deutsch-Probe
})
