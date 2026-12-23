// Zeitmessung in zoeQueryData (Oberchat 23.12., Befund "Meine Creator erst nach Wartehinweis"):
// je Abschnitt nur fester Name und Dauer, keine Handles, IDs oder Inhalte.
// Aufruf: node --test tests/zoe-zeitmessung.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const Z = await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(read('lib/zoe-ui/zeitmessung.ts'))).toString('base64'))

test('Zeitmesser: feste Abschnittsnamen, gerundete Dauern, Gesamtzeit', () => {
  let t = 1000
  const z = Z.zeitmesser(() => t)
  t += 812.4; z.mark('basis')
  t += 3.6; z.mark('auffrischen')
  t += 12000.2; z.mark('seite')
  assert.equal(z.zeile('own', 'DE'), 'zoe-zeit view=own market=DE basis=812ms auffrischen=4ms seite=12000ms gesamt=12816ms')
})

test('Zeitmesser: unbekannte Abschnittsnamen und fremde view/market-Werte gelangen nie in die Zeile', () => {
  let t = 0
  const z = Z.zeitmesser(() => t)
  t += 5; z.mark('@anna 7001')
  t += 5; z.mark('basis')
  const zeile = z.zeile('own<script>', 'sec_uid123')
  assert.equal(zeile, 'zoe-zeit view=? market=? basis=5ms gesamt=10ms')
  assert.ok(!/anna|7001|sec_uid|script/.test(zeile))
})

test('Zeitmesser: ohne performance.now (NaN) keine Zahlen erfinden', () => {
  const z = Z.zeitmesser(() => Number.NaN)
  z.mark('basis')
  assert.equal(z.zeile('live', 'FR'), 'zoe-zeit view=live market=FR basis=?ms gesamt=?ms')
})

test('zoeQueryData: misst alle Abschnitte und schreibt genau eine Zeile im finally (auch bei frueher Rueckgabe)', () => {
  const SRV = read('lib/zoe-ui/server.ts')
  assert.match(SRV, /import \{ zeitmesser, type Zeitmesser \} from "\.\/zeitmessung";/)
  assert.match(SRV, /const zeit = zeitmesser\(\);\n  try \{\n    return await zoeQueryDataInner\(sb, req, now, viewer, zeit\);\n  \} finally \{\n    console\.info\(zeit\.zeile\(req\.view, req\.market\)\);\n  \}/)
  for (const name of ['basis', 'auffrischen', 'tageswert', 'aufbau', 'zusatz', 'seite', 'monat'])
    assert.match(SRV, new RegExp(`zeit\\.mark\\("${name}"\\);`), name)
})
