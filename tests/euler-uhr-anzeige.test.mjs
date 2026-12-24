// Euler-Anzeige: geht die Uhr des Euler-Adapters vor, darf room_euler nicht "ok" melden (Pruefer A P3 zu a0f293b).
// Sonst zeigte die Supporter-Ansicht bis die Zukunftszeit erreicht ist "ok" (Glocke scharf, nichts erfasst), und
// live_ingest (0068) ueberschreibt spaetere echte Fehler erst danach. Aufruf: node --test tests/euler-uhr-anzeige.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const V = await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(read('lib/live/view.ts'))).toString('base64'))
const NOW = Date.parse('2026-12-24T09:10:00+01:00')
const at = (sek) => NOW + sek * 1000
const euler = (market, state, {ok = null, err = null, rep = 0, kind = null} = {}) =>
  ({service: 'room_euler', market, state, lastSuccessAt: ok === null ? null : at(ok), lastErrorAt: err === null ? null : at(err),
    lastErrorKind: kind, reportedAt: at(rep)})

test('Euler-Meldung mehr als 60 s in der Zukunft: nicht "ok", sondern nicht erreichbar (DE und FR)', () => {
  for (const m of ['DE', 'FR']) {
    assert.equal(V.captureState([euler(m, 'ok', {ok: 7200, rep: 7200})], m, NOW), 'unreachable', m)   // Uhr +2 h
    assert.equal(V.captureState([euler(m, 'ok', {ok: -60, rep: 7200})], m, NOW), 'unreachable', m)    // nur reported_at vor
    assert.equal(V.captureState([euler(m, 'ok', {ok: 7200, rep: -60})], m, NOW), 'unreachable', m)    // nur Erfolg vor
  }
})

test('kleine Abweichung bis 60 s bleibt "ok"; Sperre bleibt Sperre auch mit Zukunftszeit', () => {
  assert.equal(V.captureState([euler('DE', 'ok', {ok: 60, rep: 60})], 'DE', NOW), 'ok')
  assert.equal(V.captureState([euler('DE', 'ok', {ok: -30, rep: -30})], 'DE', NOW), 'ok')
  assert.equal(V.captureState([euler('DE', 'blocked', {err: 7200, rep: 7200, kind: 'euler_abgelehnt'})], 'DE', NOW), 'blocked')
})

test('Zukunftszeit einer ALL-Sperre bleibt Sperre; Euler in der Zukunft hebt keine room_ws-Sperre auf', () => {
  const ws = {service: 'room_ws', market: 'ALL', state: 'blocked', lastSuccessAt: null, lastErrorAt: at(-3 * 3600), lastErrorKind: 'x', reportedAt: at(-600)}
  assert.equal(V.captureState([ws, euler('DE', 'ok', {ok: 7200, rep: 7200})], 'DE', NOW), 'blocked')
  assert.equal(V.captureState([euler('ALL', 'blocked', {err: 7200, rep: 7200}), euler('DE', 'ok', {ok: 0, rep: 0})], 'DE', NOW), 'blocked')
})

// Oberchat 24.12. (Uhr-Fix a): Rueckweg ueber die eigene lokale Startsperre VOR der Zukunftspruefung
const wsZeile = (market, state) => ({service: 'room_ws', market, state, lastSuccessAt: state === 'ok' ? at(-60) : null,
  lastErrorAt: state === 'blocked' ? at(-600) : null, lastErrorKind: state === 'blocked' ? 'x' : null, reportedAt: at(-60)})
const sperre = (m, rep) => euler(m, 'degraded', {err: rep, rep, kind: 'lokale_startsperre'})

test('lokale Startsperre mit Zukunftszeit: Rueckweg auf room_ws (ok bleibt ok, Sperre bleibt Sperre), DE und FR', () => {
  for (const m of ['DE', 'FR']) {
    assert.equal(V.captureState([sperre(m, 7200), wsZeile(m, 'ok')], m, NOW), 'ok', m)
    assert.equal(V.captureState([sperre(m, 7200), wsZeile(m, 'blocked')], m, NOW), 'blocked', m)
  }
})

test('Startsperre aelter als eine Zukunftszeile mit ok, ALL error mit Zukunftszeit, Gleichstand: fail-closed', () => {
  for (const m of ['DE', 'FR']) {
    assert.equal(V.captureState([sperre(m, -600), euler(m, 'ok', {ok: 7200, rep: 7200}), wsZeile(m, 'ok')], m, NOW), 'unreachable', m)
    assert.equal(V.captureState([sperre(m, -600), euler('ALL', 'error', {err: 7200, rep: 7200}), wsZeile(m, 'ok')], m, NOW), 'unreachable', m)
    // Gleichstand der neuesten Zeit mit anderem Zustand: keine Rueckweg-Annahme
    assert.equal(V.captureState([sperre(m, 7200), euler(m, 'ok', {ok: 7200, rep: 7200}), wsZeile(m, 'ok')], m, NOW), 'unreachable', m)
    // Euler-Sperre (Markt oder ALL) schliesst den Rueckweg aus
    assert.equal(V.captureState([sperre(m, 7200), euler('ALL', 'blocked', {err: -60, rep: -60}), wsZeile(m, 'ok')], m, NOW), 'blocked', m)
  }
})
