// Akademie 0082 · Schulungs-Sendeweg, Abnahme in ISOLIERTER Testdatenbank (PGlite). Nichts gegen eine echte DB,
// kein Fold, kein Versand. Aufruf: node --test tests/akademie-versand-0082-db.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')
const MIG = read('supabase/migrations/0082_academy_send_orders.sql')
const BACK = read('supabase/migrations/0082_academy_send_orders_RUECKWEG.sql')
const UID = '11111111-1111-4111-8111-111111111111'

async function db() {
  const pg = new PGlite()
  await pg.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    grant usage on schema auth to authenticated, anon, service_role;
    create function public.portal_is_allowed_admin() returns boolean language sql stable as $$ select coalesce(current_setting('test.admin', true), '') = '1' $$;
    create function public.portal_access_ok() returns boolean language sql stable as $$ select coalesce(current_setting('test.pause', true), '') <> '1' $$;
  `)
  await pg.exec(MIG)
  await pg.exec(`grant usage on schema public to authenticated, anon, service_role`)
  return pg
}
// Rolle + Testschalter setzen, Abfrage ausführen, Rolle zurücksetzen
async function als(pg, rolle, {admin = false, pause = false, uid = UID} = {}, sql, params = []) {
  await pg.exec(`select set_config('test.admin', '${admin ? '1' : ''}', false); select set_config('test.pause', '${pause ? '1' : ''}', false);
    select set_config('test.uid', '${uid ?? ''}', false); set role ${rolle};`)
  try { return await pg.query(sql, params) } finally { await pg.exec('reset role') }
}
const IDS = new Map() // feste Test-ID je Handle
const pid = (h) => (IDS.has(h) || IDS.set(h, String(7000000000000000000n + BigInt(IDS.size + 1))), IDS.get(h))
const ITEM = (handle, lesson = 'R1', extra = {}) => ({market: 'DE', person_id: pid(handle), handle, lesson_id: lesson, lang: 'DE', format: 'Folien + Video', paket: 'DE ' + lesson, ...extra})
const bestellen = (pg, items, best, opt = {admin: true}) =>
  als(pg, 'authenticated', opt, `select public.academy_send_request($1::jsonb, $2) as r`, [JSON.stringify(items), best]).then((x) => x.rows[0].r)
const svc = (pg, sql, params) => als(pg, 'service_role', {}, sql, params)
const zahl = async (pg, where = 'true') => (await pg.query(`select count(*)::int as n from public.academy_send_orders where ${where}`)).rows[0].n

test('0082: anon hat keine Rechte auf Tabellen und Funktionen', async () => {
  const pg = await db()
  await assert.rejects(als(pg, 'anon', {}, `select * from public.academy_send_orders`))
  await assert.rejects(als(pg, 'anon', {}, `select * from public.academy_send_log`))
  await assert.rejects(als(pg, 'anon', {admin: true}, `select public.academy_send_request('[]'::jsonb, 'SENDEN 0')`))
  await assert.rejects(als(pg, 'anon', {}, `select public.academy_send_claim()`))
  const r = (await pg.query(`select has_function_privilege('anon', 'public.academy_send_request(jsonb,text)', 'execute') a,
    has_function_privilege('authenticated', 'public.academy_send_claim()', 'execute') b,
    has_function_privilege('authenticated', 'public.academy_send_finish(bigint,text,text,text)', 'execute') c,
    has_function_privilege('authenticated', 'public.academy_send_stop(text)', 'execute') d,
    has_table_privilege('authenticated', 'public.academy_send_orders', 'insert') e,
    has_table_privilege('authenticated', 'public.academy_send_orders', 'update') f`)).rows[0]
  assert.deepEqual(r, {a: false, b: false, c: false, d: false, e: false, f: false})
})

test('0082: Nicht-Admin und Nutzer ohne Anmeldung werden abgewiesen, nichts angelegt', async () => {
  const pg = await db()
  assert.equal((await bestellen(pg, [ITEM('mila')], 'SENDEN 1', {admin: false})).reason, 'forbidden')
  assert.equal((await bestellen(pg, [ITEM('mila')], 'SENDEN 1', {admin: true, uid: null})).reason, 'forbidden')
  assert.equal(await zahl(pg), 0)
  // Nicht-Admin sieht auch nichts
  await bestellen(pg, [ITEM('mila')], 'SENDEN 1')
  assert.equal((await als(pg, 'authenticated', {admin: false}, `select count(*)::int n from public.academy_send_orders`)).rows[0].n, 0)
  assert.equal((await als(pg, 'authenticated', {admin: true}, `select count(*)::int n from public.academy_send_orders`)).rows[0].n, 1)
})

test('0082: Portalpause sperrt Bestellen, Stornieren und Lesen', async () => {
  const pg = await db()
  assert.equal((await bestellen(pg, [ITEM('mila')], 'SENDEN 1', {admin: true, pause: true})).reason, 'paused')
  assert.equal(await zahl(pg), 0)
  await bestellen(pg, [ITEM('mila')], 'SENDEN 1')
  assert.equal((await als(pg, 'authenticated', {admin: true, pause: true}, `select count(*)::int n from public.academy_send_orders`)).rows[0].n, 0)
  const c = (await als(pg, 'authenticated', {admin: true, pause: true}, `select public.academy_send_cancel(1) r`)).rows[0].r
  assert.equal(c.reason, 'paused')
})

test('0082: kein Auftrag ohne ausdrückliche Bestätigung mit genauer Anzahl', async () => {
  const pg = await db()
  for (const b of [null, '', 'senden 2', 'SENDEN 1', 'SENDEN 3', 'SENDEN  2', 'JA']) {
    assert.equal((await bestellen(pg, [ITEM('mila'), ITEM('bea')], b)).reason, 'not_confirmed', String(b))
  }
  assert.equal((await bestellen(pg, [], 'SENDEN 0')).reason, 'bad_count')
  assert.equal((await bestellen(pg, Array.from({length: 31}, (_, i) => ITEM('h' + i)), 'SENDEN 31')).reason, 'bad_count')
  assert.equal(await zahl(pg), 0)
  const ok = await bestellen(pg, [ITEM('mila'), ITEM('bea')], 'SENDEN 2')
  assert.deepEqual(ok, {ok: true, created: 2, duplicates: 0})
  const log = (await pg.query(`select event, actor from public.academy_send_log where event <> 'abgelehnt' order by id`)).rows
  assert.deepEqual(log.map((l) => l.event), ['bestellt', 'bestellt'])
  assert.equal((await pg.query(`select count(*)::int n from public.academy_send_log where event = 'abgelehnt'`)).rows[0].n, 9)
  assert.equal(log[0].actor, 'admin:' + UID) // wer gedrückt hat
})

test('0082: ungültiger Eintrag -> ganze Bestellung verworfen', async () => {
  const pg = await db()
  const r = await bestellen(pg, [ITEM('mila'), ITEM('bea', 'R1', {handle: 'bea; drop'})], 'SENDEN 2')
  assert.equal(r.reason, 'bad_item')
  assert.equal(await zahl(pg), 0)
  assert.equal((await bestellen(pg, [ITEM('mila', 'R1', {lang: 'XX'})], 'SENDEN 1')).reason, 'bad_item')
  assert.equal((await bestellen(pg, [ITEM('mila', 'R1', {market: 'US'})], 'SENDEN 1')).reason, 'bad_item')
})

test('0082: Doppelversand je Creator und Lektion ausgeschlossen, nach Fehler wieder möglich', async () => {
  const pg = await db()
  assert.equal((await bestellen(pg, [ITEM('mila')], 'SENDEN 1')).created, 1)
  // zweiter Druck, auch doppelt in derselben Bestellung
  assert.deepEqual(await bestellen(pg, [ITEM('mila'), ITEM('mila')], 'SENDEN 2'), {ok: true, created: 0, duplicates: 2})
  // andere Lektion für dieselbe Person ist erlaubt
  assert.equal((await bestellen(pg, [ITEM('mila', 'R2')], 'SENDEN 1')).created, 1)
  // laufend und gesendet bleiben gesperrt
  const c = (await svc(pg, `select public.academy_send_claim() r`)).rows[0].r
  assert.equal(c.order.lesson_id, 'R1')
  assert.equal((await bestellen(pg, [ITEM('mila')], 'SENDEN 1')).duplicates, 1)
  assert.equal((await svc(pg, `select public.academy_send_finish($1, 'gesendet', 'laut Skript, Beleg prüfen', null) r`, [c.order.id])).rows[0].r.ok, true)
  assert.equal((await bestellen(pg, [ITEM('mila')], 'SENDEN 1')).duplicates, 1)
  // R2 scheitert -> darf neu bestellt werden
  const c2 = (await svc(pg, `select public.academy_send_claim() r`)).rows[0].r
  await svc(pg, `select public.academy_send_finish($1, 'fehler', 'Album fehlt', null)`, [c2.order.id])
  assert.equal((await bestellen(pg, [ITEM('mila', 'R2')], 'SENDEN 1')).created, 1)
  // Datenbank selbst verweigert Umgehung des Index
  await assert.rejects(pg.query(`insert into public.academy_send_orders (requested_by, market, person_id, handle, lesson_id, lang, paket)
    values ($1, 'DE', $2, 'mila', 'R1', 'DE', 'DE R1')`, [UID, pid('mila')]))
  assert.equal((await pg.query(`select count(*)::int n from public.academy_send_log where event = 'doppelt'`)).rows[0].n, 4)
})

test('0082: Haupt-PC übernimmt nur einen Auftrag zugleich, Endzustand nur aus "laeuft"', async () => {
  const pg = await db()
  await bestellen(pg, [ITEM('mila'), ITEM('bea')], 'SENDEN 2')
  const a = (await svc(pg, `select public.academy_send_claim() r`)).rows[0].r
  assert.equal(a.order.handle, 'mila')
  assert.equal((await svc(pg, `select public.academy_send_claim() r`)).rows[0].r.reason, 'busy')
  assert.equal((await svc(pg, `select public.academy_send_finish($1, 'wartet', null, null) r`, [a.order.id])).rows[0].r.reason, 'bad_status')
  assert.equal((await svc(pg, `select public.academy_send_finish(2, 'gesendet', null, null) r`)).rows[0].r.ok, false) // bea wartet noch
  assert.equal((await svc(pg, `select public.academy_send_finish($1, 'gesendet', null, null) r`, [a.order.id])).rows[0].r.ok, true)
  assert.equal((await svc(pg, `select public.academy_send_finish($1, 'fehler', null, null) r`, [a.order.id])).rows[0].r.ok, false) // kein Überschreiben
  // Nutzer kann die Haupt-PC-Funktionen nicht aufrufen
  await assert.rejects(als(pg, 'authenticated', {admin: true}, `select public.academy_send_claim()`))
  await assert.rejects(als(pg, 'authenticated', {admin: true}, `select public.academy_send_finish(2, 'gesendet', null, null)`))
})

test('0082: Stoppregel bricht alle wartenden Aufträge ab und protokolliert', async () => {
  const pg = await db()
  await bestellen(pg, [ITEM('mila'), ITEM('bea'), ITEM('cora')], 'SENDEN 3')
  const a = (await svc(pg, `select public.academy_send_claim() r`)).rows[0].r
  await svc(pg, `select public.academy_send_finish($1, 'abgebrochen', 'Captcha erkannt', null)`, [a.order.id])
  assert.equal((await svc(pg, `select public.academy_send_stop('Captcha erkannt') r`)).rows[0].r.cancelled, 2)
  assert.equal(await zahl(pg, `status = 'wartet'`), 0)
  assert.equal((await svc(pg, `select public.academy_send_claim() r`)).rows[0].r.order, null)
  assert.equal((await pg.query(`select count(*)::int n from public.academy_send_log where event = 'stopp'`)).rows[0].n, 1)
})

test('0082: Stornieren nur wartend; hängender Auftrag erst nach 30 Minuten als unklar, bleibt gesperrt bis zur Freigabe', async () => {
  const pg = await db()
  await bestellen(pg, [ITEM('mila'), ITEM('bea')], 'SENDEN 2')
  const a = (await svc(pg, `select public.academy_send_claim() r`)).rows[0].r
  const cancel = (id, admin = true) => als(pg, 'authenticated', {admin}, `select public.academy_send_cancel($1) r`, [id]).then((x) => x.rows[0].r)
  assert.equal((await cancel(2, false)).reason, 'forbidden')
  assert.equal((await cancel(2)).ok, true)
  assert.equal((await cancel(a.order.id)).ok, false) // läuft erst seit eben
  await pg.query(`update public.academy_send_orders set status_at = now() - interval '31 minutes' where id = $1`, [a.order.id])
  assert.equal((await cancel(a.order.id)).ok, true)
  assert.deepEqual((await pg.query(`select status from public.academy_send_orders order by id`)).rows.map((r) => r.status), ['unklar', 'abgebrochen'])
  // unklar sperrt: kein neuer Auftrag für mila R1
  assert.equal((await bestellen(pg, [ITEM('mila')], 'SENDEN 1')).duplicates, 1)
  const freigeben = (best, admin = true) => als(pg, 'authenticated', {admin}, `select public.academy_send_release($1, $2) r`, [a.order.id, best]).then((x) => x.rows[0].r)
  assert.equal((await freigeben('ja')).reason, 'not_confirmed')
  assert.equal((await freigeben('NICHTS ANGEKOMMEN', false)).reason, 'forbidden')
  assert.equal((await freigeben('NICHTS ANGEKOMMEN')).ok, true)
  assert.equal((await bestellen(pg, [ITEM('mila')], 'SENDEN 1')).created, 1)
  assert.equal((await pg.query(`select count(*)::int n from public.academy_send_log where event = 'freigegeben' and actor = $1`, ['admin:' + UID])).rows[0].n, 1)
})

test('0082: Haupt-PC meldet "unklar" -> Lektion bleibt für die Person gesperrt; gleicher Benutzername mit anderer ID auch', async () => {
  const pg = await db()
  await bestellen(pg, [ITEM('mila')], 'SENDEN 1')
  const a = (await svc(pg, `select public.academy_send_claim() r`)).rows[0].r
  await svc(pg, `select public.academy_send_finish($1, 'unklar', 'Stoppsignal, Beleg prüfen', null)`, [a.order.id])
  assert.equal((await bestellen(pg, [ITEM('mila')], 'SENDEN 1')).duplicates, 1)
  assert.equal((await bestellen(pg, [ITEM('MILA', 'R1', {person_id: '7999999999999999999'})], 'SENDEN 1')).duplicates, 1)
})

test('0082: abgelehnte Versuche eines Admins stehen im Protokoll, service_role kann nicht direkt schreiben', async () => {
  const pg = await db()
  await bestellen(pg, [ITEM('mila')], 'SENDEN 2')
  await bestellen(pg, [ITEM('mila'), ITEM('bea', 'R1', {lang: 'XX'})], 'SENDEN 2')
  await bestellen(pg, [ITEM('mila')], 'SENDEN 1', {admin: true, pause: true})
  const log = (await pg.query(`select event, detail from public.academy_send_log order by id`)).rows
  assert.deepEqual(log.map((l) => l.event), ['abgelehnt', 'abgelehnt', 'abgelehnt'])
  assert.deepEqual(log.map((l) => l.detail.split(' · ')[0]), ['not_confirmed', 'bad_item', 'paused'])
  assert.equal(await zahl(pg), 0)
  await assert.rejects(svc(pg, `insert into public.academy_send_orders (requested_by, market, person_id, handle, lesson_id, lang, paket)
    values ($1, 'DE', '7000000000000000009', 'x', 'R1', 'DE', 'DE R1')`, [UID]))
  await assert.rejects(svc(pg, `update public.academy_send_orders set status = 'gesendet'`))
  assert.ok(MIG.includes('pg_advisory_xact_lock(820082)'))
})

test('0082: mehrfach ausführbar, fremde Policy bricht ab, Rückweg entfernt alles', async () => {
  const pg = await db()
  await pg.exec(MIG)
  await pg.exec(`create policy offen on public.academy_send_orders for select to authenticated using (true)`)
  await assert.rejects(pg.exec(MIG), /unerwartete Policies/)
  await pg.exec(BACK)
  const r = (await pg.query(`select to_regclass('public.academy_send_orders') t, to_regclass('public.academy_send_log') l,
    (select count(*)::int from pg_proc where proname like 'academy_send_%') f`)).rows[0]
  assert.deepEqual(r, {t: null, l: null, f: 0})
})
