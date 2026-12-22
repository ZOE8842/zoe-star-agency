// Hotfix 7.1.6 (Testfaelle 03+21 fuer 00, Befund P0-1133/R2 Nachtest): verfallene oder abgelaufene
// Pruefauftraege werden je Raum erneut angefordert, aber nie doppelt, nie ohne neue Sichtung,
// nie bei laufendem Auftrag und immer im selben Budget. Je Fall DE und FR. Ohne Netz und Datenbank.
// Aufruf: node --test tests/planer-u716.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

const load = async (p) => import('data:text/javascript;base64,' +
  Buffer.from(stripTypeScriptTypes(readFileSync(new URL('../' + p, import.meta.url), 'utf8'))).toString('base64'))
const S = await load('lib/live/selection.ts')

const now = 1_800_000_000_000
const min = 60_000
// Kandidat: Sichtung vor seenMin Minuten, Auftrag vor reqMin (null = nie), Ergebnis vor chkMin (null = keins)
const k = (market, id, {seenMin = 1, reqMin = null, chkMin = null, neu = false, retried, room} = {}) => ({
  id, market, room: room ?? 'r' + id, handle: id, at: now - seenMin * min, neu,
  requestedAt: reqMin === null ? null : now - reqMin * min,
  requestedRaw: reqMin === null ? null : new Date(now - reqMin * min).toISOString(),
  checkedAt: chkMin === null ? null : now - chkMin * min,
  ...(retried === undefined ? {} : {retried}),
})
const plan = (pending, market, offen = 0, extra = {}) =>
  S.planCheckRequests(pending, offen, {market, now, ...extra}).map((c) => c.id)

for (const m of ['DE', 'FR']) {
  test(`${m}: nie angefordert -> Auftrag (Kontrolle, wie bisher)`, () => {
    assert.deepEqual(plan([k(m, 'a')], m), ['a'])
    assert.equal(S.anforderbar(k(m, 'a'), now), 'neu')
  })

  test(`${m}: Auftrag unbeantwortet, juenger als 15 Min. -> laeuft evtl. noch, kein zweiter`, () => {
    for (const reqMin of [1, 9, 14, 15]) assert.deepEqual(plan([k(m, 'a', {reqMin})], m), [], `req ${reqMin}`)
  })

  test(`${m}: Auftrag unbeantwortet, aelter als 15 Min., neue Sichtung -> genau eine Wiederholung`, () => {
    assert.deepEqual(plan([k(m, 'a', {reqMin: 16, seenMin: 1})], m), ['a'])
    assert.equal(S.anforderbar(k(m, 'a', {reqMin: 16}), now), 'wiederholung')
  })

  test(`${m}: verpasster Auftrag ohne Sichtung nach dem Auftrag -> keine Wiederholung`, () => {
    assert.deepEqual(plan([k(m, 'a', {reqMin: 16, seenMin: 17})], m), [])
    assert.deepEqual(plan([k(m, 'a', {reqMin: 16, seenMin: 16})], m), [])   // gleicher Zeitpunkt reicht nicht
  })

  test(`${m}: schon einmal wiederholt (retried) -> nie ein drittes Mal`, () => {
    assert.deepEqual(plan([k(m, 'a', {reqMin: 30, retried: true})], m), [])
  })

  test(`${m}: beantwortet, Ergebnis noch frisch (<= 5 Min.) -> kein Auftrag`, () => {
    for (const chkMin of [0, 3, 5]) assert.deepEqual(plan([k(m, 'a', {reqMin: 12, chkMin})], m), [], `chk ${chkMin}`)
  })

  test(`${m}: beantwortet, Ergebnis abgelaufen, Sichtung danach -> neuer Zyklus`, () => {
    assert.deepEqual(plan([k(m, 'a', {reqMin: 20, chkMin: 10, seenMin: 1})], m), ['a'])
    assert.equal(S.anforderbar(k(m, 'a', {reqMin: 20, chkMin: 10}), now), 'zyklus')
  })

  test(`${m}: beantwortet, Ergebnis abgelaufen, keine Sichtung danach -> kein Auftrag`, () => {
    assert.deepEqual(plan([k(m, 'a', {reqMin: 20, chkMin: 10, seenMin: 11})], m), [])
  })

  test(`${m}: Ergebnis vor dem Auftrag zaehlt nicht als Antwort`, () => {
    // Auftrag vor 8 Min., letztes Ergebnis vor 30 Min. -> Auftrag laeuft noch
    assert.deepEqual(plan([k(m, 'a', {reqMin: 8, chkMin: 30})], m), [])
    // Auftrag vor 20 Min., Ergebnis vor 30 Min. -> verpasst, Wiederholung
    assert.equal(S.anforderbar(k(m, 'a', {reqMin: 20, chkMin: 30}), now), 'wiederholung')
  })

  test(`${m}: Zeitstempel in der Zukunft oder unbekannt -> kein Auftrag`, () => {
    assert.deepEqual(plan([k(m, 'a', {reqMin: -5})], m), [])
    assert.equal(S.anforderbar({...k(m, 'a', {reqMin: 20}), requestedAt: Number.NaN}, now), null)
  })

  test(`${m}: ohne now verhaelt sich der Planer wie bisher (nur nie angeforderte)`, () => {
    const p = [k(m, 'a'), k(m, 'b', {reqMin: 30}), k(m, 'c', {reqMin: 20, chkMin: 10})]
    assert.deepEqual(S.planCheckRequests(p, 0, {market: m}).map((c) => c.id), ['a'])
  })

  test(`${m}: Budget - Wiederholungen zaehlen mit, Stundengrenze gilt fuer alle Arten`, () => {
    const viele = [
      ...Array.from({length: 25}, (_, i) => k(m, 'n' + i)),
      ...Array.from({length: 10}, (_, i) => k(m, 'w' + i, {reqMin: 20})),
      ...Array.from({length: 10}, (_, i) => k(m, 'z' + i, {reqMin: 30, chkMin: 20})),
    ]
    const p = plan(viele, m)
    assert.equal(p.length, S.CHECK_BLOCK)                                   // nie mehr als ein Block
    assert.ok(p.filter((x) => x.startsWith('w')).length <= 5)               // Wiederholungen zuletzt
    assert.deepEqual(plan(viele, m, S.CHECK_HOUR_CAP), [])                  // Stunde voll -> nichts
    assert.equal(plan(viele, m, S.CHECK_HOUR_CAP - 3).length, 3)            // Rest des Budgets
    assert.equal(plan(viele, m, 0, {block: 4}).length, 4)                   // Rest des 10-Min-Blocks
  })

  test(`${m}: Reihenfolge - Master vor neu, Wiederholung je Gruppe hinter neu/zyklus`, () => {
    const p = plan([k(m, 'neuW', {neu: true, reqMin: 20}), k(m, 'neuN', {neu: true}),
      k(m, 'mW', {reqMin: 20}), k(m, 'mZ', {reqMin: 30, chkMin: 20}), k(m, 'mN')], m)
    assert.deepEqual(p, ['mN', 'mZ', 'mW', 'neuN', 'neuW'])
  })

  test(`${m}: je Creator nur ein Auftrag, der neueste Raum zuerst`, () => {
    // alter Raum verpasst, neuer Raum nie angefordert -> nur der neue Raum
    const p = S.planCheckRequests([k(m, 'a', {room: 'alt', reqMin: 20, seenMin: 3}), k(m, 'a', {room: 'neu', seenMin: 1})], 0, {market: m, now})
    assert.deepEqual(p.map((c) => c.room), ['neu'])
  })

  test(`${m}: anderer Markt wird nie geplant`, () => {
    const anderer = m === 'DE' ? 'FR' : 'DE'
    assert.deepEqual(plan([k(anderer, 'a'), k(anderer, 'b', {reqMin: 20})], m), [])
  })
}

test('Sync: Update atomar gegen den alten Zeitstempel, kein pauschales Zuruecksetzen', () => {
  const src = readFileSync(new URL('../lib/sync/live-rooms.ts', import.meta.url), 'utf8')
  assert.match(src, /planCheckRequests\(pending, count, \{ market, block: blockLeft, now \}\)/)
  assert.match(src, /c\.requestedRaw \? base\.eq\("check_requested_at", c\.requestedRaw\) : base\.is\("check_requested_at", null\)/)
  assert.match(src, /if \(c\.requestedAt !== null && !c\.requestedRaw\) continue;/)
  assert.match(src, /checkedAt: letztesErgebnis\(data, market, s\.id, s\.room\)/)
  // nirgends ein Update, das check_requested_at leert
  assert.doesNotMatch(src, /check_requested_at:\s*null/)
})
