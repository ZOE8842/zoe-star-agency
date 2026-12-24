// Hotfix 7.1.9 (Integration 00): Team-Messwerte aus dem Codex-Patch, "seit ca." aus Messzeit minus Dauer,
// Tageswechsel = Backstage-Tag (00:00 UTC = 01:00 Berlin). Aufruf: node --test tests/u719.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const load = async (p) => import('data:text/javascript;base64,' +
  Buffer.from(stripTypeScriptTypes(read(p)).replace(/^import .*$/gm, '')).toString('base64'))

test('Team-Messwerte (Codex-Patch): viewers_avg, views_total, likes_total, duration_seconds optional bis zur Anzeige', () => {
  const route = read('app/api/sync/live-rooms/route.ts')
  for (const f of ['viewers_avg', 'views_total', 'likes_total', 'duration_seconds']) assert.match(route, new RegExp(f + ': '))
  assert.match(read('lib/sync/live-rooms.ts'), /"viewers_now", "viewers_total", "views_total", "likes_total", "duration_seconds"/)
  assert.match(read('lib/live/data.ts'), /teamMetrics: \{ start, eyes, views, average, plays, likes, duration, totalEst, avgEst \}/)
  // Integration 00: Zusammenfuehrung mit dem Uebersichts-Weg behaelt alle Felder je Feld
  assert.match(read('lib/zoe-ui/server.ts'), /average: a\.average \?\? b\.average \?\? null, plays: a\.plays \?\? b\.plays \?\? null,/)
})

test('Anzeige: Ø Zuschauer getrennt, "aktuell nicht gemessen" ohne viewers_now, "seit ca." aus Messzeit minus Dauer', async () => {
  const M = await load('lib/zoe-ui/model.ts')
  const now = Date.parse('2026-12-23T01:30:00Z'), at = now - 4 * 60_000
  const own = (teamMetrics) => ({market: 'DE', handle: 'a', listed: true, diamonds: 5, roomId: '7700000000000000001', teamMeasuredAt: at, teamMetrics})
  const a = M.ownMetrics(own({start: null, eyes: null, views: 120, average: 17, plays: 400, likes: 9, duration: 31 * 60}), true, undefined, now)
  assert.equal(a.average, 17)
  assert.equal(a.eyes, null)                 // Ø ersetzt NICHT die aktuellen Zuschauer
  assert.equal(a.measuredDuration, true)
  assert.equal(a.seitCa, at - 31 * 60_000)   // Start = Messzeit minus gemessene Dauer
  const b = M.ownMetrics(own({start: null, eyes: 4, views: 9}), true, undefined, now)
  assert.equal(b.seitCa, undefined)
  const ui = read('vendor/zoe-ui/src/ui.js')
  // Karten-Korrektur P4: fehlende Zuschauer stehen als "–", der Grund "aktuell nicht gemessen" in der Unterzeile
  assert.match(ui, /\['Zuschauer',p\.live&&p\.eyes!=null\?fmt\(p\.eyes\):'–'/)
  assert.match(ui, /k==='eyes'&&p\.own&&p\.live\?'aktuell nicht gemessen'/)
  assert.match(ui, /\['Ø Zuschauer',p\.live&&p\.average!=null\?fmt\(p\.average\)/)
  assert.match(ui, /Number\.isFinite\(p\.seitCa\)\?' · seit ca\. '/)
  const bundle = read('public/zoe-ui/zoe.js')
  assert.ok(bundle.includes('aktuell nicht gemessen') && bundle.includes('seit ca.'))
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

test('Kalibrierung 02: Zuschauer-Schaetzwerte (_est) nur als "ca. … (Schätzung laut Backstage)", nie als Messwert', async () => {
  const route = read('app/api/sync/live-rooms/route.ts')
  assert.match(route, /viewers_total_est: z\.number\(\)\.finite\(\)\.nonnegative\(\)\.optional\(\)\.catch\(undefined\),/)
  assert.match(route, /viewers_avg_est: z\.number\(\)\.finite\(\)\.nonnegative\(\)\.optional\(\)\.catch\(undefined\),/)
  assert.match(read('lib/sync/live-rooms.ts'), /for \(const key of \["viewers_total_est", "viewers_avg_est"\] as const\)/)
  assert.match(read('lib/live/data.ts'), /teamMetrics: \{ start, eyes, views, average, plays, likes, duration, totalEst, avgEst \}/)
  const M = await load('lib/zoe-ui/model.ts')
  const now = Date.parse('2026-12-23T01:30:00Z')
  const m = M.ownMetrics({market: 'DE', handle: 'a', listed: true, diamonds: 5, roomId: '7700000000000000001', teamMeasuredAt: now - 60_000,
    teamMetrics: {start: null, eyes: null, views: null, totalEst: 1234.6, avgEst: 41.2, duration: 600}}, true, undefined, now)
  assert.equal(m.viewsEst, 1234.6)
  assert.equal(m.averageEst, 41.2)
  assert.equal(m.views, null)               // Schaetzung ersetzt keinen Messwert
  assert.equal(m.eyes, null)
  const ui = read('vendor/zoe-ui/src/ui.js')
  assert.match(ui, /'ca\. '\+fmt\(Math\.round\(p\.viewsEst\)\)\+' \(Schätzung laut Backstage\)'/)
  assert.match(ui, /'ca\. Ø '\+fmt\(Math\.round\(p\.averageEst\)\)\+' \(Schätzung laut Backstage\)'/)
  assert.doesNotMatch(read('lib/zoe-ui/model.ts'), /viewsEst[^\n]*sort|averageEst[^\n]*sort/)
})

test('Codex-P2 R1: berechnete Diamanten auch bei eigenen Creatorn gekennzeichnet; room_ws-Raumwert ignoriert; Historie begrenzt', async () => {
  const M = await load('lib/zoe-ui/model.ts')
  const now = Date.parse('2026-12-23T01:30:00Z')
  const room = {id: 'x', market: 'DE', room: '7700000000000000001', status: 'live', at: now - 60_000, start: now - 600_000, startKnown: true,
    inMaster: false, isTeam: true, diamonds: 321, viewersNow: null, viewersTotal: null, likes: null, measuredAt: now - 60_000}
  const m = M.ownMetrics({market: 'DE', handle: 'a', listed: true, diamonds: null, roomId: '7700000000000000001'}, true, room, now)
  assert.equal(m.diamonds, 321)
  assert.equal(m.diamondsCalc, true)
  assert.match(m.notes.diamonds, /berechnet/)
  const ui = read('vendor/zoe-ui/src/ui.js')
  // Karten-Korrektur P5: Kennzeichnung "berechnet" in der Unterzeile (diaText), Ueberschrift "Diamanten"
  assert.match(ui, /\[\['Diamanten'/)
  assert.match(ui, /k==='diamonds'\?\[diaText\(p\),standText\(p,'diamonds'\)\]/)
  assert.match(read('vendor/zoe-ui/src/meine-creator.js'), /if\(p\.diamondsCalc&&!p\.diamondsRounded\)return p\.diamondsPartial\?'berechnet · Teilwert':'berechnet'/)
  assert.match(read('lib/live/data.ts'), /diamonds: row\.source === "room_ws" \? null : num\(row\.diamonds_session\),/)
  assert.match(read('lib/zoe-ui/server.ts'), /r\.row\.source === "room_ws" \? null : Number\(r\.row\.diamonds_session\)/)
  const h = read('lib/zoe-ui/history.ts')
  assert.match(h, /export const HISTORY_MAX_EVENTS = 3000;/)
  // KARTENHISTORIE: Summe der Kopfzaehlungen; fehlt einer der Ausdruecke, faellt die Pruefung durch (nicht -1 < x)
  const zaehlen = h.indexOf('if (total > HISTORY_MAX_EVENTS)'), lesen = h.indexOf('await readMarkedEvents(')
  assert.ok(zaehlen >= 0 && lesen >= 0 && zaehlen < lesen, 'erst zaehlen, dann lesen')
})
