// ZOE Finanzen 1.7 · Tests Monatsabgleich und Monatsabschluss (Agent 07). Synthetische Daten.
// Aufruf: node --test tests/finanzen-abschluss.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8')
const A = await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(read('lib/finanzen/abschluss.ts'))).toString('base64'))

const pt = (market, at, bonus, regional, more = {}) => ({market, month: '2026-11', updateUtc: at, bonus,
  pots: {stufen: 1, aktivitaet: 1, inkrementell: bonus - 2 - regional, regional}, active: 1, ...more})
const POINTS = [
  pt('DE', '2026-11-30T09:37:08+00:00', 56125.75, 465.72),
  pt('DE', '2026-11-30T11:37:22+00:00', 56249.32, 465.75),
  pt('DE', '2026-11-30T23:59:59+00:00', 67939.02, 487.08),
  pt('FR', '2026-11-30T10:33:28+00:00', 2871.43, 170.18),
  pt('FR', '2026-11-30T23:59:59+00:00', 2931.96, 174.43),
]
const CREATORS = {month: '2026-11', rows: 77, bonus: 56536.36, pots: {stufen: 0, aktivitaet: 0, inkrementell: 0},
  cutUtc: '2026-11-30T10:59:56.64Z', staleRows: 7, staleBonus: 561.11}

test('Monatsende und endgültiger Stand', () => {
  assert.equal(A.monthEndUtc('2026-11'), '2026-11-30T23:59:59+00:00')
  assert.equal(A.monthEndUtc('2028-02'), '2028-02-29T23:59:59+00:00')
  assert.equal(A.isFinal(POINTS[2]), true)
  assert.equal(A.isFinal(POINTS[1]), false)
  assert.throws(() => A.monthEndUtc('2026-13'))
})

test('Abgleich November: Abgleichsabweichung DE+FR mit Brücke, Summe stimmt', () => {
  const r = A.reconcile(POINTS, CREATORS)
  assert.equal(r.kind, 'Abgleichsabweichung')
  assert.equal(r.officialFinal, 70870.98)
  assert.equal(r.regionalFinal, 661.51)
  assert.equal(r.deviation, 14334.62)
  assert.equal(r.naiveDeOnly, 11402.66)
  const [stichtag, regional, rest] = r.bridge.map(b => b.usd)
  assert.equal(stichtag, 11750.23) // 70.870,98 − (56.249,32 + 2.871,43)
  assert.equal(regional, 635.93)
  assert.equal(Math.round((stichtag + regional + rest) * 100) / 100, r.deviation)
  assert.ok(r.notes.some(n => n.includes('7 Creator-Zeilen')))
  assert.ok(r.notes.some(n => n.includes('nicht vergleichbar')))
  assert.equal(JSON.stringify(r).includes('Verlust'), false)
})

test('Fehlender FR-Stand: keine Abweichung und keine Brücke, Grund genannt', () => {
  const r = A.reconcile(POINTS.filter(p => p.market === 'DE'), CREATORS)
  assert.equal(r.deviation, null)
  assert.equal(r.bridge[0].usd, null)
  assert.match(r.notes[0], /Endgültiger Backstage-Stand fehlt: FR/)
})

test('Stichtag: nur Stände innerhalb der Toleranz', () => {
  assert.equal(A.pointAt(POINTS, 'DE', '2026-11', '2026-11-30T10:59:56Z').updateUtc, '2026-11-30T11:37:22+00:00')
  assert.equal(A.pointAt(POINTS, 'FR', '2026-11', '2026-11-30T16:00:00Z'), null)
})

test('Abschluss: einmalig je Markt und Monat, nur nach Monatsende und nur endgültig', () => {
  const now = '2026-12-20T01:00:00Z'
  assert.deepEqual(A.closeMonth(POINTS, 'DE', '2026-11', [], 'x', '2026-11-30T12:00:00Z'), {ok: false, reason: 'Monat läuft noch'})
  assert.equal(A.closeMonth(POINTS.slice(0, 2), 'DE', '2026-11', [], 'x', now).reason, 'Endgültiger Backstage-Stand liegt noch nicht vor')
  const first = A.closeMonth(POINTS, 'DE', '2026-11', [], 'x', now)
  assert.equal(first.ok && first.created, true)
  assert.equal(first.closing.key, 'DE:2026-11')
  assert.equal(first.closing.bonus, 67939.02)
  const again = A.closeMonth(POINTS, 'DE', '2026-11', [first.closing], 'x', now)
  assert.deepEqual([again.ok, again.created], [true, false]) // Wiederholung erzeugt nichts Neues
  const zForm = A.closeMonth(POINTS, 'DE', '2026-11', [{...first.closing, backstageUpdateUtc: '2026-11-30T23:59:59Z'}], 'x', now)
  assert.deepEqual([zForm.ok, zForm.created], [true, false])
  const changed = A.closeMonth(POINTS, 'DE', '2026-11', [{...first.closing, bonus: 1}], 'x', now)
  assert.equal(changed.ok, false)
  assert.match(changed.reason, /nicht überschreiben/)
  assert.equal(A.closeMonth(POINTS, 'FR', '2026-11', [first.closing], 'x', now).created, true) // FR getrennt
})

test('Chart einlesen: unvollständige Dokumente werden verworfen', () => {
  const doc = {month: '2026-11', backstage: {update_utc: '2026-11-30T23:59:59+00:00', bonus_usd: 2931.964,
    toepfe_jetzt: {stufen: 602.83, aktivitaet: 358.89, inkrementell: 1795.82, regional: 174.43}, jetzt: {active: 9}}}
  const p = A.parseChart(doc, 'FR')
  assert.deepEqual([p.market, p.bonus, p.pots.regional, p.active], ['FR', 2931.964, 174.43, 9])
  assert.equal(A.parseChart({...doc, backstage: {...doc.backstage, bonus_usd: '1'}}, 'FR'), null)
  assert.equal(A.parseChart({month: '2026-11'}, 'DE'), null)
  assert.equal(A.parseChart(null, 'DE'), null)
})

test('Skript: Probelauf ist Standard, Schreiben nur lokal mit --speichern, keine Datenbank', () => {
  const s = read('tools/finanzen-monatsabschluss.mjs')
  assert.ok(s.includes('const save = args.includes("--speichern")'))
  assert.ok(s.includes('if (save) {'))
  assert.ok(s.includes('fileURLToPath(import.meta.url)') && s.includes('LEDGER_ROOT'))
  for (const bad of ['supabase', 'fetch(', 'SERVICE_ROLE', '.insert(', '.upsert('])
    assert.equal(s.includes(bad), false, 'enthält ' + bad)
})
