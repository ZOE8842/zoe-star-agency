// Hotfix 7.0.1: backstage_extra mit Zahl-IDs, Unix-Zeiten und Zahl-Texten wird angenommen;
// verworfene Extras werden mit Pfad und Fehlerart gemeldet. Statische Pruefung.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const r = readFileSync(new URL('../app/api/sync/live-rooms/route.ts', import.meta.url), 'utf8')
test('Extras: tolerante Typen und Fehlermeldung ohne Inhalte', () => {
  assert.match(r, /const idText = z\.union\(\[z\.string\(\)\.max\(80\), z\.number\(\)\.int\(\)\]\)\.transform/)
  assert.match(r, /const epochToIso = \(v: number\) => new Date\(isEpochS\(v\) \? v \* 1000 : v\)\.toISOString\(\)/)
  assert.match(r, /isEpochS\(v\) \|\| isEpochMs\(v\)/)
  assert.ok(r.includes(String.raw`z.string().regex(/^-?\d{1,15}(\.\d{1,6})?$/).transform(Number).pipe(z.number().finite())`))
  assert.match(r, /"epoch out of range"/)
  assert.match(r, /market: m === "DE" \|\| m === "FR" \? m : null/)
  assert.match(r, /body\.extra_rejected = extraRejected/)
  assert.match(r, /KNOWN\.test\(String\(seg\)\) \? String\(seg\) : "\*"/)
})

test('Befund 02: Zeitraum-Grenzen duerfen in der Zukunft liegen, stage/items duerfen null sein', () => {
  assert.match(r, /period_start: periodTime, period_end: periodTime, update_time: opTime/)
  assert.match(r, /stage: z\.object\([\s\S]*?\)\.nullable\(\)\.optional\(\),/)
  assert.match(r, /\.max\(30\)\.nullable\(\)\.optional\(\)/)
  assert.match(r, /\.max\(10\)\.nullable\(\)\.optional\(\)/)
})
