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
  assert.notEqual(V.captureState([...altLeser, euler('DE', 'degraded', {err: 1, kind: 'euler_ungeprueft'})], 'DE', NOW), 'ok')
})

test('Einbau: Board nutzt captureState statt room_ws direkt', () => {
  assert.match(read('lib/live/data.ts'), /roomWs: captureState\(data\.health, m, now\),/)
})
