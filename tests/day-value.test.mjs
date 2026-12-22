// Update 6 · Tagesdiamanten aus 0079 (lib/zoe-ui/day-value.ts), ohne Datenbank.
// Aufruf: node --test tests/day-value.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

const js = stripTypeScriptTypes(readFileSync(new URL('../lib/zoe-ui/day-value.ts', import.meta.url), 'utf8')).replace(/^import .*$/gm, '')
const D = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'))

const now = Date.parse('2026-12-22T10:00:00Z')
const day = '2026-12-21T23:00:00.000Z'
const dayPrev = '2026-12-14T23:00:00.000Z'
const row = (source_at, diamonds, over = {}) => ({market: 'DE', source_at, day_start: day, diamonds, ...over})
const board = (measuredAt) => ({market: 'DE', day: {valid: true, reason: null, measuredAt, stale: false,
  metrics: [{key: 'diamonds', label: 'Diamanten heute', value: 120000, raw: '120K', unit: 'diamonds', kind: 'ist', state: 'rounded', period: 'heute', source: 'Overview'}]},
  month: {valid: true, reason: null, measuredAt, stale: false, metrics: [], monthLabel: null, bonus: [], forecast: []}})

test('juengerer exakter Wert ersetzt die gerundete Overview-Kachel, mit Stand', () => {
  const b = D.applyDayValue(board('2026-12-22T08:59:00Z'), [row('2026-12-22T09:41:07.000Z', 123456), row('2026-12-22T09:31:00.000Z', 122000)], 'DE', day, now)
  const m = b.day.metrics.find((x) => x.key === 'diamonds')
  assert.equal(m.value, 123456)
  assert.equal(m.state, 'exact')
  assert.match(m.note, /^Stand 10:41 · exakt/)
})

test('aelterer Tageswert, anderer Markt, Zukunft oder aelterer Tag aendern nichts', () => {
  const b0 = board('2026-12-22T09:50:00Z')
  assert.equal(D.applyDayValue(b0, [row('2026-12-22T09:41:07.000Z', 1)], 'DE', day, now), b0)
  assert.equal(D.applyDayValue(b0, [row('2026-12-22T09:55:00.000Z', 1, {market: 'FR'})], 'DE', day, now), b0)
  assert.equal(D.applyDayValue(b0, [row('2026-12-22T10:30:00.000Z', 1)], 'DE', day, now), b0)
  assert.equal(D.applyDayValue(b0, [row('2026-12-22T09:55:00.000Z', 1, {day_start: '2026-12-20T23:00:00.000Z'})], 'DE', day, now), b0)
})

test('Vorwoche: gleicher Wochentag bis zur gleichen Uhrzeit, sonst zu wenig Verlauf', () => {
  const rows = [row('2026-12-22T09:41:07.000Z', 123456),
    row('2026-12-15T09:30:00.000Z', 100000, {day_start: dayPrev}),
    row('2026-12-15T09:50:00.000Z', 110000, {day_start: dayPrev})] // nach der Uhrzeit: zaehlt nicht
  const t = D.applyDayValue(board('2026-12-22T08:59:00Z'), rows, 'DE', day, now).day.metrics.find((x) => x.key === 'dayVsLastWeek')
  assert.equal(t.value, 23456)
  // Hotfix 7.1.4: ohne Vorwochenwert keine Kachel
  const none = D.applyDayValue(board('2026-12-22T08:59:00Z'), rows.slice(0, 1), 'DE', day, now).day.metrics.find((x) => x.key === 'dayVsLastWeek')
  assert.equal(none, undefined)
})

test('echte Null nur bei gemessener 0, nie als Ersatz', () => {
  const b = D.applyDayValue(board('2026-12-22T08:59:00Z'), [row('2026-12-22T09:41:07.000Z', 0)], 'DE', day, now)
  assert.equal(b.day.metrics.find((x) => x.key === 'diamonds').state, 'zero')
  assert.equal(D.latestDayValue([row('x', 5)], 'DE', now), null)
})

test('Codex-P1: Wert eines abgelaufenen Backstage-Tags wird nie wieder "heute" (auch keine 0)', () => {
  const late = Date.parse('2026-12-22T23:05:00Z') // > 24 Std. nach day_start 21.12. 23:00 UTC
  const b0 = board('2026-12-21T23:00:00Z')
  assert.equal(D.applyDayValue(b0, [row('2026-12-21T23:30:00.000Z', 0)], 'DE', day, late), b0)
  assert.equal(D.latestDayValue([row('2026-12-21T23:30:00.000Z', 0)], 'DE', late), null)
})

test('Codex-P2: Vorwochenwert nur bis 30 Min. vor der gleichen Uhrzeit', () => {
  const rows = [row('2026-12-22T09:41:07.000Z', 123456), row('2026-12-15T00:00:00.000Z', 5, {day_start: dayPrev})]
  const t = D.applyDayValue(board('2026-12-22T08:59:00Z'), rows, 'DE', day, now).day.metrics.find((x) => x.key === 'dayVsLastWeek')
  assert.equal(t, undefined)
})

test('Hotfix U6: ersetzte Kachel traegt die eigene Messzeit (diamondsAt), nicht die Overview-Zeit', () => {
  const b = D.applyDayValue(board('2026-12-22T08:59:00Z'), [row('2026-12-22T09:41:07.000Z', 123456)], 'DE', day, now)
  assert.equal(b.day.diamondsAt, '2026-12-22T09:41:07.000Z')
  assert.equal(b.day.measuredAt, '2026-12-22T08:59:00Z')
  const ui = readFileSync(new URL('../vendor/zoe-ui/src/ui.js', import.meta.url), 'utf8')
  // Update 7: Kopfzeile der Kachel nimmt die Messzeit des Tageswerts
  assert.match(ui, /d&&d\.diamondsAt\?'Stand '\+bhm\(Date\.parse\(d\.diamondsAt\)\)/)
})

test('U7.1: Tagesvergleich neutral beschriftet (Zeitraum von same_period nicht belegt)', () => {
  const ui = readFileSync(new URL('../vendor/zoe-ui/src/ui.js', import.meta.url), 'utf8')
  assert.match(ui, /'Vergleich laut Backstage \(gestern\): '/)
  assert.doesNotMatch(ui, /bis zur gleichen Zeit/)
})

test('Hotfix 7.1.4: keine Prozent-Veraenderung gegen den Vortag, Banner nimmt Messzeit des Tageswerts', () => {
  const ui = readFileSync(new URL('../vendor/zoe-ui/src/ui.js', import.meta.url), 'utf8')
  assert.match(ui, /const c='';\/\* Hotfix 7\.1\.4/)
  assert.doesNotMatch(ui, /i\.changePct>0\?'\+'/)
  assert.doesNotMatch(ui, /changePct>0/)
  assert.match(ui, /wk&&wk\.value!=null\?`<span class="u7-cmp"><b>Gegen Vorwoche<\/b>/)
  const srv = readFileSync(new URL('../lib/zoe-ui/server.ts', import.meta.url), 'utf8')
  assert.match(srv, /const asOf = `\$\{formatLocal\(cur\.source_at, TZ\)\}/)
  assert.match(srv, /summary: \{ \.\.\.info\.summary, today, board: next, asOf \}/)
})
