// Entscheidung Nesip E2 (22.12.2026): Rankings aus (Creator-Benachrichtigung, LIVE-FEST-Rangliste); Stiive-Ranking bleibt (PC-Aufgabe, nicht im Repo).
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync, existsSync} from 'node:fs'
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')

test('E2: notify-ranking sendet ohne RANKING_NOTIFY=an nichts (früher Ausstieg vor DB und Benachrichtigung)', () => {
  const s = read('app/api/cron/notify-ranking/route.ts')
  const gate = s.indexOf('process.env.RANKING_NOTIFY !== "an"')
  assert.ok(gate > 0)
  assert.ok(gate < s.indexOf('createClient('), 'Sperre vor jedem DB-Zugriff')
  assert.ok(gate < s.indexOf('createNotification({'), 'Sperre vor jeder Benachrichtigung')
})

test('E2: LIVE-FEST-Rangliste auf der Events-Seite aus (nur mit ZOE_EVENTS_LIVEFEST_RANGLISTE=an)', () => {
  const s = read('app/portal/admin/events-stand/page.tsx')
  assert.match(s, /process\.env\.ZOE_EVENTS_LIVEFEST_RANGLISTE !== "an"/)
  assert.match(s, /Rangliste ausgeschaltet/)
})

test('E2: /portal/rankings bleibt entfernt (Update 4)', () => {
  assert.equal(existsSync(new URL('../app/portal/rankings', import.meta.url)), false)
})
