// ENTWURF Euler (Codex EULER-WERT-0901 Punkt 4): eigene Euler-Zustandsmeldung fuer die Supporter-Anzeige.
// Eine alte Sperre des alten Lesers (room_ws/ALL) darf einen neuen Euler-Stand nicht ueberlagern; echte
// Euler-Sperren und veraltete Meldungen bleiben sichtbar; ohne Euler-Zeile gilt das heutige Verhalten.
// Aufruf: node --test tests/euler-anzeige.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const V = await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(read('lib/live/view.ts'))).toString('base64'))
const NOW = Date.parse('2026-12-23T09:10:00+01:00')
const min = (m) => NOW - m * 60_000
// Produktionslage 23.12. 08:31 (lesend): room_ws ALL blocked seit 04:56, DE/FR ok mit alten Erfolgen
const altLeser = [
  {service: 'room_ws', market: 'ALL', state: 'blocked', lastSuccessAt: null, lastErrorAt: min(254), lastErrorKind: 'tiktok_rejected_200', reportedAt: min(44)},
  {service: 'room_ws', market: 'DE', state: 'ok', lastSuccessAt: min(256), lastErrorAt: null, lastErrorKind: null, reportedAt: min(256)},
  {service: 'room_ws', market: 'FR', state: 'ok', lastSuccessAt: min(357), lastErrorAt: null, lastErrorKind: null, reportedAt: min(357)},
]
const euler = (market, state, {ok = null, err = null, kind = null, rep = 1} = {}) =>
  ({service: 'room_euler', market, state, lastSuccessAt: ok === null ? null : min(ok), lastErrorAt: err === null ? null : min(err), lastErrorKind: kind, reportedAt: min(rep)})

test('ohne Euler-Meldung: unveraendert room_ws (heute: gesperrt)', () => {
  for (const m of ['DE', 'FR']) {
    assert.equal(V.captureState(altLeser, m, NOW), 'blocked')
    assert.equal(V.captureState(altLeser, m, NOW), V.sourceState(altLeser, 'room_ws', m, NOW))
  }
})

test('frische eigene Euler-Meldung "ok" ueberlagert die alte Sperre des alten Lesers', () => {
  const rows = [...altLeser, euler('DE', 'ok', {ok: 1})]
  assert.equal(V.captureState(rows, 'DE', NOW), 'ok')
  assert.equal(V.captureState(rows, 'FR', NOW), 'blocked')         // FR ohne Euler-Meldung: wie bisher
})

test('echte Euler-Sperre bleibt sichtbar, auch neben einem alten room_ws-ok', () => {
  const rows = [...altLeser.filter((r) => r.market !== 'ALL'), euler('DE', 'blocked', {err: 1, kind: 'euler_abgelehnt'})]
  assert.equal(V.captureState(rows, 'DE', NOW), 'blocked')
  const all = [...altLeser, euler('ALL', 'blocked', {err: 1, kind: 'euler_abgelehnt'}), euler('DE', 'ok', {ok: 1})]
  assert.equal(V.captureState(all, 'DE', NOW), 'blocked')           // Euler-ALL-Sperre gilt fuer jeden Markt
})

test('veraltete oder fehlerhafte Euler-Meldung wird nicht als ok angezeigt', () => {
  assert.equal(V.captureState([...altLeser, euler('DE', 'ok', {ok: 30, rep: 30})], 'DE', NOW), 'stale')
  // Pruefer-A P3: mit room_ws-ok daneben pruefen (sonst trivial gleich)
  const wsOk = [{service: 'room_ws', market: 'DE', state: 'ok', lastSuccessAt: min(1), lastErrorAt: null, lastErrorKind: null, reportedAt: min(1)}]
  for (const kind of ['euler_ungeprueft', 'kein_import', 'teilabdeckung'])
    assert.notEqual(V.captureState([...wsOk, euler('DE', 'degraded', {err: 1, kind})], 'DE', NOW), 'ok', kind)
  assert.notEqual(V.captureState([...altLeser, euler('DE', 'degraded', {err: 1, kind: 'euler_ungeprueft'})], 'DE', NOW), 'ok')
})

test('Einbau: Board nutzt captureState statt room_ws direkt', () => {
  assert.match(read('lib/live/data.ts'), /roomWs: captureState\(data\.health, m, now\),/)
})

test('Pruefer-2 P2: FRISCHE Sperre des alten Lesers bleibt sichtbar, auch neben Euler ok', () => {
  const frisch = [{service: 'room_ws', market: 'ALL', state: 'blocked', lastSuccessAt: null, lastErrorAt: min(0), lastErrorKind: 'tiktok_rejected_200', reportedAt: min(0)}]
  assert.equal(V.captureState([...frisch, euler('DE', 'ok', {ok: 1})], 'DE', NOW), 'blocked')
  // Sperre nach dem letzten Euler-Erfolg, auch wenn aelter als 30 Min. relativ zu jetzt? -> Euler-Erfolg liegt davor: blocked
  const spaeter = [{...frisch[0], lastErrorAt: min(35), reportedAt: min(1)}]
  assert.equal(V.captureState([...spaeter, euler('DE', 'ok', {ok: 40, rep: 1})], 'DE', NOW), 'blocked')
  // alte, nur erneut gemeldete Sperre (04:56, reported_at frisch) ueberlagert einen neueren Euler-Erfolg nicht
  assert.equal(V.captureState([...altLeser, euler('DE', 'ok', {ok: 1})], 'DE', NOW), 'ok')
})

test('Pruefer-2 P2 (Rueckweg): Euler meldet 60 Min. nichts -> wieder room_ws', () => {
  const ok = [{service: 'room_ws', market: 'DE', state: 'ok', lastSuccessAt: min(1), lastErrorAt: null, lastErrorKind: null, reportedAt: min(1)}]
  assert.equal(V.captureState([...ok, euler('DE', 'ok', {ok: 61, rep: 61})], 'DE', NOW), 'ok')
  assert.equal(V.captureState([...altLeser, euler('DE', 'ok', {ok: 61, rep: 61})], 'DE', NOW), 'blocked')
  // Codex-P2 (d65b94d): eine Euler-SPERRE verschwindet nicht durch Alter, auch nicht neben frischem room_ws-ok
  assert.equal(V.captureState([...ok, euler('DE', 'blocked', {err: 61, kind: 'euler_halt', rep: 61})], 'DE', NOW), 'blocked')
  assert.equal(V.captureState([...ok, euler('ALL', 'blocked', {err: 90, kind: 'euler_abgelehnt', rep: 90})], 'DE', NOW), 'blocked')
  assert.equal(V.captureState([...ok, euler('DE', 'ok', {ok: 30, rep: 30})], 'DE', NOW), 'stale')   // innerhalb 60 Min.: Euler-Stand
})

test('Pruefer-2 P1: Euler "verbunden ohne Import" (degraded kein_import) ist nie ok', () => {
  const row = euler('DE', 'degraded', {err: 1, kind: 'kein_import'})
  assert.notEqual(V.captureState([...altLeser, row], 'DE', NOW), 'ok')
  assert.notEqual(V.captureState([row], 'DE', NOW), 'ok')
})

test('Codex-P2 (7b31b43): letzter Euler-Erfolg zaehlt auch, wenn Euler jetzt degraded meldet', () => {
  const rows = [...altLeser, euler('DE', 'degraded', {ok: 2, err: 1, kind: 'kein_import', rep: 1})]
  assert.equal(V.captureState(rows, 'DE', NOW), V.sourceState([rows.at(-1)], 'room_euler', 'DE', NOW))
  assert.notEqual(V.captureState(rows, 'DE', NOW), 'blocked')            // alte Sperre 04:56 schlaegt nicht durch
})

test('Pruefer-B P2 (Rueckweg): Euler meldet zuletzt lokale_startsperre -> wieder room_ws', () => {
  const wsOk = [{service: 'room_ws', market: 'DE', state: 'ok', lastSuccessAt: min(1), lastErrorAt: null, lastErrorKind: null, reportedAt: min(1)}]
  assert.equal(V.captureState([...wsOk, euler('DE', 'degraded', {err: 1, kind: 'lokale_startsperre'})], 'DE', NOW), 'ok')
  assert.equal(V.captureState([...altLeser, euler('DE', 'degraded', {err: 1, kind: 'lokale_startsperre'})], 'DE', NOW), 'blocked')
})

test('Pruefer-B P3: eine Euler-ALL-Zeile mit ok gilt nicht fuer die Maerkte (nur Sperren aus ALL zaehlen)', () => {
  assert.equal(V.captureState([...altLeser, euler('ALL', 'ok', {ok: 1})], 'FR', NOW), 'blocked')   // wie ohne Euler
  assert.equal(V.captureState([...altLeser, euler('ALL', 'blocked', {err: 1, kind: 'x'}), euler('FR', 'ok', {ok: 1})], 'FR', NOW), 'blocked')
})

test('Pruefer-B P2 (759afdf): Euler-Halt nach Ablehnung bleibt Sperre; Euler-ALL-Sperre wird nicht vom Rueckweg ueberdeckt', () => {
  const wsOk = [{service: 'room_ws', market: 'DE', state: 'ok', lastSuccessAt: min(1), lastErrorAt: null, lastErrorKind: null, reportedAt: min(1)}]
  assert.equal(V.captureState([...wsOk, euler('DE', 'blocked', {err: 1, kind: 'euler_halt'})], 'DE', NOW), 'blocked')
  const all = euler('ALL', 'blocked', {err: 20, kind: 'euler_abgelehnt', rep: 20})
  assert.equal(V.captureState([...wsOk, all, euler('DE', 'degraded', {err: 1, kind: 'lokale_startsperre'})], 'DE', NOW), 'blocked')
  // Gleichstand der Zeiten: keine Rueckweg-Annahme, Reihenfolge der Zeilen egal
  const a = euler('DE', 'degraded', {err: 1, kind: 'lokale_startsperre'}), b = euler('DE', 'degraded', {err: 1, kind: 'kein_import'})
  assert.equal(V.captureState([...wsOk, a, b], 'DE', NOW), V.captureState([...wsOk, b, a], 'DE', NOW))
})

test('Codex-P2 (759afdf): Euler-ALL degraded mit frischem Erfolg ergibt nie Markt-ok', () => {
  const row = euler('ALL', 'degraded', {ok: 1, err: 5, kind: 'kein_import', rep: 1})
  assert.equal(V.captureState([...altLeser, row], 'DE', NOW), 'blocked')     // wie ohne Euler
})
