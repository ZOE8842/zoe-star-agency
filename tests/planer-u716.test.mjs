// Hotfix 7.1.6 (Testfaelle 03+21 fuer 00, Befund P0-1133/R2 Nachtest, Korrektur Oberchat): Pruefauftraege
// je Raum erneuerbar, aber nur nach BEANTWORTETEM Auftrag, mit Ergebnis aelter als 10 Min. (Anzeige-
// Gueltigkeit 25 Min. minus Antwortzeit) und neuer Sichtung; neue Raeume vorrangig; jeder Versuch im
// Budget (verdeckteVersuche). Unbeantwortete Auftraege werden nie automatisch wiederholt (kein
// Nachweis). Je Fall DE und FR. Ohne Netz und Datenbank.
// Aufruf: node --test tests/planer-u716.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

const load = async (p) => import('data:text/javascript;base64,' +
  Buffer.from(stripTypeScriptTypes(readFileSync(new URL('../' + p, import.meta.url), 'utf8'))).toString('base64'))
const S = await load('lib/live/selection.ts')
// live-rooms.ts ohne Importe laden (wie pruefauftraege-u711), nur fuer verdeckteVersuche
const Ljs = 'const CHECK_TTL_MS = 5 * 60_000; const UNBEANTWORTET_NACH_MS = 15 * 60_000;\n' +stripTypeScriptTypes(readFileSync(new URL('../lib/sync/live-rooms.ts', import.meta.url), 'utf8')).replace(/^import[\s\S]*?from\s+"[^"]+";\s*$/gm, '')
const L = await import('data:text/javascript;base64,' + Buffer.from(Ljs).toString('base64'))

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

  // Hotfix 7.1.7 (Entscheidung Oberchat 23.12.): Der Pruefdienst verwirft Auftraege > 15 Min. und meldet das;
  // ein unbeantworteter Auftrag wird nach 60 Min. je NEUER Sichtung neu gestellt (vorher: nie; 15 Min. nur mit
  // gespeichertem Versuchszaehler budgettreu, Codex-P2).
  test(`${m}: unbeantworteter Auftrag -> nach 60 Min. und neuer Sichtung neu, sonst nicht`, () => {
    for (const reqMin of [1, 14, 16, 59]) assert.deepEqual(plan([k(m, 'a', {reqMin})], m), [], `req ${reqMin}`)
    for (const reqMin of [61, 300]) assert.deepEqual(plan([k(m, 'a', {reqMin})], m), ['a'], `req ${reqMin}`)
    assert.equal(S.anforderbar(k(m, 'a', {reqMin: 61}), now), 'unbeantwortet')
    // keine Sichtung nach dem alten Auftrag -> nicht neu
    assert.deepEqual(plan([k(m, 'a', {reqMin: 61, seenMin: 62})], m), [])
    // Ergebnis VOR dem Auftrag ist keine Antwort -> wie unbeantwortet
    assert.deepEqual(plan([k(m, 'a', {reqMin: 90, chkMin: 120})], m), ['a'])
    assert.equal(S.UNBEANTWORTET_NACH_MS, 60 * min)
  })

  test(`${m}: beantwortet, Ergebnis aelter als 10 Min., neue Sichtung -> Erneuerung`, () => {
    assert.deepEqual(plan([k(m, 'a', {reqMin: 20, chkMin: 11})], m), ['a'])
    assert.equal(S.anforderbar(k(m, 'a', {reqMin: 20, chkMin: 11}), now), 'zyklus')
    assert.equal(S.ERNEUERN_AB_MS, S.BOARD_CHECK_TTL_MS - 15 * min)   // an die Anzeige-Gueltigkeit gekoppelt
  })

  test(`${m}: Ergebnis 10 Min. alt oder juenger -> keine Erneuerung`, () => {
    for (const chkMin of [0, 4, 9, 10]) assert.deepEqual(plan([k(m, 'a', {reqMin: 20, chkMin})], m), [], `chk ${chkMin}`)
  })

  test(`${m}: keine Sichtung nach dem Ergebnis -> keine Erneuerung`, () => {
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

  test(`${m}: Reihenfolge - neue Raeume vor Erneuerungen, je Art Master vor neu`, () => {
    const p = plan([k(m, 'neuZ', {neu: true, reqMin: 90, chkMin: 30}), k(m, 'neuN', {neu: true}),
      k(m, 'mZ', {reqMin: 90, chkMin: 30}), k(m, 'mN')], m)
    assert.deepEqual(p, ['mN', 'neuN', 'mZ', 'neuZ'])
  })

  test(`${m}: je Creator nur ein Auftrag, der neueste Raum zuerst`, () => {
    const p = S.planCheckRequests([k(m, 'a', {room: 'alt', reqMin: 90, chkMin: 30, seenMin: 3}), k(m, 'a', {room: 'neu', seenMin: 1})], 0, {market: m, now})
    assert.deepEqual(p.map((c) => c.room), ['neu'])
  })

  test(`${m}: anderer Markt wird nie geplant`, () => {
    const anderer = m === 'DE' ? 'FR' : 'DE'
    assert.deepEqual(plan([k(anderer, 'a'), k(anderer, 'b', {reqMin: 90, chkMin: 30})], m), [])
  })

  // Mehrere Sync-Laeufe (5-Min.-Takt, 4 h) mit der echten Nachzaehlung verdeckteVersuche():
  // Stundenzaehler = Zeilen mit aktuellem Auftrag in der Stunde + verdeckte Versuche. Geprueft
  // werden die ECHTEN Versuche gegen Stunde und Block und die Sichtbarkeit (Ergebnis <= 25 Min.).
  for (const [antwortet, anzahl] of [[false, 60], [true, 30], [true, 200]]) {
    test(`${m}: 4 h Simulation, ${anzahl} Raeume, Pruefdienst ${antwortet ? 'antwortet nach 15 Min.' : 'antwortet nie'}`, () => {
      const raeume = Array.from({length: anzahl}, (_, i) => ({id: 'c' + i, room: 'r' + i, req: null, chk: null}))
      const versuche = [], ergebnisse = []
      let sichtbar = 0, moeglich = 0
      for (let t = 0; t <= 240; t += 5) {
        const jetzt = now + t * min
        if (antwortet) for (const r of raeume) if (r.req !== null && (r.chk === null || r.chk < r.req) && jetzt - r.req >= 15 * min) {
          r.chk = r.req + 15 * min; ergebnisse.push({market: m, id: r.id, room: r.room, at: r.chk})
        }
        const data = {rooms: raeume.map((r) => ({market: m, room: r.room, row: {creator_id: r.id, first_seen_at: new Date(now).toISOString(), check_requested_at: r.req === null ? null : new Date(r.req).toISOString()}})),
          checks: ergebnisse}
        const zeilen = raeume.filter((r) => r.req !== null && r.req >= jetzt - 3600_000).length
        const zaehlerStunde = zeilen + L.verdeckteVersuche(data, m, jetzt)
        const zaehlerBlock = raeume.filter((r) => r.req !== null && r.req >= jetzt - 10 * min).length
        const echtStunde = versuche.filter((v) => v >= jetzt - 3600_000).length
        assert.ok(zaehlerStunde >= echtStunde, `t=${t}: Zaehler ${zaehlerStunde} < echt ${echtStunde}`)
        assert.ok(zaehlerBlock >= versuche.filter((v) => v >= jetzt - 10 * min).length)
        const pending = raeume.map((r) => ({id: r.id, market: m, room: r.room, handle: r.id, at: jetzt - min,
          requestedAt: r.req, requestedRaw: r.req === null ? null : String(r.req), checkedAt: r.chk !== null && r.chk >= (r.req ?? 0) ? r.chk : null}))
        const geplant = S.planCheckRequests(pending, zaehlerStunde, {market: m, now: jetzt, block: Math.max(0, S.CHECK_BLOCK - zaehlerBlock)})
        for (const c of geplant) { const r = raeume.find((x) => x.id === c.id); r.req = jetzt; versuche.push(jetzt) }
        assert.ok(versuche.filter((v) => v >= jetzt - 3600_000).length <= S.CHECK_HOUR_CAP, `t=${t}: Stunde`)
        assert.ok(versuche.filter((v) => v > jetzt - 10 * min).length <= S.CHECK_BLOCK, `t=${t}: Block`)
        if (t >= 60) for (const r of raeume) { moeglich++; if (r.chk !== null && jetzt - r.chk <= S.BOARD_CHECK_TTL_MS) sichtbar++ }
      }
      // Hotfix 7.1.7: ohne Antwort wird je neuer Sichtung neu gestellt, aber nie ueber das Budget
      if (!antwortet) assert.ok(versuche.length > anzahl && versuche.length <= 4 * S.CHECK_HOUR_CAP + S.CHECK_BLOCK)
      else if (anzahl === 30) assert.equal(sichtbar, moeglich)              // im Budget: durchgehend sichtbar
      else assert.ok(versuche.length <= 4 * S.CHECK_HOUR_CAP + S.CHECK_BLOCK) // ueber Budget: Grenze haelt
    })
  }
}

test('Sync: Update atomar gegen den alten Zeitstempel, kein pauschales Zuruecksetzen', () => {
  const src = readFileSync(new URL('../lib/sync/live-rooms.ts', import.meta.url), 'utf8')
  // 7.1.8: Zaehler ohne Protokoll (Rueckfall) bleibt count + verdeckteVersuche
  assert.match(src, /const versucheStunde0 = count \+ verdeckteVersuche\(data, market, now\);/)
  assert.match(src, /planCheckRequests\(pending, versucheStunde, \{ market, block: blockLeft, now \}\)/)
  assert.match(src, /c\.requestedRaw \? base\.eq\("check_requested_at", c\.requestedRaw\) : base\.is\("check_requested_at", null\)/)
  assert.match(src, /if \(c\.requestedAt !== null && !c\.requestedRaw\) continue;/)
  assert.match(src, /checkedAt: letztesErgebnis\(data, market, s\.id, s\.room\)/)
  assert.doesNotMatch(src, /check_requested_at:\s*null/)
})


// Hotfix 7.1.8 (0085): mit Versuchsprotokoll unbeantwortet schon nach 15 Min. (einmal, Datenbank prueft)
for (const m of ['DE', 'FR']) {
  test(`${m}: mit Protokoll unbeantwortet nach 15 Min. je neuer Sichtung, ohne Protokoll erst nach 60`, () => {
    const c = k(m, 'a', {reqMin: 16})
    assert.equal(S.anforderbar(c, now), null)
    assert.equal(S.anforderbar(c, now, S.UNBEANTWORTET_MIT_PROTOKOLL_MS), 'unbeantwortet')
    assert.deepEqual(S.planCheckRequests([c], 0, {market: m, now, unbeantwortetNach: S.UNBEANTWORTET_MIT_PROTOKOLL_MS}).map((x) => x.id), ['a'])
    assert.equal(S.anforderbar(k(m, 'a', {reqMin: 14}), now, S.UNBEANTWORTET_MIT_PROTOKOLL_MS), null)
  })
}

test('Sync 7.1.8: Protokoll-Weg ueber live_check_attempt, Rueckfall ohne 0085', () => {
  const src = readFileSync(new URL('../lib/sync/live-rooms.ts', import.meta.url), 'utf8')
  assert.match(src, /const proto = await attemptCounts\(sb, market, now\);/)
  // Codex-P2: Uebergang konservativ (Summe), DB-Budget entsprechend kleiner; Lesefehler -> keine Auftraege
  assert.match(src, /const extra = proto\.vollStunde \? 0 : versucheStunde0;/)
  assert.match(src, /const capDb = Math\.max\(0, CHECK_HOUR_CAP - extra - \(proto\.vollStunde \? fremd\.size : 0\)\);/)
  assert.match(src, /sb\.rpc\("live_check_attempt", \{/)
  assert.match(src, /p_hour_cap: capDb, p_block: CHECK_BLOCK,/)
  assert.match(src, /if \(proto === "unlesbar"\) return 0;/)
  // Codex-P2 R3: fremde (manuelle) Auftraege zaehlen mit und werden nie ueberschrieben
  assert.match(src, /const hour = proto\.hour \+ extra \+ \(proto\.vollStunde \? fremd\.size : 0\);/)
  assert.match(src, /if \(c\.requestedAt !== null && fremd\.has\(`\$\{c\.room\}\|\$\{c\.id\}\|\$\{c\.requestedAt\}`\)\) continue;/)
  // Codex-P2 R2: ausgeschoepfte Wiederholungen belegen keine Plaetze im Plan
  assert.match(src, /const planbar = pending\.filter\(\(c\) => !\(used\.has\(`\$\{c\.room\}\|\$\{c\.id\}`\) && anforderbar\(c, now, UNBEANTWORTET_MIT_PROTOKOLL_MS\) === "unbeantwortet"\) &&/)
  assert.match(src, /!\(c\.requestedAt !== null && fremd\.has\(`\$\{c\.room\}\|\$\{c\.id\}\|\$\{c\.requestedAt\}`\)\)\);/)
  assert.match(src, /if \(error\) break;/)
  assert.match(src, /isMissingRelation\(err\) \|\| err\.code === "PGRST205" \|\| err\.code === "42P01" \? null : "unlesbar"/)
})
