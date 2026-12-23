// ENTWURF 0088 v6 · ganzer Weg mit Testdaten: Klick (Oberflaeche zoe.js) -> zoeDecide-Gruenpfad (Originalquelltext
// aus actions.ts) -> live_take_click (budgetiert ueber live_check_attempt) -> Pruefdienst wie heute
// (check_requested_at -> live_eligibility_checks) -> zoeTakeStatus
// (Originalquelltext) -> live_take_finish. Datenbank: PGlite im Speicher mit dem Entwurf. Keine Produktion.
// Aufruf: node --test tests/b1-klick-weg.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import vm from 'node:vm'
import {PGlite} from '@electric-sql/pglite'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const M = read('supabase/entwurf/0088_live_take_orders_ENTWURF.sql')
const T = read('tests/b1-klick-0088-db.test.mjs')
const BASE = T.slice(T.indexOf('const BASE = `') + 14, T.indexOf('`\n', T.indexOf('const BASE = `') + 14))
const FIX = read('tests/fixtures/0088_eingespielt_2026-12-23.sql')
const FIX_GRANTS = T.slice(T.indexOf('const FIX_GRANTS = `') + 20, T.indexOf('`\n', T.indexOf('const FIX_GRANTS = `') + 20))
const ACT = read('app/portal/admin/zoe/actions.ts')
const A = '00000000-0000-4000-8000-00000000000a'
const SEC = 'sec_anna', ROOM = '7001', START = Date.parse('2026-12-23T08:00:00Z')
const settle = () => new Promise((r) => setImmediate(r))

// --- Originalquelltext aus actions.ts (Gruen-Ende von zoeDecide, Meldungen, zoeTakeStatus) ---------------
const slice = (from, to) => { const i = ACT.indexOf(from); const j = ACT.indexOf(to, i); assert.ok(i > 0 && j > i, from); return ACT.slice(i, j) }
const msgs = stripTypeScriptTypes(slice('// Pruefer-P3: bigint kann als Zahl', 'export type TakeStatus'))
const clickBody = slice('    const { data: click, error: clickError }', '\n  }\n\n  const { data: res, error } = await supabase.rpc("live_decide"')
const statusBody = slice('  const { data, error } = await supabase.rpc("live_take_finish"', '\n}\n\n// Abbrechen')
const lib = new Function(stripTypeScriptTypes(`function __lib() {
  ${msgs}
  async function greenTail(supabase: any, id: string, market: string, roomId: string, expectSession: number, plan: any) {
${clickBody}
  }
  async function takeStatus(supabase: any, parsed: any, revalidatePath: any, NO_ACCESS: string, DECIDE_MESSAGES: any) {
${statusBody}
  }
  return {greenTail, takeStatus, TAKE_CLICK_MESSAGES, TAKE_END_MESSAGES}
}`) + '\nreturn __lib()')()

async function setup({inMaster = true, labels = []} = {}) {
  const pg = new PGlite()
  await pg.exec(BASE)
  await pg.exec(FIX)
  await pg.exec(FIX_GRANTS)
  await pg.exec(M)
  // Versuchsprotokoll laeuft laenger als eine Stunde (Raster: vollStunde)
  await pg.query(`insert into public.live_check_attempts (market, room_id, creator_id, kind, attempted_at) values ('FR','9999','sec_alt','neu', now() - interval '2 hours')`)
  await pg.query(`select set_config('test.admins', $1, false)`, [A])
  await pg.query(`insert into public.live_rooms (market, room_id, creator_id, handle, started_at, first_seen_at, status, status_at, in_master, labels)
    values ('DE',$1,$2,'anna',$3,$3,'live',clock_timestamp() - interval '20 seconds',$4,$5)`, [ROOM, SEC, new Date(START).toISOString(), inMaster, labels])
  const as = async (role, uid, sql, params = []) => {
    await pg.query(`select set_config('test.uid', $1, false)`, [uid ?? ''])
    await pg.exec(`set role ${role}`)
    try { return (await pg.query(sql, params)).rows } finally { await pg.exec('reset role') }
  }
  // Supabase-Client-Ersatz: rpc() ruft die Entwurfsfunktion als angemeldeter Admin auf
  const supabase = {rpc: async (name, args) => {
    const keys = Object.keys(args)
    try {
      const rows = await as('authenticated', A, `select public.${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) r`, keys.map((k) => args[k]))
      return {data: rows[0].r, error: null}
    } catch (e) { return {data: null, error: e} }
  }}
  // Pruefdienst wie heute: offene Anforderung (check_requested_at, noch nicht beantwortet) -> Befund in live_eligibility_checks
  const worker = async (result = 'eligible') => {
    const open = (await pg.query(`select r.room_id, r.creator_id from public.live_rooms r where r.market = 'DE' and r.check_requested_at is not null
      and not exists (select 1 from public.live_eligibility_checks x where x.market = r.market and x.creator_id = r.creator_id
        and (x.room_id = r.room_id or x.room_id is null) and x.checked_at >= r.check_requested_at)`)).rows
    for (const o of open) await pg.query(`insert into public.live_eligibility_checks (market, creator_id, room_id, result, checked_at, source)
      values ('DE',$1,$2,$3,clock_timestamp(),'backstage_pruefdienst')`, [o.creator_id, o.room_id, result])
    return open.map(() => 'ok')
  }
  const seen = () => pg.query(`update public.live_rooms set status_at = clock_timestamp()`)
  const decision = () => pg.query(`select state, decided_by from public.live_decisions where creator_id = $1`, [SEC]).then((r) => r.rows[0])
  const orders = () => pg.query(`select id, state, reason from public.live_take_orders order by id`).then((r) => r.rows)
  return {pg, supabase, worker, seen, decision, orders, as}
}

// Oberflaeche: echtes Bundle, Adapter wie ZoeAdmin.tsx, Server-Teil aus dem Originalquelltext
async function mountUi(db, {hold = null, cancelFails = false, storage: shared = null, statusHold = null, nav = false, itemOver = {}, resultOver = {}, perf = null} = {}) {
  const nodes = {}, handlers = {}, storage = shared ?? new Map(), timers = []
  const lookup = (key) => nodes[key] ??= {after() {}, dataset: {}, innerHTML: '', hidden: true, addEventListener() {}, removeEventListener() {}, querySelectorAll() { return [] }, querySelector() { return null }, classList: {toggle() {}, remove() {}, add() {}}}
  nodes.dialog = {open: false, innerHTML: '', dataset: {}, addEventListener() {}, showModal() { this.open = true }, close() { this.open = false },
    // Klickfenster-Tests: offenes Detail erkennen (wie der Browser ueber data-id)
    querySelector(sel) { const m = sel === '[data-id]' && /data-id="([^"]+)"/.exec(this.innerHTML); return m ? {dataset: {id: m[1]}} : null }}
  const root = {querySelector: lookup, addEventListener: (k, fn) => handlers[k] = fn, removeEventListener: (k) => { delete handlers[k] }}
  const store = {getItem: (k) => storage.get(k), setItem: (k, v) => storage.set(k, String(v)), removeItem: (k) => storage.delete(k)}
  const winHandlers = {}
  const window = {sessionStorage: store, localStorage: store, location: nav ? {pathname: '/portal/admin/zoe', search: '', hash: '#zoe-live', assign() {}} : {assign() {}},
    history: nav ? {pushState() {}, replaceState() {}} : undefined, scrollTo() {}, addEventListener: (k, fn) => { winHandlers[k] = fn }, removeEventListener() {}, dispatchEvent() {}}
  const ctx = vm.createContext({window, document: {cookie: '', baseURI: 'https://test.invalid/', title: ''}, AbortController, Event, setInterval() {}, clearInterval() {}, ...(perf ? {performance: perf} : {}),
    setTimeout: (f, ms) => { timers.push({f, ms}); return timers.length }, clearTimeout: (i) => { if (timers[i - 1]) timers[i - 1].f = null }})
  vm.runInContext(read('public/zoe-ui/zoe.js'), ctx)
  const item = () => ({id: SEC, market: 'DE', handle: 'anna', live: true, eligible: 'free', status: 'active', version: 0, own: false, takeRoom: ROOM, session: START, ...itemOver})
  const fail = (m) => Object.assign(new Error(m), {zoe: m})
  const calls = {decide: 0, status: 0, cancel: 0}
  const api = {
    query: async () => ({total: 1, items: [item()], counts: {own: 0, live: 1, mine: 0, watch: 0}, summary: {asOf: 'Test'}, ...resultOver}),
    async decide({state, version, expectRoom, expectSession}) {
      calls.decide++
      assert.equal(state, 'mine')
      const res = await lib.greenTail(db.supabase, SEC, 'DE', expectRoom, expectSession, {expectedVersion: version})
      if (hold) await hold                                  // Antwort zurueckhalten (Codex B1-0831)
      throw Object.assign(fail(res.message), res.retry ? {retry: res.retry} : {}, 'order' in res ? {order: res.order, expiresAt: res.expiresAt} : {})
    },
    async takeStatus({order}) {
      calls.status++
      if (statusHold) await statusHold                     // Statusabfrage laeuft, Antwort steht aus
      const res = await lib.takeStatus(db.supabase, {data: {order}}, () => {}, 'kein Zugriff', {bad_request: 'bad'})
      if (!res.ok) throw Object.assign(fail(res.message), res.closed ? {closed: true} : {})
      return res.done ? {done: true, revision: res.revision} : {done: false, reason: res.reason}
    },
    // adaptertreu wie ZoeAdmin.tsx: {ok:false} ist ein Fehler (Pruefer-P3 9a7ca39)
    async takeCancel({order}) { calls.cancel++; calls.cancelled = [...(calls.cancelled ?? []), order]; if (cancelFails) throw fail('kaputt'); const r = await db.as('authenticated', A, `select public.live_take_cancel($1) r`, [order]); if (r[0].r.ok !== true) throw fail('Abbruch nicht bestätigt.') },
  }
  const instance = window.ZoeUI.mount({shadowRoot: root}, api, {start: 'live', market: 'DE'})
  for (let i = 0; i < 4; i++) await settle()
  const click = async (a, id = SEC) => {
    const button = {dataset: {a}, closest: (s) => s === '[data-id]' ? {dataset: {id}} : null, setAttribute() {}}
    handlers.click({target: {closest: () => button}})
    for (let i = 0; i < 12; i++) await settle()
  }
  const tick = async () => {
    const t = timers.filter((x) => x.f && x.ms === 30000).shift()
    if (!t) return false
    const f = t.f; t.f = null; f()
    for (let i = 0; i < 12; i++) await settle()
    return true
  }
  // Zweig 1: gesamter gezeichneter Inhalt (Karten, Dialog), um Knopf oder Hinweis zu pruefen
  const html = () => [...Object.values(nodes).map((n) => n.innerHTML), nodes.dialog.innerHTML].join(' ')
  return {html, instance, timers, storage, window, winHandlers, click, tick, calls, warn: () => lookup('#take-warn'), status: () => lookup('#take-status'), toast: () => lookup('.toast').innerHTML,
    pending: () => timers.filter((x) => x.f && x.ms === 30000).length}
}

test('Weg 1: Klick -> Auftrag -> Pruefdienst -> Sichtung -> Abschluss reserviert genau einmal', async () => {
  const db = await setup()
  const ui = await mountUi(db)
  await ui.click('mine')
  assert.match(ui.status().innerHTML, /@anna.*Ausgewählt \(bei Auswahl LIVE\)\. Prüfung läuft, noch nicht reserviert\. Frist bis \d\d:\d\d Uhr/)
  assert.deepEqual((await db.orders()).map((o) => o.state), ['offen'])
  await ui.tick()                                        // noch kein Ergebnis
  assert.equal(await db.decision(), undefined)
  assert.deepEqual(await db.worker(), ['ok'])            // Pruefdienst beantwortet die Anforderung des Klicks
  await ui.tick()                                        // Sichtung nach der Anforderung fehlt noch
  assert.match(ui.status().innerHTML, /Warte auf neue LIVE-Sichtung nach der Prüfung/)
  await db.seen()
  await ui.tick()
  assert.match(ui.toast(), /Dir zugeordnet/)
  assert.equal(ui.pending(), 0)
  assert.deepEqual({...(await db.decision())}, {state: 'green', decided_by: A})
  assert.deepEqual((await db.orders()).map((o) => o.state), ['erledigt'])
  assert.deepEqual(await db.worker(), [])                // Anforderung ist beantwortet, keine zweite Pruefung
})

test('Weg 2: Frist laeuft ab -> sichtbar abgelaufen, keine Reservierung', async () => {
  const db = await setup()
  const ui = await mountUi(db)
  await ui.click('mine')
  await db.pg.query(`update public.live_take_orders set clicked_at = clicked_at - interval '16 minutes', expires_at = expires_at - interval '16 minutes'`)
  await ui.tick()
  assert.match(ui.toast(), /Prüfung kam nicht rechtzeitig\. Nicht reserviert/)
  assert.equal(ui.pending(), 0)
  assert.deepEqual((await db.orders()).map((o) => [o.state, o.reason]), [['abgelaufen', 'frist']])
  assert.equal(await db.decision(), undefined)
})

test('Weg 3: Abbrechen -> Auftrag abgebrochen, spaetere Meldung reserviert nichts', async () => {
  const db = await setup()
  const ui = await mountUi(db)
  await ui.click('mine')
  await ui.click('cancel-take')
  for (let i = 0; i < 6; i++) await settle()
  assert.equal(ui.calls.cancel, 1)
  assert.deepEqual((await db.orders()).map((o) => [o.state, o.reason]), [['abgebrochen', 'nutzer']])
  await db.worker(); await db.seen()                     // Pruefdienst antwortet trotzdem (wie heute)
  assert.equal(await ui.tick(), false)                   // kein Warten mehr
  assert.equal(await db.decision(), undefined)
})

test('Weg 4: Ansichtswechsel bricht den Auftrag ab (stopAuto -> takeCancel)', async () => {
  const db = await setup()
  const ui = await mountUi(db)
  await ui.click('mine')
  await ui.click('go-mine')
  for (let i = 0; i < 6; i++) await settle()
  assert.equal(ui.calls.cancel, 1)
  assert.deepEqual((await db.orders()).map((o) => o.state), ['abgebrochen'])
})

test('Weg 5: neu/Backstage ohne Master bleibt gesperrt: Server-Sperre vor jeder Anforderung, DB ebenfalls not_candidate', async () => {
  // App: in_master-Sperre steht vor live_take_click (unveraendert bis Nesip entscheidet)
  assert.ok(ACT.indexOf('if (room.row.in_master !== true)') < ACT.indexOf('supabase.rpc("live_take_click"'))
  for (const labels of [['neu'], ['backstage']]) {
    const db = await setup({inMaster: false, labels})
    const res = await lib.greenTail(db.supabase, SEC, 'DE', ROOM, START, {expectedVersion: 0})
    assert.equal(res.message, lib.TAKE_CLICK_MESSAGES.not_candidate, labels[0])
    assert.deepEqual(await db.orders(), [], labels[0])
  }
})

test('Weg 6: ohne Migration 0088 kein Rueckfall (nichts angefordert)', async () => {
  const supabase = {rpc: async () => ({data: null, error: {message: 'function public.live_take_click does not exist'}})}
  const res = await lib.greenTail(supabase, SEC, 'DE', ROOM, START, {expectedVersion: 0})
  assert.deepEqual(res, {ok: false, message: 'Bestätigen per Auftrag ist noch nicht eingerichtet (Migration 0088 offen). Nichts angefordert.'})
})

test('Codex B1-0831: Ansicht wird abgebaut, waehrend die Klick-Antwort aussteht -> genau dieser Auftrag wird abgebrochen', async () => {
  const db = await setup()
  let release
  const hold = new Promise((r) => { release = r })
  const ui = await mountUi(db, {hold})
  const clicking = ui.click('mine')                         // Antwort haengt
  for (let i = 0; i < 12; i++) await settle()
  assert.deepEqual((await db.orders()).map((o) => o.state), ['offen'])   // Auftrag ist schon angelegt
  ui.instance.destroy()                                     // wie ZoeOverlay beim Abbau
  release()
  await clicking
  for (let i = 0; i < 12; i++) await settle()
  assert.equal(ui.timers.filter((x) => x.f && x.ms === 30000).length, 0)
  assert.equal(ui.calls.cancel, 1)
  const [o] = await db.orders()
  assert.deepEqual(ui.calls.cancelled, [Number(o.id)])      // nur der eigene Auftrag dieses Klicks
  assert.deepEqual([o.state, o.reason], ['abgebrochen', 'nutzer'])
  await db.worker(); await db.seen()                        // spaetere Antwort reserviert nichts
  assert.equal(await db.decision(), undefined)
})

test('0088 v6 (Bed. 4/5): positiv ohne frische Sichtung -> warten, dann sichtung_fehlt; keine zweite Pruefung', async () => {
  const db = await setup()
  const ui = await mountUi(db)
  await ui.click('mine')
  await db.worker()
  await ui.tick()
  assert.match(ui.status().innerHTML, /Warte auf neue LIVE-Sichtung nach der Prüfung/)
  assert.equal(ui.pending(), 1)
  // Befund wird aelter als 3 Min. (Anforderung, Auftrag und Sichtung mitverschoben, Frist offen)
  await db.pg.query(`update public.live_eligibility_checks set checked_at = checked_at - interval '4 minutes'`)
  await db.pg.query(`update public.live_rooms set check_requested_at = check_requested_at - interval '4 minutes', status_at = status_at - interval '4 minutes'`)
  await db.pg.query(`update public.live_take_orders set request_at = request_at - interval '4 minutes', clicked_at = clicked_at - interval '4 minutes', click_live_at = click_live_at - interval '4 minutes'`)
  await ui.tick()
  assert.match(ui.toast(), /Prüfung positiv, aber keine frische LIVE-Sichtung danach\. Nicht reserviert/)
  assert.equal(ui.pending(), 0)
  assert.deepEqual(await db.worker(), [])                 // keine zweite Pruefung
  assert.equal(await db.decision(), undefined)
})

test('0088 v6: Pruefbudget ausgeschoepft -> Klick zeigt Warten, kein Protokoll, Ende mit verstaendlichem Grund', async () => {
  const db = await setup()
  await db.pg.query(`insert into public.live_check_attempts (market, room_id, creator_id, kind, attempted_at)
    select 'DE', (8000 + g)::text, 'c' || g, 'neu', now() - interval '30 minutes' from generate_series(1,180) g`)
  const ui = await mountUi(db)
  await ui.click('mine')
  assert.equal((await db.pg.query(`select check_requested_at from public.live_rooms where room_id = $1`, [ROOM])).rows[0].check_requested_at, null)
  await ui.tick()
  assert.match(ui.status().innerHTML, /Prüfbudget gerade ausgeschöpft, Prüfung wird nachgeholt/)
  await db.pg.query(`update public.live_take_orders set clicked_at = clicked_at - interval '16 minutes', expires_at = expires_at - interval '16 minutes'`)
  await ui.tick()
  assert.match(ui.toast(), /Prüfung konnte nicht angefordert werden \(Prüfbudget ausgeschöpft oder keine frische LIVE-Sichtung\)\. Nicht reserviert/)
  assert.equal((await db.pg.query(`select count(*)::int n from public.live_check_attempts where market = 'DE'`)).rows[0].n, 180)
})

test('0088 v6: Hinweis Seite offen lassen steht im Wartetext; gerade geprueft nennt die Wartezeit', async () => {
  assert.match(read('vendor/zoe-ui/src/ui.js'), /Seite bitte offen lassen, bis das Ergebnis da ist\. Wird sie geschlossen, endet der Auftrag ohne Reservierung\./)
  const supabase = {rpc: async () => ({data: {ok: false, reason: 'gerade_geprueft', detail: 'live_not_fresh', retry_in_s: 130}, error: null})}
  assert.match((await lib.greenTail(supabase, SEC, 'DE', ROOM, START, {expectedVersion: 0})).message, /Kürzlich geprüft.*Frühestens in etwa 3 Min\. erneut versuchen, sobald das LIVE neu gesehen wurde\./)
  const tot = {rpc: async () => ({data: {ok: false, reason: 'pruefung_nicht_moeglich', retry_in_s: 2350}, error: null})}
  assert.match((await lib.greenTail(tot, SEC, 'DE', ROOM, START, {expectedVersion: 0})).message, /ältere Prüfanforderung ohne Antwort.*In etwa 40 Min\./)
  const zuk = {rpc: async () => ({data: {ok: false, reason: 'befund_zukunft'}, error: null})}
  assert.equal((await lib.greenTail(zuk, SEC, 'DE', ROOM, START, {expectedVersion: 0})).message, lib.TAKE_CLICK_MESSAGES.befund_zukunft)
})

test('Pruefer-P2 (7054c37): Abbrechen waehrend laufender Statusabfrage wirkt (Auftrag abgebrochen, nichts reserviert)', async () => {
  const db = await setup()
  let releaseStatus
  const statusHold = new Promise((r) => { releaseStatus = r })
  const ui = await mountUi(db, {statusHold})
  await ui.click('mine')
  await db.worker(); await db.seen()
  // Statusabfrage starten und vor ihrem Ende abbrechen: Abbruch wird nicht mehr durch pending verschluckt
  const t = ui.timers.filter((x) => x.f && x.ms === 30000).shift(); const f = t.f; t.f = null
  const running = f()                                       // pending=true, Abfrage haengt
  await ui.click('cancel-take')                            // Abbruch wird NICHT verschluckt und laeuft zuerst
  for (let i = 0; i < 12; i++) await settle()
  assert.equal(ui.calls.cancel, 1)
  assert.deepEqual((await db.orders()).map((o) => o.state), ['abgebrochen'])
  releaseStatus(); await running                           // erst jetzt erreicht die Abfrage live_take_finish
  for (let i = 0; i < 12; i++) await settle()
  assert.deepEqual((await db.orders()).map((o) => o.state), ['abgebrochen'])
  assert.equal(await db.decision(), undefined)
})

test('Pruefer-P2 (7054c37): klassischer Admin reserviert nicht mehr ohne Auftrag; Auftrags-ID als String wird angenommen', async () => {
  const live = read('app/portal/admin/scouting/live/actions.ts')
  const g = live.indexOf('if (inp.action === "green") {')
  assert.ok(g > 0)
  assert.match(live.slice(g, g + 400), /return \{ ok: false, message: "Übernehmen geht nur noch im ZOE-Admin/)
  const supabase = {rpc: async () => ({data: {ok: true, order: '42', expires_at: '2026-12-23T09:15:00Z'}, error: null})}
  const res = await lib.greenTail(supabase, SEC, 'DE', ROOM, START, {expectedVersion: 0})
  assert.deepEqual([res.retry, res.order], ['auftrag', 42])
  const other = {rpc: async () => ({data: null, error: {code: '42501', message: 'permission denied'}})}
  assert.match((await lib.greenTail(other, SEC, 'DE', ROOM, START, {expectedVersion: 0})).message, /Bestätigen fehlgeschlagen/)
})

test('Codex B1-0845: Adapter takeCancel wirft bei {ok:false} (Originalquelltext ZoeAdmin.tsx)', async () => {
  const adm = read('components/zoe-ui/ZoeAdmin.tsx')
  const i = adm.indexOf('      async takeCancel({ order }) {'), j = adm.indexOf('\n      },', i)
  assert.ok(i > 0 && j > i)
  const method = stripTypeScriptTypes('function __m(zoeTakeCancel: any, fail: any) { const o = {' + adm.slice(i, j) + '\n      }}; return o }') + '\nreturn __m(zoeTakeCancel, fail)'
  const make = (res) => new Function('zoeTakeCancel', 'fail', method)(async () => res, (m) => Object.assign(new Error(m), {zoe: m}))
  await assert.rejects(make({ok: false}).takeCancel({order: 7}))
  await make({ok: true}).takeCancel({order: 7})
})

test('Codex B1-0845: gescheiterter Abbruch wird neutral gemeldet, auch nach Abbau beim naechsten Oeffnen', async () => {
  const db = await setup()
  const ui = await mountUi(db, {cancelFails: true})
  await ui.click('mine')
  await ui.click('cancel-take')
  for (let i = 0; i < 12; i++) await settle()
  assert.match(ui.toast(), /Abbruch nicht bestätigt\. Bitte Meine Auswahl prüfen\./)
  assert.doesNotMatch(ui.toast(), /nicht reserviert/i)
  // Abbau waehrend ausstehender Klick-Antwort, Abbruch scheitert: Hinweis bleibt fuer das naechste Oeffnen
  let release
  const hold = new Promise((r) => { release = r })
  const db2 = await setup()
  const v = await mountUi(db2, {hold, cancelFails: true})
  const clicking = v.click('mine')
  for (let i = 0; i < 12; i++) await settle()
  v.instance.destroy(); release(); await clicking
  for (let i = 0; i < 12; i++) await settle()
  assert.equal(v.storage.get('zoe:abbruch-offen'), '1')
  const again = await mountUi(db2, {storage: v.storage})
  assert.match(again.toast(), /Abbruch nicht bestätigt\. Bitte Meine Auswahl prüfen\./)
  assert.equal(again.storage.get('zoe:abbruch-offen'), undefined)
})

test('Pruefer-P2 (c82fdfc): Fehler in der Statusabfrage bricht den Auftrag ab (keine Waise fuer den Pruefdienst)', async () => {
  const db = await setup()
  const ui = await mountUi(db)
  await ui.click('mine')
  await db.pg.exec(`alter function public.live_take_finish(bigint) rename to live_take_finish_weg`)   // Abfrage scheitert
  await ui.tick()
  for (let i = 0; i < 12; i++) await settle()
  assert.match(ui.toast(), /Statusabfrage fehlgeschlagen, Auswahl abgebrochen\. Nicht reserviert\./)
  assert.equal(ui.calls.cancel, 1)
  assert.deepEqual((await db.orders()).map((o) => o.state), ['abgebrochen'])
  await db.worker(); await db.seen()
  assert.equal(await db.decision(), undefined)
})

test('Pruefer-1 P2 (9a7ca39): vom Server geschlossener Auftrag (Frist/Negativ) -> richtiger Grund, KEIN Abbruch, keine Fehlwarnung', async () => {
  for (const [change, grund] of [
    [(db) => db.pg.query(`update public.live_take_orders set clicked_at = clicked_at - interval '16 minutes', expires_at = expires_at - interval '16 minutes'`), /Prüfung kam nicht rechtzeitig/],
    [(db) => db.pg.query(`insert into public.live_eligibility_checks (market, creator_id, room_id, result, checked_at, source) values ('DE',$1,$2,'not_eligible',clock_timestamp(),'pruefdienst_auto')`, [SEC, ROOM]), /Prüfung negativ/],
  ]) {
    const db = await setup()
    const ui = await mountUi(db)
    await ui.click('mine')
    await change(db)
    await ui.tick()
    for (let i = 0; i < 12; i++) await settle()
    assert.equal(ui.calls.cancel, 0)
    assert.match(ui.toast(), grund)
    assert.doesNotMatch(ui.toast(), /Abbruch nicht bestätigt/)
  }
})

test('Codex P2 (9a7ca39): Statusfehler UND gescheiterter Abbruch -> neutrale Abbruchwarnung bleibt stehen', async () => {
  const db = await setup()
  const ui = await mountUi(db, {cancelFails: true})
  await ui.click('mine')
  await db.pg.exec(`alter function public.live_take_finish(bigint) rename to live_take_finish_weg`)
  await ui.tick()
  for (let i = 0; i < 12; i++) await settle()
  assert.equal(ui.calls.cancel, 1)
  assert.match(ui.toast(), /Abbruch nicht bestätigt\. Bitte Meine Auswahl prüfen\./)
  assert.deepEqual((await db.orders()).map((o) => o.state), ['offen'])   // nichts reserviert, nur unbestaetigt
  assert.equal(await db.decision(), undefined)
})

test('Codex P3 (9a7ca39): popstate waehrend ausstehender Klick-Antwort bricht genau diesen Auftrag ab', async () => {
  const db = await setup()
  let release
  const hold = new Promise((r) => { release = r })
  const ui = await mountUi(db, {hold, nav: true})
  assert.equal(typeof ui.winHandlers.popstate, 'function')
  const clicking = ui.click('mine')
  for (let i = 0; i < 12; i++) await settle()
  ui.window.location.hash = '#zoe-mine'                    // Browser zurueck/vor
  ui.winHandlers.popstate()
  release(); await clicking
  for (let i = 0; i < 12; i++) await settle()
  assert.equal(ui.calls.cancel, 1)
  assert.deepEqual((await db.orders()).map((o) => o.state), ['abgebrochen'])
  assert.equal(ui.pending(), 0)
})

test('Pruefer-2 P2 (11fa54a): gescheiterter Abbruch bleibt als Warnung sichtbar, auch wenn danach eine andere Meldung kommt', async () => {
  const db = await setup()
  const ui = await mountUi(db, {cancelFails: true})
  await ui.click('mine')
  await ui.click('off')                                     // andere Entscheidung: Abbruch von X scheitert
  for (let i = 0; i < 12; i++) await settle()
  assert.equal(ui.calls.cancel, 1)
  assert.equal(ui.warn().hidden, false)
  assert.match(ui.warn().innerHTML, /Abbruch nicht bestätigt\. Bitte Meine Auswahl prüfen\./)
  await ui.click('warn-ok')
  assert.equal(ui.warn().hidden, true)
})

test('Pruefer-2 P3 (11fa54a): Doppeltipp auf Bestaetigen bricht die eigene Auswahl nicht ab', async () => {
  const db = await setup()
  const ui = await mountUi(db)
  await ui.click('mine')
  await ui.click('mine')
  for (let i = 0; i < 12; i++) await settle()
  assert.equal(ui.calls.cancel, 0)
  assert.equal(ui.calls.decide, 1)
  assert.match(ui.toast(), /Auswahl läuft bereits/)
  assert.deepEqual((await db.orders()).map((o) => o.state), ['offen'])
})

test('0088 v6.6 (Pruefer A P3-3): Budget wartet, Sichtung veraltet -> eigener Wartetext, nicht "nach der Pruefung"', async () => {
  const db = await setup()
  await db.pg.query(`insert into public.live_check_attempts (market, room_id, creator_id, kind, attempted_at)
    select 'DE', (8000 + g)::text, 'c' || g, 'neu', now() - interval '30 minutes' from generate_series(1,180) g`)
  const ui = await mountUi(db)
  await ui.click('mine')
  await db.pg.query(`update public.live_rooms set status_at = clock_timestamp() - interval '10 minutes' where room_id = $1`, [ROOM])
  await ui.tick()
  assert.match(ui.status().innerHTML, /Warte auf frische LIVE-Sichtung, um die Prüfung anzufordern\. Noch nicht reserviert\./)
  assert.doesNotMatch(ui.status().innerHTML, /nach der Prüfung/)
  assert.equal(ui.pending(), 1)
})

// ---- Zweig 1 (Oberchat, Entwurf, keine Entscheidung von Nesip, 23.12.): FR vorerst ohne "Bestätigen", Schalter ZOE_TAKE_FR (Standard AUS) ----
const GATE = await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(read('lib/zoe-ui/take-gate.ts'))).toString('base64'))
const FR_TEXT = 'Bestätigen ist für Frankreich derzeit nicht verfügbar, weil LIVE-Sichtungen dort zu selten ankommen. Es wurde nichts reserviert und keine Prüfung angefordert.'

test('Zweig 1: Schalter nur mit genau "1" an; fehlend, leer, unbekannt = AUS; DE nie gesperrt', () => {
  assert.equal(GATE.FR_TAKE_TEXT, FR_TEXT)
  for (const v of [undefined, '', '0', 'true', 'TRUE', 'yes', ' 1', '1 ', '01', 'on'])
    assert.equal(GATE.takeBlockedText('FR', {ZOE_TAKE_FR: v}), FR_TEXT, String(v))
  assert.equal(GATE.takeBlockedText('FR', {ZOE_TAKE_FR: '1'}), null)
  for (const v of [undefined, '', '0', '1']) assert.equal(GATE.takeBlockedText('DE', {ZOE_TAKE_FR: v}), null)
  assert.equal(GATE.takeBlockedText('FR', {}), FR_TEXT)
})

test('Zweig 1: Server sperrt FR mit dem Markt aus dem Raumdatensatz, vor live_take_click, nach der Raumpruefung', () => {
  const i = ACT.indexOf('if (room.room !== expectRoom || room.start !== expectSession)')
  const g = ACT.indexOf('const frGesperrt = takeBlockedText(room.market);')
  const c = ACT.indexOf('supabase.rpc("live_take_click"')
  assert.ok(i > 0 && g > i && c > g, 'Reihenfolge Raumpruefung -> FR-Sperre -> live_take_click')
  assert.match(ACT.slice(g, g + 120), /if \(frGesperrt\) return \{ ok: false, message: frGesperrt \};/)
  // Status und Abbruch laufender Auftraege pruefen den Schalter nicht
  const s = ACT.indexOf('export async function zoeTakeStatus'), e = ACT.indexOf('export async function zoeTakeCancel')
  assert.ok(s > 0 && e > s && !ACT.slice(s).includes('takeBlockedText'))
  // Oberflaeche bekommt den Schalterzustand vom Server, je Profil
  const SRV = read('lib/zoe-ui/server.ts')
  assert.match(SRV, /const gesperrt = p\.own \? null : takeBlockedText\(p\.market\);\n\s+if \(gesperrt\) p\.takeBlocked = gesperrt;/)
})

test('Zweig 1: FR-Karte mit Sperrhinweis zeigt Hinweis statt Knopf, Klick schickt nichts an den Server', async () => {
  const db = await setup()
  const ui = await mountUi(db, {itemOver: {market: 'FR', takeBlocked: FR_TEXT}})
  await ui.click('profile')                                        // Detail oeffnen: dort steht "Bestätigen"
  assert.ok(ui.html().includes(FR_TEXT), 'Hinweis sichtbar')
  assert.ok(!ui.html().includes('data-a="mine"'), 'kein Bestätigen-Knopf')
  await ui.click('mine')
  assert.equal(ui.calls.decide, 0)
  assert.match(ui.toast(), /Frankreich derzeit nicht verfügbar/)
  assert.equal((await db.pg.query(`select count(*)::int n from public.live_take_orders`)).rows[0].n, 0)
  assert.equal((await db.pg.query(`select count(*)::int n from public.live_check_attempts where market = 'DE'`)).rows[0].n, 0)
})

test('Zweig 1: DE-Karte ohne Sperrhinweis zeigt weiter "Bestätigen"', async () => {
  const db = await setup()
  const ui = await mountUi(db)
  await ui.click('profile')
  assert.ok(ui.html().includes('data-a="mine"'))
  assert.ok(!ui.html().includes(FR_TEXT))
})

test('Zweig 1: ein bereits laufender FR-Auftrag laeuft ueber zoeTakeStatus normal weiter (Schalter spielt keine Rolle)', async () => {
  const db = await setup()
  await db.pg.query(`insert into public.live_rooms (market, room_id, creator_id, handle, started_at, first_seen_at, status, status_at, in_master)
    values ('FR','7101',$1,'anna',$2,$2,'live',clock_timestamp() - interval '20 seconds',true)`, [SEC, new Date(START).toISOString()])
  const c = await lib.greenTail(db.supabase, SEC, 'FR', '7101', START, {expectedVersion: 0})   // vor dem Abschalten angelegt
  assert.ok(c.order, JSON.stringify(c))
  const st = await lib.takeStatus(db.supabase, {data: {order: c.order}}, () => {}, 'kein Zugriff', {bad_request: 'bad'})
  assert.equal(st.ok, true, JSON.stringify(st))
  assert.equal(st.done, false)
})


// ---- Zweig 1, Commit 2 (Oberchat 23.12.): Klickfenster - "Bestätigen" nur bei Sichtung <= live_take_klick_frist ----
const SRV_NOW = Date.parse('2026-12-23T16:00:00Z')
const fenster = async (alterMs, {perfStart = 1000, over = {}} = {}) => {
  const db = await setup()
  const clock = {t: perfStart}
  const seenAt = SRV_NOW - alterMs
  const ui = await mountUi(db, {perf: {now: () => clock.t}, resultOver: {takeWindow: true, serverNow: SRV_NOW},
    itemOver: {seenAt, takeUntil: seenAt + GATE.TAKE_SICHTUNG_MAX_MS, ...over}})
  await ui.click('profile')
  return {db, ui, clock}
}

test('Klickfenster: App-Frist = SQL live_take_klick_frist (gleiche Quelle), Klick lehnt erst UEBER der Frist ab', () => {
  const m = M.match(/function public\.live_take_klick_frist\(\) returns interval\s+language sql immutable[^$]*\$\$ select interval '(\d+) minutes' \$\$/)
  assert.ok(m, 'live_take_klick_frist im Entwurf')
  assert.equal(GATE.TAKE_SICHTUNG_MAX_MS, Number(m[1]) * 60_000)
  assert.match(M, /r\.status_at < v_now - public\.live_take_klick_frist\(\)/)   // genau die Frist ist noch erlaubt
  assert.equal(GATE.takeUntilFor({takeRoom: '7001', seenAt: 1000}), 1000 + GATE.TAKE_SICHTUNG_MAX_MS)
  for (const p of [{seenAt: 1000}, {takeRoom: '', seenAt: 1000}, {takeRoom: '7001'}, {takeRoom: '7001', seenAt: NaN}, {takeRoom: '7001', seenAt: Infinity}])
    assert.equal(GATE.takeUntilFor(p), undefined, JSON.stringify(p))
  assert.equal(GATE.takeWindowEnabled({}), true)
  assert.equal(GATE.takeWindowEnabled({ZOE_TAKE_FENSTER: '0'}), false)
})

test('Klickfenster: Sichtung 170 s -> aktiv; 185 s -> grau mit Hinweis, Klick schickt nichts', async () => {
  {
    const {ui} = await fenster(170_000)
    assert.ok(ui.html().includes('data-a="mine"'))
  }
  const {ui, db} = await fenster(185_000)
  assert.ok(!ui.html().includes('data-a="mine"'))
  assert.ok(ui.html().includes('Zuletzt vor 3 Min. LIVE gesehen. Bestätigen geht erst nach der nächsten Sichtung.'))
  await ui.click('mine')
  assert.equal(ui.calls.decide, 0)
  assert.equal((await db.pg.query(`select count(*)::int n from public.live_take_orders`)).rows[0].n, 0)
})

test('Klickfenster: Grenzwert genau 180 s aktiv (wie Server), 180001 ms grau', async () => {
  assert.ok((await fenster(180_000)).ui.html().includes('data-a="mine"'))
  assert.ok(!(await fenster(180_001)).ui.html().includes('data-a="mine"'))
})

test('Klickfenster: fehlende Werte (takeUntil, takeRoom, seenAt, serverNow) -> grau', async () => {
  for (const over of [{takeUntil: undefined}, {takeRoom: undefined}, {seenAt: undefined}, {takeUntil: NaN}]) {
    const {ui} = await fenster(10_000, {over})
    assert.ok(!ui.html().includes('data-a="mine"'), JSON.stringify(over))
    assert.ok(ui.html().includes('LIVE-Sichtung fehlt. Bestätigen geht erst nach der nächsten Sichtung.'), JSON.stringify(over))
  }
  const db = await setup()
  const ui = await mountUi(db, {perf: {now: () => 0}, resultOver: {takeWindow: true}, itemOver: {seenAt: SRV_NOW, takeUntil: SRV_NOW + 180_000}})
  await ui.click('profile')
  assert.ok(!ui.html().includes('data-a="mine"'), 'ohne serverNow grau')
})

test('Klickfenster: Zeit laeuft ueber performance.now, Rueckkehr in den Tab bewertet sofort neu; Browseruhr egal', async () => {
  const {ui, clock} = await fenster(170_000)
  assert.ok(ui.html().includes('data-a="mine"'))
  clock.t += 20_000                                                // 20 s spaeter (Tab im Hintergrund)
  ui.winHandlers.focus()
  for (let i = 0; i < 6; i++) await settle()
  assert.ok(!ui.html().includes('data-a="mine"'), 'nach Rueckkehr grau')
  assert.ok(ui.html().includes('Zuletzt vor 3 Min. LIVE gesehen'))
  // die Oberflaeche setzt das Fenster nie selbst zurueck: nur neue Serverdaten (takeUntil/serverNow) machen aktiv
  const UI_SRC = read('vendor/zoe-ui/src/ui.js')
  assert.doesNotMatch(UI_SRC, /takeUntil\s*=[^=]/)
  assert.doesNotMatch(UI_SRC, /Date\.now\(\)[^\n]*takeUntil|takeUntil[^\n]*Date\.now\(\)/)
})

test('Klickfenster: eigene Auswahl ("Zurück") bleibt bei abgelaufener Sichtung sichtbar; ohne takeWindow wie bisher', async () => {
  const {ui} = await fenster(600_000, {over: {status: 'mine'}})
  assert.ok(ui.html().includes('data-a="active"'), 'Zurück bleibt')
  const db = await setup()
  const alt = await mountUi(db, {itemOver: {seenAt: SRV_NOW - 600_000, takeUntil: SRV_NOW - 420_000}})
  await alt.click('profile')
  assert.ok(alt.html().includes('data-a="mine"'), 'Schalter aus: unveraendert')
})
