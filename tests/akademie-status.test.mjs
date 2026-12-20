// Akademie 1.7 · Status je Person: Star, LIVE PRO, Graduierung (Agent 07). Synthetische Daten.
// Aufruf: node --test tests/akademie-status.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')
const S = await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(read('lib/akademie/status.ts'))).toString('base64'))

test('Graduierung: drei Monate ab Betreuungsbeginn, Jahreswechsel, ungültig -> leer', () => {
  assert.deepEqual(S.graduationMonths('2026-11-17'), ['2026-11', '2026-12', '2027-01'])
  assert.deepEqual(S.graduationMonths(null), [])
  assert.deepEqual(S.graduationMonths('kaputt'), [])
})

test('Status je Person: Quelle und Stand, LIVE PRO nie geschätzt, Doppelungen nicht eindeutig', () => {
  const profiles = [
    {id: '1', handle: 'mila', market: 'DE', star: {reached: true, days: 12, at: '2026-12-12'}},
    {id: '2', handle: 'bea', market: 'DE', star: null},
    {id: '@fr', handle: 'fr_one', market: 'FR', star: {reached: null, days: null, at: '2026-12-12'}},
    {id: '3', handle: 'dup', market: 'DE', star: {reached: false, days: 3, at: '2026-12-12'}},
  ]
  const grad = [
    {tiktok_handle_normalized: 'mila', graduation_status_label: 'Graduiert', management_period_start: '2026-10-01', is_new_creator: false, synced_at: '2026-12-20T00:00:43Z'},
    {tiktok_handle_normalized: 'dup', graduation_status_label: 'Nicht graduiert', management_period_start: '2026-11-01', is_new_creator: true, synced_at: null},
    {tiktok_handle_normalized: 'dup', graduation_status_label: 'Graduiert', management_period_start: '2026-11-01', is_new_creator: true, synced_at: null},
  ]
  const rows = S.buildStatusRows(profiles, grad, {DE: {file: 'creator_vergleich_2026-12-12.xlsx'}})
  const by = Object.fromEntries(rows.map((r) => [r.handle, r]))
  assert.equal(by.mila.star.text, 'Star erreicht · 12 Star-Tage (Stand 12.12.2026)')
  assert.match(by.mila.star.source, /creator_vergleich_2026-12-12\.xlsx/)
  assert.equal(by.mila.graduation.text, 'Graduiert (Stand 20.12.2026)')
  assert.deepEqual(by.mila.months.map((m) => m.month), ['2026-10', '2026-11', '2026-12'])
  assert.deepEqual([by.bea.star.text, by.bea.star.why, by.bea.graduation.why], ['–', 'nicht im Wochenvergleich', 'kein Backstage-Eintrag'])
  assert.equal(by.dup.graduation.why, 'mehrere Einträge, nicht eindeutig')
  assert.deepEqual(by.dup.months, [])
  assert.ok(rows.every((r) => r.livePro.text === '–' && /keine belegte Quelle/.test(r.livePro.why)))
  assert.deepEqual(rows.map((r) => r.market), ['DE', 'DE', 'DE', 'FR'])
  const noDb = S.buildStatusRows(profiles.slice(0, 1), null, {})
  assert.equal(noDb[0].graduation.why, 'Datenbank nicht lesbar')
  assert.deepEqual([noDb[0].star.text, noDb[0].star.why], ['–', 'Wochenvergleich für diesen Markt fehlt']) // ohne Quelle kein Status
  assert.equal(by.fr_one.star.why, 'Wochenvergleich für diesen Markt fehlt') // FR-Quelle fehlt hier
})
