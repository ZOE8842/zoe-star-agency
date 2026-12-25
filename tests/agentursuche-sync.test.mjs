// Agentursuche (Weg b) · Sync-Endpunkte offen / uebernahme / ergebnis · ENTWURF-Abnahme.
// Die echten Routen laufen hier gegen die PGlite-Fassung von 0090 (supabase/entwurf, NICHT eingespielt).
// Keine Supabase-Verbindung, kein Euler-Abruf, keine echten Schluessel: Bearer und Supabase-Werte sind Attrappen.
// Aufruf: node --test tests/agentursuche-sync.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes, createRequire} from 'node:module'
import {pathToFileURL} from 'node:url'
import {PGlite} from '@electric-sql/pglite'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')
const req = createRequire(import.meta.url)
const url = (js) => 'data:text/javascript;base64,' + Buffer.from(js).toString('base64')
const href = (m) => JSON.stringify(pathToFileURL(req.resolve(m)).href)
const M90 = read('supabase/entwurf/0090_euler_agentursuche_ENTWURF.sql')
const ADMIN = '11111111-1111-4111-8111-111111111111'
const ATTRAPPE = 'attrappe-bearer-nur-test'
const ERG = [{agency_id: '5', name: 'Agentur A'}]

// Attrappen-Umgebung (keine echten Werte); Supabase-Client wird durch die PGlite-Attrappe ersetzt
process.env.LIVE_SYNC_BEARER = ATTRAPPE
process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://attrappe.invalid'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'attrappe-service-key'

const fakeSupabase = url(`export function createClient() { return globalThis.__agsyncSb() }`)
// gemeinsame Zeichenregel (lib/euler/agentursuche-zeichen.ts) als eigenes Modul einhaengen
const zeichen = url(stripTypeScriptTypes(read('lib/euler/agentursuche-zeichen.ts')))
const zeit = url(stripTypeScriptTypes(read('lib/euler/agentursuche-zeit.ts')))
const lib = url(stripTypeScriptTypes(read('lib/euler/agentursuche-sync.ts')).replace('"zod"', href('zod'))
  .replace('"./agentursuche-zeichen"', JSON.stringify(zeichen)).replace('"./agentursuche-zeit"', JSON.stringify(zeit)))
const auth = url(stripTypeScriptTypes(read('lib/security/sync-auth.ts')).replace('"next/server"', href('next/server.js')))
const route = async (p) => import(url(stripTypeScriptTypes(read(p))
  .replace('"next/server"', href('next/server.js'))
  .replace('"@supabase/supabase-js"', JSON.stringify(fakeSupabase))
  .replace('"@/lib/security/sync-auth"', JSON.stringify(auth))
  .replace('"@/lib/euler/agentursuche-sync"', JSON.stringify(lib))))
const L = await import(lib)
const OFFEN = await route('app/api/sync/agentursuche/offen/route.ts')
const UEB = await route('app/api/sync/agentursuche/uebernahme/route.ts')
const ERGR = await route('app/api/sync/agentursuche/ergebnis/route.ts')
const {NextRequest} = await import(pathToFileURL(req.resolve('next/server.js')).href)

async function db() {
  const pg = new PGlite()
  await pg.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    grant usage on schema auth to authenticated, anon, service_role;
    create function public.portal_is_allowed_admin() returns boolean language sql stable as $$ select auth.uid() = '${ADMIN}'::uuid $$;
  `)
  await pg.exec(M90)
  await pg.exec(`grant usage on schema public to authenticated, anon, service_role;
    insert into public.euler_agentursuche_berechtigung values ('${ADMIN}', 'DE');`)
  return pg
}
async function als(pg, rolle, uid, sql, params = []) {
  await pg.exec(`select set_config('test.uid', '${uid ?? ''}', false); set role ${rolle};`)
  try { return await pg.query(sql, params) } finally { await pg.exec('reset role') }
}
// Supabase-aehnliches rpc() als service_role (wie der echte Service-Client), Aufrufe werden mitgeschrieben
function sbFuer(pg, aufrufe = []) {
  return {rpc: async (name, args = {}) => {
    aufrufe.push(name)
    const keys = Object.keys(args)
    const sql = `select public.${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`
    const vals = keys.map((k) => (typeof args[k] === 'object' && args[k] !== null ? JSON.stringify(args[k]) : args[k]))
    try { return {data: (await als(pg, 'service_role', null, sql, vals)).rows[0].r, error: null} }
    catch (e) { return {data: null, error: {message: e.message, code: e.code}} }
  }}
}
function verbinde(pg) {
  const aufrufe = []
  globalThis.__agsyncSb = () => sbFuer(pg, aufrufe)
  return aufrufe
}
const anfragen = (pg, q) => als(pg, 'authenticated', ADMIN, `select public.euler_agentursuche_anfragen($1, 'DE') r`, [q]).then((x) => x.rows[0].r.auftrag)
const H = (bearer = ATTRAPPE) => (bearer === null ? {} : {authorization: `Bearer ${bearer}`})
const get = (q = '', bearer) => OFFEN.GET(new NextRequest(`http://localhost/api/sync/agentursuche/offen${q}`, {headers: H(bearer)}))
const post = (mod, body, bearer) => mod.POST(new NextRequest('http://localhost/api/sync/agentursuche/x', {
  method: 'POST', headers: {...H(bearer), 'content-type': 'application/json'},
  body: typeof body === 'string' ? body : JSON.stringify(body)}))
const ab = async (res) => ({status: res.status, body: await res.json(), cache: res.headers.get('cache-control')})
const jetzt = async (pg) => (await pg.query(`select now() t`)).rows[0].t.toISOString()
async function uebernommen(pg, q = 'ZOE STAR') {
  const a = await anfragen(pg, q)
  const r = await ab(await post(UEB, {id: a.id}))
  assert.equal(r.status, 200)
  return {id: a.id, token: r.body.token}
}
const melde = async (id, token, extra) => ab(await post(ERGR, {id, token, ...extra}))

test('Bearer: fehlend/falsch -> 401, nicht gesetzt -> 503, wie die anderen Sync-Routen; kein RPC-Aufruf', async () => {
  const pg = await db(); const aufrufe = verbinde(pg)
  for (const b of [null, 'falsch', ATTRAPPE + 'x', '']) {
    assert.equal((await get('', b)).status, 401)
    assert.equal((await post(UEB, {id: ADMIN}, b)).status, 401)
    assert.equal((await post(ERGR, {id: ADMIN, token: ADMIN, status: 'leer'}, b)).status, 401)
  }
  const r = await ab(await get('', 'falsch'))
  assert.deepEqual(r.body, {error: 'Unauthorized'})
  const alt = process.env.LIVE_SYNC_BEARER
  delete process.env.LIVE_SYNC_BEARER
  const vorher = process.env.BACKSTAGE_SYNC_BEARER
  delete process.env.BACKSTAGE_SYNC_BEARER
  try { assert.equal((await get('', ATTRAPPE)).status, 503) } finally {
    process.env.LIVE_SYNC_BEARER = alt
    if (vorher !== undefined) process.env.BACKSTAGE_SYNC_BEARER = vorher
  }
  assert.deepEqual(aufrufe, [])
})

test('offen: hoechstens 3, auch bei groesserem oder unsinnigem Limit; count == Laenge; nur id/query/gueltig_bis', async () => {
  const pg = await db(); const aufrufe = verbinde(pg)
  for (const q of ['suche1', 'suche2', 'suche3', 'suche4', 'suche5']) await anfragen(pg, q)
  for (const q of ['', '?limit=50', '?limit=4', '?limit=abc', '?limit=3.5', '?limit=1e9', '?limit=-1&limit=99']) {
    const r = await ab(await get(q))
    assert.equal(r.status, 200, q)
    assert.ok(r.body.count <= 3, q)
    assert.equal(r.body.count, r.body.items.length, q)
    assert.equal(r.cache, 'no-store')
    for (const it of r.body.items) assert.deepEqual(Object.keys(it).sort(), ['gueltig_bis', 'id', 'query'])
  }
  assert.equal((await ab(await get('?limit=50'))).body.count, 3)
  assert.equal((await ab(await get('?limit=1'))).body.count, 1)
  assert.deepEqual((await ab(await get('?limit=50'))).body.items.map((x) => x.query), ['suche1', 'suche2', 'suche3'])  // aelteste zuerst
  assert.ok(aufrufe.every((n) => n === 'euler_agentursuche_offen'))
})

test('offen: auch wenn die Datenbank mehr liefert, gibt die Route hoechstens 3 heraus', async () => {
  const items = Array.from({length: 7}, (_, i) => ({id: `0000000${i}-0000-4000-8000-000000000000`, query: 'abc', gueltig_bis: '2026-12-25T10:00:00+00:00'}))
  globalThis.__agsyncSb = () => ({rpc: async (name, args) => {
    assert.equal(name, 'euler_agentursuche_offen'); assert.ok(args.p_limit <= 3)
    return {data: {items, count: 7}, error: null}
  }})
  const r = await ab(await get('?limit=50'))
  assert.equal(r.body.count, 3); assert.equal(r.body.items.length, 3)
})

test('uebernahme: Token gemaess Vertrag, zweite Uebernahme 409, ungueltige id 409, viertes gleichzeitig 409', async () => {
  const pg = await db(); verbinde(pg)
  const a = await anfragen(pg, 'ZOE STAR')
  const r = await ab(await post(UEB, {id: a.id}))
  assert.equal(r.status, 200); assert.equal(r.cache, 'no-store')
  assert.deepEqual(Object.keys(r.body).sort(), ['code', 'id', 'token'])
  assert.equal(r.body.code, 200); assert.equal(r.body.id, a.id)
  assert.match(r.body.token, /^[0-9a-f-]{36}$/)
  const zweit = await ab(await post(UEB, {id: a.id}))
  assert.equal(zweit.status, 409); assert.deepEqual(zweit.body, {code: 409})
  for (const b of [{id: 'abc'}, {}, {id: a.id, token: 'x'}, {id: 5}]) assert.equal((await post(UEB, b)).status, 409)
  assert.equal((await post(UEB, 'kein json')).status, 400)
  for (const q of ['suche2', 'suche3']) await uebernommen(pg, q)
  const vierte = await anfragen(pg, 'suche4')
  const v = await ab(await post(UEB, {id: vierte.id}))
  assert.equal(v.status, 409); assert.deepEqual(v.body, {code: 409})  // keine Interna (reason "limit") nach aussen
})

test('ergebnis ok/leer: 200, idempotent bei gleichem Inhalt, abweichender Inhalt 409, altes/falsches Token 409', async () => {
  const pg = await db(); verbinde(pg)
  const {id, token} = await uebernommen(pg)
  const m = await jetzt(pg)
  const ok = {status: 'ok', grund: null, treffer: ERG, has_more: false, messzeit: m}
  const r = await melde(id, token, ok)
  assert.equal(r.status, 200); assert.deepEqual(r.body, {code: 200}); assert.equal(r.cache, 'no-store')
  assert.equal((await melde(id, token, ok)).status, 200)  // gleiche Wiederholung
  assert.equal((await melde(id, token, {...ok, has_more: true})).status, 409)
  assert.equal((await melde(id, '99999999-9999-4999-8999-999999999999', ok)).status, 409)
  const row = (await pg.query(`select status, treffer, messzeit from public.euler_agentursuche where id = $1`, [id])).rows[0]
  assert.equal(row.status, 'ok'); assert.deepEqual(row.treffer, ERG); assert.notEqual(row.messzeit, null)
  const b = await uebernommen(pg, 'andere')
  assert.equal((await melde(b.id, b.token, {status: 'leer', treffer: [], has_more: false, messzeit: m})).status, 200)
})

test('ergebnis: Haupt-PC-Payload genau wie tools/euler_agentursuche_haupt_pc.py (alle Zuordnungen) wird angenommen', async () => {
  // (status, grund) aus _FEST und gesperrt_<SPERR_CODE>, payload-Form wie im Modul
  const faelle = [['abgelehnt', 'zugang_abgelehnt'], ['limitiert', 'kontingent_euler'], ['unklar', 'ausgang_unklar'],
    ['gesperrt', 'aus'], ['gesperrt', 'unverified_code'], ['gesperrt', 'halt'], ['gesperrt', 'unbekannt'],
    ['fehler', 'invalid'], ['fehler', 'api_error'], ['fehler', 'http_error'], ['fehler', 'conflict'], ['ungueltig', 'parameter_ungueltig']]
  for (const [status, grund] of faelle) {
    const pg = await db(); verbinde(pg)
    const {id, token} = await uebernommen(pg)
    const r = await melde(id, token, {status, grund, treffer: [], has_more: null, messzeit: null})
    assert.equal(r.status, 200, `${status}/${grund}`)
  }
})

test('ergebnis: Gruende je Status nach Vertragstabelle, anderer Grund 409, uebernahme_frist vom Haupt-PC 409', async () => {
  const pg = await db(); verbinde(pg)
  const {id, token} = await uebernommen(pg)
  const m = await jetzt(pg)
  const schlecht = [
    {status: 'unklar', grund: 'uebernahme_frist', treffer: [], has_more: null, messzeit: null},
    {status: 'gesperrt', grund: 'erfunden'}, {status: 'gesperrt', grund: null}, {status: 'fehler'},
    {status: 'abgelehnt', grund: 'kontingent_euler'}, {status: 'limitiert', grund: 'zugang_abgelehnt'},
    {status: 'ok', grund: 'halt', treffer: ERG, has_more: false, messzeit: m},
    {status: 'leer', grund: 'halt', treffer: [], has_more: false},
    {status: 'abgelaufen', grund: null}, {status: 'offen'}, {status: 'in_arbeit'}, {status: 'OK', treffer: ERG, has_more: false},
    {status: 'ungueltig', grund: 'invalid_query'},
  ]
  for (const p of schlecht) {
    const r = await melde(id, token, p)
    assert.equal(r.status, 409, JSON.stringify(p)); assert.deepEqual(r.body, {code: 409})
  }
  assert.equal((await pg.query(`select status from public.euler_agentursuche where id = $1`, [id])).rows[0].status, 'in_arbeit')
})

test('ergebnis: Treffer genau agency_id (Ziffern) + Name, 1..25, sonst 409; Namen als Text unveraendert', async () => {
  const pg = await db(); verbinde(pg)
  const {id, token} = await uebernommen(pg)
  const m = await jetzt(pg)
  const viele = (n) => Array.from({length: n}, (_, i) => ({agency_id: String(i + 1), name: 'A'}))
  for (const treffer of [[], viele(26), [{agency_id: '5', name: 'A', contact: 'x'}], [{agency_id: '5a', name: 'A'}],
    [{agency_id: 5, name: 'A'}], [{agency_id: '05', name: 'A'}], [{agency_id: '5'}], [{name: 'A'}], [{agency_id: '5', name: ' '}],
    [{agency_id: '5', name: 'A\nB'}], [{agency_id: '5', name: 'x'.repeat(257)}], [{agency_id: '5', name: 7}], ['5'], null,
    [{agency_id: '5', name: 'A', website_url: 'https://x'}], [{agency_id: '5', name: 'A', tiktok_user_id: '1'}]]) {
    assert.equal((await melde(id, token, {status: 'ok', treffer, has_more: false, messzeit: m})).status, 409, JSON.stringify(treffer)?.slice(0, 60))
  }
  // has_more fehlt bei ok/leer -> 409; has_more bei anderem Status -> 409; Treffer bei leer -> 409
  assert.equal((await melde(id, token, {status: 'ok', treffer: ERG, messzeit: m})).status, 409)
  assert.equal((await melde(id, token, {status: 'leer', treffer: [], messzeit: m})).status, 409)
  assert.equal((await melde(id, token, {status: 'leer', treffer: ERG, has_more: false, messzeit: m})).status, 409)
  assert.equal((await melde(id, token, {status: 'fehler', grund: 'invalid', has_more: false})).status, 409)
  assert.equal((await melde(id, token, {status: 'fehler', grund: 'invalid', treffer: ERG})).status, 409)
  // Zusatzfelder auf oberster Ebene -> 409 (strikt)
  assert.equal((await melde(id, token, {status: 'ok', treffer: ERG, has_more: false, messzeit: m, roh: '{}'})).status, 409)
  // 25 Treffer und HTML-artiger Name werden als Text gespeichert (keine Umwandlung)
  const html = [{agency_id: '12345678901234567890', name: '<b>Agentur & Co</b>'}, ...viele(24)]
  assert.equal((await melde(id, token, {status: 'ok', treffer: html, has_more: true, messzeit: m})).status, 200)
  const row = (await pg.query(`select treffer from public.euler_agentursuche where id = $1`, [id])).rows[0]
  assert.equal(row.treffer.length, 25); assert.equal(row.treffer[0].name, '<b>Agentur & Co</b>')
})

test('ergebnis: messzeit ist das einzige Zeitfeld; erledigt_at wird abgelehnt; ohne Zeitzone nicht gespeichert', async () => {
  const pg = await db(); verbinde(pg)
  const m = await jetzt(pg)
  const a = await uebernommen(pg, 'suche1')
  assert.equal((await melde(a.id, a.token, {status: 'leer', treffer: [], has_more: false, erledigt_at: m})).status, 409)
  assert.equal((await melde(a.id, a.token, {status: 'leer', treffer: [], has_more: false, messzeit: 'gestern'})).status, 409)
  assert.equal((await melde(a.id, a.token, {status: 'leer', treffer: [], has_more: false, messzeit: 12345})).status, 409)
  // ohne Zeitzone: angenommen, aber Messzeit leer (Vertrag Abschnitt 2), damit nicht wiederverwendbar
  assert.equal((await melde(a.id, a.token, {status: 'leer', treffer: [], has_more: false, messzeit: m.replace(/Z$/, '')})).status, 200)
  assert.equal((await pg.query(`select messzeit from public.euler_agentursuche where id = $1`, [a.id])).rows[0].messzeit, null)
  // Python isoformat() mit Mikrosekunden und Offset wird gespeichert
  const b = await uebernommen(pg, 'suche2')
  const py = (await jetzt(pg)).replace(/\.(\d{3})Z$/, '.$1000+00:00')
  assert.equal((await melde(b.id, b.token, {status: 'leer', treffer: [], has_more: false, messzeit: py})).status, 200)
  assert.notEqual((await pg.query(`select messzeit from public.euler_agentursuche where id = $1`, [b.id])).rows[0].messzeit, null)
})

test('ergebnis: nach Uebernahmefrist einmalig mit gueltigem Token, danach 409', async () => {
  const pg = await db(); verbinde(pg)
  const {id, token} = await uebernommen(pg)
  await pg.query(`update public.euler_agentursuche set uebernommen_at = now() - interval '4 minutes' where id = $1`, [id])
  const m = await jetzt(pg)
  assert.equal((await melde(id, token, {status: 'ok', treffer: ERG, has_more: false, messzeit: m})).status, 200)
  assert.equal((await melde(id, token, {status: 'leer', treffer: [], has_more: false, messzeit: m})).status, 409)
})

test('Fehler der Datenbank: keine Interna in der Antwort, 0090 fehlt -> 503', async () => {
  globalThis.__agsyncSb = () => ({rpc: async () => ({data: null, error: {code: 'PGRST202', message: 'Could not find the function public.euler_agentursuche_offen geheim'}})})
  const r = await ab(await get())
  assert.equal(r.status, 503); assert.ok(!JSON.stringify(r.body).includes('geheim'))
  globalThis.__agsyncSb = () => ({rpc: async () => ({data: null, error: {code: 'XX000', message: 'interner fehler geheim'}})})
  for (const res of [await get(), await post(UEB, {id: ADMIN}), await post(ERGR, {id: ADMIN, token: ADMIN, status: 'leer', treffer: [], has_more: false})]) {
    const x = await ab(res)
    assert.equal(x.status, 500); assert.ok(!JSON.stringify(x.body).includes('geheim')); assert.ok(!JSON.stringify(x.body).includes('euler'))
  }
  // unerwartete RPC-Antwort: unbekannte Form -> 500; 200 ohne gueltiges Token -> 409 (Codex 3); nichts durchgereicht
  globalThis.__agsyncSb = () => ({rpc: async () => ({data: {intern: 'geheim'}, error: null})})
  const u0 = await ab(await post(UEB, {id: ADMIN}))
  assert.equal(u0.status, 500); assert.ok(!JSON.stringify(u0.body).includes('geheim'))
  globalThis.__agsyncSb = () => ({rpc: async () => ({data: {code: 200, token: 'abc', intern: 'geheim'}, error: null})})
  const u = await ab(await post(UEB, {id: ADMIN}))
  assert.equal(u.status, 409); assert.ok(!JSON.stringify(u.body).includes('geheim'))
})

test('Quelltext: keine Protokollierung, nur 0090-RPCs, Bearer wie live-refresh, kein Direktzugriff auf Tabellen', () => {
  const dateien = ['app/api/sync/agentursuche/offen/route.ts', 'app/api/sync/agentursuche/uebernahme/route.ts',
    'app/api/sync/agentursuche/ergebnis/route.ts', 'lib/euler/agentursuche-sync.ts']
  for (const p of dateien) {
    const s = read(p).replace(/^\s*\/\/.*$/gm, '')
    assert.doesNotMatch(s, /console\.|Sentry|captureException|logger/, p)
    assert.doesNotMatch(s, /\.from\(/, p)
    assert.doesNotMatch(s, /process\.env\.[A-Z_]*BEARER/, p)  // Bearer nur ueber sync-auth
    for (const m of s.matchAll(/rpc\(\s*"([a-z_]+)"/g)) assert.match(m[1], /^euler_agentursuche_(offen|uebernahme|ergebnis|zugang_melden)$/, p)
  }
  for (const p of dateien.slice(0, 3)) assert.match(read(p), /checkLiveSyncAuth\(request\)/, p)
})

test('Gruende in der Route stimmen mit euler__grund_ok in 0090 ueberein', () => {
  const sql = M90.slice(M90.indexOf('function public.euler__grund_ok'), M90.indexOf('function public.euler__treffer_ok'))
  const ausSql = {}
  for (const m of sql.matchAll(/when '([a-z_]+)' then (p_grund is null|p_grund = '([a-z_]+)'|p_grund in \(([^)]*)\))/g)) {
    ausSql[m[1]] = m[2] === 'p_grund is null' ? [null] : m[3] ? [m[3]] : [...m[4].matchAll(/'([a-z_]+)'/g)].map((x) => x[1])
  }
  const route = Object.fromEntries(Object.entries(L.GRUENDE).map(([k, v]) => [k, [...v]]))
  for (const k of Object.keys(ausSql)) { ausSql[k].sort(); route[k]?.sort() }
  assert.deepEqual(route, ausSql)
  assert.ok(!Object.values(L.GRUENDE).flat().includes('uebernahme_frist'))
  assert.equal(L.OFFEN_MAX, 3)
})

// ---------------------------------------------------------------------------------------------------------
// Codex-Befunde zu bb5fa2d (je Befund ein Test, erst rot, dann gruen)

// Strom mit n Bloecken zu je 1000 Bytes; zaehlt, wie viele Bloecke tatsaechlich gelesen wurden
function zaehlStrom(n) {
  const s = {gelesen: 0}
  let i = 0
  s.stream = new ReadableStream({pull(c) {
    if (i >= n) return c.close()
    i++; s.gelesen++
    c.enqueue(new TextEncoder().encode(i === 1 ? '{"id":"' + 'a'.repeat(993) : 'a'.repeat(1000)))
  }}, {highWaterMark: 0})
  return s
}
const postStrom = (mod, stream, headers = {}) => mod.POST(new NextRequest('http://localhost/api/sync/agentursuche/x', {
  method: 'POST', headers: {...H(), 'content-type': 'application/json', ...headers}, body: stream, duplex: 'half'}))

test('Codex 1: Koerperlimit beim Lesen (Strom), Content-Length ueber dem Limit sofort 413', async () => {
  const pg = await db(); const aufrufe = verbinde(pg)
  for (const mod of [UEB, ERGR]) {
    const s = zaehlStrom(200)  // 200 kB ohne Content-Length
    const r = await ab(await postStrom(mod, s.stream))
    assert.equal(r.status, 413)
    assert.ok(s.gelesen <= 42, `nur bis zum Limit gelesen, nicht ${s.gelesen} Bloecke`)
    const s2 = zaehlStrom(200)
    const r2 = await ab(await postStrom(mod, s2.stream, {'content-length': '200000'}))
    assert.equal(r2.status, 413)
    assert.ok(s2.gelesen <= 1, `bei Content-Length nichts lesen, nicht ${s2.gelesen}`)
  }
  assert.deepEqual(aufrufe, [])
})

test('Codex 2: Lese- und Client-Fehler landen in der eigenen Fehlerbehandlung ohne Details', async () => {
  globalThis.__agsyncSb = () => { throw new Error('client geheim') }
  for (const res of [await get(), await post(UEB, {id: ADMIN}), await post(ERGR, {id: ADMIN, token: ADMIN, status: 'leer', treffer: [], has_more: false})]) {
    const x = await ab(res)
    assert.equal(x.status, 500); assert.deepEqual(x.body, {ok: false, reason: 'failed'}); assert.equal(x.cache, 'no-store')
  }
  for (const mod of [UEB, ERGR]) {
    const kaputt = new ReadableStream({pull(c) { c.error(new Error('lesefehler geheim')) }})
    const x = await ab(await postStrom(mod, kaputt))
    assert.equal(x.status, 500); assert.deepEqual(x.body, {ok: false, reason: 'failed'})
  }
})

test('Codex 3: UUIDs werden klein geschrieben; abweichende id oder fehlendes Token aus der DB -> 409', async () => {
  const pg = await db(); verbinde(pg)
  const a = await anfragen(pg, 'ZOE STAR')
  const r = await ab(await post(UEB, {id: a.id.toUpperCase()}))
  assert.equal(r.status, 200); assert.equal(r.body.id, a.id)
  const m = await jetzt(pg)
  const e = await melde(a.id.toUpperCase(), r.body.token.toUpperCase(), {status: 'leer', treffer: [], has_more: false, messzeit: m})
  assert.equal(e.status, 200)
  for (const data of [{code: 200, id: '99999999-9999-4999-8999-999999999999', token: ADMIN}, {code: 200, id: ADMIN}, {code: 200, id: ADMIN, token: ''}]) {
    globalThis.__agsyncSb = () => ({rpc: async () => ({data, error: null})})
    const x = await ab(await post(UEB, {id: ADMIN}))
    assert.equal(x.status, 409, JSON.stringify(data)); assert.deepEqual(x.body, {code: 409})
  }
})

test('Codex 4: messzeit kalendarisch geprueft (31. Februar, Monat 13, Stunde 25, Jahr 0) -> 409', async () => {
  const pg = await db(); const aufrufe = verbinde(pg)
  const {id, token} = await uebernommen(pg)
  for (const messzeit of ['2026-02-31T12:00:00Z', '2026-13-01T12:00:00Z', '2026-12-25T25:00:00Z', '2026-12-25T12:60:00Z',
    '2026-12-25T12:00:61Z', '0000-01-01T00:00:00Z', '2026-12-25T12:00:00+16:00', '2026-02-31T12:00:00', '2026-00-10T12:00:00Z']) {
    const r = await melde(id, token, {status: 'leer', treffer: [], has_more: false, messzeit})
    assert.equal(r.status, 409, messzeit)
  }
  assert.ok(!aufrufe.includes('euler_agentursuche_ergebnis'))
  assert.equal((await melde(id, token, {status: 'leer', treffer: [], has_more: false, messzeit: '2024-02-29T00:00:00+01:00'})).status, 200)
})

test('Codex 5: Suchtextlaenge in Codepoints wie SQL; ein unerwarteter Eintrag wird uebersprungen statt 500', async () => {
  const pg = await db(); verbinde(pg)
  await anfragen(pg, '😀'.repeat(65))  // 65 Zeichen laut SQL, 130 UTF-16-Einheiten
  await anfragen(pg, 'normal')
  const r = await ab(await get())
  assert.equal(r.status, 200)
  assert.equal(r.body.count, 2); assert.equal(r.body.items[0].query, '😀'.repeat(65))
  const gut = (i) => ({id: `0000000${i}-0000-4000-8000-000000000000`, query: 'abc', gueltig_bis: '2026-12-25T10:00:00+00:00'})
  globalThis.__agsyncSb = () => ({rpc: async () => ({data: {items: [gut(1), {id: 'kaputt', query: 'geheim'}, gut(2)], count: 3}, error: null})})
  const x = await ab(await get())
  assert.equal(x.status, 200)
  assert.equal(x.body.count, 2); assert.equal(x.body.items.length, 2); assert.equal(x.body.uebersprungen, 1)
  assert.ok(!JSON.stringify(x.body).includes('geheim'))
  assert.equal(r.body.uebersprungen, 0)
})

// ---------------------------------------------------------------------------------------------------------
// Stand 04 @ 6ff08a0: Zustand-Route und doppelte agency_id

test('ergebnis: doppelte agency_id -> 409 schon in der Route (kein RPC-Aufruf)', async () => {
  const pg = await db(); const aufrufe = verbinde(pg)
  const {id, token} = await uebernommen(pg)
  const m = await jetzt(pg)
  aufrufe.length = 0
  const r = await melde(id, token, {status: 'ok', treffer: [{agency_id: '5', name: 'A'}, {agency_id: '5', name: 'B'}], has_more: false, messzeit: m})
  assert.equal(r.status, 409); assert.deepEqual(r.body, {code: 409})
  assert.deepEqual(aufrufe, [])
  assert.equal((await melde(id, token, {status: 'ok', treffer: [{agency_id: '5', name: 'A'}, {agency_id: '6', name: 'A'}], has_more: false, messzeit: m})).status, 200)
})

const ZST = () => import(url(stripTypeScriptTypes(read('app/api/sync/agentursuche/zustand/route.ts'))
  .replace('"next/server"', href('next/server.js'))
  .replace('"@supabase/supabase-js"', JSON.stringify(fakeSupabase))
  .replace('"@/lib/security/sync-auth"', JSON.stringify(auth))
  .replace('"@/lib/euler/agentursuche-sync"', JSON.stringify(lib))))
const zugangDb = async (pg) => (await pg.query(`select zugang, grund, zeit from public.euler_agentursuche_zugang where id = 1`)).rows[0]

test('zustand: Bearer wie die anderen Routen, Groessenlimit, Fehler ohne Details', async () => {
  const Z = await ZST()
  const pg = await db(); const aufrufe = verbinde(pg)
  const ok = {zugang: 'bereit', zeit: await jetzt(pg)}
  for (const b of [null, 'falsch']) assert.equal((await post(Z, ok, b)).status, 401)
  assert.deepEqual(aufrufe, [])
  const s = zaehlStrom(200)
  assert.equal((await postStrom(Z, s.stream)).status, 413); assert.ok(s.gelesen <= 42)
  assert.equal((await postStrom(Z, zaehlStrom(200).stream, {'content-length': '200000'})).status, 413)
  assert.equal((await post(Z, 'kein json')).status, 400)
  globalThis.__agsyncSb = () => { throw new Error('geheim') }
  const x = await ab(await post(Z, ok))
  assert.equal(x.status, 500); assert.deepEqual(x.body, {ok: false, reason: 'failed'}); assert.equal(x.cache, 'no-store')
})

test('zustand: gueltige Meldungen 200, aelterer Zustand ueberschreibt keinen neueren', async () => {
  const Z = await ZST()
  const pg = await db(); verbinde(pg)
  const t = Date.parse(await jetzt(pg))
  const iso = (ms) => new Date(ms).toISOString().replace('Z', '+00:00')
  let r = await ab(await post(Z, {zugang: 'halt', grund: 'zugang_abgelehnt', zeit: iso(t)}))
  assert.equal(r.status, 200); assert.deepEqual(r.body, {code: 200}); assert.equal(r.cache, 'no-store')
  assert.equal((await zugangDb(pg)).zugang, 'halt')
  r = await ab(await post(Z, {zugang: 'bereit', zeit: iso(t - 60_000)}))  // aelter: 200, aber keine Aenderung
  assert.equal(r.status, 200); assert.equal((await zugangDb(pg)).zugang, 'halt')
  assert.equal((await post(Z, {zugang: 'kontingent_erschoepft', grund: 'kontingent_erschoepft', zeit: iso(t + 1000)})).status, 200)
  assert.equal((await zugangDb(pg)).zugang, 'kontingent_erschoepft')
  assert.equal((await post(Z, {zugang: 'kontingent_erschoepft', zeit: iso(t + 2000)})).status, 200)  // grund optional
  // Python isoformat() mit Mikrosekunden und Offset
  assert.equal((await post(Z, {zugang: 'bereit', zeit: new Date(t + 3000).toISOString().replace(/\.(\d{3})Z$/, '.$1000+01:00').replace(/T(\d{2})/, (a, h) => 'T' + String((+h + 1) % 24).padStart(2, '0'))})).status, 200)
})

test('zustand: strikter Koerper, unzulaessige Werte -> 409 ohne RPC', async () => {
  const Z = await ZST()
  const pg = await db(); const aufrufe = verbinde(pg)
  const jetztIso = await jetzt(pg)
  const t = Date.parse(jetztIso)
  const iso = (ms) => new Date(ms).toISOString()
  aufrufe.length = 0
  for (const b of [
    {zugang: 'aus', zeit: jetztIso}, {zugang: 'BEREIT', zeit: jetztIso}, {zeit: jetztIso}, {zugang: 'bereit'},
    {zugang: 'bereit', grund: 'halt', zeit: jetztIso}, {zugang: 'halt', grund: 'Halt!', zeit: jetztIso},
    {zugang: 'halt', grund: 'x'.repeat(41), zeit: jetztIso}, {zugang: 'bereit', zeit: jetztIso, extra: 1},
    {zugang: 'bereit', zeit: jetztIso.replace('Z', '')}, {zugang: 'bereit', zeit: '2026-02-31T12:00:00Z'},
    {zugang: 'bereit', zeit: 'gestern'}, {zugang: 'bereit', zeit: 12345}, {zugang: 'bereit', zeit: iso(t + 6 * 60_000)},
    {zugang: 'halt', grund: null, zeit: jetztIso, x: null}, [], null,
  ]) {
    const r = await ab(await post(Z, b))
    assert.equal(r.status, 409, JSON.stringify(b)); assert.deepEqual(r.body, {code: 409})
  }
  assert.deepEqual(aufrufe, [])
  assert.equal((await zugangDb(pg)).zugang, null)
  assert.equal((await post(Z, {zugang: 'bereit', zeit: iso(t + 4 * 60_000)})).status, 200)  // bis 5 min Zukunft
})

test('zustand: Quelltext nur RPC euler_agentursuche_zugang_melden, keine Protokollierung, Bearer wie live-refresh', () => {
  const s = read('app/api/sync/agentursuche/zustand/route.ts')
  assert.match(s, /checkLiveSyncAuth\(request\)/)
  assert.doesNotMatch(s.replace(/^\s*\/\/.*$/gm, ''), /console\.|Sentry|\.from\(|rpc\(/)
  const l = read('lib/euler/agentursuche-sync.ts')
  assert.match(l, /rpc\("euler_agentursuche_zugang_melden"/)
})

test('Adapter tools/euler_agentursuche_sync.py (04 @ 6ff08a0): Koerperform ohne Nullwerte wird angenommen', async () => {
  // ergebnis(): id, token, status und treffer immer; grund/has_more/messzeit nur, wenn nicht None
  const adapter = (id, token, payload) => {
    const k = {id, token}
    for (const f of ['status', 'grund', 'treffer', 'has_more', 'messzeit']) {
      if (f in payload && (payload[f] !== null || f === 'status' || f === 'treffer')) k[f] = payload[f]
    }
    return k
  }
  for (const [status, grund] of [['ok', null], ['leer', null], ['abgelehnt', 'zugang_abgelehnt'], ['unklar', 'ausgang_unklar'],
    ['gesperrt', 'halt'], ['fehler', 'api_error'], ['ungueltig', 'parameter_ungueltig']]) {
    const pg = await db(); verbinde(pg)
    const {id, token} = await uebernommen(pg)
    const m = status === 'ok' || status === 'leer' ? await jetzt(pg) : null
    const payload = {status, grund, treffer: status === 'ok' ? ERG : [], has_more: status === 'ok' || status === 'leer' ? false : null, messzeit: m}
    const r = await ab(await post(ERGR, adapter(id, token, payload)))
    assert.equal(r.status, 200, status); assert.deepEqual(r.body, {code: 200})
  }
  // offen(): GET ?limit=3; uebernahme(): {id}; zustand(): Nullwerte weggelassen
  const Z = await ZST()
  const pg = await db(); verbinde(pg)
  const a = await anfragen(pg, 'ZOE STAR')
  const o = await ab(await get('?limit=3'))
  assert.equal(o.status, 200); assert.equal(o.body.items[0].id, a.id)
  const u = await ab(await post(UEB, {id: o.body.items[0].id}))
  assert.equal(u.body.code, 200); assert.equal(u.body.id, o.body.items[0].id); assert.ok(u.body.token)
  assert.equal((await post(Z, {zugang: 'bereit', zeit: await jetzt(pg)})).status, 200)
})
