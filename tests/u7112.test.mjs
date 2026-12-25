// Hotfix 7.1.12 · 0087 Blockfenster 9 Min. (App-Seite) und Auflösen unklarer Geräteversände.
// Aufruf: node --test tests/u7112.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

test('0087: App-Blockfenster 9 Min. wie die Datenbank, Stundenbudget unverändert', () => {
  const s = read('lib/sync/live-rooms.ts')
  assert.match(s, /export const FR_BLOCK_GAP_MS = 9 \* 60_000;/)
  assert.match(s, /export const BLOCK_GAP_MS = FR_BLOCK_GAP_MS;/)
  const m = read('supabase/migrations/0087_live_check_block_9min.sql')
  assert.match(m, /attempted_at > v_now - interval '9 minutes'/)
  assert.doesNotMatch(m, /10 minutes/)
  assert.match(m, /attempted_at > v_now - interval '1 hour'/)
  assert.match(read('supabase/rueckweg/0087_rueckweg.sql'), /interval '10 minutes'/)
})

test('7.1.12: Auflösen nur mit Admin-Sitzung, nur zwei Endzustände, Wochenbindung, kein Versand', () => {
  const a = read('app/portal/admin/planung/push-actions.ts')
  const i = a.indexOf('export async function deviceResolveAction')
  const j = a.indexOf('export async function', i + 10)
  const f = a.slice(i, j < 0 ? undefined : j)
  assert.match(f, /const sb = await guard\(\);/)                                   // requireAdmin + Live-Zugang
  assert.match(f, /status !== "zugestellt" && status !== "fehlgeschlagen"/)
  assert.match(f, /vorschauWoche !== week/)
  assert.match(f, /sb\.rpc\("push_admin_device_resolve"/)                          // Sitzungs-Client, nicht service_role
  assert.doesNotMatch(f, /push_send_request|SERVICE_ROLE/)
  // Codex-P2: unmittelbar vorher neu geprueft, nur ohne offenen/laufenden Auftrag
  assert.match(f, /const plan = await foldPlan\(sr, week, true\);/)
  assert.match(f, /if \(!plan\.klaeren\.some\(\(k\) => k\.creatorId === creatorId\)\)/)
  assert.ok(f.indexOf('plan.klaeren.some') < f.indexOf('push_admin_device_resolve'))
  assert.match(a, /KLAEREN\.has\(r\.device_status\) && r\.order_offen === false\)/)
  assert.match(a, /const KLAEREN = new Set\(\["unklar", "link_ausgestellt", "vorbereitet"\]\);/)
  const ui = read('app/portal/admin/planung/PushRunde.tsx')
  assert.match(ui, /deviceResolveAction\(k\.creatorId, st, klaer\.week, klaer\.previous\)/) // 7.1.13: eigener Bereich
  assert.match(ui, /if \(!confirm\(/)
  assert.match(ui, /Es wurde nichts gesendet\./)
})

test('7.1.13: Auflösen-Bereich unabhängig vom Fold-Plan; abgelaufene, vollständige Runde heißt "abgeschlossen"', () => {
  const a = read('app/portal/admin/planung/push-actions.ts')
  const i = a.indexOf('export async function deviceKlaerenAction')
  const f = a.slice(i, a.indexOf('export async function', i + 10))
  assert.ok(i > 0)
  assert.match(f, /const sb = await guard\(\);/)
  assert.doesNotMatch(f, /\.vollstaendig|rpc\("push_/)   // keine Wochenlisten-Pflicht, keine Aenderung
  const ui = read('app/portal/admin/planung/PushRunde.tsx')
  assert.match(ui, /disabled=\{busy \|\| !storageReady\}\s*\n\s*onClick=\{\(\) => openReview\(false\)/)
  assert.match(ui, /disabled=\{busy \|\| !storageReady\}\s*\n\s*onClick=\{\(\) => openReview\(true\)/)
  assert.match(ui, /\{klaer && klaer\.klaeren\.length > 0 && \(/)
  assert.match(ui, /deviceResolveAction\(k\.creatorId, st, klaer\.week, klaer\.previous\)/)
  assert.doesNotMatch(ui, /fold\.klaeren/)
  const page = read('app/portal/admin/planung/page.tsx')
  assert.match(page, /const closed = !!db && db\.rosterComplete && state === "veraltet" && now >= pushDeadline\(week\);/)
  assert.match(page, /lockedText: locked \? title \+/)
  assert.match(page, /closed \? "closed"/)
  assert.match(read('components/planung/PlanungStart.tsx'), /closed: "Runde abgeschlossen\. Die Abgabefrist ist abgelaufen\."/)
})
