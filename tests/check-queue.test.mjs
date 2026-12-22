// ZOE 1.6 · Pruefauftraege an den DE-Pruefdienst (planCheckRequests) und Abdeckung.
// Ohne Build, ohne Netz, ohne Datenbank. Aufruf: node --test tests/check-queue.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

const load = async (p) => import('data:text/javascript;base64,' +
  Buffer.from(stripTypeScriptTypes(readFileSync(new URL('../' + p, import.meta.url), 'utf8'))).toString('base64'))
const S = await load('lib/live/selection.ts')
const M = await load('lib/zoe-ui/model.ts')

const c = (i, over = {}) => ({id: `sec${i}`, market: 'DE', room: String(9000 + i), handle: `h${i}`, at: 1000 + i, requestedAt: null, ...over})

test('nur DE, nur ohne bisherigen Auftrag, einmal je Raum und Creator', () => {
  const plan = S.planCheckRequests([
    c(1), c(2, {market: 'FR'}), c(3, {requestedAt: 500}), c(4, {room: '9001'}), c(5, {id: 'sec1', room: '9555'}),
  ], 0)
  // juengste Meldung zuerst: sec1 im Raum 9555, dann sec4 im Raum 9001; der aeltere
  // Eintrag sec1/9001 entfaellt (Creator schon dabei)
  assert.deepEqual(plan.map((x) => [x.id, x.room]), [['sec1', '9555'], ['sec4', '9001']])
  const ids = plan.map((x) => x.id)
  assert.ok(!ids.includes('sec2'), 'FR nie')
  assert.ok(!ids.includes('sec3'), 'Raum mit Auftrag nie erneut')
  assert.equal(new Set(plan.map((x) => x.room)).size, plan.length, 'je Raum einmal')
  assert.equal(new Set(ids).size, ids.length, 'je Creator einmal')
})

test('Durchsatz des Pruefdienstes: hoechstens ein Block je Aufruf, 6 Bloecke je Stunde (C10)', () => {
  const many = Array.from({length: 100}, (_, i) => c(i))
  assert.equal(S.planCheckRequests(many, 0).length, 30)
  assert.equal(S.planCheckRequests(many, 160).length, 20)
  assert.equal(S.planCheckRequests(many, 180).length, 0)
  assert.equal(S.CHECK_HOUR_CAP, 180)
  // Befund 22.12.: Auftragsliste an den Dienst reicht laenger zurueck als sein 10-min-Takt
  assert.ok(S.PENDING_WINDOW_MS >= 15 * 60_000)
  assert.equal(S.planCheckRequests(many, 500).length, 0)
  // Optionen duerfen nur senken
  assert.equal(S.planCheckRequests(many, 0, {block: 999}).length, 30)
  assert.equal(S.planCheckRequests(many, 0, {block: 5}).length, 5)
  // juengste LIVE-Meldung zuerst
  assert.equal(S.planCheckRequests(many, 0, {block: 1})[0].id, 'sec99')
})

test('Abdeckung: Masterliste, heute gesichtet, frisch geprueft, letzte Pruefung', () => {
  const now = Date.parse('2026-12-20T18:00:00Z')
  const room = (i, over = {}) => ({id: `sec${i}`, market: 'DE', room: String(1000 + i), handle: `h${i}`, status: 'live',
    at: now - 60_000, start: now - 600_000, startKnown: true, inMaster: true, isTeam: false,
    diamonds: null, viewersNow: null, viewersTotal: null, likes: null, ...over})
  const rooms = [room(1), room(2), room(3, {inMaster: false}), room(4, {isTeam: true}), room(5, {at: Date.parse('2026-12-19T20:00:00Z')})]
  const checks = [
    {id: 'sec1', market: 'DE', room: '1001', eligible: true, at: now - 30_000},     // frisch
    {id: 'sec2', market: 'DE', room: '1002', eligible: false, at: now - 3_600_000}, // alt
    {id: 'secX', market: 'DE', room: '9', eligible: true, at: now - 10_000},       // nicht gesichtet
  ]
  const inp = {now, rooms, checks, freeIds: {DE: new Set(), FR: new Set()}, decisions: [], watch: new Map(), own: [],
    ownStale: {DE: true, FR: true}, roomTTL: 420_000, checkTTL: 300_000}
  const cov = M.coverageFor(inp, 'DE', {total: 23976, at: now - 3_600_000})
  assert.deepEqual({...cov, masterAt: null}, {masterTotal: 23976, masterAt: null, seenToday: 2, checkedFresh: 1, checked2h: 2, lastCheckAt: now - 10_000})
  const txt = M.coverageText(cov, now)
  assert.match(txt, /aktive Masterliste 23\.976 · heute gesichtet \(letzte 6 h\) 2 \(0,01 %\) · frisch geprüft 1/)
  // unknown/error zaehlt nicht als frisch geprueft, und nur die juengste Pruefung zaehlt
  const inp2 = {...inp, checks: [{id: 'sec2', market: 'DE', room: '1002', eligible: null, at: now - 20_000},
    {id: 'sec1', market: 'DE', room: '1001', eligible: true, at: now - 40_000},
    {id: 'sec1', market: 'DE', room: '1001', eligible: null, at: now - 5_000}]}
  assert.equal(M.coverageFor(inp2, 'DE', {total: 1, at: null}).checkedFresh, 0)
  assert.match(txt, /letzte Prüfung vor 0 min/)
  assert.match(M.coverageText(M.coverageFor(inp, 'DE', {total: null, at: null}), now), /unbekannt \(Dienst meldet sie noch nicht\)/)
  assert.match(M.coverageText({...cov, lastCheckAt: null}, now), /noch keine Prüfung/)
})

// Update 3: FR-Pruefer freigegeben (Nesip 20.12.2026), gleiche Regeln, immer nur ein Markt je Plan
test('FR: eigener Plan je Markt, gleiche Grenzen, nie gemischt', () => {
  const mixed = [c(1), c(2, {market: 'FR'}), c(3, {market: 'FR', requestedAt: 500}), c(4, {market: 'FR', room: '9002', id: 'sec2'})]
  assert.deepEqual(S.planCheckRequests(mixed, 0, {market: 'FR'}).map((x) => [x.id, x.room]), [['sec2', '9002']])
  assert.deepEqual(S.planCheckRequests(mixed, 0).map((x) => x.id), ['sec1'])
  const many = Array.from({length: 100}, (_, i) => c(i, {market: 'FR'}))
  assert.equal(S.planCheckRequests(many, 0, {market: 'FR'}).length, 30)
  assert.equal(S.planCheckRequests(many, 180, {market: 'FR'}).length, 0)
})

test('FR im Sync: eigener Schalter, Quelle je Markt, hoechstens ein Block je 10 Min.', () => {
  const s = readFileSync(new URL('../lib/sync/live-rooms.ts', import.meta.url), 'utf8')
  assert.match(s, /process\.env\[`ZOE_AUTO_CHECK_\$\{m\}`\] !== "0"/)
  assert.match(s, /sourceState\(data\.health, "scout_feed", market, now, BOARD_ROOM_TTL_MS\) !== "ok"/)
  assert.match(s, /FR_BLOCK_GAP_MS = 10 \* 60_000/)
  assert.match(s, /planCheckRequests\(pending, count, \{ market \}\)/)
  assert.doesNotMatch(s, /\.eq\("market", "DE"\)/)
  // Codex-P2: nur Raeume mit in_master im Zielmarkt; (b) 22.12. zusaetzlich neue Feed-Kandidaten (Label "neu")
  assert.match(s, /s\.row\.creator_id && \(s\.row\.in_master === true \|\| istNeu\(s\)\) && s\.row\.market === market/)
})

test('Befund 22.12.: Auftragsliste an den Pruefdienst nutzt das 15-min-Fenster und bis zu 100 Eintraege', () => {
  const s = readFileSync(new URL('../lib/sync/live-rooms.ts', import.meta.url), 'utf8')
  assert.match(s, /\.gte\("check_requested_at", new Date\(now - PENDING_WINDOW_MS\)\.toISOString\(\)\)/)
  assert.match(s, /\.order\("check_requested_at", \{ ascending: false \}\)\s*\.limit\(100\);/)
})
