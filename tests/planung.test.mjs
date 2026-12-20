// ZOE Planung 1.0 · Tests für Logik, Patches und Zugriff (lokaler Einbau 19.12.2026)
// Aufruf: node --test tests/planung.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync, existsSync} from 'node:fs'
import vm from 'node:vm'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')

async function core() {
  const {stripTypeScriptTypes} = await import('node:module')
  const js = stripTypeScriptTypes(read('lib/planung/core.ts'))
  return import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'))
}

const A = '7000000000000000001', B = '7000000000000000002', C = '7000000000000000003'
const person = (id, handle, more = {}) => ({market: 'DE', id, handle, active: true, tier: 'Creator', days: null, minutes: null, diamonds: null, agency: null, sent: null, ...more})
const DATA = {
  today: '2026-12-19', asOf: 'Test', market: 'DE',
  groups: [
    {market: 'DE', label: 'Agency 1', current: true, ids: [A, B]},
    {market: 'DE', label: 'Agency 2', current: true, ids: [A]}, // A in zwei Gruppen
    {market: 'FR', label: 'ZOE STAR France', current: false, ids: []},
  ],
  people: [person(A, 'mila', {sent: ['T1']}), person(B, 'bea', {sent: ['T1', 'R1']}), person(C, 'luana', {extra: true}),
    person('7000000000000000009', 'raus', {active: false})],
  lessons: [{id: 'T1', title: 'T1'}, {id: 'R1', title: 'R1'}],
  plans: {},
}

test('Woche: Sa 19.12. bis Fr 25.12. planen dieselbe Woche Mi 23.12.', async () => {
  const c = await core()
  for (let i = 0; i < 7; i++) assert.equal(c.pushWeek(c.addDays('2026-12-19', i)), '2026-12-23')
  assert.equal(c.pushWeek('2026-12-26'), '2026-12-30')
  assert.equal(c.addDays('2026-12-30', 4), '2027-01-03')
})

test('Liste: doppelte Gruppe = eine Person, Direktliste, inaktiv raus', async () => {
  const c = await core()
  assert.deepEqual(c.roster(DATA, 'DE').map((p) => p.handle), ['mila', 'bea', 'luana'])
  assert.equal(c.roster(DATA, 'FR').length, 0)
})

test('Speichern: nur aktuelle Woche, nur DE, nur Personen der Liste, nur HH:mm', async () => {
  const c = await core()
  const ok = c.checkSave(DATA, c.planKey('DE', '2026-12-23', A), ['20:30', '', '', '', '19:00'])
  assert.equal(ok.ok, true)
  assert.equal(c.checkSave(DATA, c.planKey('FR', '2026-12-23', A), ['', '', '', '', '']).ok, false)
  assert.equal(c.checkSave(DATA, c.planKey('DE', '2026-12-30', A), ['', '', '', '', '']).ok, false)
  assert.equal(c.checkSave(DATA, c.planKey('DE', '2026-12-16', A), ['', '', '', '', '']).ok, false)
  assert.equal(c.checkSave(DATA, c.planKey('DE', '2026-12-23', '7000000000000000009'), ['', '', '', '', '']).ok, false)
  assert.equal(c.checkSave(DATA, c.planKey('DE', '2026-12-23', 'mila'), ['', '', '', '', '']).ok, false)
  assert.equal(c.checkSave(DATA, c.planKey('DE', '2026-12-23', A), ['24:00', '', '', '', '']).ok, false)
  assert.equal(c.checkSave(DATA, c.planKey('DE', '2026-12-23', A), ['20:30']).ok, false)
  assert.equal(c.checkSave(DATA, 'kein json', ['', '', '', '', '']).ok, false)
  assert.equal(c.FR_ENABLED, false)
})

test('Texte DE: Push 1.2, Frist Sonntag um Mitternacht = Montag 00:00', async () => {
  const c = await core()
  const t = c.textsDE('2026-12-23')
  assert.match(t.personal, /bis Sonntag, 20\.12\., um Mitternacht ein \(Montag, 21\.12\., 00:00 Uhr Berliner Zeit\)/)
  assert.match(t.personal, /10–15 Minuten vorher LIVE/)
  assert.match(t.group, /Montag, 21\.12\., 00:00 Uhr/)
  assert.match(t.followUp, /Mittwoch 23\.12\. bis Sonntag 27\.12\.2026/)
  assert.doesNotMatch(t.personal + t.group, /23:59|24 Uhr/)
})

// --- Bundle mit vereinfachter DOM-Simulation (wie tests.cjs im Paket) ---
function simulate(extra = {}) {
  const events = {}, modal = {showModal() { this.open = true }, close() { this.open = false }, addEventListener() {}}
  const els = {'#view': {}, '#items': {}, dialog: modal, '.toast': {}}
  const root = {querySelector: (s) => els[s], addEventListener: (k, fn) => (events[k] = fn),
    querySelectorAll: () => ['18:01', '', '', '', ''].map((value) => ({value, reportValidity: () => true}))}
  const ctx = vm.createContext({setTimeout: () => 0, clearTimeout() {}})
  ctx.window = ctx
  vm.runInContext(read('public/zoe-plan/zoe-plan.js'), ctx)
  const saved = []
  const c = {texts: {DE: {personal: 'PERSOENLICH', followUp: 'NACHFASSEN', group: 'GRUPPE'}}, ...extra}
  ctx.ZoePlan.mount({attachShadow: () => root}, {...JSON.parse(JSON.stringify(DATA)), ...c, save: async (k, t) => saved.push([k, t])})
  return {saved, click: (a) => events.click({target: {closest: () => ({dataset: {action: a}})}}),
    get view() { return els['#view'].innerHTML }, get list() { return els['#items'].innerHTML }, get modal() { return modal.innerHTML }}
}

test('P2: ohne allowFR kein FR-Schalter, FR-Klick ändert nichts', async () => {
  const ui = simulate()
  assert.doesNotMatch(ui.view, /data-action="FR"/)
  await ui.click('FR')
  assert.match(ui.view, /0\/3/)
  assert.match(ui.list, /mila/)
  const fr = simulate({allowFR: true})
  assert.match(fr.view, /data-action="FR"/)
})

test('P3: Abfrage einzeln, Gruppenhinweis erst nach Einschalten, Nachfassen bei "Nur offen"', async () => {
  const ui = simulate()
  await ui.click('ask')
  assert.match(ui.modal, /PERSOENLICH/)
  assert.match(ui.modal, /3 einzelne/)
  assert.doesNotMatch(ui.modal, /GRUPPE<\/textarea>/)
  await ui.click('hint')
  assert.match(ui.modal, /GRUPPE<\/textarea>/)
  await ui.click('hint')
  assert.doesNotMatch(ui.modal, /GRUPPE<\/textarea>/)
  await ui.click('close'); await ui.click('filter'); await ui.click('ask')
  assert.match(ui.modal, /NACHFASSEN/)
})

test('P1: Speichern ruft save mit Schlüssel [Markt, Mittwoch, ID], Yang im Format handle+TT.MM.JJJJ+HH:MM', async () => {
  const ui = simulate({savedText: 'Nur Simulation'})
  await ui.click('row0'); await ui.click('save')
  assert.equal(JSON.stringify(ui.saved), JSON.stringify([[JSON.stringify(['DE', '2026-12-23', A]), ['18:01', '', '', '', '']]]))
  assert.match(ui.view, /1\/3/)
  await ui.click('yang')
  assert.match(ui.modal, /mila\+23\.12\.2026\+18:01/)
  assert.doesNotMatch(ui.modal, / Uhr\n|\+ 23/)
})

test('Akademie: nächste fehlende Lektion, unbekannte Historie zurückgestellt', async () => {
  const ui = simulate()
  await ui.click('tab2'); await ui.click('lesson')
  assert.match(ui.modal, /@mila · R1/)
  assert.doesNotMatch(ui.modal, /@bea/)   // fertig
  assert.doesNotMatch(ui.modal, /@luana/) // Verlauf unbekannt
})

test('Zugriff, keine Demo, kein Versand', () => {
  const page = read('app/portal/admin/planung/page.tsx')
  const act = read('app/portal/admin/planung/actions.ts')
  for (const src of [page, act]) {
    const a = src.indexOf('await requireAdmin()'), b = src.indexOf('await hasLiveAccess(supabase)')
    assert.ok(a > 0 && b > a, 'requireAdmin vor hasLiveAccess')
  }
  // Serveraktion: erst Zugriff, dann Daten
  assert.ok(act.indexOf('hasLiveAccess') < act.indexOf('readSnapshotFile()'))
  // keine Schreibzugriffe, kein Versand
  const all = page + act + read('lib/planung/snapshot.ts') + read('lib/planung/core.ts')
  assert.doesNotMatch(all, /\.(insert|update|upsert|delete)\(|\.rpc\(|fetch\(|sendMessage|telegram|adb/i)
  assert.equal(existsSync(new URL('../public/zoe-plan/demo.js', import.meta.url)), false)
  assert.doesNotMatch(read('public/zoe-plan/zoe-plan.js'), /demo-0|mila\.live/)
  assert.match(page, /allowFR: FR_ENABLED/)
})

test('Codex P2: Konflikt-IDs, Kalenderdatum, Texte nur für die aktuelle Woche', async () => {
  const c = await core()
  const dup = {...DATA, people: [...DATA.people, {...DATA.people[0], blocked: true}]}
  assert.equal(c.checkSave(dup, c.planKey('DE', '2026-12-23', A), ['', '', '', '', '']).ok, false)
  assert.equal(c.isIsoDate('2026-12-19'), true)
  assert.equal(c.isIsoDate('2026-02-31'), false)
  assert.equal(c.isIsoDate('2026-99-99'), false)
  const ui = simulate()
  await ui.click('next'); await ui.click('ask')
  assert.doesNotMatch(ui.modal, /PERSOENLICH/)
  assert.match(ui.modal, /nur für die aktuelle Planungswoche/)
  const snap = read('lib/planung/snapshot.ts')
  assert.match(snap, /PortalSlots\.safeParse/)
})

test('Monatswerte nur lesend aus creator_monthly_metrics und creator_revenue_metrics', () => {
  const snap = read('lib/planung/snapshot.ts')
  assert.match(snap, /from\("creator_monthly_metrics"\)/)
  assert.match(snap, /from\("creator_revenue_metrics"\)/)
  assert.match(snap, /tiktok_handle_normalized/)
  assert.doesNotMatch(snap, /\.(insert|update|upsert|delete)\(/)
})
