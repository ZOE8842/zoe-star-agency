// ZOE Akademie 1.4 · Tests für echten Datenstand, Fälligkeit und Z-Fold-Simulation (Agent 07)
// Synthetische Daten, kein Netz, keine Datei, kein Gerät. Aufruf: node --test tests/akademie-fold.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import {pathToFileURL} from 'node:url'
import {createRequire} from 'node:module'

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8')
const url = js => 'data:text/javascript;base64,' + Buffer.from(js).toString('base64')
const ts = p => stripTypeScriptTypes(read(p))
const require = createRequire(import.meta.url)
const zod = pathToFileURL(require.resolve('zod')).href

const core = url(ts('lib/planung/core.ts'))
const {academyPreview} = await import(url(ts('lib/planung/akademie.ts').replace('"./core"', JSON.stringify(core))))
const fold = await import(url(ts('lib/akademie/fold.ts')))
const {parseAkademie} = await import(url(ts('lib/akademie/snapshot.ts')
  .replace('"zod"', JSON.stringify(zod))
  .replace('"@/lib/planung/core"', JSON.stringify(core))
  .replace('"@/lib/push/admin"', JSON.stringify(url('export const ROSTER_MAX_AGE_MS = 48 * 3600 * 1000'))))
)

const A = '7000000000000000001', B = '7000000000000000002', C = '7000000000000000003', L = '7000000000000000004'
const LESSONS = ['T1', 'R1', 'R2', 'T2'].map(id => ({id, title: id + ' · Kurs'}))
const DAYS = {T1: 0, R1: 1, R2: 2, T2: 4}
const p = (id, handle, sentAt, more = {}) => ({
  market: 'DE', id, idSource: 'backstage', handle, active: true, extra: false, blocked: false,
  sent: sentAt ? Object.keys(sentAt) : null, sentAt: sentAt ?? {}, history: sentAt ? 'confirmed' : 'unknown', groups: ['Agency 1'], ...more,
})
const NOW = Date.parse('2026-12-20T00:30:00+01:00')
const snap = () => ({
  kind: 'akademie_snapshot', version: '1.4', today: '2026-12-20', asOf: 'Test', market: 'DE',
  rosterAt: '2026-12-19T23:00:00+01:00', rosterComplete: true, listAt: '2026-12-18T05:56:50+01:00',
  groups: [{market: 'DE', label: 'Agency 1', current: true, ids: [A, B, C]}, {market: 'FR', label: 'France', current: true, ids: ['@fr_one']}],
  people: [
    p(A, 'mila', {T1: '2026-12-10T10:00+01:00', R1: '2026-12-11T10:00+01:00'}), // R2 fällig
    p(B, 'bea', {T1: '2026-12-19T10:00+01:00'}), // R1 erst am 20.12. -> heute
    p(C, 'cora', null, {reason: 'mehrere aktive Zeilen in der Versandliste'}), // unklar -> zurückstellen
    p(L, 'luanaqueeen', {T1: '2026-12-01T10:00+01:00', R1: '2026-12-02T10:00+01:00', R2: '2026-12-03T10:00+01:00', T2: '2026-12-05T10:00+01:00'}, {extra: true, groups: []}),
    p('7000000000000000009', 'gesperrt', null, {blocked: true, reason: 'Versandliste Aktiv=nein'}),
    p('@fr_one', 'fr_one', {}, {market: 'FR', idSource: 'versandliste', groups: ['France']}),
  ],
  // lessonDays als eigene Kopie: ein Test löscht T2 daraus
  lessons: LESSONS, lessonDays: {...DAYS}, unresolved: [{group: 'Agency 1', market: 'DE', reason: 'Listenzeile ohne @Username'}], plans: {},
})

function order(s, market, planned) {
  const st = parseAkademie(s, NOW)
  assert.equal(st.kind, 'ok')
  const pv = academyPreview(st.data, market)
  assert.equal(pv.ok, true)
  return {st, pv, order: fold.buildFoldOrder(pv.batches, st.facts, market, st.data.today, planned)}
}

test('Echter Datenstand: Gruppen, Luana, Sperre und unklarer Verlauf', () => {
  const {st, pv} = order(snap(), 'DE')
  assert.equal(st.meta.blocked, 1)
  assert.equal(st.meta.unresolved, 1)
  assert.equal(st.meta.unknownHistory, 1)
  assert.equal(st.meta.stale, false)
  // mila R2, bea R1, cora zurückgestellt, Luana fertig, gesperrt nicht in der Liste
  assert.deepEqual([pv.due, pv.held, pv.done], [2, 1, 1])
  assert.equal(pv.batches.flatMap(b => b.recipients).some(r => r.handle === 'gesperrt'), false)
})

test('Nächste Lektion nur aus bestätigtem Verlauf, Fälligkeit wie versand_liste', () => {
  const {order: o} = order(snap(), 'DE')
  assert.equal(o.mode, 'simulation')
  assert.equal(o.dispatched, false)
  assert.deepEqual(o.jobs.map(j => [j.handle, j.lessonId, j.dueOn]), [['mila', 'R2', '2026-12-12'], ['bea', 'R1', '2026-12-20']])
  assert.deepEqual(o.later, [])
  // T1 + Abstand, frühestens Tag nach dem letzten Paket
  assert.equal(fold.dueOn({T1: '2026-12-10T10:00+01:00'}, 'T2', DAYS, '2026-12-11'), '2026-12-14')
  assert.equal(fold.dueOn({T1: '2026-12-10T10:00+01:00', R1: '2026-12-16T09:00+01:00'}, 'R2', DAYS, '2026-12-11'), '2026-12-17')
  assert.equal(fold.dueOn({}, 'T1', DAYS, '2026-12-20'), '2026-12-20') // noch nichts erhalten
  assert.equal(fold.dueOn({R1: '2026-12-10T10:00+01:00'}, 'R2', DAYS, '2026-12-20'), null) // ohne T1 nicht raten
  assert.equal(fold.dueOn({T1: 'kaputt'}, 'R1', DAYS, '2026-12-20'), null)
})

test('Wiederholung: gleiche Simulation ergibt gleiche Schlüssel, geplante werden nicht doppelt aufgenommen', () => {
  const first = order(snap(), 'DE').order
  const again = order(snap(), 'DE').order
  assert.deepEqual(again.jobs.map(j => j.key), first.jobs.map(j => j.key))
  const planned = new Set(first.jobs.map(j => j.key))
  const third = order(snap(), 'DE', planned).order
  assert.equal(third.jobs.length, 0)
  assert.equal(third.skipped, first.jobs.length)
})

test('Nach bestätigter Sendung rückt die nächste Lektion nach, nie dieselbe noch einmal', () => {
  const s = snap()
  s.people[1].sentAt.R1 = '2026-12-20T00:10+01:00'
  s.people[1].sent = ['T1', 'R1']
  const {order: o} = order(s, 'DE')
  const bea = [...o.jobs, ...o.later].find(j => j.handle === 'bea')
  assert.equal(bea.lessonId, 'R2')
  assert.equal(bea.dueOn, '2026-12-21') // höchstens ein Paket pro Tag -> später
  assert.equal(o.jobs.some(j => j.handle === 'bea'), false)
  // auch wenn eine fremde Quelle die Lektion nochmals liefert: bereits gesendet -> übersprungen
  const dup = fold.buildFoldOrder([{lessonId: 'R1', title: 'R1', recipients: [{id: B, handle: 'bea'}]}],
    parseAkademie(s, NOW).facts, 'DE', '2026-12-20')
  assert.deepEqual([dup.jobs.length, dup.skipped], [0, 1])
})

test('FR: eigene Gruppe, Schulung unabhängig von der Push-Sperre, nur Simulation', () => {
  const {order: o} = order(snap(), 'FR')
  assert.deepEqual(o.jobs.map(j => [j.handle, j.lessonId]), [['fr_one', 'T1']])
  assert.equal(o.dispatched, false)
})

for (const [label, age, stale] of [
  ['Zukunft', -1, true],
  ['jetzt', 0, false],
  ['48 Stunden', 48 * 3600000, false],
  ['älter als 48 Stunden', 48 * 3600000 + 1, true],
  ['Zeit fehlt', null, true],
]) test('Gruppenabgleich · ' + label, () => {
  const s = snap()
  s.rosterAt = age === null ? null : new Date(NOW - age).toISOString()
  const st = parseAkademie(s, NOW)
  assert.equal(st.kind, 'ok')
  assert.equal(st.meta.stale, stale)
})

test('Veralteter oder unvollständiger Gruppenabgleich wird erkannt', () => {
  const s = snap()
  s.rosterAt = '2026-12-17T23:55:55+01:00'
  assert.equal(parseAkademie(s, NOW).meta.stale, true)
  const t = snap()
  t.rosterComplete = false
  assert.equal(parseAkademie(t, NOW).meta.stale, true)
})

test('Widersprüchlicher Datenstand wird abgelehnt statt geraten', () => {
  const s = snap()
  s.people[0].sent = ['T1'] // sentAt enthält zusätzlich R1
  assert.equal(parseAkademie(s, NOW).kind, 'failed')
  const t = snap()
  t.people[2].sentAt = {T1: '2026-12-01T10:00+01:00'} // unklar, aber mit Zeitpunkten
  assert.equal(parseAkademie(t, NOW).kind, 'failed')
  const u = snap()
  delete u.lessonDays.T2
  assert.equal(parseAkademie(u, NOW).kind, 'failed')
  assert.equal(parseAkademie({kind: 'falsch'}, NOW).kind, 'failed')
  const v = snap()
  v.people.push({...v.people[0], sentAt: {T1: '2026-12-20T09:00+01:00', R1: '2026-12-20T09:30+01:00'}}) // gleiche ID, anderer Verlauf
  assert.equal(parseAkademie(v, NOW).kind, 'failed')
  const w = snap()
  w.people[0].sentAt.T1 = '2026-12-10garbage'
  assert.equal(parseAkademie(w, NOW).kind, 'failed')
  assert.equal(fold.dueOn({T1: '2026-12-19garbage'}, 'R1', DAYS, '2026-12-20'), null)
})

test('Kein Versandweg im Code: keine Netz-, Geräte- oder Schreibaufrufe', () => {
  for (const f of ['lib/akademie/fold.ts', 'lib/akademie/snapshot.ts', 'app/portal/admin/akademie/page.tsx']) {
    const src = read(f)
    for (const bad of ['fetch(', 'adb', 'child_process', 'writeFile', '.insert(', '.update(', '.rpc(', 'sendMessage'])
      assert.equal(src.includes(bad), false, f + ' enthält ' + bad)
  }
})

test('1.7: Backstage-Abgleich getrennt von Gruppen, optional und streng geprüft', () => {
  const s = snap()
  assert.equal(parseAkademie(s, NOW).meta.backstage, null) // ohne Abgleich: null, kein Fehler
  s.backstage = {at: '2026-12-20 02:18:11', complete: true, listed: 81, withoutHandle: 1, inGroups: 72,
    backstageNotInGroups: ['luanaqueeen', 'stiive42'], backstageOnlyInFrGroup: [], groupNotInBackstage: ['marijapinjuh'],
    exceptions: ['luanaqueeen'], idChanged: []}
  const b = parseAkademie(s, NOW).meta.backstage
  assert.deepEqual([b.listed, b.inGroups, b.backstageNotInGroups.length, b.groupNotInBackstage[0], b.exceptions[0]], [81, 72, 2, 'marijapinjuh', 'luanaqueeen'])
  s.backstage.groupNotInBackstage = ['kein gültiger Handle!']
  assert.equal(parseAkademie(s, NOW).kind, 'failed')
})

test('Nesip 23.12.: Luana Queen ohne Gruppe bekommt ihre fällige Lektion (Plan, Tabelle, Senden) und wird nie gesperrt', async () => {
  const T = await import(url(ts('lib/akademie/tabelle.ts')))
  const S = await import(url(ts('lib/akademie/senden.ts')))
  const s = snap()
  // Luana: T1 + R1 erhalten, R2 offen, in KEINER Gruppe, feste Ausnahme
  s.people = s.people.map(x => x.handle === 'luanaqueeen'
    ? {...x, sent: ['T1', 'R1'], sentAt: {T1: '2026-12-10T10:00+01:00', R1: '2026-12-11T10:00+01:00'}, lang: 'DE', format: 'Folien + Video'} : x)
  const {st, order: o} = order(s, 'DE')
  const job = o.jobs.find(j => j.handle === 'luanaqueeen')
  assert.ok(job, 'Luana steht im Fold-Plan')
  assert.equal(job.lessonId, 'R2')
  const profile = st.profiles.find(p => p.handle === 'luanaqueeen')
  assert.deepEqual([profile.extra, profile.groups.length], [true, 0])
  const rows = T.buildTabRows(st.profiles, st.data.lessons, [], {today: o.jobs.map(j => ({id: j.id, lessonId: j.lessonId, dueOn: j.dueOn})), later: []})
  const row = rows.find(r => r.handle === 'luanaqueeen')
  assert.deepEqual([row.auswaehlbar, row.next, row.zustand], [true, 'R2', 'faellig'])
  const plan = S.sendenPlan(T.vorbereiten(rows, new Set([row.key])), new Set())
  assert.deepEqual(plan.items.map(i => [i.handle, i.lektion]), [['luanaqueeen', 'R2']])
  // vollständig (alle Lektionen erhalten) -> "alles erhalten", nichts mehr zu senden, aber nicht gesperrt
  const voll = order(snap(), 'DE')
  assert.equal(voll.order.jobs.some(j => j.handle === 'luanaqueeen'), false)
  assert.equal(voll.st.profiles.some(p => p.handle === 'luanaqueeen'), true)
})
