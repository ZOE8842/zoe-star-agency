// ZOE Heute 1.6 · Tests für "Offene Aufgaben" (Agent 07). Synthetische Daten, kein Netz.
// Aufruf: node --test tests/heute-aufgaben.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8')
const a = await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(read('lib/heute/aufgaben.ts'))).toString('base64'))
const NOW = Date.parse('2026-12-20T02:00:00+01:00'), FRIST = Date.parse('2026-12-21T00:00:00+01:00')

test('Push: offene Antworten zählen nur Status "offen", verspätet getrennt, Frist genannt', () => {
  const c = a.pushTask({statuses: {a: 'offen', b: 'gemeldet', c: 'verzichtet', d: 'offen', e: 'verspaetet'}, state: 'vollstaendig'}, '23.–27. Dezember', FRIST, NOW)
  assert.equal(c.value, 2)
  assert.match(c.detail, /5 Empfänger · 1 verspätet · Frist 21\.12\.26, 00:00/)
  assert.equal(c.href, '/portal/admin/planung')
  const late = a.pushTask({statuses: {}, state: 'veraltet'}, 'x', FRIST, FRIST + 1)
  assert.equal(late.value, 0)
  assert.match(late.detail, /Frist abgelaufen · Empfängerliste veraltet/)
  const fehlt = a.pushTask({statuses: {}, state: 'fehlt'}, 'x', FRIST, NOW)
  assert.deepEqual([fehlt.value, fehlt.why], [null, 'Empfängerabgleich fehlt'])
  const none = a.pushTask(null, 'x', FRIST, NOW)
  assert.equal(none.value, null)
  assert.equal(none.why, 'keine Push-Runde für diese Woche in der Datenbank')
})

test('Schulung: Zahl nur bei frischem Gruppenabgleich, sonst "–" mit Grund', () => {
  const ok = a.trainingTask({kind: 'ok', stale: false, dueToday: 24, held: 1, rosterAt: '2026-12-19T23:00:00+01:00'})
  assert.equal(ok.value, 24)
  assert.match(ok.detail, /1 zurückgestellt · Gruppen 19\.12\.26, 23:00/)
  const stale = a.trainingTask({kind: 'ok', stale: true, dueToday: 24, held: 0, rosterAt: null})
  assert.equal(stale.value, null)
  assert.match(stale.why, /älter als 48/)
  const noPlan = a.trainingTask({kind: 'ok', stale: false, dueToday: 0, held: 0, rosterAt: null, blockedDE: 'Noch kein Schulungsplan hinterlegt.'})
  assert.deepEqual([noPlan.value, noPlan.why], [null, 'Noch kein Schulungsplan hinterlegt.'])
  const frNote = a.trainingTask({kind: 'ok', stale: false, dueToday: 3, held: 0, rosterAt: null, notes: ['FR: Keine bestätigten Gruppenmitglieder oder Einzeleinträge.']})
  assert.equal(frNote.value, 3)
  assert.match(frNote.detail, /FR: Keine bestätigten/)
  const miss = a.trainingTask({kind: 'not_connected', message: 'Akademie-Datenstand nicht verbunden.'})
  assert.deepEqual([miss.value, miss.why, miss.href], [null, 'Akademie-Datenstand nicht verbunden.', '/portal/admin/akademie'])
})

test('Supporter: nur zugeordnete Geschenke der Region, Gast/unbekannt getrennt', () => {
  const att = {
    gifts: [{market: 'DE'}, {market: 'DE'}, {market: 'FR'}],
    unassignedByRoom: new Map([['DE:1', {guest: 2, unknown: 1, hostWithoutId: 0}], ['FR:9', {guest: 5, unknown: 0, hostWithoutId: 0}]]),
  }
  const de = a.supporterTask(a.countSupport(att, 'DE', 6))
  assert.equal(de.value, 2)
  assert.match(de.detail, /letzte 6 Std\. · 3 nicht zugeordnet/)
  assert.equal(a.supporterTask(a.countSupport(att, 'FR', 6)).value, 1)
  const none = a.supporterTask(a.countSupport(null, 'DE', 6))
  assert.deepEqual([none.value, none.why], [null, 'LIVE-Daten nicht lesbar'])
})

test('Event: keine Fristspalte -> immer "–", nächster Start nur als Hinweis', () => {
  const c = a.eventTask({title: 'Weihnachts-Match', startAt: '2026-12-24T18:00:00Z'}, true)
  assert.equal(c.value, null)
  assert.equal(c.why, 'Keine Angabe zum Anmeldeschluss')
  assert.match(c.detail, /Weihnachts-Match, Start 24\.12\.26, 19:00/)
  assert.equal(a.eventTask(null, true).detail, 'Kein bevorstehendes offenes Event.')
  assert.equal(a.eventTask(null, false).detail, 'Events konnten nicht geladen werden.')
})

test('Seite: Karten nur für freigegebene Admins, Sitzungs-Client, keine Schreibaufrufe', () => {
  const page = read('app/portal/admin/heute/page.tsx'), load = read('lib/heute/load-aufgaben.ts'), view = read('app/portal/admin/heute/OffeneAufgaben.tsx')
  assert.ok(page.includes('(await hasLiveAccess(supabase)) ? await loadAufgaben(supabase'))
  for (const src of [load, view, read('lib/heute/aufgaben.ts')])
    for (const bad of ['.insert(', '.update(', '.upsert(', '.delete(', 'createClient(', 'service_role', 'fetch('])
      assert.equal(src.includes(bad), false, 'enthält ' + bad)
  assert.ok(view.includes('<Link'))
})
