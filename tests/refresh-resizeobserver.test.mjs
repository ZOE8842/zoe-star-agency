// Pruefer B P3 (25.12.): RefreshButton darf in Browsern ohne ResizeObserver nicht werfen.
// Aufruf: node --test tests/refresh-resizeobserver.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const src = readFileSync(new URL('../components/zoe-ui/RefreshButton.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

test('RefreshButton: ResizeObserver nur nach Pruefung auf Vorhandensein, sonst Rueckfall auf resize', () => {
  const pruef = src.indexOf('typeof ResizeObserver === "undefined"')
  const neu = src.indexOf('new ResizeObserver(')
  assert.ok(pruef > 0, 'Pruefung fehlt')
  assert.ok(neu > pruef, 'ResizeObserver wird vor der Pruefung erzeugt')
  const zweig = src.slice(pruef, neu)
  assert.match(zweig, /addEventListener\("resize", measure\)/)
  assert.match(zweig, /removeEventListener\("resize", measure\)/)
})
