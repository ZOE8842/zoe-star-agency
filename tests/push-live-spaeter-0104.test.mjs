// 0104 (Aura/05, 26.12.2026): LIVE-Auftrag einmal zurückstellen. Isolierte PGlite mit 0070+0077+0086+0102+0104,
// synthetische Daten. Prüft: nur laufend -> wartet, nur Lease-Inhaber, nur LIVE-Notiz, hart höchstens einmal,
// nie nach gesendet/unklar oder mit Gerätestand, Zurückgestellte zuletzt, Rückweg, Abbruch bei abweichendem Stand.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {randomUUID, createHash} from 'node:crypto'
import {PGlite} from '@electric-sql/pglite'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')
const mig = (p) => read('supabase/migrations/' + p)
const UP = read('supabase/entwurf/0104_push_auftrag_live_spaeter_ENTWURF.sql')
const DOWN = read('supabase/entwurf/0104_push_auftrag_live_spaeter_rueckweg_ENTWURF.sql')
const H0102 = read('supabase/entwurf/0102_push_empfaenger_handle_ENTWURF.sql')
const ADMIN = randomUUID()
const A = '7300000000000000001', B = '7300000000000000002', C = '7300000000000000003'
const LIVE = 'LIVE, später: Profil nicht lesbar (vermutlich LIVE), nichts gesendet'

async function db({mit0104 = true} = {}) {
  const pg = new PGlite()
  await pg.exec(`
    create role anon; create role authenticated; create role service_role; create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create table public.profiles (id uuid primary key, role text);
    create table public.portal_settings (admin_ids uuid[]);
    insert into public.profiles values ('${ADMIN}', 'admin');
    insert into public.portal_settings values (array['${ADMIN}'::uuid]);
    create function public.portal_is_allowed_admin() returns boolean language sql stable as
      $$ select exists (select 1 from public.portal_settings s join public.profiles p on p.id = auth.uid() where p.role='admin' and p.id = any(s.admin_ids)) $$;`)
  await pg.exec(mig('0070_push_planung.sql'))
  await pg.exec(mig('0077_push_geraeteversand.sql'))
  await pg.exec(`grant all on all tables in schema public to service_role;`)
  await pg.exec(mig('0086_push_send_orders.sql'))
  await pg.exec(H0102)
  await pg.exec(`create or replace function public.push_clock() returns timestamptz language sql stable as $$ select now() $$;`)
  if (mit0104) { await pg.exec(UP); await pg.exec(UP) }                    // idempotent
  const one = async (sql, p = []) => Object.values((await pg.query(sql, p)).rows[0])[0]
  const uid = (u) => pg.query(`select set_config('test.uid', $1, false)`, [u ?? ''])
  await uid(ADMIN)
  const d = new Date(); d.setUTCDate(d.getUTCDate() + ((10 - (d.getUTCDay() || 7)) % 7) + 7)
  const week = d.toISOString().slice(0, 10)
  const camp = await one(`select public.push_admin_campaign('DE', $1::date)`, [week])
  const rows = JSON.stringify([[A, 'probe_a'], [B, 'probe_b'], [C, 'probe_c']].map(([creator_id, handle]) =>
    ({creator_id, handle, language: 'DE', origin: 'gruppe', eligible: true})))
  assert.equal((await one(`select public.push_admin_roster($1, $2::jsonb, now(), true, 'test')`, [camp.campaign_id, rows])).ok, true)
  const req = await one(`select public.push_send_request($1::date, $2::text[], 'SENDEN 3')`, [week, [A, B, C]])
  assert.equal(req.ok, true, JSON.stringify(req))
  await uid(null)
  const claim = () => one(`select public.push_send_claim()`)
  const requeue = (id, tok, note = LIVE) => one(`select public.push_send_requeue_live($1, $2::uuid, $3)`, [id, tok, note])
  const finish = (id, tok, st) => one(`select public.push_send_finish($1, $2::uuid, $3, 'x')`, [id, tok, st])
  const status = async (id) => one(`select status from public.push_send_orders where id = $1`, [id])
  return {pg, one, claim, requeue, finish, status}
}

test('LIVE: derselbe Auftrag einmal zurück auf wartet, kommt nach allen anderen, zweites Mal abgelehnt', async () => {
  const d = await db()
  const c1 = await d.claim()
  assert.equal(c1.order.creator_id, A)
  assert.deepEqual(await d.requeue(c1.order.id, c1.order.token), {ok: true})
  assert.equal(await d.status(c1.order.id), 'wartet')
  // Reihenfolge: B, C vor dem zurückgestellten A
  const c2 = await d.claim(); assert.equal(c2.order.creator_id, B); await d.finish(c2.order.id, c2.order.token, 'gesendet')
  const c3 = await d.claim(); assert.equal(c3.order.creator_id, C); await d.finish(c3.order.id, c3.order.token, 'gesendet')
  const c4 = await d.claim(); assert.equal(c4.order.id, c1.order.id)       // derselbe Auftrag, kein neuer
  assert.deepEqual(await d.requeue(c4.order.id, c4.order.token), {ok: false, reason: 'schon_zurueckgestellt'})
  assert.equal(await d.status(c4.order.id), 'laeuft')
  assert.equal(await d.one(`select count(*)::int from public.push_send_orders`), 3)
})

test('Nur Lease-Inhaber, nur LIVE-Notiz, nur laufend; nie nach gesendet/unklar', async () => {
  const d = await db()
  const c = await d.claim()
  assert.equal((await d.requeue(c.order.id, randomUUID())).reason, 'invalid')
  assert.equal((await d.requeue(c.order.id, c.order.token, 'Chat nicht eindeutig geöffnet: falscher Chat')).reason, 'nur_live')
  await d.finish(c.order.id, c.order.token, 'gesendet')
  assert.equal((await d.requeue(c.order.id, c.order.token)).reason, 'invalid')
  assert.equal(await d.status(c.order.id), 'gesendet')
  const u = await d.claim()
  await d.finish(u.order.id, u.order.token, 'unklar')
  assert.equal((await d.requeue(u.order.id, u.order.token)).reason, 'invalid')
  assert.equal(await d.status(u.order.id), 'unklar')
})

test('Mit Gerätestand (claim am Gerät begonnen) kein Zurückstellen', async () => {
  const d = await db()
  const c = await d.claim()
  const dc = await d.one(`select public.push_send_device_claim($1, $2::uuid, 'zoelandoo', 'probe_a')`, [c.order.id, c.order.token])
  assert.equal(dc.ok, true, JSON.stringify(dc))
  assert.equal((await d.requeue(c.order.id, c.order.token)).reason, 'device_send')
  assert.equal(await d.status(c.order.id), 'laeuft')
})

test('„einmal“ hart: zweiter zurueckgestellt-Eintrag je Auftrag scheitert am Index', async () => {
  const d = await db()
  const c = await d.claim()
  await d.requeue(c.order.id, c.order.token)
  await assert.rejects(d.pg.query(`insert into public.push_send_log (order_id, event, actor) values ($1, 'zurueckgestellt', 'test')`, [c.order.id]))
})

test('Rechte: nur service_role darf zurückstellen', async () => {
  const d = await db()
  const r = await d.one(`select string_agg(grantee, ',' order by grantee) from information_schema.routine_privileges
    where routine_name = 'push_send_requeue_live' and privilege_type = 'EXECUTE'`)
  assert.ok(!/anon|authenticated|PUBLIC/.test(r ?? ''), r)
  assert.match(r ?? '', /service_role/)
})

test('Rückweg: zweimal ohne Zurückgestellte, stellt 0086-Sortierung her; bricht mit Einträgen ab', async () => {
  const d = await db()
  await d.pg.exec(DOWN); await d.pg.exec(DOWN)
  assert.equal(await d.one(`select to_regprocedure('public.push_send_requeue_live(bigint,uuid,text)') is null`), true)
  await d.pg.exec(UP)
  const c = await d.claim(); await d.requeue(c.order.id, c.order.token)
  await assert.rejects(d.pg.exec(DOWN), /0104-Rückweg abgebrochen/)
  await d.pg.exec('rollback')
  assert.equal(await d.status(c.order.id), 'wartet')
})

test('Abbruch bei abweichendem Stand: unbekanntes Protokollereignis', async () => {
  const d = await db({mit0104: false})
  await d.pg.exec(`alter table public.push_send_log drop constraint push_send_log_event_check;
    insert into public.push_send_log (event, actor) values ('fremd', 'test');`)
  await assert.rejects(d.pg.exec(UP), /0104 abgebrochen/)
  await d.pg.exec('rollback')
  assert.equal(await d.one(`select to_regprocedure('public.push_send_requeue_live(bigint,uuid,text)') is null`), true)
})

test('LIVE erst beim Rückweg (nach claim/issue): Gerät fehlgeschlagen, dann einmal zurück, zweiter Durchgang beansprucht neu', async () => {
  const d = await db()
  const c = await d.claim()
  const dc = await d.one(`select public.push_send_device_claim($1, $2::uuid, 'zoelandoo', 'probe_a')`, [c.order.id, c.order.token])
  assert.equal(dc.ok, true, JSON.stringify(dc))
  const di = await d.one(`select public.push_send_device_issue($1, $2::uuid, $3, $4)`,
    [c.order.id, c.order.token, createHash('sha256').update('t1').digest('hex'), dc.link_revision ?? 0])
  assert.equal(di.ok, true, JSON.stringify(di))
  assert.equal((await d.requeue(c.order.id, c.order.token)).reason, 'device_send')   // ohne Freigabe des Gerätestands nicht
  const m = await d.one(`select public.push_send_device_mark($1, $2::uuid, 'fehlgeschlagen', 'LIVE beim Rückweg')`, [c.order.id, c.order.token])
  assert.equal(m.ok, true, JSON.stringify(m))
  assert.deepEqual(await d.requeue(c.order.id, c.order.token), {ok: true})
  // B und C zuerst, dann derselbe Auftrag erneut
  for (const id of [B, C]) { const x = await d.claim(); assert.equal(x.order.creator_id, id); await d.finish(x.order.id, x.order.token, 'gesendet') }
  const c2 = await d.claim()
  assert.equal(c2.order.id, c.order.id)
  const dc2 = await d.one(`select public.push_send_device_claim($1, $2::uuid, 'zoelandoo', 'probe_a')`, [c2.order.id, c2.order.token])
  assert.equal(dc2.ok, true, JSON.stringify(dc2))
})

test('Linkwechsel: zweites issue mit neuer Revision und Prüfsumme, alter Link danach ungültig', async () => {
  const d = await db()
  const h = (t) => createHash('sha256').update(t).digest('hex')
  const c = await d.claim()
  const dc = await d.one(`select public.push_send_device_claim($1, $2::uuid, 'zoelandoo', 'probe_a')`, [c.order.id, c.order.token])
  const i1 = await d.one(`select public.push_send_device_issue($1, $2::uuid, $3, $4)`, [c.order.id, c.order.token, h('alt'), dc.link_revision ?? 0])
  assert.equal(i1.ok, true)
  assert.equal((await d.one(`select public.push_link_get($1)`, [h('alt')])).ok, true)   // bis zum zweiten issue gültig
  await d.one(`select public.push_send_device_mark($1, $2::uuid, 'fehlgeschlagen', 'LIVE beim Rückweg')`, [c.order.id, c.order.token])
  await d.requeue(c.order.id, c.order.token)
  for (const id of [B, C]) { const x = await d.claim(); assert.equal(x.order.creator_id, id); await d.finish(x.order.id, x.order.token, 'gesendet') }
  const c2 = await d.claim()
  const dc2 = await d.one(`select public.push_send_device_claim($1, $2::uuid, 'zoelandoo', 'probe_a')`, [c2.order.id, c2.order.token])
  assert.equal(dc2.ok, true, JSON.stringify(dc2))
  const i2 = await d.one(`select public.push_send_device_issue($1, $2::uuid, $3, $4)`, [c2.order.id, c2.order.token, h('neu'), dc2.link_revision ?? 0])
  assert.equal(i2.ok, true, JSON.stringify(i2))
  assert.ok(i2.revision > i1.revision, `Revision ${i1.revision} -> ${i2.revision}`)
  assert.equal(await d.one(`select token_hash from public.push_recipients where creator_id = $1`, [A]), h('neu'))
  assert.notEqual((await d.one(`select public.push_link_get($1)`, [h('alt')])).ok, true)   // alter Link ungültig
  assert.equal((await d.one(`select public.push_link_get($1)`, [h('neu')])).ok, true)
})

test('Abgelaufene Lease: kein Zurückstellen', async () => {
  const d = await db()
  const c = await d.claim()
  await d.pg.query(`update public.push_send_orders set lease_until = now() - interval '1 second' where id = $1`, [c.order.id])
  assert.equal((await d.requeue(c.order.id, c.order.token)).reason, 'invalid')
  assert.equal(await d.status(c.order.id), 'laeuft')
})

test('Abbruch bei abweichendem Stand: fremde push_send_claim-Fassung oder fremder Index', async () => {
  const d = await db({mit0104: false})
  await d.pg.exec(`create or replace function public.push_send_claim() returns jsonb language plpgsql security definer set search_path = public as $$ begin return '{}'::jsonb; end $$;`)
  await assert.rejects(d.pg.exec(UP), /push_send_claim weicht von 0086 ab/)
  await d.pg.exec('rollback')
  const e = await db({mit0104: false})
  await e.pg.exec(`create unique index push_send_log_einmal_zurueck on public.push_send_log (order_id)`)
  await assert.rejects(e.pg.exec(UP), /anderer Definition/)
  await e.pg.exec('rollback')
})

test('Abbruch: gleichnamige Tabelle statt Index (out97)', async () => {
  const d = await db({mit0104: false})
  await d.pg.exec(`create table public.push_send_log_einmal_zurueck (x int)`)
  await assert.rejects(d.pg.exec(UP), /anderer Definition/)
  await d.pg.exec('rollback')
  assert.equal(await d.one(`select to_regprocedure('public.push_send_requeue_live(bigint,uuid,text)') is null`), true)
})
