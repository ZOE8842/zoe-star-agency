// Hotfix 7.0.1: backstage_extra mit Zahl-IDs, Unix-Zeiten und Zahl-Texten wird angenommen;
// verworfene Extras werden mit Pfad und Fehlerart gemeldet. Statische Pruefung.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const r = readFileSync(new URL('../app/api/sync/live-rooms/route.ts', import.meta.url), 'utf8')
test('Extras: tolerante Typen und Fehlermeldung ohne Inhalte', () => {
  assert.match(r, /const idText = z\.union\(\[z\.string\(\)\.max\(80\), z\.number\(\)\.int\(\)\]\)\.transform/)
  assert.match(r, /const epochToIso = \(v: number\) => new Date\(v < 1e12 \? v \* 1000 : v\)\.toISOString\(\)/)
  assert.ok(r.includes(String.raw`z.string().regex(/^-?\d+(\.\d+)?$/).transform(Number)`))
  assert.match(r, /extra_rejected: extraRejected/)
  assert.match(r, /issues: r\.error\.issues\.slice\(0, 10\)\.map\(\(i\) => \(\{ path: i\.path\.join\("\."\), code: i\.code \}\)\)/)
})
