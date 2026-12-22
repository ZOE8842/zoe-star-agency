// Hotfix 7.1.6 (Testfaelle 03+21 fuer 00, Befund P0-1133/R2 Nachtest): Pruefauftraege je Raum
// erneuerbar, aber nur nach BEANTWORTETEM Auftrag, abgelaufenem Ergebnis, neuer Sichtung und
// fruehestens nach einer Stunde (jeder Versuch bleibt im Budget). Unbeantwortete Auftraege werden
// nie automatisch wiederholt (kein Nachweis). Je Fall DE und FR. Ohne Netz und Datenbank.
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
const k = (market, id, {seenMin = 1, reqMin = null, chkMin = null, neu = false, room} = {}) => ({
  id, market, room: room ?? 'r' + id, handle: id, at: now - seenMin * min, neu,
  requestedAt: reqMin === null ? null : now - reqMin * min,
  requestedRaw: reqMin === null ? null : new Date(now - reqMin * min).toISOString(),
  checkedAt: chkMin === null ? null : now - chkMin * min,
})
const plan = (pending, market, offen = 0, extra = {}) =>
  S.planCheckRequests(pending, offen, {market, now, ...extra}).map((c) => c.id)

for (const m of ['DE', 'FR']) {
  test(`${m}: nie angefordert -> Auftrag (Kontrolle, wie bisher)`, () => {
    assert.deepEqual(plan([k(m, 'a')], m), ['a'])
    assert.equal(S.anforderbar(k(m, 'a'), now), 'neu')
  })

  test(`${m}: unbeantworteter Auftrag wird nie automatisch wiederholt (kein Nachweis)`, () => {
    for (const reqMin of [1, 14, 16, 61, 300]) assert.deepEqual(plan([k(m, 'a', {reqMin})], m), [], `req ${reqMin}`)
    // Ergebnis VOR dem Auftrag ist keine Antwort
    assert.deepEqual(plan([k(m, 'a', {reqMin: 90, chkMin: 120})], m), [])
  })

  test(`${m}: beantwortet, abgelaufen, neue Sichtung, Auftrag > 1 h alt -> neuer Zyklus`, () => {
    assert.deepEqual(plan([k(m, 'a', {reqMin: 61, chkMin: 50})], m), ['a'])
    assert.equal(S.anforderbar(k(m, 'a', {reqMin: 61, chkMin: 50}), now), 'zyklus')
  })

  test(`${m}: beantwortet, aber Auftrag juenger als 1 h -> kein Zyklus (Budget-Zaehler)`, () => {
    for (const reqMin of [10, 30, 59, 60]) assert.deepEqual(plan([k(m, 'a', {reqMin, chkMin: 8})], m), [], `req ${reqMin}`)
  })

  test(`${m}: Ergebnis noch frisch oder keine Sichtung danach -> kein Zyklus`, () => {
    assert.deepEqual(plan([k(m, 'a', {reqMin: 90, chkMin: 4})], m), [])
    assert.deepEqual(plan([k(m, 'a', {reqMin: 90, chkMin: 30, seenMin: 31})], m), [])
    assert.deepEqual(plan([k(m, 'a', {reqMin: 90, chkMin: 30, seenMin: 30})], m), [])
  })

  test(`${m}: Zeitstempel in der Zukunft oder unbekannt -> kein Auftrag`, () => {
    assert.deepEqual(plan([k(m, 'a', {reqMin: -5})], m), [])
    assert.deepEqual(plan([k(m, 'a', {reqMin: 90, chkMin: -2})], m), [])
    assert.equal(S.anforderbar({...k(m, 'a', {reqMin: 90, chkMin: 30}), requestedAt: Number.NaN}, now), null)
  })

  test(`${m}: ohne now verhaelt sich der Planer wie bisher (nur nie angeforderte)`, () => {
    const p = [k(m, 'a'), k(m, 'b', {reqMin: 90, chkMin: 30})]
    assert.deepEqual(S.planCheckRequests(p, 0, {market: m}).map((c) => c.id), ['a'])
  })

  test(`${m}: Budget - Block und Stunde gelten fuer neue und Zyklen zusammen, neue zuerst`, () => {
    const viele = [
      ...Array.from({length: 25}, (_, i) => k(m, 'n' + String(i).padStart(2, '0'))),
      ...Array.from({length: 20}, (_, i) => k(m, 'z' + String(i).padStart(2, '0'), {reqMin: 90, chkMin: 30})),
    ]
    const p = plan(viele, m)
    assert.equal(p.length, S.CHECK_BLOCK)
    assert.equal(p.filter((x) => x.startsWith('n')).length, 25)            // nie angeforderte zuerst
    assert.deepEqual(plan(viele, m, S.CHECK_HOUR_CAP), [])
    assert.equal(plan(viele, m, S.CHECK_HOUR_CAP - 3).length, 3)
    assert.equal(plan(viele, m, 0, {block: 4}).length, 4)
  })

  test(`${m}: Reihenfolge - Master vor neu, je Gruppe nie angeforderte vor Zyklen`, () => {
    const p = plan([k(m, 'neuZ', {neu: true, reqMin: 90, chkMin: 30}), k(m, 'neuN', {neu: true}),
      k(m, 'mZ', {reqMin: 90, chkMin: 30}), k(m, 'mN')], m)
    assert.deepEqual(p, ['mN', 'mZ', 'neuN', 'neuZ'])
  })

  test(`${m}: je Creator nur ein Auftrag, der neueste Raum zuerst`, () => {
    const p = S.planCheckRequests([k(m, 'a', {room: 'alt', reqMin: 90, chkMin: 30, seenMin: 3}), k(m, 'a', {room: 'neu', seenMin: 1})], 0, {market: m, now})
    assert.deepEqual(p.map((c) => c.room), ['neu'])
  })

  test(`${m}: anderer Markt wird nie geplant`, () => {
    const anderer = m === 'DE' ? 'FR' : 'DE'
    assert.deepEqual(plan([k(anderer, 'a'), k(anderer, 'b', {reqMin: 90, chkMin: 30})], m), [])
  })

  // Mehrere Sync-Laeufe (5-Min.-Takt, 4 h): Zaehler wie in der Datenbank = Zeilen, deren aktueller
  // check_requested_at im Fenster liegt. Geprueft wird die echte Zahl der Versuche.
  for (const antwortet of [false, true]) {
    test(`${m}: 4 h Simulation, Pruefdienst ${antwortet ? 'antwortet nach 7 Min.' : 'antwortet nie'}`, () => {
      const raeume = Array.from({length: 60}, (_, i) => ({id: 'c' + i, room: 'r' + i, req: null, chk: null}))
      const versuche = []                                    // alle Auftragszeitpunkte (echte Versuche)
      for (let t = 0; t <= 240; t += 5) {
        const jetzt = now + t * min
        if (antwortet) for (const r of raeume) if (r.req !== null && r.chk === null && jetzt - r.req >= 7 * min) r.chk = r.req + 7 * min
        const zaehlerStunde = raeume.filter((r) => r.req !== null && r.req >= jetzt - 3600_000).length
        const zaehlerBlock = raeume.filter((r) => r.req !== null && r.req >= jetzt - 10 * min).length
        const echtStunde = versuche.filter((v) => v >= jetzt - 3600_000).length
        assert.equal(zaehlerStunde, echtStunde, `t=${t}: Zaehler ${zaehlerStunde} != echt ${echtStunde}`)
        const pending = raeume.map((r) => ({id: r.id, market: m, room: r.room, handle: r.id, at: jetzt - min,
          requestedAt: r.req, requestedRaw: r.req === null ? null : String(r.req), checkedAt: r.chk}))
        const geplant = S.planCheckRequests(pending, zaehlerStunde, {market: m, now: jetzt, block: Math.max(0, S.CHECK_BLOCK - zaehlerBlock)})
        for (const c of geplant) {
          const r = raeume.find((x) => x.id === c.id)
          r.req = jetzt; r.chk = null; versuche.push(jetzt)
        }
        assert.ok(versuche.filter((v) => v >= jetzt - 3600_000).length <= S.CHECK_HOUR_CAP)
        assert.ok(versuche.filter((v) => v > jetzt - 10 * min).length <= S.CHECK_BLOCK)
      }
      // ohne Antwort: jeder Raum genau einmal; mit Antwort: hoechstens einmal je angefangene Stunde
      if (!antwortet) assert.equal(versuche.length, 60)
      else assert.ok(versuche.length <= 60 * 5 && versuche.length > 60, `Versuche ${versuche.length}`)
    })
  }
}

test('Sync: Update atomar gegen den alten Zeitstempel, kein pauschales Zuruecksetzen', () => {
  const src = readFileSync(new URL('../lib/sync/live-rooms.ts', import.meta.url), 'utf8')
  assert.match(src, /planCheckRequests\(pending, count, \{ market, block: blockLeft, now \}\)/)
  assert.match(src, /c\.requestedRaw \? base\.eq\("check_requested_at", c\.requestedRaw\) : base\.is\("check_requested_at", null\)/)
  assert.match(src, /if \(c\.requestedAt !== null && !c\.requestedRaw\) continue;/)
  assert.match(src, /checkedAt: letztesErgebnis\(data, market, s\.id, s\.room\)/)
  assert.doesNotMatch(src, /check_requested_at:\s*null/)
})
