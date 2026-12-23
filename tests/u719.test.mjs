// Hotfix 7.1.9 (Integration 00): viewers_avg (ACU, "Ø Zuschauer"), "seit ca." bei Start aus Backstage-Dauer,
// Tageswechsel = Backstage-Tag (00:00 UTC = 01:00 Berlin). Aufruf: node --test tests/u719.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const load = async (p) => import('data:text/javascript;base64,' +
  Buffer.from(stripTypeScriptTypes(read(p)).replace(/^import .*$/gm, '')).toString('base64'))

test('viewers_avg: Route nimmt es optional an, Sync uebernimmt nur ganze Zahlen, Laden traegt es als avg', () => {
  assert.match(read('app/api/sync/live-rooms/route.ts'), /viewers_avg: count\.optional\(\)\.catch\(undefined\),/)
  assert.match(read('lib/sync/live-rooms.ts'), /for \(const key of \["viewers_now", "viewers_total", "viewers_avg"\] as const\)/)
  const data = read('lib/live/data.ts')
  assert.match(data, /const avg = teamCount\(\(e as \{ viewers_avg\?: unknown \}\)\.viewers_avg\);/)
  assert.match(data, /teamMetrics: \{ start, eyes, views, \.\.\.\(avg !== null \? \{ avg \} : \{\}\) \}/)
})

test('Anzeige: "Ø Zuschauer" nur bei eigenen LIVEs mit Wert, nie als aktuelle Zuschauer; "seit ca." bei gerundetem Start', async () => {
  const M = await load('lib/zoe-ui/model.ts')
  const now = Date.parse('2026-12-23T01:30:00Z')
  const own = (teamMetrics) => ({market: 'DE', handle: 'a', listed: true, diamonds: 5, roomId: '7700000000000000001', teamMetrics})
  const a = M.ownMetrics(own({start: now - 31 * 60_000, eyes: null, views: null, avg: 17}), true, undefined, now)
  assert.equal(a.avgEyes, 17)
  assert.equal(a.eyes, null)              // ACU ersetzt NICHT die aktuellen Zuschauer
  assert.equal(a.minutes, 31)
  assert.equal(a.startApprox, true)
  const b = M.ownMetrics(own({start: null, eyes: 4, views: 9}), true, undefined, now)
  assert.equal(b.avgEyes, undefined)
  assert.equal(b.startApprox, undefined)
  const ui = read('vendor/zoe-ui/src/ui.js')
  assert.match(ui, /p\.own&&p\.live&&Number\.isFinite\(p\.avgEyes\)\?\[\['Ø Zuschauer',fmt\(p\.avgEyes\)\]\]/)
  assert.match(ui, /p\.startApprox\?' · seit ca\. '/)
  assert.ok(read('public/zoe-ui/zoe.js').includes('Ø Zuschauer'))
})

test('Tageswechsel: Tageswert folgt dem Backstage-Tag (00:00 UTC), nicht dem Berliner Kalendertag', async () => {
  const D = await load('lib/zoe-ui/day-value.ts')
  const row = (source_at, day_start, diamonds) => ({market: 'DE', source_at, day_start, diamonds})
  const alterTag = '2026-12-22T00:00:00.000Z', neuerTag = '2026-12-23T00:00:00.000Z'
  // 00:58 Berlin (23:58Z): noch der alte Backstage-Tag, obwohl in Berlin schon der 23.12. ist
  const vorReset = Date.parse('2026-12-22T23:58:00Z')
  assert.equal(D.latestDayValue([row('2026-12-22T23:56:00Z', alterTag, 668532)], 'DE', vorReset)?.diamonds, 668532)
  // 01:03 Berlin (00:03Z): neuer Backstage-Tag, echter Reset auf 0; der alte Tag gilt nicht mehr als "heute"
  const nachReset = Date.parse('2026-12-23T00:03:00Z')
  const rows = [row('2026-12-22T23:56:00Z', alterTag, 668532), row('2026-12-23T00:01:00Z', neuerTag, 0)]
  assert.equal(D.latestDayValue(rows, 'DE', nachReset)?.diamonds, 0)
  assert.equal(D.latestDayValue([rows[0]], 'DE', Date.parse('2026-12-23T00:00:30Z')), null)
  // Die App rechnet keinen eigenen Tag: day_start kommt aus der Quelle
  assert.doesNotMatch(read('lib/zoe-ui/day-value.ts'), /berlinDayStart/)
})
