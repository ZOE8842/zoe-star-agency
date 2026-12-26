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
  // R2: Grund jetzt konkret aus den Monatswerten (Diamanten vorhanden, keine Umsatzzeile)
  assert.equal(dino.agency.why, 'Monatswerte unvollständig, keine Umsatzzeile') // Tage unbekannt -> neutral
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

test('Alte Umsatzseite: Weiterleitung nur mit Schalter, Rückweg ?ansicht=alt', async () => {
  const l = await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(read('lib/finanzen/legacy.ts'))).toString('base64'))
  assert.equal(l.legacyUmsatzRedirect(undefined, undefined), false) // Standard aus
  assert.equal(l.legacyUmsatzRedirect('0', undefined), false)
  assert.equal(l.legacyUmsatzRedirect('1', undefined), true)
  assert.equal(l.legacyUmsatzRedirect('1', 'alt'), false)
  assert.equal(l.legacyUmsatzRedirect('1', ['alt', 'x']), false)
  assert.equal(l.ZOE_FINANZEN, '/portal/admin/finanzen')
  const page = read('app/portal/admin/umsatz/page.tsx')
  assert.ok(page.indexOf('await requireAdmin()') < page.indexOf('legacyUmsatzRedirect(process.env.ZOE_LEGACY_UMSATZ_REDIRECT'))
})

test('Offizieller Backstage-Stand je Region: jüngster gültiger Stand, Prognose getrennt', () => {
  const chart = (bonus, at, month = '2026-11') => ({month, backstage: {update_utc: at, bonus_usd: bonus, bonus_prognose_usd: 61199.124,
    toepfe_jetzt: {stufen: 15096.46, aktivitaet: 9572.69, inkrementell: 42782.79, regional: 487.08}}})
  const rows = [
    {region: 'DE', chart: chart(60000, '2026-11-29T23:00:00+00:00'), chart_month: '2026-11', chart_backstage_update_at: '2026-11-29T23:00:00+00:00'},
    {region: 'DE', chart: chart(67939.0193, '2026-11-30T23:59:59+00:00'), chart_month: '2026-11', chart_backstage_update_at: '2026-11-30T23:59:59+00:00'},
    {region: 'DE', chart: chart(1, 'x', '2026-12'), chart_month: '2026-11', chart_backstage_update_at: '2026-12-01T00:00:00+00:00'}, // Monat im Inhalt passt nicht
    {region: 'XX', chart: chart(5, 'x'), chart_month: '2026-11', chart_backstage_update_at: null},
    {region: 'FR', chart: 'kaputt', chart_month: '2026-11', chart_backstage_update_at: null},
  ]
  const o = f.pickOfficial(rows, '2026-11-01')
  assert.equal(o.length, 1)
  assert.equal(o[0].bonus, 67939.0193)
  assert.equal(o[0].pots.regional, 487.08)
  assert.equal(o[0].prognose, 61199.124)
  assert.deepEqual(f.officialGap(o, 56536.36), {v: null, why: 'nur Region DE vorhanden'})
  const both = [...o, {...o[0], region: 'FR', bonus: 1000}]
  assert.equal(f.officialGap(both, 56536.36).v, 12402.66)
  assert.equal(f.officialGap([], 10).why, 'kein offizieller Stand für diesen Monat')
  assert.equal(f.officialGap(both, null).why, 'keine Creator-Werte')
})

test('R2: Grund je fehlender Umsatzzeile, Markt nur aus Backstage-Meta, Creator-Erlös ohne Quelle', () => {
  const mon = new Map([
    ['ruhe', {diamonds_month: 0, valid_live_days: 0, synced_at: '2026-12-20T04:00:00Z'}],
    ['aktiv', {diamonds_month: 25000, valid_live_days: 5, synced_at: '2026-12-20T04:00:00Z'}],
    ['alt', {diamonds_month: 215703, valid_live_days: 20, synced_at: '2026-12-01T10:00:00Z'}],
    ['fr1', {diamonds_month: 1000, valid_live_days: 1, synced_at: '2026-12-20T04:00:00Z'}],
  ])
  mon.set('tage', {diamonds_month: 0, valid_live_days: 2, synced_at: '2026-12-20T04:00:00Z'})
  mon.set('leer', {diamonds_month: null, valid_live_days: null, synced_at: '2026-12-20T04:00:00Z'})
  const NOWR2 = Date.parse('2026-12-20T06:00:00Z')
  const d = f.buildFinanceMonth('2026-12-01', '2026-12-01', [row('fr1', {ist_estimated_bonus_usd: 12, ist_tier_usd: 12, ist_activity_usd: 0, ist_incremental_usd: 0}), row('de1', {ist_estimated_bonus_usd: 30, ist_tier_usd: 10, ist_activity_usd: 20, ist_incremental_usd: 0})], mon, ok, new Map([['fr1', 'FR']]), NOWR2)
  const by = Object.fromEntries(d.creators.map((c) => [c.handle, c]))
  assert.equal(by.ruhe.agency.why, 'keine Diamanten und keine gültigen LIVE-Tage im Monat, Backstage führt keine Bonuszeile')
  assert.equal(by.tage.agency.why, 'gültige LIVE-Tage ohne Diamanten, keine Backstage-Umsatzzeile')
  assert.equal(by.leer.agency.why, 'Monatswerte unvollständig, keine Umsatzzeile')
  // ganzer Abgleich alt: gegen die aktuelle Zeit geprüft, nicht gegen den neuesten Datensatz
  const spaet = f.buildFinanceMonth('2026-12-01', '2026-12-01', [], new Map([['x', {diamonds_month: 5, valid_live_days: 1, synced_at: '2026-12-20T04:00:00Z'}]]), ok, new Map(), Date.parse('2026-12-23T06:00:00Z'))
  assert.match(spaet.creators[0].agency.why, /Monatswerte veraltet \(Stand 20\.12\.\)/)
  assert.match(by.aktiv.agency.why, /Diamanten vorhanden, aber keine Backstage-Umsatzzeile/)
  assert.match(by.alt.agency.why, /Monatswerte veraltet \(Stand 01\.12\.\)/)
  assert.deepEqual([by.fr1.market, by.de1.market], ['FR', null]) // ohne Angabe nie DE angenommen
  const fr = d.byMarket.find((m) => m.market === 'FR'), ohne = d.byMarket.find((m) => m.market === null)
  assert.deepEqual([fr.agency.sum, fr.tier.sum, ohne.agency.sum, ohne.agency.missing], [12, 12, 30, 5])
  assert.equal(d.byMarket.some((m) => m.market === 'DE'), false)
  assert.equal(d.creatorRevenue.v, null)
  assert.match(d.creatorRevenue.why, /keine Quelle/)
})

test('Handy-Fotos 26.12. (Vorschlag): Stand je Quelle mit Alter, veraltet ab 14 Std., klare Marktangabe', () => {
  const now = Date.parse('2026-12-26T03:28:00Z')
  const a = f.standAngabe('2026-12-25T00:33:30Z', now)
  assert.match(a.text, /^Stand 25\.12\.26, 01:33 \(vor 26 Std\.\)$/)
  assert.equal(a.veraltet, true)
  const b = f.standAngabe('2026-12-25T15:00:00Z', now)
  assert.equal(b.veraltet, false, '12 Std. sind im Takt')
  assert.deepEqual(f.standAngabe(null, now), {text: 'Stand unbekannt', veraltet: true})
  const page = read('app/portal/admin/finanzen/page.tsx')
  assert.doesNotMatch(page, /Markt – \(/)
  assert.match(page, /Markt: alle Creator \(nicht nach Flagge getrennt; \{data\.market\.why\}\)/)
  assert.match(page, /Creator-Werte \{standCreator\.text\}\{standCreator\.veraltet && <strong> · veraltet<\/strong>\}/)
  assert.match(page, /Monatswerte \{standMonat\.text\}/)
})

test('Codex zu Vorschlag Finanzen: Zukunftsstempel unplausibel, Monatsstand nur aus Monatszeilen', () => {
  const now = Date.parse('2026-12-26T03:28:00Z')
  assert.deepEqual(f.standAngabe('2026-12-27T03:28:00Z', now), {text: 'Stand unplausibel (Zeit in der Zukunft)', veraltet: true})
  assert.equal(f.standAngabe('2026-12-26T03:30:00Z', now).veraltet, false, 'kleine Uhrabweichung ist kein Fehler')
  const load = read('lib/finanzen/load.ts')
  assert.match(load, /monthlyAt: metrics && !metrics\.monthlyError \? \(\[\.\.\.monthly\.values\(\)\]\.map\(\(m\) => m\.synced_at/)
  assert.doesNotMatch(load, /monthlyAt: metrics\?\.lastSyncedAt/)
})
