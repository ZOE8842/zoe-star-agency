// Folge-Update 2324: Teilwert bei Diamanten, die erst ueber die Messwerte je Feld (P1-1) ergaenzt werden.
// Bisher hing "Teilwert" (Raumverbindung erst nach Sitzungsbeginn) am Diamantenwert der Raumzeile.
// Fehlte dort der Wert, wurde ein aus live_room_metrics ergaenzter Wert nicht als Teilwert gekennzeichnet.
// Nur synthetische Daten, kein Netz, keine Datenbank. Aufruf: node --test tests/folge-teilwert.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const load = async (p) => import('data:text/javascript;base64,' +
  Buffer.from(stripTypeScriptTypes(read(p)).replace(/^import .*$/gm, '')).toString('base64'))
const M = await load('lib/zoe-ui/model.ts')
const F = await load('lib/zoe-ui/field-metrics.ts')

const now = Date.parse('2026-12-23T20:10:00Z')
const start = Date.parse('2026-12-23T19:00:00Z')
const iso = (ms) => new Date(ms).toISOString()
const ROOM = '77001'
const m = (min, extra = {}) => ({market: 'FR', room_id: ROOM, source: 'scout_feed', measured_at: iso(now - min * 60_000),
  viewers_now: null, viewers_total: null, diamonds_session: null, ...extra})
const room = (extra = {}) => ({id: null, market: 'FR', room: ROOM, handle: 'a', status: 'live', at: now - 30_000, start,
  startKnown: true, inMaster: true, isTeam: true, diamonds: null, viewersNow: 12, viewersTotal: 99, likes: null,
  measuredAt: now - 60_000, ...extra})

test('Modell: Beobachtung nach Sitzungsbeginn wird intern mitgegeben, auch ohne Diamantenwert im Raum', () => {
  const o = M.ownMetrics({market: 'FR', handle: 'a', listed: true, diamonds: null, roomId: ROOM}, true, room({lateObserve: true}), now)
  assert.equal(o.diamonds, null)
  assert.equal(o.diamondsPartial, undefined)               // ohne Wert kein Teilwert
  assert.equal(o.observedLate, true)
  assert.equal(M.ownMetrics({market: 'FR', handle: 'a', listed: true, diamonds: null, roomId: ROOM}, true, room(), now).observedLate, undefined)
  const base = {now, checks: [], freeIds: {DE: new Set(), FR: new Set()}, decisions: [], watch: new Map(), own: [],
    ownStale: {DE: false, FR: false}, roomTTL: 7 * 60_000, checkTTL: 5 * 60_000}
  const s = M.buildCandidates({...base, rooms: [room({id: 'sec1', isTeam: false, lateObserve: true})]})[0]
  assert.equal(s.diamonds, null)
  assert.equal(s.observedLate, true)
  const off = M.buildCandidates({...base, rooms: [room({id: 'sec1', isTeam: false, lateObserve: true, status: 'ended'})]})[0]
  assert.equal(off.observedLate, undefined)                 // nicht LIVE: keine Feldwerte, kein Merker
})

test('Ergaenzte Diamanten tragen Teilwert, wenn die Beobachtung spaeter begann; interner Merker nie ausgeliefert', () => {
  const rows = [m(3, {diamonds_session: 70})]
  const own = {id: 'bs:FR:o', market: 'FR', own: true, live: true, handle: 'o', backstageRoomId: ROOM, session: start,
    diamonds: null, notes: {diamonds: 'Backstage und Raum ohne Diamantenwert'}, stand: {}, observedLate: true}
  const scout = {id: 'sec1', market: 'FR', own: false, live: true, handle: 's', takeRoom: ROOM, session: start,
    diamonds: null, stand: {}, observedLate: true}
  const voll = {...scout, id: 'sec2', observedLate: undefined}
  F.applyFieldMetrics([own, scout, voll], rows, now)
  assert.equal(own.diamonds, 70)
  assert.equal(own.diamondsCalc, true)
  assert.equal(own.diamondsPartial, true)
  assert.match(own.notes.diamonds, /erst ab Beobachtungsbeginn/)
  assert.equal(scout.diamondsPartial, true)
  assert.equal(voll.diamondsPartial, undefined)
  for (const p of [own, scout, voll]) assert.equal('observedLate' in p, false)
})

test('Fehlerfall (Teilfehler Messwerte je Feld): interner Merker wird ebenfalls entfernt', () => {
  const p = {id: 'x', observedLate: true, teamAlt: {eyes: {value: 1, at: now}}}
  F.dropTeamAlt([p])
  assert.equal('observedLate' in p, false)
  assert.equal('teamAlt' in p, false)
})

test('Server: Beobachtungsbeginn unabhaengig vom Diamantenwert, Teilwert wie bisher nur mit Wert', () => {
  const s = read('lib/zoe-ui/server.ts')
  assert.match(s, /\.\.\.\(late \? \{ lateObserve: true \} : \{\}\)/)
  assert.match(s, /diamondsPartial:\s*r\.row\.diamonds_session !== null && late/)
})

test('Codex P2 zu dd117f9: Backstage-Schaetzung (nur Herkunft "team", kein Wert) blockiert keinen echten Feldwert', () => {
  const tAt = now - 20 * 60_000
  const base = () => ({id: 'bs:FR:o', market: 'FR', own: true, live: true, handle: 'o', backstageRoomId: ROOM, session: start,
    views: null, viewsEst: 900, notes: {views: 'Gesamtzuschauer nicht gemeldet'}, stand: {views: {at: tAt, src: 'team'}}})
  const p = base()
  F.applyFieldMetrics([p], [m(3, {viewers_total: 640})], now)
  assert.equal(p.views, 640)                                // echter Messwert statt Schaetzung
  assert.deepEqual(p.stand.views, {at: now - 3 * 60_000, src: 'room', older: false})
  assert.equal(p.notes.views, undefined)
  // ohne Feldwert: Schaetzung und ihr Stand bleiben, auch bei ganz gelesener Sitzung
  const q = base()
  F.applyFieldMetrics([q], [m(3, {viewers_now: 5})], now, -Infinity)
  assert.equal(q.views, null)
  assert.deepEqual(q.stand.views, {at: tAt, src: 'team'})
  assert.equal(q.viewsEst, 900)
  // echter Team-Wert bleibt unveraendert
  const r = {...base(), views: 1000, stand: {views: {at: tAt, src: 'team'}}}
  F.applyFieldMetrics([r], [m(3, {viewers_total: 640})], now)
  assert.equal(r.views, 1000)
})

test('Pruefer A P3-3: nicht lesbares observed_since gilt als spaet beobachtet (fail-safe Teilwert)', () => {
  const s = read('lib/zoe-ui/server.ts')
  // die Zeilen von "const obs" bis "const late" aus candRooms ausfuehren (echter Quelltext)
  const lines = s.split('\n')
  const i = lines.findIndex((l) => l.includes('const late = '))
  const j = lines.findIndex((l) => l.includes('const obs = '))
  const late = new Function('r', (j >= 0 && j < i ? lines.slice(j, i + 1) : [lines[i]]).join('\n') + '\nreturn late')
  const start = Date.parse('2026-12-23T19:00:00Z')
  const r = (obs) => ({start, row: {observed_since: obs, started_at: '2026-12-23T19:00:00Z'}})
  assert.equal(late(r('kaputt')), true)
  assert.equal(late(r(null)), true)
  assert.equal(late(r('2026-12-23T19:00:30Z')), false)
  assert.equal(late(r('2026-12-23T19:05:00Z')), true)
})

test('Pruefer B P2: today/push nach den Feldwerten neu sortiert (Top 3 im Dashboard), seitenweise Ansichten nicht', () => {
  const p = (id, diamonds) => ({id, market: 'FR', own: true, live: true, handle: id, diamonds})
  for (const view of ['today', 'push']) {
    const items = [p('b', 300), p('a', 5000), p('c', null)]          // a erst durch Feldwert 5000, c auf "–" gefallen
    M.resortAfterFields(items, {view, order: 'diamonds'})
    assert.deepEqual(items.map((x) => x.id), ['a', 'b', 'c'], view)
  }
  const master = [p('b', 300), p('a', 5000)]
  M.resortAfterFields(master, {view: 'master', order: 'diamonds'})
  assert.deepEqual(master.map((x) => x.id), ['b', 'a'])               // Seite: Reihenfolge ueber Seiten bleibt
  const s = read('lib/zoe-ui/server.ts')
  assert.match(s, /applyFieldMetrics\(page\.items[^\n]*\n[^\n]*resortAfterFields\(page\.items, req\)/)
})
