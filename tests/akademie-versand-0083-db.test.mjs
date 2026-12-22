// Akademie 0083 · Härtung des Sendewegs, Abnahme in ISOLIERTER Testdatenbank (PGlite) auf 0082.
// Nichts gegen eine echte DB, kein Fold, kein Versand. Aufruf: node --test tests/akademie-versand-0083-db.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')
const M82 = read('supabase/migrations/0082_academy_send_orders.sql')
const M83 = read('supabase/migrations/0083_academy_send_haertung.sql')
const BACK83 = read('supabase/rueckweg/0083_rueckweg.sql')
const ADMIN = '11111111-1111-4111-8111-111111111111'
const ANDERER = '22222222-2222-4222-8222-222222222222'

async function db() {
  const pg = new PGlite()
  await pg.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    grant usage on schema auth to authenticated, anon, service_role;
    create table public.profiles (id uuid primary key, role text);
    create table public.portal_settings (admin_ids uuid[], admin_only boolean);
    insert into public.profiles values ('${ADMIN}', 'admin'), ('${ANDERER}', 'admin');
    insert into public.portal_settings values (array['${ADMIN}'::uuid], true);
    create function public.portal_is_allowed_admin() returns boolean language sql stable security definer as $$
      select exists (select 1 from public.portal_settings s join public.profiles p on p.id = auth.uid() where p.role = 'admin' and p.id = any (s.admin_ids)) $$;
    create function public.portal_access_ok() returns boolean language sql stable security definer as $$
      select not coalesce((select admin_only from public.portal_settings), false) or public.portal_is_allowed_admin() $$;
  `)
  await pg.exec(M82)
  await pg.exec(M83)
  await pg.exec(`grant usage on schema public to authenticated, anon, service_role`)
  return pg
}
async function als(pg, rolle, uid, sql, params = []) {
  await pg.exec(`select set_config('test.uid', '${uid ?? ''}', false); set role ${rolle};`)
  try { return await pg.query(sql, params) } finally { await pg.exec('reset role') }
}
const IDS = new Map()
const pid = (h) => (IDS.has(h) || IDS.set(h, String(7000000000000000000n + BigInt(IDS.size + 1))), IDS.get(h))
const ITEM = (handle, lesson = 'R1') => ({market: 'DE', person_id: pid(handle), handle, lesson_id: lesson, lang: 'DE', format: 'Folien + Video', paket: 'DE ' + lesson})
const svc = (pg, sql, params) => als(pg, 'service_role', null, sql, params).then((x) => x.rows[0]?.r)
const bestellen = (pg, items, best = 'SENDEN ' + items.length, admin = ADMIN) =>
  svc(pg, `select public.academy_send_request($1::uuid, $2::jsonb, $3) as r`, [admin, JSON.stringify(items), best])
const claim = (pg) => svc(pg, `select public.academy_send_claim() r`)
const beat = (pg, id, token) => svc(pg, `select public.academy_send_heartbeat($1, $2::uuid) r`, [id, token])
const finish = (pg, id, token, status) => svc(pg, `select public.academy_send_finish($1, $2::uuid, $3, 'x', null) r`, [id, token, status])
const cancel = (pg, id, uid = ADMIN) => als(pg, 'authenticated', uid, `select public.academy_send_cancel($1) r`, [id]).then((x) => x.rows[0].r)

test('0083 P1-1: Admin kann die Bestell-RPC nicht direkt aufrufen, alte Variante ist weg', async () => {
  const pg = await db()
  await assert.rejects(als(pg, 'authenticated', ADMIN, `select public.academy_send_request($1::uuid, $2::jsonb, 'SENDEN 1')`, [ADMIN, JSON.stringify([ITEM('mila')])]))
  await assert.rejects(als(pg, 'authenticated', ADMIN, `select public.academy_send_request($1::jsonb, 'SENDEN 1')`, [JSON.stringify([ITEM('mila')])]))
  await assert.rejects(als(pg, 'anon', null, `select public.academy_send_request($1::uuid, '[]'::jsonb, 'x')`, [ADMIN]))
  await assert.rejects(als(pg, 'authenticated', ADMIN, `select public.academy_send_admin_ok($1::uuid)`, [ADMIN]))
  const r = (await pg.query(`select count(*)::int n from pg_proc where proname = 'academy_send_request'`)).rows[0].n
  assert.equal(r, 1)
  assert.equal((await pg.query(`select count(*)::int n from public.academy_send_orders`)).rows[0].n, 0)
})

test('0083: Bestellen über service_role nur für freigegebene Admin-ID, mit Bestätigung, protokolliert', async () => {
  const pg = await db()
  assert.equal((await bestellen(pg, [ITEM('mila')], 'SENDEN 1', ANDERER)).reason, 'forbidden') // Admin-Rolle, aber nicht freigegeben
  assert.equal((await bestellen(pg, [ITEM('mila')], 'SENDEN 1', null)).reason, 'forbidden')
  assert.equal((await bestellen(pg, [ITEM('mila')], 'SENDEN 2')).reason, 'not_confirmed')
  assert.deepEqual(await bestellen(pg, [ITEM('mila'), ITEM('bea')]), {ok: true, created: 2, duplicates: 0})
  assert.equal((await bestellen(pg, [ITEM('mila')])).duplicates, 1)
  const log = (await pg.query(`select event, actor from public.academy_send_log order by id`)).rows
  assert.deepEqual(log.map((l) => l.event), ['abgelehnt', 'bestellt', 'bestellt', 'doppelt'])
  assert.ok(log.every((l) => l.actor === 'admin:' + ADMIN))
  // Pause-Gate beim Lesen: anderer (nicht freigegebener) Admin sieht während der Pause nichts
  assert.equal((await als(pg, 'authenticated', ANDERER, `select count(*)::int n from public.academy_send_orders`)).rows[0].n, 0)
  assert.equal((await als(pg, 'authenticated', ADMIN, `select count(*)::int n from public.academy_send_orders`)).rows[0].n, 2)
})

test('0083 P1-2: Lease mit Token; ohne gültige Lease kein weiterer Schritt, Ergebnis nur mit Token', async () => {
  const pg = await db()
  await bestellen(pg, [ITEM('mila')])
  const c = await claim(pg)
  const {id, token} = c.order
  assert.match(token, /^[0-9a-f-]{36}$/)
  assert.equal((await beat(pg, id, token)).ok, true)
  assert.equal((await beat(pg, id, '00000000-0000-4000-8000-000000000000')).ok, false) // falsches Token
  assert.equal((await finish(pg, id, '00000000-0000-4000-8000-000000000000', 'gesendet')).ok, false)
  // Lease abgelaufen -> Heartbeat verweigert (der alte Lauf darf nicht weitersenden)
  await pg.query(`update public.academy_send_orders set lease_until = now() - interval '1 second' where id = $1`, [id])
  assert.equal((await beat(pg, id, token)).ok, false)
  assert.equal((await finish(pg, id, token, 'gesendet')).ok, true) // Ergebnis darf der Lauf noch melden
  assert.equal((await pg.query(`select lease_token from public.academy_send_orders where id = $1`, [id])).rows[0].lease_token, null)
  await assert.rejects(als(pg, 'authenticated', ADMIN, `select public.academy_send_heartbeat($1, $2::uuid)`, [id, token]))
})

test('0083 P1-2: hängender Auftrag erst nach abgelaufener Lease als unklar schließbar; danach kein Schritt und kein Ergebnis des alten Laufs', async () => {
  const pg = await db()
  await bestellen(pg, [ITEM('mila')])
  const {id, token} = (await claim(pg)).order
  // Lease gültig: Schließen geht nicht, auch nicht nach langer Laufzeit
  await pg.query(`update public.academy_send_orders set status_at = now() - interval '2 hours' where id = $1`, [id])
  assert.equal((await cancel(pg, id)).ok, false)
  // Lease erst seit 1 Minute abgelaufen: noch nicht
  await pg.query(`update public.academy_send_orders set lease_until = now() - interval '1 minute' where id = $1`, [id])
  assert.equal((await cancel(pg, id)).ok, false)
  // seit 6 Minuten abgelaufen: unklar
  await pg.query(`update public.academy_send_orders set lease_until = now() - interval '6 minutes' where id = $1`, [id])
  assert.equal((await cancel(pg, id)).ok, true)
  assert.equal((await beat(pg, id, token)).ok, false)          // alter Lauf darf nichts mehr senden
  assert.equal((await finish(pg, id, token, 'gesendet')).ok, false) // und nichts mehr umschreiben
  // Freigabe nach Prüfung, neuer Auftrag bekommt ein NEUES Token; das alte bleibt wirkungslos
  const freigeben = () => als(pg, 'authenticated', ADMIN, `select public.academy_send_release($1, 'NICHTS ANGEKOMMEN') r`, [id]).then((x) => x.rows[0].r)
  // Restfenster (Codex 7.1): ohne Meldung "Fold-Sperre frei" NACH dem Schließen keine Freigabe
  assert.equal((await freigeben()).reason, 'fold_busy')
  // verspätet zugestellte alte Meldung (Prüfzeit > 30 s her) zählt nicht (Codex 7.1 R2)
  assert.equal((await svc(pg, `select public.academy_send_fold_frei(clock_timestamp() - interval '2 minutes') r`)).reason, 'stale')
  assert.equal((await freigeben()).reason, 'fold_busy')
  // Meldung VOR dem Schließen zählt nicht
  await pg.query(`insert into public.academy_send_worker (id, fold_frei_at) values (1, now() - interval '1 hour')`)
  assert.equal((await freigeben()).reason, 'fold_busy')
  assert.equal((await svc(pg, `select public.academy_send_fold_frei(clock_timestamp()) r`)).ok, true)
  await assert.rejects(als(pg, 'authenticated', ADMIN, `select public.academy_send_fold_frei(clock_timestamp())`))
  assert.equal((await freigeben()).ok, true)
  assert.equal((await bestellen(pg, [ITEM('mila')])).created, 1)
  const neu = (await claim(pg)).order
  assert.notEqual(neu.token, token)
  assert.equal((await beat(pg, neu.id, token)).ok, false)
  assert.equal((await beat(pg, neu.id, neu.token)).ok, true)
})

test('0083: claim bleibt seriell, Stopp und Rechte wie 0082', async () => {
  const pg = await db()
  await bestellen(pg, [ITEM('mila'), ITEM('bea'), ITEM('cora')])
  const a = await claim(pg)
  assert.equal((await claim(pg)).reason, 'busy')
  await finish(pg, a.order.id, a.order.token, 'unklar')
  assert.equal((await svc(pg, `select public.academy_send_stop('Captcha') r`)).cancelled, 2)
  const r = (await pg.query(`select has_function_privilege('authenticated', 'public.academy_send_claim()', 'execute') a,
    has_function_privilege('authenticated', 'public.academy_send_finish(bigint,uuid,text,text,text)', 'execute') b,
    has_function_privilege('authenticated', 'public.academy_send_request(uuid,jsonb,text)', 'execute') c,
    has_function_privilege('service_role', 'public.academy_send_request(uuid,jsonb,text)', 'execute') d,
    has_table_privilege('service_role', 'public.academy_send_orders', 'update') e`)).rows[0]
  assert.deepEqual(r, {a: false, b: false, c: false, d: true, e: false})
  assert.ok(M83.includes('pg_advisory_xact_lock(820082)'))
})

test('0083 R1 P1: Einspielen bricht ab, solange ein 0082-Auftrag ohne Lease läuft; mit Lease erneut ausführbar', async () => {
  const pg = new PGlite()
  await pg.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
    create table public.profiles (id uuid primary key, role text); create table public.portal_settings (admin_ids uuid[], admin_only boolean);
    create function public.portal_is_allowed_admin() returns boolean language sql stable as $$ select false $$;
    create function public.portal_access_ok() returns boolean language sql stable as $$ select true $$;`)
  await pg.exec(M82)
  await pg.query(`insert into public.academy_send_orders (requested_by, market, person_id, handle, lesson_id, lang, paket, status)
    values ($1, 'DE', '7000000000000000001', 'mila', 'R1', 'DE', 'DE R1', 'laeuft')`, [ADMIN])
  await assert.rejects(pg.exec(M83), /laufen noch Aufträge ohne Lease/)
  await pg.query(`update public.academy_send_orders set status = 'unklar'`)
  await pg.exec(M83)
  // laufender Auftrag MIT Lease hindert ein erneutes Ausführen nicht
  await pg.query(`insert into public.academy_send_orders (requested_by, market, person_id, handle, lesson_id, lang, paket, status, lease_token, lease_until)
    values ($1, 'DE', '7000000000000000002', 'bea', 'R1', 'DE', 'DE R1', 'laeuft', gen_random_uuid(), now() + interval '10 minutes')`, [ADMIN])
  await pg.exec(M83)
})

test('0083: mehrfach ausführbar; Rückweg + 0082 erneut ergibt wieder den 0082-Stand', async () => {
  const pg = await db()
  await bestellen(pg, [ITEM('mila')])
  await pg.exec(M83)
  await pg.exec(BACK83)
  await pg.exec(M82)
  const f = (await pg.query(`select string_agg(p.oid::regprocedure::text, ' ' order by 1) s from pg_proc p where proname like 'academy_send_%'`)).rows[0].s
  assert.ok(f.includes('academy_send_request(jsonb,text)') && f.includes('academy_send_finish(bigint,text,text,text)'))
  assert.equal(f.includes('heartbeat'), false)
  assert.equal((await pg.query(`select count(*)::int n from public.academy_send_orders`)).rows[0].n, 1) // Daten bleiben
})
