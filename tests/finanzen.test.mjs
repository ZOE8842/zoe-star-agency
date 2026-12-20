// ZOE Finanzen 1.6 · Tests (Agent 07 für Bereich 10). Synthetische Daten, kein Netz, keine Datenbank.
// Aufruf: node --test tests/finanzen.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8')
const f = await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(read('lib/finanzen/core.ts'))).toString('base64'))

const row = (h, o = {}) => ({tiktok_handle_normalized: h, ist_estimated_bonus_usd: null, ist_activity_usd: null, ist_tier_usd: null,
  ist_incremental_usd: null, ist_forecast_revenue_usd: null, drift_pct: null, ...o})
const M = '2026-11-01', CUR = '2026-12-01'
const ok = {summaryError: false, monthlyError: false}

test('Ist aus Backstage, Töpfe getrennt, Prognose nie im Ist, Beitrag je Creator', () => {
  const d = f.buildFinanceMonth(M, CUR, [
    row('anna', {ist_estimated_bonus_usd: '300.00', ist_activity_usd: 100, ist_tier_usd: 150, ist_incremental_usd: 50, ist_forecast_revenue_usd: 999}),
    row('bert', {ist_estimated_bonus_usd: 100, ist_activity_usd: 100, ist_tier_usd: 0, ist_incremental_usd: 0}),
  ], new Map([['anna', {diamonds_month: 120000, valid_live_days: 12}]]), ok)
  assert.equal(d.totals.agency.sum, 400)
  assert.deepEqual([d.totals.activity.sum, d.totals.tier.sum, d.totals.incremental.sum], [200, 150, 50])
  assert.equal(d.totals.forecast.sum, 999)
  assert.equal(d.totals.forecast.missing, 1)
  assert.deepEqual(d.creators.map(c => [c.handle, c.share]), [['anna', 75], ['bert', 25]])
  assert.equal(d.creators[0].diamonds.v, 120000)
  assert.equal(d.creators[1].diamonds.v, null)
  assert.equal(d.creators[1].diamonds.why, 'keine Monatswerte')
  assert.equal(d.running, false)
})

test('Fehlende Werte bleiben "–" mit Grund, nie 0, Summe nennt die Lücken', () => {
  const d = f.buildFinanceMonth(M, CUR, [row('cora', {ist_activity_usd: 10})],
    new Map([['dino', {diamonds_month: 5, valid_live_days: null}]]), ok)
  const cora = d.creators.find(c => c.handle === 'cora'), dino = d.creators.find(c => c.handle === 'dino')
  assert.equal(cora.agency.v, null)
  assert.equal(cora.agency.why, 'Backstage-Bonus fehlt, Töpfe unvollständig')
  assert.equal(cora.tier.why, 'Topf nicht gemeldet')
  assert.equal(dino.agency.why, 'kein Backstage-Umsatz für diesen Monat')
  assert.equal(dino.days.why, 'nicht gemeldet')
  assert.deepEqual(d.totals.agency, {sum: null, known: 0, missing: 2})
  assert.equal(cora.share, null)
})

test('Ohne Backstage-Bonus, aber mit allen drei Töpfen: Summe der Töpfe, gekennzeichnet', () => {
  const d = f.buildFinanceMonth(M, CUR, [row('emil', {ist_activity_usd: 10.1, ist_tier_usd: 20.2, ist_incremental_usd: 0})], new Map(), ok)
  assert.equal(d.creators[0].agency.v, 30.3)
  assert.equal(d.creators[0].agencySource, 'toepfe')
  assert.ok(d.notes.some(n => n.includes('Summe der drei Töpfe')))
})

test('Doppelte Zeilen je Handle werden nicht verwendet', () => {
  const d = f.buildFinanceMonth(M, CUR, [row('fritz', {ist_estimated_bonus_usd: 10}), row('FRITZ', {ist_estimated_bonus_usd: 20})], new Map(), ok)
  assert.equal(d.creators.length, 1)
  assert.equal(d.creators[0].agency.v, null)
  assert.equal(d.creators[0].agency.why, 'mehrere Umsatzzeilen, nicht eindeutig')
})

test('Quelle nicht lesbar: Hinweis statt Nullen', () => {
  const d = f.buildFinanceMonth(M, CUR, [], new Map([['gina', {diamonds_month: 1, valid_live_days: 1}]]), {summaryError: true, monthlyError: false})
  assert.equal(d.creators[0].agency.why, 'Umsatz-Ansicht nicht lesbar')
  assert.ok(d.notes[0].startsWith('Umsatz-Ansicht nicht lesbar'))
  assert.equal(d.totals.agency.sum, null)
})

test('Ungültige Zahlen gelten als fehlend; Abweichung über 1 % wird gemeldet', () => {
  for (const v of ['abc', '', true, NaN, Infinity, undefined, null]) assert.equal(f.num(v), null)
  assert.equal(f.num('12.5'), 12.5)
  const d = f.buildFinanceMonth(M, CUR, [row('hans', {ist_estimated_bonus_usd: 100, drift_pct: 2.5})], new Map(), ok)
  assert.ok(d.notes.some(n => n.includes('mehr als 1 %')))
})

test('Monat: Auswahl nur bis zum laufenden Monat, Jahreswechsel korrekt', () => {
  assert.equal(f.pickMonth('2026-11', CUR), '2026-11-01')
  assert.equal(f.pickMonth('2027-01', CUR), CUR)
  assert.equal(f.pickMonth('2026-13', CUR), CUR)
  assert.equal(f.pickMonth(undefined, CUR), CUR)
  assert.equal(f.shiftMonth('2026-12-01', 1), '2027-01-01')
  assert.equal(f.shiftMonth('2026-01-01', -1), '2025-12-01')
  assert.equal(f.buildFinanceMonth(CUR, CUR, [], new Map(), ok).running, true)
  assert.throws(() => f.buildFinanceMonth('2026-12', CUR, [], new Map(), ok))
})

test('Markt ohne Quelle bleibt "–"', () => {
  const d = f.buildFinanceMonth(M, CUR, [], new Map(), ok)
  assert.deepEqual(d.market, {v: null, why: 'keine Markt-Spalte in den Quellen'})
})

test('Seite und Loader: nur Admin-Sitzung, kein Service-Role, kein Schreiben', () => {
  const page = read('app/portal/admin/finanzen/page.tsx'), load = read('lib/finanzen/load.ts')
  assert.ok(page.includes('requireAdmin()') && page.includes('hasLiveAccess(supabase)'))
  for (const src of [page, load]) {
    for (const bad of ['SERVICE_ROLE', 'service_role', 'createClient(', '.insert(', '.update(', '.upsert(', '.delete(', 'fetch('])
      assert.equal(src.includes(bad), false, 'enthält ' + bad)
  }
  assert.ok(load.includes('readMonthlyMetrics(sb, month, null)'))
})

test('Seitenweises Lesen: vollständig, Fehler und Überlauf werden gemeldet', async () => {
  const {createRequire} = await import('node:module')
  const {pathToFileURL} = await import('node:url')
  const req = createRequire(import.meta.url)
  const url = js => 'data:text/javascript;base64,' + Buffer.from(js).toString('base64')
  const core = url(stripTypeScriptTypes(read('lib/planung/core.ts')))
  const snap = await import(url(stripTypeScriptTypes(read('lib/planung/snapshot.ts'))
    .replace('"zod"', JSON.stringify(pathToFileURL(req.resolve('zod')).href)).replace('"./core"', JSON.stringify(core))))
  const rows = n => Array.from({length: n}, (_, i) => ({i}))
  const src = n => async (from, to) => ({data: rows(n).slice(from, to + 1), error: null})
  assert.deepEqual([(await snap.readAllPages(src(2500), 1000)).data.length, (await snap.readAllPages(src(2500), 1000)).error], [2500, false])
  assert.equal((await snap.readAllPages(src(1000), 1000)).data.length, 1000) // genau eine volle Seite + leere Folgeseite
  assert.equal((await snap.readAllPages(src(50), 10, 3)).error, true) // mehr als 3 Seiten -> unvollständig
  assert.equal((await snap.readAllPages(async () => ({data: null, error: {message: 'x'}}))).error, true)
})
