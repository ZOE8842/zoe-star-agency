// ZOE 1.4 · Dashboard Heute (Tag/Monat) – Kennzeichnung Ist/Prognose, Rundung, echte Null, fehlender Stand
// Aufruf aus dem Projektstamm: node --test tests/zoe-dashboard-14.test.mjs
// Kein Netz, keine Datenbank. Werte nachgebildet nach dem DE-Stand 19.12.2026 21:59 (Struktur, keine Personen).
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

async function load() {
  const {stripTypeScriptTypes} = await import('node:module')
  const js = stripTypeScriptTypes(readFileSync(new URL('../lib/zoe-ui/dashboard.ts', import.meta.url), 'utf8'))
  return import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'))
}

// ParsedValue-Nachbildung wie lib/backstage/overview-parse.ts
const card = (raw, value, step = 1) => ({raw, value, status: 'ok', step})
const miss = (raw = null) => ({raw, value: null, status: 'missing', step: 1})

const SCRAPED = '2026-12-19T20:59:00.804Z' // 21:59 Berlin
const DAYSTART = '2026-12-19T00:00:00.000Z' // Backstage-Tag beginnt 01:00 Berlin
const chart = () => ({
  month: '2026-12',
  forecast_end: 38772893,
  backstage: {
    update_utc: '2026-12-19T20:58:08+00:00',
    bonus_usd: 4826.798,
    bonus_prognose_usd: 57355.7563,
    jetzt: {active: 77, diamonds: 18003971, valid_live_rate: 0.4930747922437673},
    vormonat: {active: 65, diamonds: 20109586, valid_live_rate: 0.5551387846961741},
    toepfe_jetzt: {stufen: 1957.5, regional: 0, aktivitaet: 2869.29, inkrementell: 0},
    toepfe_prognose: {stufen: 15615.21, regional: 0, aktivitaet: 10722.23, inkrementell: 31018.31},
  },
})
const snap = (over = {}) => ({
  scraped_at: SCRAPED, logical_today_start: DAYSTART, live_status: 'listed', live_count: 21, live_total: 81,
  live_list_complete: false, live_listed: 8, chart: chart(), chart_month: '2026-12', ...over,
})
const parsed = (over = {}) => ({
  diamonds: card('483,53K', 483530, 10), diamondsYesterday: card('643,03K', 643030, 10),
  active: card('33', 33), activeYesterday: card('30', 30), validActive: card('32', 32),
  newCreators: card('0', 0), goLive: card('40,74 %', 40.74), validGoLive: card('39,5 %', 39.5), ...over,
})
const delta = {ok: true, reason: null, minutes: 60, diamonds: 170400, approx: true, previousAt: '2026-12-19T19:59:00Z'}
const at = (iso) => Date.parse(iso)
const m = (list, k) => list.find((x) => x.key === k)

test('Tag: gerundeter Kartenwert bleibt Rohanzeige, nie exakte Stückzahl', async () => {
  const {buildDashboard} = await load()
  const b = buildDashboard('DE', snap(), parsed(), delta, at('2026-12-19T21:10:00Z'))
  const d = m(b.day.metrics, 'diamonds')
  assert.equal(b.day.valid, true)
  assert.equal(d.state, 'rounded')
  assert.equal(d.raw, '483,53K')
  assert.equal(d.kind, 'ist')
  assert.match(d.note, /gerundet/)
  const h = m(b.day.metrics, 'hour')
  assert.equal(h.state, 'rounded')
  assert.match(h.note, /60 Min/)
})

test('Tag: echte Null ist "zero", fehlendes Feld ist "missing" mit Grund', async () => {
  const {buildDashboard} = await load()
  const b = buildDashboard('DE', snap(), parsed({validActive: miss('-')}), delta, at('2026-12-19T21:10:00Z'))
  assert.equal(m(b.day.metrics, 'newCreators').state, 'zero')
  assert.equal(m(b.day.metrics, 'newCreators').value, 0)
  const v = m(b.day.metrics, 'validActive')
  assert.equal(v.state, 'missing')
  assert.equal(v.value, null)
  assert.ok(v.note)
})

test('Tag: Stand vom vorigen Backstage-Tag gilt nicht für heute', async () => {
  const {buildDashboard} = await load()
  // 20.12. 01:30 Berlin = 00:30 UTC: neuer Backstage-Tag, letzter Stand von gestern 21:59
  const b = buildDashboard('DE', snap(), parsed(), delta, at('2026-12-20T00:30:00Z'))
  assert.equal(b.day.valid, false)
  assert.match(b.day.reason, /vorigen Backstage-Tag/)
  for (const k of ['diamonds', 'hour', 'active', 'diamondsYesterday']) {
    assert.equal(m(b.day.metrics, k).value, null, k)
    assert.equal(m(b.day.metrics, k).state, 'missing', k)
  }
  assert.equal(b.day.stale, true)
})

test('Tag: 00:10 Berlin gehört noch zum Backstage-Tag (Grenze 01:00), aber Stand veraltet', async () => {
  const {buildDashboard} = await load()
  const b = buildDashboard('DE', snap(), parsed(), delta, at('2026-12-19T23:10:00Z'))
  assert.equal(b.day.valid, true)
  assert.equal(b.day.stale, true)
  // veralteter Stand: Jetzt LIVE unklar, nie "niemand live"
  const l = m(b.day.metrics, 'liveNow')
  assert.equal(l.state, 'missing')
  assert.match(l.note, /veraltet/)
})

test('Jetzt LIVE: bestätigt leer = 0, unvollständige Liste wird benannt', async () => {
  const {buildDashboard} = await load()
  const now = at('2026-12-19T21:10:00Z')
  const empty = buildDashboard('FR', snap({live_status: 'confirmed_empty', live_count: 0}), parsed(), delta, now)
  assert.equal(m(empty.day.metrics, 'liveNow').state, 'zero')
  const part = buildDashboard('DE', snap(), parsed(), delta, now)
  assert.match(m(part.day.metrics, 'liveNow').note, /8 von 21 geladen/)
  const unk = buildDashboard('DE', snap({live_status: 'unknown', live_count: null}), parsed(), delta, now)
  assert.equal(m(unk.day.metrics, 'liveNow').state, 'missing')
})

test('Monat: Ist, Vergleich und Prognose getrennt gekennzeichnet, alles aus Backstage', async () => {
  const {buildDashboard} = await load()
  const b = buildDashboard('DE', snap(), parsed(), delta, at('2026-12-19T21:10:00Z'))
  assert.equal(b.month.valid, true)
  assert.equal(b.month.monthLabel, 'Dezember 2026')
  assert.equal(m(b.month.metrics, 'monthDiamonds').value, 18003971)
  assert.equal(m(b.month.metrics, 'monthDiamonds').kind, 'ist')
  assert.equal(m(b.month.metrics, 'monthPrev').kind, 'bezug')
  assert.equal(m(b.month.metrics, 'monthVsPrev').value, 89.53)
  assert.match(m(b.month.metrics, 'monthVsPrev').note, /2\.105\.615/)
  assert.equal(m(b.month.metrics, 'monthRate').value, 49.31)
  assert.equal(m(b.month.bonus, 'bonusIst').value, 4826.798)
  assert.equal(m(b.month.bonus, 'pot_inkrementell').state, 'zero')
  for (const x of b.month.forecast) assert.equal(x.kind, 'prognose', x.key)
  assert.equal(m(b.month.forecast, 'bonusPrognose').value, 57355.7563)
  assert.equal(m(b.month.forecast, 'diamondsPrognose').value, 38772893)
})

test('Monat: fehlender Topf ist "–", nicht 0; verworfene Prognose ist "–"', async () => {
  const {buildDashboard} = await load()
  const c = chart()
  delete c.backstage.toepfe_jetzt.regional
  c.forecast_end = null
  const b = buildDashboard('DE', snap({chart: c}), parsed(), delta, at('2026-12-19T21:10:00Z'))
  assert.equal(m(b.month.bonus, 'pot_regional').state, 'missing')
  assert.equal(m(b.month.bonus, 'pot_regional').value, null)
  assert.equal(m(b.month.forecast, 'diamondsPrognose').state, 'missing')
})

test('Monat: Abruf aus anderem Backstage-Monat (UTC) wird nicht angezeigt', async () => {
  const {buildDashboard} = await load()
  // 01.01.2027 00:30 Berlin = 31.12. 23:30 UTC: noch Dezember laut Backstage
  const stillDec = buildDashboard('DE', snap(), parsed(), delta, at('2026-12-31T23:30:00Z'))
  assert.equal(stillDec.month.valid, true)
  const jan = buildDashboard('DE', snap(), parsed(), delta, at('2027-01-01T00:30:00Z'))
  assert.equal(jan.month.valid, false)
  assert.equal(jan.month.metrics.length, 0)
  assert.match(jan.month.reason, /Dezember 2026/)
})

test('Monat: ohne Monatsabruf klare Meldung statt Zahl', async () => {
  const {buildDashboard} = await load()
  const b = buildDashboard('FR', snap({chart: null, chart_month: null}), parsed(), delta, at('2026-12-19T21:10:00Z'))
  assert.equal(b.month.valid, false)
  assert.match(b.month.reason, /fehlt/)
})

test('Monat: steht der Import, gilt auch der Monatsstand als veraltet', async () => {
  const {buildDashboard} = await load()
  const fresh = buildDashboard('DE', snap(), parsed(), delta, at('2026-12-19T21:10:00Z'))
  assert.equal(fresh.month.stale, false)
  const old = buildDashboard('DE', snap(), parsed(), delta, at('2026-12-19T23:00:00Z'))
  assert.equal(old.month.stale, true)
  assert.equal(old.month.valid, true)
})

test('Codex P1: gerundete Null ist nicht "bestätigt 0", auch nicht als Stundendifferenz', async () => {
  const {buildDashboard} = await load()
  const now = at('2026-12-19T21:10:00Z')
  const b = buildDashboard('DE', snap(), parsed({diamondsYesterday: card('0,00K', 0, 10)}), {...delta, diamonds: 0, approx: true, previousStep: 10}, now)
  assert.equal(m(b.day.metrics, 'diamondsYesterday').state, 'rounded')
  assert.equal(m(b.day.metrics, 'hour').state, 'rounded')
})

test('Codex P2: Fehlergrenze der Stundendifferenz zählt beide Rundungsschritte', async () => {
  const {buildDashboard} = await load()
  const b = buildDashboard('DE', snap(), parsed(), {...delta, diamonds: 530, previousStep: 1000}, at('2026-12-19T21:10:00Z'))
  assert.match(m(b.day.metrics, 'hour').note, /±505/)
})

test('CODE_01: Vorstunde je Kennzahl als Hinweis, Messzeit in der Zukunft gilt nicht', async () => {
  const {buildDashboard} = await load()
  const b = buildDashboard('DE', snap(), parsed(), {...delta, activeDelta: 3, goLivePp: 3.71, validGoLivePp: -0.5}, at('2026-12-19T21:10:00Z'))
  assert.equal(m(b.day.metrics, 'active').note, 'Vorstunde +3')
  assert.equal(m(b.day.metrics, 'goLive').note, 'Vorstunde +3,71 Pp.')
  assert.equal(m(b.day.metrics, 'validGoLive').note, 'Vorstunde -0,5 Pp.')
  const fut = buildDashboard('DE', snap(), parsed(), delta, at('2026-12-19T20:00:00Z'))
  assert.equal(fut.day.valid, false)
  assert.match(fut.day.reason, /Zukunft/)
})

test('Codex R2: Monat mit Zukunftszeit ungültig, gerundete Prozente gekennzeichnet', async () => {
  const {buildDashboard} = await load()
  const now = at('2026-12-19T21:10:00Z')
  const c = chart()
  c.backstage.update_utc = '2026-12-20T20:58:08+00:00'
  const fut = buildDashboard('DE', snap({chart: c}), parsed(), delta, now)
  assert.equal(fut.month.valid, false)
  assert.match(fut.month.reason, /Zukunft/)
  const b = buildDashboard('DE', snap(), parsed(), delta, now)
  assert.equal(m(b.month.metrics, 'monthRate').state, 'rounded')
  assert.equal(m(b.month.metrics, 'monthVsPrev').state, 'rounded')
})

test('Codex R2 P3: Kachel Jetzt LIVE öffnet Meine Creator', () => {
  const ui = readFileSync(new URL('../vendor/zoe-ui/src/ui.js', import.meta.url), 'utf8')
  assert.ok(ui.includes(`m.key==='liveNow'?\`<button type="button" data-a="go-own"`))
})

test('Handy-Fotos 26.12.: "Letzte Stunde" nennt Quelle und beide Messzeiten, Wert unverändert', async () => {
  const {buildDashboard} = await load()
  const b = buildDashboard('DE', snap(), parsed(), {...delta, previousAt: '2026-12-19T19:59:00.000Z'}, at('2026-12-19T21:10:00Z'))
  const h = m(b.day.metrics, 'hour')
  assert.equal(h.value, delta.diamonds)
  assert.match(h.note, /^laut Backstage · Übersicht \d\d:\d\d minus 20:59 \(60 Min\.\)/)
  const u = buildDashboard('DE', snap(), parsed(), {...delta, previousAt: null}, at('2026-12-19T21:10:00Z'))
  assert.match(m(u.day.metrics, 'hour').note, /minus unbekannt/)
})
