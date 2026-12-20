// Push 1.2 · Tests für Wochenlink-Regeln, Berliner Kalendergrenzen, Portalpause-Ausnahme und Seitenaufbau
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')
async function load(p, replace = []) {
  const {stripTypeScriptTypes} = await import('node:module')
  let js = stripTypeScriptTypes(read(p))
  for (const [a, b] of replace) js = js.replace(a, b)
  return import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'))
}
const rules = () => load('lib/push/rules.ts')
const rulesUrl = async () => 'data:text/javascript;base64,' + Buffer.from((await import('node:module')).stripTypeScriptTypes(read('lib/push/rules.ts'))).toString('base64')
const time = async () => load('lib/push/time.ts', [['"./rules"', JSON.stringify(await rulesUrl())]])

test('LIVE-Start 15–10 Minuten vor dem Push, auch über Mitternacht', async () => {
  const r = await rules()
  assert.deepEqual(r.liveWindow('20:30', 0), {from: '20:15', fromDay: 0, to: '20:20', toDay: 0})
  assert.deepEqual(r.liveWindow('00:00', 0), {from: '23:45', fromDay: -1, to: '23:50', toDay: -1}) // Mi 00:00 -> Di 23:45–23:50
  assert.deepEqual(r.liveWindow('00:10', 4), {from: '23:55', fromDay: 3, to: '00:00', toDay: 4})   // So 00:10 -> Sa 23:55 bis So 00:00
})

test('Yang bekommt die Push-Zeit, sortiert, Format handle+TT.MM.JJJJ+HH:MM', async () => {
  const r = await rules()
  const lines = r.yangLines([{handle: 'bea', slots: ['21:00', '', '', '', '00:10']}, {handle: 'al', slots: ['21:00', '', '', '', '']}], '2026-12-30')
  assert.deepEqual(lines, ['al+30.12.2026+21:00', 'bea+30.12.2026+21:00', 'bea+03.01.2027+00:10'])
  assert.match(r.yangText(lines, '2026-12-30'), /^Hallo Yang/)
  assert.equal(r.yangText([], '2026-12-30'), '')
})

test('Eingaberegel wie push_slots_ok: 1–5 Zeiten ODER kein Push', async () => {
  const r = await rules()
  assert.equal(r.slotsOk('times', ['20:00', '', '', '', '']), true)
  assert.equal(r.slotsOk('no_push', ['', '', '', '', '']), true)
  assert.equal(r.slotsOk('times', ['', '', '', '', '']), false)
  assert.equal(r.slotsOk('no_push', ['20:00', '', '', '', '']), false)
  assert.equal(r.slotsOk('times', ['24:00', '', '', '', '']), false)
  assert.equal(r.slotsOk('times', []), false)
})

test('Frist als Berliner Kalendergrenze ohne feste Offsets (Winter, Sommer, Umstellung)', async () => {
  const t = await time()
  assert.equal(t.pushDeadline('2026-12-23').toISOString(), '2026-12-20T23:00:00.000Z')
  assert.equal(t.pushDeadline('2027-07-14').toISOString(), '2027-07-11T22:00:00.000Z')
  assert.equal(t.pushDeadline('2027-03-31').toISOString(), '2027-03-28T22:00:00.000Z')
  assert.equal(t.pushDeadline('2026-10-28').toISOString(), '2026-10-25T23:00:00.000Z') // Woche nach Umstellung auf Winterzeit
  // Planungswoche nach Berliner Kalendertag: Sa 19.12. 23:30 Berlin und So 20.12. -> Mi 23.12.
  assert.equal(t.testWeek(new Date('2026-12-19T22:30:00Z')), '2026-12-23')
  assert.equal(t.testWeek(new Date('2026-12-20T22:59:59Z')), '2026-12-23')
  assert.equal(t.berlinDate(new Date('2026-12-20T23:00:00Z')), '2026-12-21')
})

test('Portalpause: nur /api/push-link ist offen, keine Server Actions auf /push (Codex P1)', async () => {
  const w = await load('lib/portal-window.ts')
  assert.equal(w.classifyPaused('/api/push-link', false), 'open')
  assert.equal(w.classifyPaused('/api/push-linkx', false), 'admin')
  assert.equal(w.classifyPaused('/push', false), 'open')
  assert.equal(w.classifyPaused('/push', true), 'admin')
  assert.equal(w.classifyPaused('/portal/admin/planung', true), 'admin')
  assert.equal(w.classifyPaused('/', true), 'admin')
})

test('Wochenlink: Kennung nur im #-Teil, kein Index, kein Referrer, Speichern nur über Server', () => {
  const page = read('app/push/page.tsx'), comp = read('app/push/PushLink.tsx'), store = read('lib/push/store.ts')
  assert.match(page, /referrer: "no-referrer"/)
  assert.match(page, /index: false/)
  assert.match(comp, /location\.hash/)
  assert.doesNotMatch(comp, /searchParams|location\.search|"use server"/)
  // Kennung sofort aus der Adresse entfernen, Antworten zu alten Links verwerfen, nur /api/push-link
  // 1.9.4: Verlaufseintrag bekommt eine eigene Kennung (zoePushEntry), Adresse wird trotzdem auf den Pfad gekürzt
  assert.match(comp, /history\.replaceState\(\{ \.\.\.history\.state, zoePushEntry: entry \}, "", location\.pathname\)/)
  // 1.9.4: ein neuer Aufruf ohne #-Teil übernimmt keinen alten Link (nur derselbe Verlaufseintrag beim Neuladen)
  assert.match(comp, /saved\?\.entry === stateKey/)
  assert.match(comp, /if \(my !== seq\.current \|\| current\.current !== t\) return/)
  assert.match(comp, /fetch\("\/api\/push-link"/)
  // Sentry: Kennung aus URLs entfernen, keine Aufzeichnung auf /push
  const sentry = read('sentry.client.config.ts')
  assert.match(sentry, /scrubPush/)
  assert.match(sentry, /pathname === "\/push" \? \[\]/)
  // Bestätigung erst nach Serverantwort
  assert.match(comp, /if \(r\.ok\) \{[\s\S]*setStep\("saved"\)/)
  // Geheimnis wird gehasht, nie geloggt; Testprofile nie in Produktion
  assert.match(store, /hashToken\(token\)/)
  assert.doesNotMatch(store, /console\./)
  assert.match(store, /VERCEL_ENV !== "production" &&\s*\(process\.env\.VERCEL_ENV === "preview" \|\| process\.env\.ZOE_PUSH_TESTMODE === "1"\)/)
  // FR-Agentur gesperrt
  assert.match(store, /market_locked/)
})

test('Planungsseite: kein Abbruch, Zustände und gesperrte Aktionen', () => {
  const page = read('app/portal/admin/planung/page.tsx'), client = read('app/portal/admin/planung/PlanungClient.tsx')
  for (const s of ['fehlt', 'veraltet', 'leer', 'vollstaendig']) assert.match(page, new RegExp(s + ':'))
  assert.match(page, /Creator-Liste noch nicht verbunden/)
  assert.doesNotMatch(page, /ZOE_PLANUNG_SNAPSHOT fehlt/) // keine technischen Variablennamen in der Anzeige
  assert.match(client, /Erneut laden/)
  assert.match(client, /Formularvorschau/)
  const view = read('vendor/zoe-planung-1.0/src/view.js')
  assert.match(view, /ZOE-Patch P7/)
  assert.match(read('public/zoe-plan/zoe-plan.js'), /data\.locked&&\(a==='yang'\|\|a==='save'/)
})

test('Codex P2 (1.3): "kein Push" umschalten behält die Zeiten, gesendet werden bei Verzicht fünf leere Felder', () => {
  const f = read('components/planung/PushFields.tsx')
  assert.match(f, /change\(\{ skip: e\.target\.checked, times: value\.times \}\)/)
  assert.match(read('app/push/PushLink.tsx'), /const slots: Slots = skip \? EMPTY : times/)
})

test('Push 1.5: nach dem Absenden nur Bestätigung, Hinweis vorher, Testmodus gleiche Regel, Texte ohne Änderung', async () => {
  const comp = read('app/push/PushLink.tsx')
  assert.doesNotMatch(comp, /T\.edit/)
  assert.match(comp, /\{T\.final\}/)
  assert.match(comp, /r\.reason === "already_submitted"/)
  assert.match(read('lib/push/store.ts'), /if \(st\.decision\) return \{ ok: false, reason: "already_submitted"/)
  const dates = read('lib/push/dates.ts') + read('lib/planung/core.ts')
  assert.doesNotMatch(dates, /kannst du deine Zeiten über deinen persönlichen Link ändern|Du kannst sie bis dahin ändern|Tu peux modifier|değiştirebilirsin/)
  assert.match(read('supabase/migrations/0070_push_planung.sql'), /create trigger push_plan_slots_immutable before update or delete/)
})
