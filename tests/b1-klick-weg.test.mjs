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
  async function greenTail(supabase: any, id: string, market: string, roomId: string, expectSession: number, plan: any, recheckFrom?: number) {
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
async function mountUi(db, {hold = null, cancelFails = false, storage: shared = null, statusHold = null, nav = false, itemOver = {}, resultOver = {}, perf = null, queryFn = null, extraItems = [], wall = null, recheckFrom = undefined} = {}) {
  const nodes = {}, handlers = {}, storage = shared ?? new Map(), timers = []
  const lookup = (key) => nodes[key] ??= {after() {}, dataset: {}, innerHTML: '', hidden: true, addEventListener() {}, removeEventListener() {}, querySelectorAll() { return [] }, querySelector() { return null }, classList: {toggle() {}, remove() {}, add() {}}}
  nodes.dialog = {open: false, innerHTML: '', dataset: {}, addEventListener() {}, showModal() { this.open = true }, close() { this.open = false },
    // Klickfenster-Tests: offenes Profil und data-id erkennen (wie der Browser)
    querySelector(sel) {
      if (sel === '.bigperson') return this.innerHTML.includes('class="bigperson"') ? {} : null
      const m = sel === '[data-id]' && /data-id="([^"]+)"/.exec(this.innerHTML); return m ? {dataset: {id: m[1]}} : null
    }}
  const root = {querySelector: lookup, addEventListener: (k, fn) => handlers[k] = fn, removeEventListener: (k) => { delete handlers[k] }}
  const store = {getItem: (k) => storage.get(k), setItem: (k, v) => storage.set(k, String(v)), removeItem: (k) => storage.delete(k)}
  const winHandlers = {}
  const window = {sessionStorage: store, localStorage: store, location: nav ? {pathname: '/portal/admin/zoe', search: '', hash: '#zoe-live', assign() {}} : {assign() {}},
    history: nav ? {pushState() {}, replaceState() {}} : undefined, scrollTo() {}, addEventListener: (k, fn) => { winHandlers[k] = fn }, removeEventListener() {}, dispatchEvent() {}}
  const ctx = vm.createContext({window, document: {cookie: '', baseURI: 'https://test.invalid/', title: ''}, AbortController, Event, setInterval() {}, clearInterval() {}, ...(perf ? {performance: perf} : {}),
    // Browseruhr steuerbar (Schlaf-Erkennung): Date.now() liefert wall.t
    ...(wall ? {Date: class extends Date { static now() { return wall.t } }} : {}),
    setTimeout: (f, ms) => { timers.push({f, ms}); return timers.length }, clearTimeout: (i) => { if (timers[i - 1]) timers[i - 1].f = null }})
  vm.runInContext(read('public/zoe-ui/zoe.js'), ctx)
  const item = () => ({id: SEC, market: 'DE', handle: 'anna', live: true, eligible: 'free', status: 'active', version: 0, own: false, takeRoom: ROOM, session: START, ...itemOver})
  const fail = (m) => Object.assign(new Error(m), {zoe: m})
  const calls = {decide: 0, status: 0, cancel: 0, query: 0}
  const api = {
    query: async () => {
      const i = calls.query++
      const r = queryFn ? await queryFn(i) : resultOver
      if (r instanceof Error) throw r
      return {total: 1 + extraItems.length, items: [item(), ...extraItems.map((o) => ({...item(), ...o}))], counts: {own: 0, live: 1, mine: 0, watch: 0}, summary: {asOf: 'Test'}, ...r}
    },
    async decide({state, version, expectRoom, expectSession}) {
      calls.decide++
      assert.equal(state, 'mine')
      const res = await lib.greenTail(db.supabase, SEC, 'DE', expectRoom, expectSession, {expectedVersion: version}, recheckFrom)
      if (hold) await hold                                  // Antwort zurueckhalten (Codex B1-0831)
      throw Object.assign(fail(res.message), res.retry ? {retry: res.retry} : {}, 'order' in res ? {order: res.order, expiresAt: res.expiresAt} : {},
        'recheckFrom' in res ? {recheckFrom: res.recheckFrom} : {}, 'recheckIn' in res ? {recheckIn: res.recheckIn} : {})
    },
    async takeStatus({order}) {
      calls.status++
      if (statusHold) await statusHold                     // Statusabfrage laeuft, Antwort steht aus
      const res = await lib.takeStatus(db.supabase, {data: {order}}, () => {}, 'kein Zugriff', {bad_request: 'bad'})
      if (!res.ok) throw Object.assign(fail(res.message), res.closed ? {closed: true} : {}, res.reason ? {reason: res.reason} : {})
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
  // Klickfenster: gesamter gezeichneter Inhalt (Karten, Dialog), um Knopf oder Hinweis zu pruefen
  const html = () => [...Object.values(nodes).map((n) => n.innerHTML), nodes.dialog.innerHTML].join(' ')
  return {html, nodes, instance, timers, storage, window, winHandlers, click, tick, calls, warn: () => lookup('#take-warn'), status: () => lookup('#take-status'), toast: () => lookup('.toast').innerHTML,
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


// ---- Klickfenster (Oberchat, Entwurf 23.12.): "Bestätigen" nur bei Sichtung <= live_take_klick_frist, DE und FR ----
const GATE = await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(read('lib/zoe-ui/take-window.ts'))).toString('base64'))
const SRV_NOW = Date.parse('2026-12-23T16:00:00Z')
const fenster = async (alterMs, {perfStart = 1000, over = {}, result = {}} = {}) => {
  const db = await setup()
  const clock = {t: perfStart}
  const seenAt = SRV_NOW - alterMs
  const ui = await mountUi(db, {perf: {now: () => clock.t}, resultOver: {takeWindow: true, serverNow: SRV_NOW, ...result},
    itemOver: {seenAt, takeUntil: seenAt + GATE.TAKE_SICHTUNG_MAX_MS, ...over}})
  await ui.click('profile')
  return {db, ui, clock}
}

test('Klickfenster: App-Frist = SQL live_take_klick_frist (gleiche Quelle), Klick lehnt erst UEBER der Frist ab', () => {
  const m = M.match(/function public\.live_take_klick_frist\(\) returns interval\s+language sql immutable[^$]*\$\$ select interval '(\d+) minutes' \$\$/)
  assert.ok(m, 'live_take_klick_frist im Entwurf')
  assert.equal(GATE.TAKE_SICHTUNG_MAX_MS, Number(m[1]) * 60_000)
  assert.match(M, /r\.status_at > v_now or r\.status_at < v_now - public\.live_take_klick_frist\(\)/)   // genau die Frist ist noch erlaubt
  assert.equal(GATE.takeUntilFor({takeRoom: '7001', seenAt: 1000}), 1000 + GATE.TAKE_SICHTUNG_MAX_MS)
  for (const p of [{seenAt: 1000}, {takeRoom: '', seenAt: 1000}, {takeRoom: '7001'}, {takeRoom: '7001', seenAt: NaN}, {takeRoom: '7001', seenAt: Infinity}])
    assert.equal(GATE.takeUntilFor(p), undefined, JSON.stringify(p))
  assert.equal(GATE.takeWindowEnabled({}), true)
  assert.equal(GATE.takeWindowEnabled({ZOE_TAKE_FENSTER: '0'}), false)
  // Server: takeUntil je Profil aus take-window.ts, takeWindow und serverNow in der Antwort; kein FR-Schalter
  const SRV = read('lib/zoe-ui/server.ts')
  assert.match(SRV, /const bis = p\.own \? undefined : takeUntilFor\(p\);/)
  assert.match(SRV, /takeWindow: takeWindowEnabled\(\),\n\s+serverNow: Date\.now\(\),/)
  assert.doesNotMatch(SRV + ACT, /ZOE_TAKE_FR|takeBlocked/)
})

test('Klickfenster: Sichtung 170 s -> aktiv; 185 s -> grau mit Hinweis, Klick schickt nichts; gilt fuer DE und FR', async () => {
  for (const market of ['DE', 'FR']) {
    {
      const {ui} = await fenster(170_000, {over: {market}})
      assert.ok(ui.html().includes('data-a="mine"'), market)
    }
    const {ui, db} = await fenster(185_000, {over: {market}})
    assert.ok(!ui.html().includes('data-a="mine"'), market)
    assert.ok(ui.html().includes('Zuletzt vor 3 Min. LIVE gesehen. Bestätigen geht erst nach der nächsten Sichtung.'), market)
    await ui.click('mine')
    assert.equal(ui.calls.decide, 0, market)
    assert.equal(ui.calls.cancel, 0, market)
    assert.equal((await db.pg.query(`select count(*)::int n from public.live_take_orders`)).rows[0].n, 0)
  }
})

test('Klickfenster: Grenzwert genau 180 s aktiv (wie Server), 180001 ms grau', async () => {
  assert.ok((await fenster(180_000)).ui.html().includes('data-a="mine"'))
  assert.ok(!(await fenster(180_001)).ui.html().includes('data-a="mine"'))
})

test('Klickfenster: fehlende Werte und Sichtung in der Zukunft -> grau', async () => {
  for (const over of [{takeUntil: undefined}, {takeRoom: undefined}, {seenAt: undefined}, {takeUntil: NaN}, {seenAt: SRV_NOW + 60_000, takeUntil: SRV_NOW + 240_000}]) {
    const {ui} = await fenster(10_000, {over})
    assert.ok(!ui.html().includes('data-a="mine"'), JSON.stringify(over))
    assert.ok(ui.html().includes('LIVE-Sichtung fehlt. Bestätigen geht erst nach der nächsten Sichtung.'), JSON.stringify(over))
  }
  const db = await setup()
  const ui = await mountUi(db, {perf: {now: () => 0}, resultOver: {takeWindow: true}, itemOver: {seenAt: SRV_NOW, takeUntil: SRV_NOW + 180_000}})
  await ui.click('profile')
  assert.ok(!ui.html().includes('data-a="mine"'), 'ohne serverNow grau')
})

test('Klickfenster: Zeit ueber performance.now (nie rueckwaerts), Tab-Rueckkehr bewertet sofort neu; Browseruhr egal', async () => {
  const {ui, clock} = await fenster(170_000)
  assert.ok(ui.html().includes('data-a="mine"'))
  clock.t += 20_000                                                // 20 s spaeter (Tab im Hintergrund)
  ui.winHandlers.focus()
  for (let i = 0; i < 6; i++) await settle()
  assert.ok(!ui.html().includes('data-a="mine"'), 'nach Rueckkehr grau')
  assert.ok(ui.html().includes('Zuletzt vor 3 Min. LIVE gesehen'))
  clock.t -= 60_000                                                // Uhr laeuft rueckwaerts: bleibt grau
  ui.winHandlers.focus()
  for (let i = 0; i < 6; i++) await settle()
  assert.ok(!ui.html().includes('data-a="mine"'), 'rueckwaerts bleibt grau')
  const UI_SRC = read('vendor/zoe-ui/src/ui.js')
  assert.doesNotMatch(UI_SRC, /takeUntil\s*=[^=]/)                 // nur neue Serverdaten machen wieder aktiv
  assert.doesNotMatch(UI_SRC, /Date\.now\(\)[^\n]*takeUntil|takeUntil[^\n]*Date\.now\(\)/)
  assert.match(UI_SRC, /\(result\?\.takeWindow===true&&Number\.isFinite\(srvNow\(\)\)\?srvNow\(\):Date\.now\(\)\)>=p\.scoutUntil/)   // scoutUntil ueber Serverzeit
})

test('Klickfenster: eigene Auswahl ("Zurück") bleibt; neues Bestaetigen prueft das aktuelle Profil ("Rückgängig" frei, s. Folgecommit)', async () => {
  const {ui} = await fenster(600_000, {over: {status: 'mine'}})
  assert.ok(ui.html().includes('data-a="active"'), 'Zurück bleibt')
  // decide() nutzt fuer die Pruefung das aktuelle Profil aus result.items, nicht das gespeicherte undo-Objekt
  const UI_SRC = read('vendor/zoe-ui/src/ui.js')
  assert.match(UI_SRC, /const cur=state==='mine'&&p&&Array\.isArray\(result\?\.items\)\?result\.items\.find\(i=>i\.id===p\.id\)\|\|p:p;\n \/\* Folgecommit 0ad025b[^\n]*\*\/\n if\(state==='mine'&&!reverse&&cur&&takeShut\(cur\)\)/)
  // abgelaufenes Bestaetigen wird VOR stopAuto abgefangen (bricht keinen laufenden Auftrag ab)
  const g = UI_SRC.indexOf("const w=q&&takeShut(q);if(w)return toast(w)}"), s = UI_SRC.indexOf("'global-active','confirm-off'].includes(b.dataset.a))stopAuto();")
  assert.ok(g > 0 && s > g)
})

test('Klickfenster: frische Sichtung erreicht den Server; undo-Objekt traegt kein takeUntil (Pruefung daher am aktuellen Profil, s. o.)', async () => {
  const {ui} = await fenster(30_000)
  // gespeichertes undo-Objekt wie in ui.js (nur id, version, previous) -> decide(undo,'mine',true)
  ui.instance                                                       // Instanz bleibt
  const UI_SRC = read('vendor/zoe-ui/src/ui.js')
  assert.match(UI_SRC, /undo=\{id:p\.id,version:r\.revision,previous:/)
  await ui.click('mine')                                            // frische Sichtung: normaler Weg
  assert.equal(ui.calls.decide, 1)
})

test('Klickfenster: checkTake ersetzt keinen fremden Dialog, nur ein offenes Profil', async () => {
  const {ui, clock} = await fenster(170_000)
  ui.nodes.dialog.innerHTML = '<div data-id="sec_anna"><p>Global aktivieren</p></div>'   // anderer Dialog mit data-id
  clock.t += 20_000
  ui.winHandlers.focus()
  for (let i = 0; i < 6; i++) await settle()
  assert.match(ui.nodes.dialog.innerHTML, /Global aktivieren/)
})

test('Klickfenster: ohne takeWindow wie bisher', async () => {
  const db = await setup()
  const alt = await mountUi(db, {itemOver: {seenAt: SRV_NOW - 600_000, takeUntil: SRV_NOW - 420_000}})
  await alt.click('profile')
  assert.ok(alt.html().includes('data-a="mine"'), 'Schalter aus: unveraendert')
})


// ---- Klickfenster, Folgecommit zu 0ad025b (Codex/Pruefer A/B) ----
test('Folgecommit 0ad025b: "Rückgängig" bleibt frei, auch wenn das Fenster zwischen Freigeben und Rückgängig abgelaufen ist', () => {
  const UI_SRC = read('vendor/zoe-ui/src/ui.js')
  // undo ruft decide(undo, undo.previous, true): reverse = true -> keine Fenstersperre (Server entscheidet)
  assert.match(UI_SRC, /if\(a==='undo'&&undo\)return decide\(undo,undo\.previous,true\);/)
  assert.match(UI_SRC, /if\(state==='mine'&&!reverse&&cur&&takeShut\(cur\)\)\{toast\(takeShut\(cur\)\);return\}/)
  // ein NEUES Bestaetigen (Knopf data-a="mine") wird weiter vor stopAuto am Fenster gemessen
  assert.match(UI_SRC, /if\(b\?\.dataset\.a==='mine'\)\{const did=b\.closest\('\[data-id\]'\)\?\.dataset\.id,q=result\?\.items\.find\(i=>i\.id===did\);/)
  assert.match(UI_SRC, /const w=q&&takeShut\(q\);if\(w\)return toast\(w\)\}\n if\(b&&\['off','mine','active','undo','global-active','confirm-off'\]\.includes\(b\.dataset\.a\)\)stopAuto\(\);/)
})

test('Folgecommit 0ad025b: performance.now rueckwaerts -> Zeitbasis verworfen, grau bis zu neuen Daten', async () => {
  const {ui, clock} = await fenster(100_000)
  assert.ok(ui.html().includes('data-a="mine"'))
  clock.t -= 60_000
  ui.winHandlers.focus()
  for (let i = 0; i < 6; i++) await settle()
  assert.ok(!ui.html().includes('data-a="mine"'), 'Rueckschritt: grau statt eingefroren')
})

test('Folgecommit 0ad025b: scoutUntil ueber Serverzeit nur bei takeWindow (Notabschaltung stellt altes Verhalten her)', () => {
  const UI_SRC = read('vendor/zoe-ui/src/ui.js')
  assert.match(UI_SRC, /\(result\?\.takeWindow===true&&Number\.isFinite\(srvNow\(\)\)\?srvNow\(\):Date\.now\(\)\)>=p\.scoutUntil/)
})


// ---- Klickfenster, Folgecommit zu 23a2cf1 (Codex/Pruefer A/B, Oberchat Weg A, Codex PROFIL-1904) ----
const fresh = (alterMs) => ({seenAt: SRV_NOW - alterMs, takeUntil: SRV_NOW - alterMs + GATE.TAKE_SICHTUNG_MAX_MS})
const mitUhr = (clock, over = {}) => ({perf: {now: () => clock.t}, itemOver: fresh(10_000), ...over})

test('Weg A: Vorab-Daten setzen keinen Anker; genau ein stiller Startabruf, bis dahin "Stand wird aktualisiert …"', async () => {
  const db = await setup()
  const clock = {t: 5_000}
  let los
  const zweiter = new Promise((r) => { los = r })
  const ui = await mountUi(db, mitUhr(clock, {queryFn: async (i) => {
    if (i === 0) return {takeWindow: true, serverNow: SRV_NOW, vorab: true}
    await zweiter
    return {takeWindow: true, serverNow: SRV_NOW}
  }}))
  await ui.click('profile')
  assert.equal(ui.calls.query, 2, 'genau ein Startabruf')
  assert.ok(!ui.html().includes('data-a="mine"'), 'bis zur Antwort grau')
  assert.ok(ui.html().includes('Stand wird aktualisiert …'))
  los()
  for (let i = 0; i < 12; i++) await settle()
  ui.winHandlers.focus()
  for (let i = 0; i < 6; i++) await settle()
  assert.ok(ui.html().includes('data-a="mine"'), 'nach dem Startabruf aktiv')
  assert.equal(ui.calls.query, 2, 'kein weiterer Abruf')
})

test('Weg A: ZOE_TAKE_FENSTER=0 (takeWindow aus) -> kein Startabruf, Ablauf wie heute', async () => {
  const db = await setup()
  const clock = {t: 5_000}
  const ui = await mountUi(db, mitUhr(clock, {queryFn: async () => ({takeWindow: false, serverNow: SRV_NOW, vorab: true})}))
  await ui.click('profile')
  assert.equal(ui.calls.query, 1)
  assert.ok(ui.html().includes('data-a="mine"'))
})

test('Weg A: Startabruf scheitert -> keine Wiederholung, Text "Aktueller Stand fehlt noch", nach regulaerem Abruf weg', async () => {
  const db = await setup()
  const clock = {t: 5_000}
  let scheitern
  const zweiter = new Promise((r) => { scheitern = r })
  const ui = await mountUi(db, mitUhr(clock, {queryFn: async (i) => {
    if (i === 0) return {takeWindow: true, serverNow: SRV_NOW, vorab: true}
    if (i === 1) { await zweiter; return Object.assign(new Error('weg'), {zoe: 'weg'}) }
    return {takeWindow: true, serverNow: SRV_NOW}
  }}))
  await ui.click('profile')                                         // Profil offen, Startabruf laeuft
  scheitern()
  for (let i = 0; i < 12; i++) await settle()
  assert.equal(ui.calls.query, 2)
  assert.ok(!ui.html().includes('data-a="mine"'))
  assert.ok(ui.html().includes('Aktueller Stand fehlt noch. Bestätigen geht nach der nächsten Aktualisierung.'))
  assert.ok(!ui.html().includes('Stand wird aktualisiert …'))
  await ui.instance.refresh()                                       // naechste regulaere Aktualisierung
  for (let i = 0; i < 12; i++) await settle()
  assert.equal(ui.calls.query, 3)
  await ui.click('profile')
  assert.ok(ui.html().includes('data-a="mine"'))
  assert.ok(!ui.html().includes('Aktueller Stand fehlt noch'))
})

test('Weg A: "Rückgängig" bleibt bedienbar, auch waehrend "Stand wird aktualisiert" und nach gescheitertem Startabruf', () => {
  const UI_SRC = read('vendor/zoe-ui/src/ui.js')
  // die Fenstersperre in decide() gilt nur ohne reverse; "Rückgängig" ruft decide(undo,undo.previous,true)
  assert.match(UI_SRC, /if\(a==='undo'&&undo\)return decide\(undo,undo\.previous,true\);/)
  assert.match(UI_SRC, /if\(state==='mine'&&!reverse&&cur&&takeShut\(cur\)\)\{toast\(takeShut\(cur\)\);return\}/)
  // die Sperre vor stopAuto greift nur fuer den Knopf data-a="mine", nicht fuer data-a="undo"
  assert.match(UI_SRC, /if\(b\?\.dataset\.a==='mine'\)\{const did=b\.closest\('\[data-id\]'\)\?\.dataset\.id,q=result\?\.items\.find\(i=>i\.id===did\);/)
})

test('Zwei Zeitschaetzungen: Zukunftspruefung streng (ab Eingang), 180-s-Grenze konservativ (ab Anfragestart)', async () => {
  // Anfrage dauert 5 s (performance laeuft waehrend der Abfrage weiter)
  const lauf = async (alterOderZukunft) => {
    const db = await setup()
    const clock = {t: 10_000}
    const ui = await mountUi(db, {perf: {now: () => clock.t}, itemOver: {seenAt: SRV_NOW + alterOderZukunft, takeUntil: SRV_NOW + alterOderZukunft + GATE.TAKE_SICHTUNG_MAX_MS},
      queryFn: async () => { clock.t += 5_000; return {takeWindow: true, serverNow: SRV_NOW} }})
    await ui.click('profile')
    return ui.html()
  }
  // Sichtung 3 s nach serverNow: obere Schaetzung haelt sie fuer vergangen, untere (streng) fuer Zukunft -> grau
  const z = await lauf(3_000)
  assert.ok(!z.includes('data-a="mine"'), 'Zukunft streng')
  assert.ok(z.includes('LIVE-Sichtung fehlt'))
  // Sichtung 177 s alt: untere Schaetzung 177 s (aktiv), obere 182 s -> grau (konservativ)
  assert.ok(!(await lauf(-177_000)).includes('data-a="mine"'), '180-s-Grenze konservativ')
  // Sichtung 170 s alt: beide unter 180 s -> aktiv
  assert.ok((await lauf(-170_000)).includes('data-a="mine"'))
})

test('Rueckschritt von performance.now waehrend einer laufenden Anfrage -> Antwort setzt keine Zeitbasis (grau)', async () => {
  const db = await setup()
  const clock = {t: 600_000}
  const ui = await mountUi(db, {perf: {now: () => clock.t}, itemOver: fresh(10_000),
    queryFn: async () => { clock.t -= 60_000; return {takeWindow: true, serverNow: SRV_NOW} }})
  await ui.click('profile')
  assert.ok(!ui.html().includes('data-a="mine"'))
  assert.ok(ui.html().includes('Aktueller Stand fehlt noch'))
})

test('PROFIL-1904 (Codex): Ablauf im offenen Profil waehrend laufender Statusantwort wird nachgeholt', async () => {
  const db = await setup()
  let release
  const statusHold = new Promise((r) => { release = r })
  const clock = {t: 1000}
  const seenAt = SRV_NOW - 170000
  const ui = await mountUi(db, {statusHold, perf: {now: () => clock.t}, resultOver: {takeWindow: true, serverNow: SRV_NOW}, itemOver: {seenAt, takeUntil: seenAt + 180000}})
  await ui.click('mine')
  await ui.click('profile')
  const t = ui.timers.find((x) => x.f && x.ms === 30000)
  const f = t.f; t.f = null
  const running = f()
  for (let i = 0; i < 6; i++) await settle()
  assert.ok(ui.nodes.dialog.open)
  assert.ok(ui.nodes.dialog.innerHTML.includes('data-a="mine"'))
  clock.t += 20000
  ui.winHandlers.focus()
  release()
  await running
  for (let i = 0; i < 12; i++) await settle()
  ui.winHandlers.focus()
  assert.ok(!ui.nodes.dialog.open || !ui.nodes.dialog.innerHTML.includes('data-a="mine"'), 'expired button remains')
})

test('PROFIL-1904: jedes Zuruecksetzen von pending holt checkTake nach (auch die zwei Stellen ausserhalb von finally)', () => {
  const UI_SRC = read('vendor/zoe-ui/src/ui.js')
  // nur noch ein einziges "pending=false" (in der Hilfsfunktion), alle Stellen rufen sie auf
  assert.equal((UI_SRC.match(/[;{]pending=false/g) || []).length, 1)
  assert.match(UI_SRC, /function pendingAus\(\)\{pending=false;if\(!disposed\)checkTake\(\)\}/)
  assert.ok((UI_SRC.match(/pendingAus\(\)/g) || []).length >= 6)
  // das offene Profil merkt sich seinen gezeichneten Stand; nachgeholt wird nur ohne pending
  // 30-min-Hinweis (Folgecommit 76c05e5): auch der Hinweisstand gehoert zum gezeichneten Stand
  assert.match(UI_SRC, /profilStand=\{id:p\.id,shut:!!takeShut\(p\),hint:recheckOffen\(p\)\}/)
})

test('PROFIL-1904: nach dem Schliessen der Ansicht (destroy) zeichnet checkTake nichts mehr', async () => {
  const db = await setup()
  const clock = {t: 1000}
  const ui = await mountUi(db, {perf: {now: () => clock.t}, resultOver: {takeWindow: true, serverNow: SRV_NOW}, itemOver: fresh(170_000)})
  await ui.click('profile')
  ui.instance.destroy()
  const vorher = ui.nodes.dialog.innerHTML
  clock.t += 20_000
  ui.winHandlers.focus()                                             // Harness entfernt Listener nicht: darf nichts tun
  for (let i = 0; i < 6; i++) await settle()
  assert.equal(ui.nodes.dialog.innerHTML, vorher)
})

test('scoutUntil vor stopAuto (Oberchat 18:59): Auftrag A laeuft, Klick auf B mit abgelaufener Pruefung -> A bleibt', async () => {
  for (const takeWindow of [true, false]) {
    const db = await setup()
    const clock = {t: 1000}
    const abgelaufen = Math.min(SRV_NOW, Date.now()) - 60_000
    const ui = await mountUi(db, {perf: {now: () => clock.t}, resultOver: {takeWindow, serverNow: SRV_NOW}, itemOver: fresh(10_000),
      extraItems: [{id: 'sec_bert', handle: 'bert', scoutUntil: abgelaufen}]})
    await ui.click('mine')                                           // Auftrag A startet
    assert.equal(ui.calls.decide, 1, String(takeWindow))
    await ui.click('mine', 'sec_bert')                               // Klick auf B: Pruefung abgelaufen
    assert.equal(ui.calls.cancel, 0, 'A nicht abgebrochen ' + takeWindow)
    assert.equal(ui.calls.decide, 1, 'keine neue Anforderung ' + takeWindow)
    assert.match(ui.toast(), /Prüfung abgelaufen\. Daten werden neu geladen\./)
    assert.equal(ui.pending(), 1, 'Auftrag A wartet weiter ' + takeWindow)
  }
})

test('scoutUntil vor stopAuto: Auftrag A laeuft, zulaessiger Klick auf B beendet A wie heute', async () => {
  for (const takeWindow of [true, false]) {
    const db = await setup()
    const clock = {t: 1000}
    const ui = await mountUi(db, {perf: {now: () => clock.t}, resultOver: {takeWindow, serverNow: SRV_NOW}, itemOver: fresh(10_000),
      extraItems: [{id: 'sec_bert', handle: 'bert', scoutUntil: Math.max(SRV_NOW, Date.now()) + 600_000}]})
    await ui.click('mine')
    await ui.click('mine', 'sec_bert')
    assert.equal(ui.calls.cancel, 1, 'A beendet ' + takeWindow)
  }
})

test('Weg A (Codex KETTE-1917): verspaetete Startantwort nach Marktwechsel verworfen, regulaerer Abruf loest auf', async () => {
  const db = await setup()
  const clock = {t: 5_000}
  let spaet
  const halt = new Promise((r) => { spaet = r })
  const ui = await mountUi(db, mitUhr(clock, {queryFn: async (i) => {
    if (i === 0) return {takeWindow: true, serverNow: SRV_NOW, vorab: true}
    if (i === 1) { await halt; return {takeWindow: true, serverNow: SRV_NOW - 3_600_000} }   // spaete Startantwort (alt)
    return {takeWindow: true, serverNow: SRV_NOW}
  }}))
  await ui.click('market-FR')                                       // Marktwechsel waehrend des Startabrufs
  for (let i = 0; i < 12; i++) await settle()
  spaet()
  for (let i = 0; i < 12; i++) await settle()
  await ui.click('profile')
  assert.equal(ui.calls.query, 3)
  assert.ok(!ui.html().includes('Stand wird aktualisiert'), 'nicht dauerhaft "wird aktualisiert"')
  assert.ok(ui.html().includes('data-a="mine"'), 'Zeitbasis aus dem regulaeren Abruf, nicht aus der spaeten Startantwort')
})

test('Weg A (Codex KETTE-1917): verspaetete Startantwort nach dem Abbau der Ansicht zeichnet nichts', async () => {
  const db = await setup()
  const clock = {t: 5_000}
  let spaet
  const halt = new Promise((r) => { spaet = r })
  const ui = await mountUi(db, mitUhr(clock, {queryFn: async (i) => {
    if (i === 0) return {takeWindow: true, serverNow: SRV_NOW, vorab: true}
    await halt
    return {takeWindow: true, serverNow: SRV_NOW}
  }}))
  await ui.click('profile')
  ui.instance.destroy()
  const vorher = ui.html()
  spaet()
  for (let i = 0; i < 12; i++) await settle()
  assert.equal(ui.html(), vorher)
  assert.equal(ui.calls.query, 2)
})


// ---- Klickfenster, Folgecommit zu 479e701 (Codex 2xP3, Pruefer A P3-2, Pruefer B P2/P3-2) ----
test('Folgecommit 479e701: Rueckschritt mit Erholung waehrend der Anfrage wird erkannt (Zaehler, nicht nur recv>=req)', async () => {
  const db = await setup()
  const clock = {t: 600_000}
  let ui
  ui = await mountUi(db, {perf: {now: () => clock.t}, itemOver: fresh(10_000), queryFn: async (i) => {
    if (i === 1) {                                                   // zweite Anfrage: 610 -> 590 (Rueckschritt) -> 605
      clock.t += 10_000; ui.winHandlers.focus()
      clock.t -= 20_000; ui.winHandlers.focus()
      clock.t += 15_000
    }
    return {takeWindow: true, serverNow: SRV_NOW}
  }})
  clock.t = 600_000
  await ui.instance.refresh()
  for (let i = 0; i < 12; i++) await settle()
  await ui.click('profile')
  assert.ok(!ui.html().includes('data-a="mine"'), 'keine Zeitbasis nach Rueckschritt in der Anfrage')
  assert.ok(ui.html().includes('Aktueller Stand fehlt noch'))
})

test('Folgecommit 479e701: ungueltige Startantwort -> nicht "Stand wird aktualisiert", sondern "Aktueller Stand fehlt noch"', async () => {
  const db = await setup()
  const clock = {t: 600_000}
  const ui = await mountUi(db, {perf: {now: () => clock.t}, itemOver: fresh(10_000), queryFn: async (i) => {
    if (i === 0) return {takeWindow: true, serverNow: SRV_NOW, vorab: true}
    clock.t -= 60_000                                                // Rueckschritt waehrend des Startabrufs
    return {takeWindow: true, serverNow: SRV_NOW}
  }})
  await ui.click('profile')
  assert.equal(ui.calls.query, 2)
  assert.ok(!ui.html().includes('Stand wird aktualisiert'))
  assert.ok(ui.html().includes('Aktueller Stand fehlt noch'))
})

test('Folgecommit 479e701 (Pruefer B P2): steht performance.now im Ruhezustand still, wird die Zeitbasis verworfen', async () => {
  const db = await setup()
  const clock = {t: 1_000}
  const wall = {t: Date.parse('2026-12-23T16:00:00Z')}
  const ui = await mountUi(db, {perf: {now: () => clock.t}, wall, resultOver: {takeWindow: true, serverNow: SRV_NOW}, itemOver: fresh(150_000)})
  await ui.click('profile')
  assert.ok(ui.html().includes('data-a="mine"'))
  wall.t += 60_000                                                   // Geraet schlief 60 s, performance.now stand
  ui.winHandlers.focus()
  for (let i = 0; i < 6; i++) await settle()
  assert.ok(!ui.html().includes('data-a="mine"'), 'nach dem Aufwachen grau')
  assert.ok(ui.html().includes('Aktueller Stand fehlt noch'))
})

test('Folgecommit 479e701: Zeit in takeShut einmal gelesen; Antwort zeichnet Profil nicht neu, solange pending', () => {
  const UI_SRC = read('vendor/zoe-ui/src/ui.js')
  assert.match(UI_SRC, /function takeShut\(p\)\{\n  if\(!result\|\|result\.takeWindow!==true\|\|!p\)return null;\n  schlafPruefen\(\);[^\n]*\n  const v=perfNow\(\)/)
  assert.match(UI_SRC, /\}else if\(dialog\.querySelector\('\.bigperson'\)&&!api\.demo&&!pending\)\{/)
  assert.doesNotMatch(UI_SRC, /Folgecommit 23a2cf1: zwei Schaetzungen/)
})


// ---- Klickfenster, Folgecommit zu f20535e (Codex P2, Pruefer A/B P3) ----
test('Folgecommit f20535e (Codex P2): Schlaf waehrend laufender Anfrage -> Antwort setzt keine Basis', async () => {
  const db = await setup()
  const clock = {t: 1_000}
  const wall = {t: Date.parse('2026-12-23T16:00:00Z')}
  const ui = await mountUi(db, {perf: {now: () => clock.t}, wall, itemOver: fresh(150_000),
    queryFn: async () => { wall.t += 60_000; return {takeWindow: true, serverNow: SRV_NOW} }})   // 60 s Schlaf, perf steht
  await ui.click('profile')
  assert.ok(!ui.html().includes('data-a="mine"'), 'keine Basis nach Schlaf in der Anfrage')
  assert.ok(ui.html().includes('Aktueller Stand fehlt noch'))
})

test('Folgecommit f20535e (Pruefer A/B P3): Klick direkt nach dem Aufwachen (ohne Takt) schickt nichts', async () => {
  const db = await setup()
  const clock = {t: 1_000}
  const wall = {t: Date.parse('2026-12-23T16:00:00Z')}
  const ui = await mountUi(db, {perf: {now: () => clock.t}, wall, resultOver: {takeWindow: true, serverNow: SRV_NOW}, itemOver: fresh(150_000)})
  await ui.click('profile')
  assert.ok(ui.html().includes('data-a="mine"'))
  wall.t += 60_000                                                   // Schlaf, kein focus/Takt
  await ui.click('mine')
  assert.equal(ui.calls.decide, 0, 'Klick nach Schlaf geht nicht an den Server')
  assert.equal(ui.calls.query, 1, 'kein zusaetzlicher Abruf')
})

test('Folgecommit f20535e (Pruefer A P3-4): Schlaf-Erkennung ruft nichts ab; konstanter Versatz der Browseruhr ohne Wirkung', async () => {
  const db = await setup()
  const clock = {t: 1_000}
  const wall = {t: Date.parse('2026-12-23T16:00:00Z') + 5 * 3_600_000}   // Browseruhr 5 h vor
  const ui = await mountUi(db, {perf: {now: () => clock.t}, wall, resultOver: {takeWindow: true, serverNow: SRV_NOW}, itemOver: fresh(150_000)})
  await ui.click('profile')
  clock.t += 20_000; wall.t += 20_000                                // beide Uhren laufen gleich: 170 s, aktiv
  ui.winHandlers.focus()
  for (let i = 0; i < 6; i++) await settle()
  assert.ok(ui.html().includes('data-a="mine"'), 'Versatz allein macht nicht grau')
  clock.t += 20_000; wall.t += 20_000                                // 190 s: grau wegen Alter
  ui.winHandlers.focus()
  for (let i = 0; i < 6; i++) await settle()
  assert.ok(!ui.html().includes('data-a="mine"'))
  assert.ok(ui.html().includes('Zuletzt vor 3 Min. LIVE gesehen'), 'Grund ist das Alter, nicht der Versatz')
  assert.equal(ui.calls.query, 1)
})

test('Folgecommit f20535e (Pruefer B P3-4): bei pending verpasste Profil-Aktualisierung wird nachgeholt (profilStand verworfen)', () => {
  const UI_SRC = read('vendor/zoe-ui/src/ui.js')
  assert.match(UI_SRC, /\}else if\(dialog\.querySelector\('\.bigperson'\)&&!api\.demo&&pending\)\{profilStand=null\}/)
  assert.match(UI_SRC, /function takeShut\(p\)\{\n  if\(!result\|\|result\.takeWindow!==true\|\|!p\)return null;\n  schlafPruefen\(\);/)
  assert.match(UI_SRC, / schlafPruefen\(\);const reqPerf=perfNow\(\),reqGen=perfGen,reqWall=Date\.now\(\);/)
})


// ---- 30-min-Hinweis (Oberchat 23.12., a+c): Pruefzeit je Profil, nur Text, Knopf unveraendert ----
const MJ = await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(read('lib/zoe-ui/model.ts'))).toString('base64'))
const uhr = (ms) => new Date(ms).toLocaleTimeString('de-DE', {timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit'})

test('30-min-Hinweis: PRUEF_FRISCHE_MS = 30 Min. (FRISCHE_MIN im Pruefdienst); juengste Pruefzeit <= now, gleich welches Ergebnis', () => {
  assert.equal(MJ.PRUEF_FRISCHE_MS, 30 * 60_000)
  const now = SRV_NOW
  const checks = [
    {id: SEC, market: 'DE', room: ROOM, eligible: false, at: now - 20 * 60_000},
    {id: SEC, market: 'DE', room: '1', eligible: null, at: now - 5 * 60_000},     // juengste, unklar, anderer Raum
    {id: SEC, market: 'DE', room: ROOM, eligible: true, at: now + 60_000},        // Zukunft zaehlt nicht
    {id: SEC, market: 'FR', room: ROOM, eligible: true, at: now - 60_000},        // anderer Markt
    {id: 'x', market: 'DE', room: ROOM, eligible: true, at: now - 60_000},        // anderer Creator
    {id: SEC, market: 'DE', room: ROOM, eligible: true, at: Number.NaN},
  ]
  assert.equal(MJ.lastCheckFor(checks, SEC, 'DE', now), now - 5 * 60_000)
  assert.equal(MJ.lastCheckFor(checks, 'y', 'DE', now), undefined)
  assert.deepEqual(MJ.recheckFor(now - 5 * 60_000), {lastCheckAt: now - 5 * 60_000, recheckFrom: now + 25 * 60_000})
  assert.deepEqual(MJ.recheckFor(undefined), {})
  assert.deepEqual(MJ.recheckFor(Number.NaN), {})
  // Modell gibt NUR die Zeit weiter (kein Ergebnis eines negativen/unklaren Befunds)
  const MODEL = read('lib/zoe-ui/model.ts')
  assert.match(MODEL, /\.\.\.recheckFor\(lastAt\.get\(id\)\),/)
  assert.match(MODEL, /if \(check\.market !== market\) continue;\n      noteLastCheck\(lastAt, check\.id, check\.at, now\);/)
  // Folgecommit 76c05e5 (Codex P2): Zukunftswert verdraengt keine aeltere gueltige Zeit
  const la = new Map()
  for (const c of [{id: 'a', at: now - 5 * 60_000}, {id: 'a', at: now + 3_000}, {id: 'a', at: Number.NaN}, {id: 'a', at: now - 9 * 60_000}])
    MJ.noteLastCheck(la, c.id, c.at, now)
  assert.equal(la.get('a'), now - 5 * 60_000)
  MJ.noteLastCheck(la, 'b', now + 1, now)
  assert.equal(la.has('b'), false)
  assert.match(MODEL, /lastCheckAt\?: number; \/\/ 30-min-Hinweis/)
})

test('30-min-Hinweis: gerade_geprueft nennt bei bekannter Pruefzeit die Uhrzeit (spaeterer Wert aus Sperre und recheckFrom)', async () => {
  const sb = (retry) => ({rpc: async () => ({data: {ok: false, reason: 'gerade_geprueft', detail: 'live_not_fresh', retry_in_s: retry}, error: null})})
  const rf = Date.now() + 22 * 60_000
  const m = (await lib.greenTail(sb(130), SEC, 'DE', ROOM, START, {expectedVersion: 0}, rf)).message
  assert.match(m, /^Kürzlich geprüft, Ergebnis reicht nicht für eine Reservierung\. Nichts angefordert\. Neue Prüfung voraussichtlich ab (\d\d:\d\d) Uhr\. Erneut bestätigen frühestens in etwa 3 Min\., sobald das LIVE neu gesehen wurde\.$/)
  assert.equal(m.match(/ab (\d\d:\d\d) Uhr/)[1], uhr(rf))
  // Sperre laenger als recheckFrom: spaeterer Zeitpunkt
  const m2 = (await lib.greenTail(sb(40 * 60), SEC, 'DE', ROOM, START, {expectedVersion: 0}, Date.now() + 60_000)).message
  const rf2 = Date.now() + 60_000
  const m3 = (await lib.greenTail(sb(40 * 60), SEC, 'DE', ROOM, START, {expectedVersion: 0}, rf2)).message
  assert.ok(m2 && m3.includes('voraussichtlich ab ' + uhr(rf2) + ' Uhr. Erneut bestätigen frühestens in etwa 40 Min.'), m3)
  const ohne = {rpc: async () => ({data: {ok: false, reason: 'gerade_geprueft'}, error: null})}
  assert.match((await lib.greenTail(ohne, SEC, 'DE', ROOM, START, {expectedVersion: 0}, rf)).message, /Uhr\. Dann erneut bestätigen, sobald das LIVE neu gesehen wurde\.$/)
  // recheckFrom vorbei oder unbekannt: heutiger Text
  for (const r of [undefined, Date.now() - 1000])
    assert.match((await lib.greenTail(sb(130), SEC, 'DE', ROOM, START, {expectedVersion: 0}, r)).message, /Frühestens in etwa 3 Min\. erneut versuchen/)
})

test('30-min-Hinweis: Auftrag vor recheckFrom -> Wartetext ohne "Prüfung läuft", mit Uhrzeit und Frist; Knopf bleibt aktiv', async () => {
  const db = await setup()
  const rf = Date.now() + 10 * 60_000
  const ui = await mountUi(db, {recheckFrom: rf, itemOver: {lastCheckAt: rf - MJ.PRUEF_FRISCHE_MS, recheckFrom: rf}})
  await ui.click('profile')
  // Karte/Profil: Hinweis steht, Knopf unveraendert da
  assert.ok(ui.html().includes('Kürzlich geprüft. Neue Prüfung voraussichtlich ab ' + uhr(rf) + ' Uhr.'))
  assert.ok(ui.html().includes('data-a="mine"'), 'Knopf ruht nicht')
  await ui.click('mine')
  const st = ui.status().innerHTML
  assert.ok(!st.includes('Prüfung läuft'), st)
  assert.match(st, new RegExp('Ausgewählt, noch nicht reserviert\\. Neue Prüfung voraussichtlich ab ' + uhr(rf) + ' Uhr, Frist bis \\d\\d:\\d\\d Uhr\\. Seite bitte offen lassen'))
  assert.ok(!st.includes('nach der Frist'), 'recheckFrom vor der Frist (15 Min.)')
})

test('30-min-Hinweis: recheckFrom nach der Auftragsfrist wird ehrlich dazugesagt; ohne Pruefzeit heutiger Text', async () => {
  {
    const db = await setup()
    const rf = Date.now() + 25 * 60_000
    const ui = await mountUi(db, {recheckFrom: rf, itemOver: {lastCheckAt: rf - MJ.PRUEF_FRISCHE_MS, recheckFrom: rf}})
    await ui.click('mine')
    assert.match(ui.status().innerHTML, /Die neue Prüfung liegt voraussichtlich nach der Frist, in diesem Auftrag ist dann keine Reservierung zu erwarten\./)
  }
  {
    const db = await setup()
    const ui = await mountUi(db)
    await ui.click('profile')
    assert.ok(ui.html().includes('data-a="mine"'))
    assert.ok(!ui.html().includes('Kürzlich geprüft. Neue Prüfung'))
    await ui.click('mine')
    assert.match(ui.status().innerHTML, /Ausgewählt \(bei Auswahl LIVE\)\. Prüfung läuft, noch nicht reserviert\. Frist bis/)
  }
})

test('30-min-Hinweis: Fristende nennt die voraussichtliche neue Pruefung; Hinweis nicht bei gueltigem Beleg (videoKey) oder abgelaufenem recheckFrom', async () => {
  const db = await setup()
  const rf = Date.now() + 25 * 60_000
  const ui = await mountUi(db, {recheckFrom: rf, itemOver: {lastCheckAt: rf - MJ.PRUEF_FRISCHE_MS, recheckFrom: rf}})
  await ui.click('mine')
  await db.pg.query(`update public.live_take_orders set clicked_at = clicked_at - interval '16 minutes', expires_at = expires_at - interval '16 minutes'`)
  await ui.tick()
  assert.match(ui.toast(), new RegExp('Nicht reserviert.*Neue Prüfung voraussichtlich ab ' + uhr(rf) + ' Uhr\\.'))
  const jung = Date.now() - 60_000
  for (const over of [{checkedAt: jung, lastCheckAt: jung, recheckFrom: jung + MJ.PRUEF_FRISCHE_MS}, {recheckFrom: Date.now() - 1000, lastCheckAt: Date.now() - MJ.PRUEF_FRISCHE_MS - 1000}]) {
    const ui2 = await mountUi(await setup(), {itemOver: {lastCheckAt: rf - MJ.PRUEF_FRISCHE_MS, recheckFrom: rf, ...over}})
    await ui2.click('profile')
    assert.ok(ui2.html().includes('data-a="mine"'), 'Profil offen, Knopf da')
    assert.ok(!ui2.html().includes('Kürzlich geprüft. Neue Prüfung'), JSON.stringify(over))
  }
  // Server: geschlossener Auftrag nennt seinen Grund; Adapter reicht recheckFrom und reason durch
  const ACT2 = read('app/portal/admin/zoe/actions.ts'), ADM = read('components/zoe-ui/ZoeAdmin.tsx')
  assert.match(ACT2, /closed: true, reason: String\(r\.reason\) \};/)
  assert.match(ADM, /"recheckFrom" in res && typeof res\.recheckFrom === "number" \? \{ recheckFrom: res\.recheckFrom \} : \{\}/)
  assert.match(ADM, /res\.closed \? \{ closed: true, \.\.\.\(res\.reason \? \{ reason: res\.reason \} : \{\}\) \} : \{\}/)
})


// ---- 30-min-Hinweis, Folgecommit zu 76c05e5 (Codex P2, Pruefer A/B) ----
test('Folgecommit 76c05e5 (Pruefer B P2): Hinweis auch bei videoKey, solange kein Beleg <= 3 Min. (= live_take_beleg_frist)', async () => {
  const m = M.match(/function public\.live_take_beleg_frist\(\) returns interval\s+language sql immutable[^$]*\$\$ select interval '(\d+) minutes' \$\$/)
  assert.ok(m)
  assert.equal(Number(read('vendor/zoe-ui/src/ui.js').match(/const TAKE_BELEG_MS=([0-9]+);/)[1]), Number(m[1]) * 60_000)
  const alt = Date.now() - 10 * 60_000                                   // positive Pruefung vor 10 Min.: Klick braucht neue Pruefung
  const ui = await mountUi(await setup(), {itemOver: {videoKey: ROOM, checkedAt: alt, lastCheckAt: alt, recheckFrom: alt + MJ.PRUEF_FRISCHE_MS}})
  await ui.click('profile')
  assert.ok(ui.html().includes('Kürzlich geprüft. Neue Prüfung voraussichtlich ab ' + uhr(alt + MJ.PRUEF_FRISCHE_MS) + ' Uhr.'))
  assert.ok(ui.html().includes('data-a="mine"'))
})

test('Folgecommit 76c05e5 (Codex P2): Browseruhr 5 h vor -> Wartetext bleibt beim Hinweis (Restdauer vom Server)', async () => {
  const db = await setup()
  const rf = Date.now() + 10 * 60_000
  const wall = {t: Date.now() + 5 * 3_600_000}
  const ui = await mountUi(db, {wall, recheckFrom: rf, itemOver: {lastCheckAt: rf - MJ.PRUEF_FRISCHE_MS, recheckFrom: rf}})
  await ui.click('profile')
  await ui.click('mine')
  const st = ui.status().innerHTML
  assert.ok(!st.includes('Prüfung läuft'), st)
  assert.ok(st.includes('Neue Prüfung voraussichtlich ab ' + uhr(rf) + ' Uhr'), st)
})

test('Folgecommit 76c05e5 (Codex P2): Wartegrund des Servers behaelt den Hinweis (z. B. Pruefbudget)', async () => {
  const db = await setup()
  await db.pg.query(`insert into public.live_check_attempts (market, room_id, creator_id, kind, attempted_at)
    select 'DE', (8000 + g)::text, 'c' || g, 'neu', now() - interval '30 minutes' from generate_series(1,180) g`)
  const rf = Date.now() + 25 * 60_000
  const ui = await mountUi(db, {recheckFrom: rf, itemOver: {lastCheckAt: rf - MJ.PRUEF_FRISCHE_MS, recheckFrom: rf}})
  await ui.click('profile')
  await ui.click('mine')
  await ui.tick()
  const st = ui.status().innerHTML
  assert.match(st, /Prüfbudget gerade ausgeschöpft, Prüfung wird nachgeholt\. Noch nicht reserviert\. Neue Prüfung voraussichtlich ab \d\d:\d\d Uhr, Frist bis \d\d:\d\d Uhr\. Die neue Prüfung liegt voraussichtlich nach der Frist/)
})

test('Folgecommit 76c05e5 (Pruefer A P2-1/P2-2): Frist in Berliner Zeit; offenes Profil verliert abgelaufenen Hinweis', async () => {
  const UI_SRC = read('vendor/zoe-ui/src/ui.js')
  assert.match(UI_SRC, /const until=Number\.isFinite\(expiresAt\)\?uhrBerlin\(expiresAt\):'';/)
  const rf = Date.now() + 5 * 60_000
  const wall = {t: Date.now()}
  const ui = await mountUi(await setup(), {wall, itemOver: {lastCheckAt: rf - MJ.PRUEF_FRISCHE_MS, recheckFrom: rf}})
  await ui.click('profile')
  assert.ok(ui.nodes.dialog.innerHTML.includes('Kürzlich geprüft. Neue Prüfung'))
  wall.t = rf + 1_000
  ui.winHandlers.focus()
  for (let i = 0; i < 6; i++) await settle()
  assert.ok(!ui.nodes.dialog.innerHTML.includes('Kürzlich geprüft. Neue Prüfung'), 'Profil neu gezeichnet')
})

// Oberchat 22:14 (Codex-Befund, AN_CLAUDE_DIREKT_AURA_ZOEPC_PROFIL_2312_2206.md): Test uebernommen
test('Hinweisablauf im offenen Profil ohne Aenderung des Klickfensters', async () => {
  const {ui,clock,db}=await fenster(10000,{over:{lastCheckAt:SRV_NOW-1799000,recheckFrom:SRV_NOW+1000}})
  const dialog=ui.nodes.dialog
  assert.ok(dialog.innerHTML.includes('voraussichtlich ab'),'vor Ablauf fehlt Hinweis')
  dialog.scrollTop=70
  clock.t+=2000
  ui.winHandlers.focus()
  assert.ok(dialog.innerHTML.includes('data-a="mine"'))
  assert.ok(!dialog.innerHTML.includes('voraussichtlich ab'),'abgelaufene Uhrzeit bleibt im offenen Profil stehen')
  assert.equal(dialog.scrollTop,70)
  await db.pg.close()
})

test('Folgecommit c57a209 (Codex P2): Restdauer monoton (performance.now) - Uhrsprung der Browseruhr im Auftrag wirkt nicht', async () => {
  const db = await setup()
  const rf = Date.now() + 10 * 60_000
  const clock = {t: 1_000}
  const wall = {t: Date.now()}
  const ui = await mountUi(db, {perf: {now: () => clock.t}, wall, recheckFrom: rf, itemOver: {lastCheckAt: rf - MJ.PRUEF_FRISCHE_MS, recheckFrom: rf}})
  await ui.click('profile')
  await ui.click('mine')
  assert.ok(ui.status().innerHTML.includes('Neue Prüfung voraussichtlich ab ' + uhr(rf) + ' Uhr'))
  wall.t += 3_600_000                                              // Browseruhr springt 1 h vor, perf laeuft normal
  clock.t += 30_000
  await ui.tick()
  let st = ui.status().innerHTML
  assert.ok(!st.includes('Prüfung läuft') && st.includes('Neue Prüfung voraussichtlich ab'), st)
  clock.t += 10 * 60_000                                           // Restdauer wirklich abgelaufen
  await ui.tick()
  st = ui.status().innerHTML
  assert.ok(!st.includes('Neue Prüfung voraussichtlich ab'), st)
})

test('Folgecommit 57a52f4 (Codex P2): Rueckschritt von performance.now beendet den Hinweis endgueltig, abgelaufener Hinweis kehrt nie zurueck', async () => {
  for (const art of ['rueckschritt', 'ablauf']) {
    const db = await setup()
    const rf = Date.now() + 10 * 60_000
    const clock = {t: 1_000_000}
    const ui = await mountUi(db, {perf: {now: () => clock.t}, recheckFrom: rf, itemOver: {lastCheckAt: rf - MJ.PRUEF_FRISCHE_MS, recheckFrom: rf}})
    await ui.click('profile')
    await ui.click('mine')
    assert.ok(ui.status().innerHTML.includes('Neue Prüfung voraussichtlich ab'), art)
    if (art === 'rueckschritt') clock.t -= 900_000                 // performance.now springt zurueck
    else clock.t += 11 * 60_000                                    // Restdauer abgelaufen
    await ui.tick()
    assert.ok(!ui.status().innerHTML.includes('Neue Prüfung voraussichtlich ab'), art + ' 1')
    clock.t = art === 'rueckschritt' ? clock.t + 30_000 : 1_000_000 + 60_000   // danach: weiter bzw. zurueck in die Restdauer
    await ui.tick()
    await ui.tick()
    assert.ok(!ui.status().innerHTML.includes('Neue Prüfung voraussichtlich ab'), art + ' 2: kehrt nicht zurueck')
  }
})
