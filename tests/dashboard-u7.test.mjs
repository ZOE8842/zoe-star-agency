// Update 7 · Dashboard "Heute": Fokus-Regeln, Anreiz-Berechnung, Glocken-Übersetzung, Lead-Liste,
// Tageskennzahlen und Escaping aller Fremdtexte. Synthetische Testdaten, kein Netz, keine Datenbank.
// Aufruf: node --test tests/dashboard-u7.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import vm from 'node:vm'

const load = async (p) => {
  const js = stripTypeScriptTypes(readFileSync(new URL('../' + p, import.meta.url), 'utf8')).replace(/^import .*$/gm, '')
  return import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'))
}
const F = await load('lib/heute/fokus.ts')
const H = await load('lib/zoe-ui/heute.ts')
const D = await load('lib/zoe-ui/day-value.ts')

// Berlin: Di 22.12.2026 12:00 (Winterzeit, UTC+1)
const TUE = Date.parse('2026-12-22T11:00:00Z')
const base = (over = {}) => ({now: TUE, market: 'DE', review: null, notices: null, scoutLive: null, abnormal: null, supporter: null,
  pushesToday: null, pushOpen: null, academy: null, events: null, incentive: null, ...over})
const keys = (t) => t.map((x) => x.key)

test('Fokus: fehlende Quelle = keine Aufgabe, 0 = keine Aufgabe', () => {
  assert.deepEqual(F.focusTasks(base()), [])
  assert.deepEqual(F.focusTasks(base({review: {count: 0, at: TUE}, notices: {unread: 0, at: TUE}, scoutLive: 0, supporter: 0, academy: 0})), [])
})

test('Fokus: tägliche Auslöser mit Zahl, nach Dringlichkeit sortiert, ohne Versand', () => {
  const t = F.focusTasks(base({review: {count: 3, at: TUE}, notices: {unread: 2, at: TUE}, scoutLive: 4, abnormal: {total: 1, at: TUE},
    supporter: 2, academy: 5, events: [{title: 'Fest', startAt: TUE + 30 * 3600_000}, {title: 'Später', startAt: TUE + 72 * 3600_000}]}))
  assert.deepEqual(keys(t), ['supporter', 'scouting', 'events', 'bewerbungen', 'achtung', 'nachrichten', 'akademie'])
  assert.equal(t.find((x) => x.key === 'events').value, 1)
  for (const x of t) assert.ok(x.action && !/send|versand/i.test(x.action), x.key)
})

test('Fokus: alter Backstage-Stand (> 24 Std.) löst nichts aus', () => {
  const old = TUE - 25 * 3600_000
  assert.deepEqual(F.focusTasks(base({review: {count: 3, at: old}, notices: {unread: 2, at: old}, abnormal: {total: 1, at: old}})), [])
})

test('Fokus: Pushes heute nur DE und nur Mi–So', () => {
  assert.deepEqual(keys(F.focusTasks(base({pushesToday: 4}))), []) // Dienstag
  const wed = Date.parse('2026-12-23T11:00:00Z')
  assert.deepEqual(keys(F.focusTasks(base({now: wed, pushesToday: 4}))), ['pushes'])
  assert.deepEqual(keys(F.focusTasks(base({now: wed, market: 'FR', pushesToday: 4}))), [])
})

test('Fokus: Wochentage Berlin (Mo, Sa, So mit Frist 24:00) und Monatsanfang/-ende', () => {
  const mon = Date.parse('2026-12-21T09:00:00Z')
  assert.deepEqual(keys(F.focusTasks(base({now: mon, pushOpen: {open: 3, deadlineAt: null}}))).sort(), ['geschenkegalerie', 'push-fehlend', 'yang'])
  assert.deepEqual(keys(F.focusTasks(base({now: mon, market: 'FR'}))), [])
  const sat = Date.parse('2026-12-26T09:00:00Z')
  assert.deepEqual(keys(F.focusTasks(base({now: sat}))), ['push-anfragen'])
  const sun = Date.parse('2026-12-27T09:00:00Z')
  const s = F.focusTasks(base({now: sun, pushOpen: {open: 2, deadlineAt: null}}))
  assert.deepEqual(keys(s), ['push-ruecklauf'])
  assert.equal(s[0].value, 2)
  assert.match(s[0].due, /24:00/)
  assert.equal(new Date(s[0].dueAt).toISOString(), '2026-12-27T23:00:00.000Z')
  // 1. Januar 2027 (Fr): Monatsabschluss; 30.12.: Endspurt
  assert.ok(keys(F.focusTasks(base({now: Date.parse('2027-01-01T10:00:00Z')}))).includes('monatsabschluss'))
  assert.ok(keys(F.focusTasks(base({now: Date.parse('2026-12-30T10:00:00Z'), market: 'FR'}))).includes('endspurt'))
})

for (const [season, moments, end] of [
  ['Sommerzeit', ['2026-03-28T23:00:00.123Z', '2026-03-29T00:59:59Z', '2026-03-29T01:00:00Z'], '2026-03-29T22:00:00Z'],
  ['Winterzeit', ['2026-10-24T22:00:00.123Z', '2026-10-25T00:30:00Z', '2026-10-25T01:30:00Z'], '2026-10-25T23:00:00Z'],
]) test('Fokus: unveränderte Sonntagsfrist vor und nach Wechsel auf ' + season, () => {
  for (const iso of moments) {
    const now = Date.parse(iso)
    const tasks = F.focusTasks(base({ now, pushesToday: 2 }))
    for (const key of ['push-ruecklauf', 'pushes'])
      assert.equal(tasks.find(t => t.key === key).dueAt, Date.parse(end), iso + ' ' + key)
  }
})

test('Fokus: Frist innerhalb 24 Std. steht oben, Berliner Tag stimmt um Mitternacht', () => {
  const sun = Date.parse('2026-12-27T09:00:00Z')
  const t = F.focusTasks(base({now: sun, supporter: 1, pushOpen: {open: 1, deadlineAt: null}}))
  assert.equal(t[0].key, 'push-ruecklauf')
  // 23:30 UTC am 22.12. ist in Berlin schon der 23.12.
  assert.equal(F.berlinDay(Date.parse('2026-12-22T23:30:00Z')).day, '2026-12-23')
  assert.equal(F.doneKey('v1', 'DE', '2026-12-22', 'bewerbungen'), 'zoe.fokus.done.v1:v1:DE:2026-12-22:bewerbungen')
})

test('Anreize: Rest nie negativ, Fortschritt bei 100 % begrenzt, kein Fortschritt ohne Ziel', () => {
  assert.deepEqual(H.progress(50, 200), {rest: 150, pct: 25})
  assert.deepEqual(H.progress(300, 200), {rest: 0, pct: 100})
  assert.deepEqual(H.progress(50, null), {rest: null, pct: null})
  assert.deepEqual(H.progress(50, 0), {rest: null, pct: null})
  assert.deepEqual(H.progress(null, 100), {rest: null, pct: null})
  const rows = H.incentiveRows({bonus_usd: 1900, valid_live_rate: 0.36, total_diamonds: 17_000_000,
    last_month: {total_diamonds: 27_300_000}, stage: {current: 1, list: [{name: 'A', target_usd: 1000}, {name: 'B', target_usd: 2500}]}})
  const s = rows.find((r) => r.key === 'stufe'), a = rows.find((r) => r.key === 'aktivitaet'), i = rows.find((r) => r.key === 'inkrementell')
  assert.equal(s.ziel, 2500); assert.equal(s.rest, 600); assert.equal(s.pct, 76)
  assert.equal(a.ist, 36); assert.equal(a.pct, null); assert.equal(a.ziel, null)
  assert.equal(i.rest, 10_300_000); assert.equal(i.pct, 62.3)
  // alle Stufen erreicht: Rest 0, 100 %
  const top = H.incentiveRows({bonus_usd: 9000, stage: {list: [{target_usd: 1000}, {target_usd: 2500}]}})[0]
  assert.equal(top.rest, 0); assert.equal(top.pct, 100)
  // fehlende Quelle: null, nie 0
  const none = H.incentiveRows({})
  for (const r of none) { assert.equal(r.ist, null); assert.equal(r.pct, null) }
})

test('Glocke: feste deutsche Texte je template_id/type, Unbekanntes im Original mit Kennzeichen', () => {
  const table = {'template:T1': 'Neue Bewerbung', 'type:sys': 'Systemhinweis'}
  const a = H.translateNotice({id: '1', template_id: 'T1', type: 'x', text: 'You have a new applicant'}, table)
  assert.equal(a.text, 'Neue Bewerbung'); assert.equal(a.translated, true); assert.equal(a.original, 'You have a new applicant')
  assert.equal(H.translateNotice({id: '2', type: 'sys', text: 'raw'}, table).text, 'Systemhinweis')
  const u = H.translateNotice({id: '3', type: 'other', template_id: 'T9', text: 'Original <b>Text</b>'}, table)
  assert.equal(u.translated, false); assert.equal(u.text, 'Original <b>Text</b>')
  assert.equal(H.translateNotice({id: '4', type: 'toString', text: 'x'}, table).translated, false) // kein Prototyp-Treffer
  assert.equal(H.translateNotice({text: 'ohne id'}), null)
})

test('Backstage-Extras: "Zur Überprüfung" = item_key 4, Namen neueste zuerst, fehlend = null', () => {
  const now = Date.parse('2026-12-22T11:00:00Z')
  const x = H.readExtras({scraped_at: '2026-12-22T10:55:00Z', payload: {
    review: {items: [{item_key: 1, count: 9}, {item_key: 4, count: 3}], applicants: {scraped_at: '2026-12-22T10:50:00Z', items: [
      {handle: 'alt', applied_at: '2026-12-20T10:00:00Z'}, {handle: '@Neu', applied_at: '2026-12-22T09:00:00Z'}, {handle: 'bö<se>', applied_at: null}]}},
    notices: {total: 5, unread: 2, items: [{id: 'n1', type: 'x', text: 'hi'}]},
    abnormal: {relationship_expiring: 1, irregular_decrease: null, audience_and_revenue: 2}}}, now)
  assert.equal(x.review, 3)
  assert.deepEqual(x.applicants.map((a) => a.handle), ['neu', 'alt'])
  assert.equal(x.notices.unread, 2)
  // Codex-P2: ein unbekannter Teilwert -> keine Gesamtsumme (keine Scheinsumme bis hin zu 0)
  assert.equal(x.abnormal.total, null)
  assert.equal(x.abnormal.expiring, 1)
  assert.equal(x.incentive, null)
  assert.equal(x.stale, false)
  const y = H.readExtras({scraped_at: '2026-12-22T08:00:00Z', payload: {review: {items: [{item_key: 1, count: 9}]}}}, now)
  assert.equal(y.review, null)
  assert.equal(y.stale, true)
  assert.equal(y.notices, null)
  assert.equal(H.readExtras(null, now), null)
})

test('Lead-Liste: "nicht mehr in Backstage" nur bei last_seen vor dem letzten Komplettlauf', () => {
  assert.equal(H.isGone('2026-12-21T10:00:00Z', '2026-12-22T10:00:00Z'), true)
  assert.equal(H.isGone('2026-12-22T10:00:00Z', '2026-12-22T10:00:00Z'), false)
  assert.equal(H.isGone('2026-12-21T10:00:00Z', null), false)
  const v = H.leadView({handle: 'anna.b', applied_at: '2026-12-20T10:00:00Z', invite_check_status: 1, has_joined_agency: 0, is_applied: 1,
    first_seen_at: '2026-12-20T10:00:00Z', last_seen_at: '2026-12-21T10:00:00Z'}, '2026-12-22T10:00:00Z')
  assert.equal(v.gone, true); assert.equal(v.joined, false); assert.equal(v.applied, true)
  assert.equal(v.profileUrl, 'https://www.tiktok.com/@anna.b')
  assert.equal(H.leadView({handle: 'x"onmouseover', first_seen_at: '', last_seen_at: ''}, null), null)
  assert.equal(H.profileUrl('<script>'), '')
  assert.equal(H.cleanSearch("@An%na'_;--"), 'anna_')
})

test('Tageskennzahlen: nur bekannte Kennungen, Quote ≤ 1 als Anteil, > 1 als Prozent', () => {
  const ind = D.dayIndicators({
    agency_income_diamond_cnt_f0d0htn: {value: 275000, same_period: 166000, change_pct: 65.6},
    agency_live_ucnt_f0d0htn: {value: 34, same_period: 30, change_pct: 13.3},
    agency_live_rate_f0d0htn: {value: 0.333, same_period: 0.4, change_pct: -16.7},
    agency_valid_live_rate_f0d0htn: {value: 36.5, same_period: null, change_pct: null},
    agency_new_increase_anchor_ucnt_f0d0htn: {value: -1},
    agency_live_ucnt_f0d0htn_v2: {value: 99},
    __proto__x: {value: 1},
  })
  assert.deepEqual(ind.map((i) => i.key), ['agency_income_diamond_cnt_f0d0htn', 'agency_live_ucnt_f0d0htn', 'agency_new_increase_anchor_ucnt_f0d0htn', 'agency_live_rate_f0d0htn', 'agency_valid_live_rate_f0d0htn'])
  assert.equal(ind[0].heroOnly, true)
  assert.equal(ind.find((i) => i.key === 'agency_live_rate_f0d0htn').value, 33.3)
  assert.equal(ind.find((i) => i.key === 'agency_live_rate_f0d0htn').changePct, -16.7)
  assert.equal(ind.find((i) => i.key === 'agency_valid_live_rate_f0d0htn').value, 36.5)
  assert.equal(ind.find((i) => i.key === 'agency_new_increase_anchor_ucnt_f0d0htn').value, null)
  assert.deepEqual(D.dayIndicators(null), [])
})

// ── Oberfläche: Escaping aller Fremdtexte, Reihenfolge, Ausblenden ─────────
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const settle = () => new Promise((r) => setImmediate(r))
const EVIL = '<img src=x onerror=alert(1)>'
function heute(over = {}) {
  return {
    day: '2026-12-22', viewer: 'testviewer',
    indicators: {state: 'ok', at: TUE, items: [{key: 'k', label: 'Creator LIVE' + EVIL, value: 34, unit: 'count', same: 30, changePct: 13.3, heroOnly: false}]},
    extras: {state: 'ok', data: {at: TUE, stale: false, review: 3, applicants: [{handle: 'a' + EVIL, appliedAt: TUE}], applicantsAt: TUE,
      notices: {total: 4, unread: 2, items: [{id: '1', text: EVIL, translated: false, original: null, linkText: EVIL, at: TUE}]},
      abnormal: {total: 1, expiring: 1, decrease: null, audience: null},
      incentive: {at: TUE, periodEnd: null, fresh: true, rows: [{key: 'stufe', label: 'Stufe' + EVIL, unit: 'usd', ist: 1900, ziel: 2500, rest: 600, pct: 76, note: EVIL}]}}},
    leads: {state: 'ok', total: 120, fullAt: TUE},
    focus: [{key: 'events', title: 'Event' + EVIL, value: 1, unit: EVIL, due: 'Start ' + EVIL, dueAt: null, prio: 30, action: '/portal/admin/events', actionLabel: 'Zu den Events'},
      {key: 'bewerbungen', title: 'Bewerbungen prüfen', value: 3, unit: 'zur Überprüfung', due: 'heute', dueAt: null, prio: 40, action: 'leads', actionLabel: 'Alle ansehen'},
      {key: 'boese', title: 'x', value: null, unit: '', due: '', dueAt: null, prio: 99, action: 'javascript:alert(1)', actionLabel: EVIL}],
    ...over,
  }
}
async function mountUI(h, leadsImpl, timers = {}) {
  const nodes = {}, handlers = {}, storage = new Map()
  const lookup = (key) => nodes[key] ??= {after() {}, dataset: {}, innerHTML: '', addEventListener() {}, querySelectorAll() { return [] }, querySelector() { return null }, classList: {toggle() {}, remove() {}, add() {}}}
  nodes.dialog = {open: false, className: '', innerHTML: '', dataset: {}, scrollTop: 0, addEventListener() {}, showModal() { this.open = true }, close() { this.open = false },
    querySelector(s) { return s === '#u7-leadlist' && this.innerHTML.includes('u7-leadlist') ? (nodes.leadlist ??= {innerHTML: ''}) : null }}
  const root = {querySelector: lookup, addEventListener: (k, fn) => handlers[k] = fn}
  const store = {getItem: (k) => storage.get(k), setItem: (k, v) => storage.set(k, v)}
  const window = {sessionStorage: store, localStorage: store, location: {assign() {}}, scrollTo() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() {}}
  const ctx = vm.createContext({window, AbortController, Event, setInterval() {}, clearInterval() {}, setTimeout: (f, ms) => { /* Nr. 29: die 30-s-Abfragefrist nicht sofort auslösen */ if (!(ms >= 30000)) f(); return 0 }, clearTimeout() {}, ...timers})
  vm.runInContext(read('public/zoe-ui/zoe.js'), ctx)
  const calls = []
  const query = async (args) => { calls.push(args); return {total: 0, items: [], counts: {own: 0, live: 2, mine: 0, watch: 0}, summary: {asOf: 'Test'}, heute: h} }
  window.ZoeUI.mount({shadowRoot: root}, {query, decide() {}, ...(leadsImpl ? {leads: leadsImpl} : {})}, {start: 'today', market: 'DE'})
  await settle()
  const click = async (a, k, i) => {
    const button = {dataset: {a, ...(k !== undefined ? {k} : {}), ...(i !== undefined ? {i:String(i)} : {})}, closest() { return null }, setAttribute() {}}
    handlers.click({target: {closest: () => button}})
    await settle(); await settle()
  }
  return {body: () => lookup('#body').innerHTML, dialog: nodes.dialog, nodes, click, storage, calls, input: handlers.input}
}

test('Lead-Frist: Zeitablauf, manueller Neuversuch, Suchwechsel und Schliessen', async () => {
  const timers = new Map(), requests = []
  const ui = await mountUI(heute(), input => new Promise(resolve => requests.push({input, resolve})), {
    setTimeout(fn, ms) { timers.set(fn, ms); return fn },
    clearTimeout(fn) { timers.delete(fn) },
  })
  const expire = async ms => {
    const found = [...timers].filter(([,delay]) => delay === ms)
    assert.equal(found.length, 1)
    const fn = found[0][0]
    timers.delete(fn)
    fn()
    await settle()
  }
  await ui.click('leads')
  await expire(30000)
  assert.equal(requests.length, 1)
  assert.equal(requests[0].input.signal.aborted, true)
  assert.match(ui.nodes.leadlist.innerHTML, /leads-retry/)
  assert.doesNotMatch(ui.nodes.leadlist.innerHTML, /Keine Treffer|Keine Leads/)
  await ui.click('leads-retry')
  assert.equal(requests.length, 2)
  const result = handle => ({page: 0, pageSize: 50, total: 1, items: [{handle}]})
  requests[1].resolve(result('neu'))
  await settle()
  requests[0].resolve(result('alt'))
  await settle()
  assert.match(ui.nodes.leadlist.innerHTML, /@neu/)
  assert.ok(![...timers.values()].includes(30000))
  ui.input({target: {id: 'leadfind', value: 'a'}})
  await expire(250)
  ui.input({target: {id: 'leadfind', value: 'ab'}})
  assert.equal(requests[2].input.signal.aborted, true)
  await expire(250)
  assert.equal(requests[3].input.search, 'ab')
  await ui.click('close')
  assert.equal(requests[3].input.signal.aborted, true)
  assert.ok(![...timers.values()].includes(30000))
})

test('UI: Reihenfolge der sechs Bereiche und dash-Abfrage nur für das Dashboard', async () => {
  const ui = await mountUI(heute())
  assert.equal(ui.calls[0].dash, true)
  const b = ui.body()
  const pos = ['u7-metrics', 'u7-anreize', 'u7-live', 'u7-fokus', 'u7-backstage', 'u7-scout'].map((id) => [id, Number(new RegExp('id="' + id + '" style="order:(\\d)"').exec(b)?.[1])])
  assert.deepEqual(pos.map((p) => p[1]), [1, 2, 3, 4, 5, 6])
  assert.match(b, /data-a="go-own">Jetzt LIVE/)
  assert.match(b, /Weitere \(2\)/) // "boese" hat keine gültige Aktion: bleibt sichtbar, aber ohne Knopf
  assert.doesNotMatch(b, /data-a="javascript/)
})

test('UI: alle Fremdtexte escaped (Dashboard, Glocke, Leads), keine fremden Aktionen', async () => {
  const lead = {handle: 'anna', appliedAt: TUE, firstSeen: TUE, lastSeen: TUE, gone: true, joined: null, applied: true, inviteStatus: 1, profileUrl: 'javascript:alert(1)'}
  const ui = await mountUI(heute(), async () => ({ok: true, total: 51, page: 0, pageSize: 50, fullAt: TUE, items: [lead]}))
  const b = ui.body()
  assert.doesNotMatch(b, /<img/)
  assert.match(b, /&lt;img src=x onerror=alert\(1\)&gt;/)
  assert.doesNotMatch(b, /javascript:/)
  await ui.click('notices')
  assert.doesNotMatch(ui.dialog.innerHTML, /<img/)
  assert.match(ui.dialog.innerHTML, /nicht übersetzt/)
  await ui.click('leads')
  assert.match(ui.dialog.className, /u7-leads/)
  const listHtml = ui.dialog.innerHTML + (ui.nodes.leadlist?.innerHTML ?? '')
  assert.match(listHtml, /nicht mehr in Backstage/)
  assert.match(listHtml, /leads-next/)
  await ui.click('lead', '0')
  assert.doesNotMatch(ui.dialog.innerHTML, /javascript:/)
  assert.match(ui.dialog.innerHTML, /Kein gültiger Profil-Link/)
})

test('UI: "Profil öffnen" nur auf https://www.tiktok.com/@handle, extern', async () => {
  const lead = {handle: 'anna', appliedAt: null, firstSeen: TUE, lastSeen: TUE, gone: false, joined: true, applied: null, inviteStatus: null, profileUrl: 'https://www.tiktok.com/@anna'}
  const ui = await mountUI(heute(), async () => ({ok: true, total: 1, page: 0, pageSize: 50, fullAt: null, items: [lead]}))
  await ui.click('leads')
  await ui.click('lead', '0')
  assert.match(ui.dialog.innerHTML, /href="https:\/\/www\.tiktok\.com\/@anna" target="_blank" rel="noopener noreferrer"/)
})

test('UI: Eventstand nur ausblenden und wieder einblenden, nie als erledigt speichern', async () => {
  const ui = await mountUI(heute())
  assert.match(ui.body(), /Event&lt;img/)
  await ui.click('fokus-hide', 'events', 0)
  assert.equal(ui.storage.has('zoe.fokus.done.v1:testviewer:DE:2026-12-22:events'), false)
  assert.doesNotMatch(ui.body(), /data-a="fokus-hide" data-k="events"|als erledigt markieren/)
  assert.match(ui.body(), /Event&lt;img[^<]* wieder einblenden/)
  assert.match(ui.body(), /Bewerbungen prüfen/)
  await ui.click('fokus-restore', 'events', 0)
  assert.match(ui.body(), /data-a="fokus-hide" data-k="events"/)
})

test('UI: fehlende Quellen zeigen "nicht verbunden", nie 0', async () => {
  const ui = await mountUI(heute({extras: {state: 'not_connected', reason: 'Tabelle backstage_extras fehlt (Migration 0081)'},
    indicators: {state: 'not_connected', at: null, items: [], reason: 'fehlt'}, focus: []}))
  const b = ui.body()
  assert.match(b, /Nicht verbunden · Tabelle backstage_extras fehlt/)
  assert.match(b, /Tageskennzahlen: nicht verbunden/)
  assert.match(b, /Heute ist nichts fällig/)
  assert.doesNotMatch(b, /u7-count">0</)
})

test('Codex-P2 Update 7: Summe nur bei drei Werten, Schulungen je Markt, Kennzahlen getrennt geprueft, Lauf-Quelle', () => {
  const rd = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')
  assert.match(rd('lib/zoe-ui/heute.ts'), /const complete = parts\.every\(\(x\) => x !== null\)/)
  assert.match(rd('lib/zoe-ui/heute-load.ts'), /trainingCard\(sb, new Date\(now\), market\)/)
  const r = rd('app/api/sync/live-rooms/route.ts')
  assert.match(r, /metrics: z\.unknown\(\)\.optional\(\)/)
  assert.match(r, /MetricsSchema\.safeParse\(d\.metrics\)/)
  assert.match(rd('app/api/zoe/leads/route.ts'), /const runKnown = !run\.error;/)
  const ui = rd('vendor/zoe-ui/src/ui.js')
  assert.match(ui, /unbekannt \(kein vollständiger Abgleich belegt\)/)
  assert.match(ui, /x\.applicantsAt\?' \(Stand '/)
})

test('Codex-P2 Runde 2: Schulungen je Markt ohne Schein-0 und ohne fremde ungeklaerte Faelle', () => {
  const rd = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')
  const s = rd('lib/heute/load-aufgaben.ts')
  assert.match(s, /if \(only\) return trainingTask\(\{ kind: "failed", message: pv\.reason \}\);/)
  assert.match(s, /st\.meta\.unresolvedByMarket\?\.\[only\]/)
  assert.match(rd('lib/akademie/snapshot.ts'), /unresolvedByMarket: \{\s*DE: s\.unresolved\.filter\(\(u\) => u\.market === "DE"\)\.length/)
})

test('U7.1: Glocke – echte template_id übersetzt, Original bleibt, Unbekanntes "nicht übersetzt"', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('../lib/zoe-ui/heute.ts', import.meta.url), 'utf8')
  const js = (await import('node:module')).stripTypeScriptTypes(src).replace(/^import .*$/gm, '')
  const H = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'))
  const a = H.translateNotice({id: '1', template_id: '11', type: '0', text: 'X hat eine Ausstiegsanfrage gesendet und ist automatisch aus deiner Agentur ausgestiegen.'})
  assert.equal(a.translated, true)
  assert.equal(a.text, 'Creator ist aus der Agentur ausgestiegen')
  assert.equal(a.original, 'X hat eine Ausstiegsanfrage gesendet und ist automatisch aus deiner Agentur ausgestiegen.')
  const b = H.translateNotice({id: '2', template_id: '999', type: '0', text: 'neu'})
  assert.equal(b.translated, false)
  assert.equal(b.text, 'neu')
  // keine Namen/Zahlen in der festen Tabelle
  for (const v of Object.values(H.NOTICE_TEXTS)) assert.doesNotMatch(v, /\d{2,}|@/)
  assert.equal(Object.keys(H.NOTICE_TEXTS).some((k) => k.startsWith('type:')), false)
})
