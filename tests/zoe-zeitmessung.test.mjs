// Zeitmessung in zoeQueryData (Oberchat 23.12., Befund "Meine Creator erst nach Wartehinweis"):
// je Abschnitt nur fester Name und Dauer, keine Handles, IDs, Inhalte, auch kein view/market (Codex P2).
// Aufruf: node --test tests/zoe-zeitmessung.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const Z = await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(read('lib/zoe-ui/zeitmessung.ts'))).toString('base64'))

test('Zeitmesser: feste Abschnittsnamen, gerundete Dauern, rest und Gesamtzeit', () => {
  let t = 1000
  const z = Z.zeitmesser(() => t)
  t += 812.4; z.mark('basis')
  t += 3.6; z.mark('auffrischen')
  t += 12000.2; z.mark('seite')
  t += 50; // Aufbereitung nach der letzten Marke
  assert.equal(z.zeile(), 'zoe-zeit basis=812ms auffrischen=4ms seite=12000ms rest=50ms gesamt=12866ms')
})

test('Zeitmesser: unbekannte Abschnittsnamen gelangen nie in die Zeile', () => {
  let t = 0
  const z = Z.zeitmesser(() => t)
  t += 5; z.mark('@anna 7001')
  t += 5; z.mark('basis')
  const zeile = z.zeile()
  assert.equal(zeile, 'zoe-zeit basis=10ms rest=0ms gesamt=10ms')
  assert.ok(!/anna|7001|view|market/.test(zeile))
})

test('Zeitmesser: ohne performance.now (NaN) keine Zahlen erfinden', () => {
  const z = Z.zeitmesser(() => Number.NaN)
  z.mark('basis')
  assert.equal(z.zeile(), 'zoe-zeit basis=?ms rest=?ms gesamt=?ms')
})

test('mitZeitmessung: Rueckgabe unveraendert, genau eine Zeile', async () => {
  const zeilen = []
  const wert = {ok: true, data: {items: []}}
  const r = await Z.mitZeitmessung(async (zeit) => { zeit.mark('basis'); return wert }, (z) => zeilen.push(z), () => 0)
  assert.equal(r, wert)
  assert.deepEqual(zeilen, ['zoe-zeit basis=0ms rest=0ms gesamt=0ms kalt=1'])
})

test('mitZeitmessung: Fehler wird unveraendert weitergeworfen, Zeile trotzdem genau einmal (mit abgebrochenem rest)', async () => {
  const zeilen = []
  const fehler = new Error('kaputt')
  let t = 0
  await assert.rejects(Z.mitZeitmessung(async (zeit) => { t += 7; zeit.mark('basis'); t += 3; throw fehler }, (z) => zeilen.push(z), () => t),
    (e) => e === fehler)
  assert.deepEqual(zeilen, ['zoe-zeit basis=7ms rest=3ms gesamt=10ms kalt=0'])
  assert.ok(!zeilen[0].includes('kaputt'), 'kein Fehlertext im Log')
})

test('mitZeitmessung: wirft die Logausgabe, bleibt Rueckgabe bzw. urspruenglicher Fehler erhalten (Codex P2)', async () => {
  const kaputtesLog = () => { throw new Error('log weg') }
  assert.equal(await Z.mitZeitmessung(async () => 42, kaputtesLog, () => 0), 42)
  const fehler = new Error('original')
  await assert.rejects(Z.mitZeitmessung(async () => { throw fehler }, kaputtesLog, () => 0), (e) => e === fehler)
})

test('zoeQueryData: laeuft ueber mitZeitmessung, alle Abschnitte markiert', () => {
  const SRV = read('lib/zoe-ui/server.ts')
  assert.match(SRV, /import \{ mitZeitmessung, type Zeitmesser \} from "\.\/zeitmessung";/)
  assert.match(SRV, /return mitZeitmessung\(\(zeit\) => zoeQueryDataInner\(sb, req, now, viewer, zeit\)\);/)
  for (const name of ['basis', 'auffrischen', 'tageswert', 'aufbau', 'zusatz', 'seite', 'karten', 'monat'])
    assert.match(SRV, new RegExp(`zeit\\.mark\\("${name}"\\);`), name)
})

test('KARTENHISTORIE (00, 25.12.): Abschnitt "karten" zwischen "seite" und "monat", als fester Name gezaehlt', () => {
  const SRV = read('lib/zoe-ui/server.ts')
  const i = (n) => SRV.indexOf(`zeit.mark("${n}")`)
  assert.ok(i('seite') > 0 && i('seite') < i('karten') && i('karten') < i('monat'))
  assert.ok(SRV.indexOf('cardHistory = await Promise.race') < i('karten'), 'Kartenweg liegt im Abschnitt karten')
  let t = 0
  const z = Z.zeitmesser(() => t)
  t += 5; z.mark('seite'); t += 2000; z.mark('karten'); t += 7; z.mark('monat')
  assert.equal(z.zeile(), 'zoe-zeit seite=5ms karten=2000ms monat=7ms rest=0ms gesamt=2012ms')
})

test('KALTSTART (Pruefer B P2, 25.12.): erste Zeile je Server-Instanz kalt=1, danach kalt=0, sonst nichts Neues', async () => {
  // frische Modulinstanz (eigene data-URL), damit kein frueherer Test den Merker schon verbraucht hat
  const F = await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(read('lib/zoe-ui/zeitmessung.ts')) + '\n// frisch').toString('base64'))
  const zeilen = []
  const t = () => 0
  await F.mitZeitmessung(async () => 1, (z) => zeilen.push(z), t)
  await F.mitZeitmessung(async () => 2, (z) => zeilen.push(z), t)
  await F.mitZeitmessung(async () => { throw new Error('x') }, (z) => zeilen.push(z), t).catch(() => {})
  assert.deepEqual(zeilen, ['zoe-zeit rest=0ms gesamt=0ms kalt=1', 'zoe-zeit rest=0ms gesamt=0ms kalt=0', 'zoe-zeit rest=0ms gesamt=0ms kalt=0'])
})
