// Scouting bezieht den Verbindungsstatus nur aus room_euler.
// Der alte Leser bleibt getrennt auswertbar, auch wenn seine Meldung frischer ist.
// Euler-Sperren, Fehler und veraltete Erfolge bleiben sichtbar.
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

test('Marktstand trennt alten Raumfehler, aktuellen Ausfall und letzte erfolgreiche Meldung',()=>{
  const rows=[...altLeser,euler('DE','ok',{ok:1,err:8,kind:'kein_raumbeleg'}),
    euler('FR','degraded',{ok:10,err:1,kind:'interner Text'})]
  const view=V.eulerOverview(rows,NOW)
  assert.equal(view.global,false)
  assert.deepEqual(view.markets,[
    {market:'DE',state:'ok',success:min(1),issueAt:min(8),issue:'room',recovered:true},
    {market:'FR',state:'unreachable',success:min(10),issueAt:min(1),issue:'other',recovered:false},
  ])
  assert.doesNotMatch(JSON.stringify(view),/interner Text|tiktok_rejected|kein_raumbeleg/)
  for(const state of ['blocked','error']){
    const global=V.eulerOverview([...rows,euler('ALL',state,{err:1})],NOW)
    assert.ok(global.global)
    assert.ok(global.markets.every(m=>!m.recovered&&m.issueAt===null&&m.state!=='ok'))
  }
})

test('Marktstand trennt gemeldeten Halt vom zweiten Markt ohne bestätigte Prüfung',()=>{
  const halt=euler('DE','blocked',{ok:4,err:1,kind:'euler_abgelehnt'})
  const offen=euler('FR','degraded',{ok:4,err:1,kind:'euler_ungeprueft'})
  const view=V.eulerOverview([halt,offen],NOW)
  assert.deepEqual(view.markets.map(m=>[m.state,m.issueAt,m.issue,m.recovered]),[
    ['blocked',min(1),'halt',false],['unreachable',min(1),'unconfirmed',false]])
  assert.doesNotMatch(JSON.stringify(view),/abgelehnt|ungeprueft/)
  for(const row of [{...halt,reportedAt:min(2)},{...halt,lastErrorAt:min(-1)},
      {...halt,lastSuccessAt:min(0)},{...halt,lastErrorAt:null}]){
    const de=V.eulerOverview([row],NOW).markets[0]
    assert.equal(de.state,'blocked')
    assert.equal(de.issueAt,null)
  }
  const global=V.eulerOverview([halt,offen,euler('ALL','blocked',{err:2})],NOW)
  assert.ok(global.markets.every(m=>!m.issueAt&&!m.issue))
})
test('Marktstand meldet ohne eindeutige Zeiten keine Erholung',()=>{
  for(const row of [euler('DE','ok',{ok:1,err:1}),euler('DE','ok',{ok:1,err:61}),
       euler('DE','ok',{ok:-1,err:3}),euler('DE','ok',{ok:13,err:16})]){
    const [de,fr]=V.eulerOverview([row,...altLeser,euler('ALL','ok',{ok:0})],NOW).markets
    assert.equal(de.recovered,false)
    assert.equal(de.issueAt,null)
    assert.equal(fr.success,null)
    assert.equal(fr.state,'not_connected')
  }
})

test('Ohne Euler-Daten gibt es keinen Nachweis einer Verbindung oder Sperre', () => {
  for (const m of ['DE', 'FR']) {
    assert.equal(V.captureState(altLeser, m, NOW), 'not_connected')
    assert.equal(V.sourceState(altLeser, 'room_ws', m, NOW), 'blocked')
  }
})

test('room_ws: neuer Markterfolg ersetzt eine aeltere ALL-Sperranzeige nur im bestaetigten Markt', () => {
  const ok = {...altLeser[1], lastSuccessAt: min(2), reportedAt: min(1)}
  const rows = [altLeser[0], ok, altLeser[2]]
  assert.equal(V.sourceState(rows, 'room_ws', 'DE', NOW), 'ok')
  assert.equal(V.sourceState(rows, 'room_ws', 'FR', NOW), 'blocked')
  // Aura 26.12. (nur Euler): ohne Euler-Meldung heißt ein veralteter room_ws-Stand "noch nicht verbunden"
  assert.equal(V.captureState(rows, 'DE', NOW + 20 * 60_000), 'not_connected')
  assert.equal(V.captureState([...rows, euler('DE', 'blocked', {err: 1})], 'DE', NOW), 'blocked')
})

test('room_ws: kein Aufheben durch Zeitablauf, Gleichstand, alten Erfolg oder unplausible Zeit', () => {
  const block = {...altLeser[0], reportedAt: min(3)}
  const ok = {...altLeser[1], lastSuccessAt: min(2), reportedAt: min(1)}
  for (const patch of [{lastSuccessAt: min(3)}, {lastSuccessAt: min(10)}, {lastSuccessAt: min(-1)},
    {reportedAt: min(-1)}, {lastSuccessAt: null}, {state: 'degraded'}, {state: 'error'}]) {
    assert.equal(V.sourceState([block, {...ok, ...patch}], 'room_ws', 'DE', NOW), 'blocked')
  }
  for (const patch of [{reportedAt: null, lastErrorAt: null}, {lastErrorAt: min(1)}, {market: 'DE'}]) {
    assert.equal(V.sourceState([{...block, ...patch}, ok], 'room_ws', 'DE', NOW), 'blocked')
  }
})

test('frische eigene Euler-Meldung "ok" ueberlagert die alte Sperre des alten Lesers', () => {
  const rows = [...altLeser, euler('DE', 'ok', {ok: 1})]
  assert.equal(V.captureState(rows, 'DE', NOW), 'ok')
  assert.equal(V.captureState(rows, 'FR', NOW), 'not_connected')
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

test('Auch neue Altleser-Sperren verändern weder den Euler-Erfolg noch sein Alter', () => {
  const frisch = [{service: 'room_ws', market: 'ALL', state: 'blocked', lastSuccessAt: null, lastErrorAt: min(0), lastErrorKind: 'tiktok_rejected_200', reportedAt: min(0)}]
  assert.equal(V.captureState([...frisch, euler('DE', 'ok', {ok: 1})], 'DE', NOW), 'ok')
  // Nur der letzte Euler-Erfolg bestimmt die Aktualität.
  const spaeter = [{...frisch[0], lastErrorAt: min(35), reportedAt: min(1)}]
  assert.equal(V.captureState([...spaeter, euler('DE', 'ok', {ok: 40, rep: 1})], 'DE', NOW), 'stale')
  // alte, nur erneut gemeldete Sperre (04:56, reported_at frisch) ueberlagert einen neueren Euler-Erfolg nicht
  assert.equal(V.captureState([...altLeser, euler('DE', 'ok', {ok: 1})], 'DE', NOW), 'ok')
})

test('Auch nach einer Stunde bleibt der letzte Euler-Stand maßgeblich', () => {
  const ok = [{service: 'room_ws', market: 'DE', state: 'ok', lastSuccessAt: min(1), lastErrorAt: null, lastErrorKind: null, reportedAt: min(1)}]
  assert.equal(V.captureState([...ok, euler('DE', 'ok', {ok: 61, rep: 61})], 'DE', NOW), 'stale')
  assert.equal(V.captureState([...altLeser, euler('DE', 'ok', {ok: 61, rep: 61})], 'DE', NOW), 'stale')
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

test('Lokale Euler-Startsperre meldet fehlende Erfassung unabhängig von room_ws', () => {
  const wsOk = [{service: 'room_ws', market: 'DE', state: 'ok', lastSuccessAt: min(1), lastErrorAt: null, lastErrorKind: null, reportedAt: min(1)}]
  assert.equal(V.captureState([...wsOk, euler('DE', 'degraded', {err: 1, kind: 'lokale_startsperre'})], 'DE', NOW), 'unreachable')
  assert.equal(V.captureState([...altLeser, euler('DE', 'degraded', {err: 1, kind: 'lokale_startsperre'})], 'DE', NOW), 'unreachable')
})

test('Globale Euler-Erfolge sind kein Marktbeleg', () => {
  assert.equal(V.captureState([...altLeser, euler('ALL', 'ok', {ok: 1})], 'FR', NOW), 'not_connected')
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
  assert.equal(V.captureState([...altLeser, row], 'DE', NOW), 'not_connected')
})

// EULER-ABDECKUNG-1000: live_ingest behaelt bei gleicher Zeit den alten Erfolg (last_success_at = last_error_at).
// Teilabdeckung oder kein Import ist dann trotzdem kein Markt-ok.
test('EULER-ABDECKUNG-1000: Teilabdeckung bei zeitgleichem vorherigem Erfolg ist nie ok', () => {
  const partial = euler('FR', 'degraded', {ok: 1, err: 1, kind: 'teilabdeckung', rep: 1})
  assert.equal(V.captureState([...altLeser, partial], 'FR', NOW), 'unreachable')
  const wsOk = [{service: 'room_ws', market: 'FR', state: 'ok', lastSuccessAt: min(1), lastErrorAt: null, lastErrorKind: null, reportedAt: min(1)}]
  assert.equal(V.captureState([...wsOk, partial], 'FR', NOW), 'unreachable')
  for (const kind of ['kein_import', 'euler_ungeprueft'])
    assert.equal(V.captureState([...altLeser, euler('FR', 'degraded', {ok: 1, err: 1, kind, rep: 1})], 'FR', NOW), 'unreachable', kind)
  // Erfolg NACH dem Fehler bleibt ok (nur der Zustand der Zeile zaehlt, nicht nur die Zeiten)
  assert.equal(V.captureState([...altLeser, euler('FR', 'ok', {ok: 1, err: 5, kind: null, rep: 1})], 'FR', NOW), 'ok')
})

test('EULER-ABDECKUNG-1000: mehrere neueste Zeilen (Markt und ALL) - jede Nicht-ok-Zeile verhindert ok', () => {
  const de = (state, kind) => euler('DE', state, {ok: 1, err: state === 'ok' ? null : 1, kind, rep: 1})
  // Markt ok + ALL-Sperre gleichzeitig: Sperre
  assert.equal(V.captureState([...altLeser, de('ok', null), euler('ALL', 'blocked', {err: 1, kind: 'euler_halt', rep: 1})], 'DE', NOW), 'blocked')
  // Markt Teilabdeckung + ALL-Sperre gleichzeitig: Sperre
  assert.equal(V.captureState([...altLeser, de('degraded', 'teilabdeckung'), euler('ALL', 'blocked', {err: 1, kind: 'euler_halt', rep: 1})], 'DE', NOW), 'blocked')
  // Markt ok + ALL ok/degraded gleichzeitig: ALL zaehlt nur als Sperre, Markt bleibt ok
  for (const st of ['ok', 'degraded'])
    assert.equal(V.captureState([...altLeser, de('ok', null), euler('ALL', st, {ok: 1, err: st === 'ok' ? null : 1, kind: st === 'ok' ? null : 'teilabdeckung', rep: 1})], 'DE', NOW), 'ok', st)
  // zwei Markt-Zeilen gleichzeitig (ok und Teilabdeckung), Reihenfolge egal: nie ok
  const a = de('ok', null), b = de('degraded', 'teilabdeckung')
  for (const rows of [[a, b], [b, a]]) assert.equal(V.captureState([...altLeser, ...rows], 'DE', NOW), 'unreachable')
  // aeltere Markt-Teilabdeckung neben neuerer Markt-ok-Zeile: ebenfalls nie ok (fail-closed)
  const alt = euler('DE', 'degraded', {ok: 3, err: 3, kind: 'teilabdeckung', rep: 3})
  assert.equal(V.captureState([...altLeser, alt, de('ok', null)], 'DE', NOW), 'unreachable')
})

test('Teilabdeckung bleibt auch nach einer Stunde sichtbar', () => {
  const partial = euler('DE', 'degraded', {ok: 61, err: 61, kind: 'teilabdeckung', rep: 61})
  assert.equal(V.captureState([...altLeser, partial], 'DE', NOW), 'unreachable')
  const wsOk = [{service: 'room_ws', market: 'DE', state: 'ok', lastSuccessAt: min(1), lastErrorAt: null, lastErrorKind: null, reportedAt: min(1)}]
  assert.equal(V.captureState([...wsOk, partial], 'DE', NOW), 'unreachable')
  // Ohne Marktbeleg bestätigt kein Altleser-Status eine Euler-Verbindung.
  const wsDeg = [{service: 'room_ws', market: 'DE', state: 'degraded', lastSuccessAt: min(1), lastErrorAt: min(1), lastErrorKind: 'x', reportedAt: min(1)}]
  for (const rows of [altLeser, wsOk, wsDeg])
    for (const m of ['DE', 'FR']) assert.equal(V.captureState(rows, m, NOW), 'not_connected')
})

test('Pruefer-B P3 (b8de801): alte Teilabdeckung (13-60 Min.) heisst nicht erreichbar, alte ok-Zeile bleibt veraltet', () => {
  const alt = euler('DE', 'degraded', {ok: 30, err: 30, kind: 'teilabdeckung', rep: 30})
  assert.equal(V.captureState([...altLeser, alt], 'DE', NOW), 'unreachable')
  assert.equal(V.captureState([...altLeser, euler('DE', 'ok', {ok: 30, rep: 30})], 'DE', NOW), 'stale')
})

// ---- Folgecommit zu 5bb924f (Pruefer B P2/P3, Pruefer A P3) ----
test('Folgecommit 5bb924f (Pruefer B P2): Euler-ALL error (globaler Ausfall) neben Markt-ok verhindert Markt-ok', () => {
  const rows = [...altLeser, euler('DE', 'ok', {ok: 8, rep: 8}), euler('ALL', 'error', {err: 1, kind: 'adapter_aus', rep: 1})]
  assert.equal(V.captureState(rows, 'DE', NOW), 'unreachable')
  // Globale Euler-Ausfälle bleiben auch ohne Marktmeldung sichtbar.
  assert.equal(V.captureState([...altLeser, euler('ALL', 'error', {err: 1, kind: 'adapter_aus', rep: 1})], 'DE', NOW), 'unreachable')
  // ALL degraded (Teilabdeckung) neben Markt-ok: Markt bleibt ok (Entscheidung EULER-ABDECKUNG-1000 unveraendert)
  assert.equal(V.captureState([...altLeser, euler('DE', 'ok', {ok: 1}), euler('ALL', 'degraded', {err: 1, kind: 'teilabdeckung'})], 'DE', NOW), 'ok')
  // ALL ok neben Markt-ok bleibt ok (ALL behauptet nie ok, stoert aber auch nicht)
  assert.equal(V.captureState([...altLeser, euler('DE', 'ok', {ok: 1}), euler('ALL', 'ok', {ok: 1})], 'DE', NOW), 'ok')
})

test('Folgecommit 5bb924f (Pruefer A/B P3): Euler-Sperre ohne jeden Zeitstempel bleibt Sperre', () => {
  const wsOk = [{service: 'room_ws', market: 'DE', state: 'ok', lastSuccessAt: min(1), lastErrorAt: null, lastErrorKind: null, reportedAt: min(1)}]
  const row = {service: 'room_euler', market: 'DE', state: 'blocked', lastSuccessAt: null, lastErrorAt: null, lastErrorKind: 'euler_halt', reportedAt: null}
  assert.equal(V.captureState([...wsOk, row], 'DE', NOW), 'blocked')
})

test('Euler-Erfolg in der Zukunft ist kein gültiger Verbindungsnachweis', () => {
  const fut = {service: 'room_euler', market: 'DE', state: 'ok', lastSuccessAt: NOW + 10 * 3_600_000, lastErrorAt: null, lastErrorKind: null, reportedAt: NOW + 10 * 3_600_000}
  assert.equal(V.captureState([...altLeser, fut], 'DE', NOW), 'unreachable')
})

test('Globale Euler-Fehler bleiben neben einem alten Leserfehler sichtbar', () => {
  const ws = [{service: 'room_ws', market: 'DE', state: 'blocked', lastSuccessAt: null, lastErrorAt: min(40), lastErrorKind: 'tiktok_rejected_200', reportedAt: min(1)}]
  const rows = [...ws, euler('DE', 'ok', {ok: 50, rep: 50}), euler('ALL', 'error', {ok: 10, err: 1, kind: 'adapter_aus', rep: 1})]
  assert.equal(V.captureState(rows, 'DE', NOW), 'unreachable')
})

// Ohne Quelle bleibt die Erstanzeige für DE und FR gleich.

test('Die Erstmeldung bleibt auch bei frischen Daten des Altlesers korrekt', () => {
  const nurAlt = altLeser.filter((r) => r.market !== 'ALL')
  assert.equal(V.sourceState(nurAlt, 'room_ws', 'DE', NOW), 'stale')
  assert.equal(V.captureState(nurAlt, 'DE', NOW), 'not_connected')
  assert.equal(V.captureState(nurAlt, 'FR', NOW), 'not_connected')
  assert.equal(V.captureState(altLeser, 'DE', NOW), 'not_connected')
  const frisch = [{...nurAlt[0], lastSuccessAt: min(2), reportedAt: min(2)}]
  assert.equal(V.captureState(frisch, 'DE', NOW), 'not_connected')
  assert.equal(V.captureState([], 'DE', NOW), 'not_connected')
  assert.match(read('app/portal/admin/scouting/live/LiveBoard.tsx'), /s\.roomWs === "not_connected" \? "über Euler, noch nicht verbunden"/)
  assert.match(read('vendor/zoe-ui/src/supporter.js'), /t:'Raumdaten über Euler, noch nicht verbunden\.'/)
})
