// Hotfix 7.1.10 · Befunde Pruefer B (main 9c71c45). Aufruf: node --test tests/u7110.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const route = read('app/api/sync/live-rooms/route.ts')
const sync = read('lib/sync/live-rooms.ts')

test('P1: ein ungueltiges Ereignis verwirft nie den ganzen Body; einzeln gemeldet ohne Inhalte', () => {
  assert.match(route, /events: z\.array\(z\.unknown\(\)\)\.max\(2000\)\.default\(\[\]\),/)
  assert.match(route, /const r = EventSchema\.safeParse\(x\);/)
  assert.match(route, /body\.events_rejected = eventsDropped; body\.events_rejected_detail = eventRejected;/)
  // nur Pfad und Fehlerart, keine Werte
  assert.match(route, /issues: r\.error\.issues\.slice\(0, 5\)\.map\(\(i\) => \(\{ path: i\.path\.join\("\."\), code: i\.code \}\)\)/)
  assert.match(route, /syncLiveRooms\(\{ \.\.\.parsed\.data, events, day_value: dayValues/)
})

test('P1: Alarm-Nachpruefungen haengen nicht am Scout-Feed, Feed-Auftraege schon', () => {
  assert.match(sync, /const feedOk = sourceState\(data\.health, "scout_feed", market, now, BOARD_ROOM_TTL_MS\) === "ok";\n  if \(!feedOk && !needs\.size\) return 0;/)
  assert.match(sync, /filter\(\(s\) => needs\.has\(alarmKey\(s\)\) \|\| \(feedOk && res\.pending\.includes\(s\)\)\)/)
})

test('P3: reason tolerant auf 200 Code Points gekuerzt, Zukunftsgrenze Route = Anzeige, Host nur mit sec_uid', () => {
  assert.match(route, /reason: z\.string\(\)\.max\(4000\)\.transform\(\(s\) => \[\.\.\.s\]\.slice\(0, 200\)\.join\(""\)\)/)
  const cut = (s) => [...s].slice(0, 200).join('')
  assert.equal([...cut('😀'.repeat(250))].length, 200)       // Code Points, nicht UTF-16-Einheiten
  assert.match(route, /const MAX_FUTURE_MS = 2 \* 60_000;/)
  assert.match(read('lib/supporter/events.ts'), /const MAX_FUTURE_MS = 2 \* 60_000;/)
  assert.match(sync, /new Map\(data\.rooms\.filter\(\(r\) => !!r\.row\.creator_id\)\.map\(\(r\) => \[`\$\{r\.market\}:\$\{r\.room\}`, r\.id\]\)\)/)
})

// ── Dauerbetrieb 24 Std. (Entscheidung Nesip 23.12.2026, 02:55; C8 entfaellt) ──
test('Dauerbetrieb: Scout-Modul gibt eine gemeldete Fensterpause als Ausfall weiter, ohne Fensterzeiten', async () => {
  const { createScout } = await import('../lib/scout/scout.mjs')
  const now = Date.parse('2026-12-20T02:30:00Z') // 03:30 Berlin, frueher Nachtpause
  const base = { market: 'DE', sec_uid: '12345678901234567890' }
  const s = { market: 'DE', complete: true, profiles: [{ ...base, handle: 'test', own: false, active: true }], rooms: [], checks: [], decisions: [],
    feed: { ok: false, at: now - 3_600_000, state: 'outside_window', next: now + 3_600_000, since: now - 60_000 }, team: { ok: true, at: now - 4000 } }
  const api = createScout({ requireAdmin: async () => ({ id: 'admin-test', isAllowedAdmin: true }), clock: () => now, load: async () => s })
  const x = await api.query({ view: 'live', market: 'DE' })
  assert.equal(x.feedState, 'failure')
  assert.equal(x.feedNext, null)
  assert.equal(x.feedSince, null)
  assert.equal(x.sourceOK, false)
  // andere Zustaende unveraendert
  for (const st of ['paused', 'failure', 'unknown']) {
    const y = await createScout({ requireAdmin: async () => ({ id: 'a', isAllowedAdmin: true }), clock: () => now, load: async () => ({ ...s, feed: { ...s.feed, state: st } }) }).query({ view: 'live', market: 'DE' })
    assert.equal(y.feedState, st)
  }
})
