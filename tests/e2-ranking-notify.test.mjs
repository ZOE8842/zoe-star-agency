// Hotfix 7.1.8.1 (Nesip E2, 22.12.2026: Rankings aus; F: kein Versand an Creator ohne Nesips Knopfdruck).
// Der Cron notify-ranking verschickt ohne RANKING_NOTIFY=an nichts. Aufruf: node --test tests/e2-ranking-notify.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')

test('E2: notify-ranking sendet ohne RANKING_NOTIFY=an nichts (Ausstieg vor DB und Benachrichtigung)', () => {
  const s = read('app/api/cron/notify-ranking/route.ts')
  const gate = s.indexOf('process.env.RANKING_NOTIFY !== "an"')
  assert.ok(gate > 0)
  assert.ok(gate > s.indexOf('const denied = checkCronAuth(req);'), 'Cron-Schutz bleibt zuerst')
  assert.ok(gate < s.indexOf('createClient('), 'Sperre vor jedem DB-Zugriff')
  assert.ok(gate < s.indexOf('createNotification({'), 'Sperre vor jeder Benachrichtigung')
  assert.match(s, /return NextResponse\.json\(\{ ok: true, sent: 0, skipped: "E2: Rankings aus" \}\);/)
})
