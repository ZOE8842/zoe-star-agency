// R2 · Monat nach Berliner Kalender (Agent 07). Aufruf: node --test tests/berlin-monat.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')
const z = await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(read('lib/zeit/berlin-monat.ts'))).toString('base64'))

test('Monatswechsel Winter: 31.12. 23:30 UTC ist in Berlin schon Januar', () => {
  assert.equal(z.berlinMonthStart(new Date('2026-12-31T23:30:00Z')), '2027-01-01')
  assert.equal(z.berlinMonthStart(new Date('2026-12-31T22:59:59Z')), '2026-12-01')
  assert.equal(z.berlinMonthEnd(new Date('2026-12-31T23:30:00Z')), '2027-01-31')
})
test('Monatswechsel Sommer: 30.06. 22:30 UTC ist in Berlin schon Juli', () => {
  assert.equal(z.berlinMonthStart(new Date('2027-06-30T22:30:00Z')), '2027-07-01')
  assert.equal(z.berlinMonthEnd(new Date('2027-02-10T12:00:00Z')), '2027-02-28')
  assert.equal(z.berlinMonthEnd(new Date('2028-02-10T12:00:00Z')), '2028-02-29')
})
test('Keine Seite rechnet den aktuellen Monat mehr in Serverzeit', () => {
  for (const f of ['app/portal/admin/page.tsx', 'app/portal/admin/ranking/page.tsx', 'app/portal/admin/umsatz/creator/[handle]/page.tsx',
    'app/portal/admin/umsatz/page.tsx', 'app/portal/rankings/page.tsx', 'app/share/monatsranking/page.tsx'])
    assert.equal(read(f).includes('String(d.getMonth() + 1).padStart(2, "0")}-01'), false, f)
})
