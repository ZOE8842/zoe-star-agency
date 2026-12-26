// Pruefer B P3 (25.12.): RefreshButton darf in Browsern ohne ResizeObserver nicht werfen.
// Aufruf: node --test tests/refresh-resizeobserver.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const src = readFileSync(new URL('../components/zoe-ui/RefreshButton.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

test('RefreshButton: ResizeObserver nur nach Pruefung auf Vorhandensein, sonst Rueckfall auf resize', () => {
  // Vorschlag 26.12. (Statusmeldung im Fluss): die Kopfhoehen-Messung entfaellt. Gibt es wieder einen
  // ResizeObserver, muss er weiter nur nach der Pruefung auf Vorhandensein erzeugt werden.
  const neu = src.indexOf('new ResizeObserver(')
  if (neu < 0) {
    assert.doesNotMatch(src, /position:"fixed"/, 'Statusmeldung schwebt nicht mehr')
    assert.match(src, /data-refresh-status/)
    return
  }
  const pruef = src.indexOf('typeof ResizeObserver === "undefined"')
  assert.ok(pruef > 0 && neu > pruef, 'ResizeObserver wird vor der Pruefung erzeugt')
})
