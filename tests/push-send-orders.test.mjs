// Push · Versandaufträge (0086) in isolierter Testdatenbank (PGlite). Kein Gerät, kein Netz.
// Belegt Regel F: ohne von Nesip angelegten Auftrag kein Versand; Auftrag einmalig, mit Lease, nur mit Token abschließbar.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash, randomUUID} from 'node:crypto'
import {PGlite} from '@electric-sql/pglite'

const r = (p) => readFileSync(new URL('../supabase/migrations/' + p, import.meta.url), 'utf8')
const hash = (s) => createHash('sha256').update(s).digest('hex')
const A = '7100000000000000001', B = '7100000000000000002', ADMIN = randomUUID(), FREMD = randomUUID()

async function setup() {
  const pg = new PGlite()
  await pg.exec(`
    create role anon; create role authenticated; create role service_role; create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create table public.profiles (id uuid primary key, role text);
    create table public.portal_settings (admin_ids uuid[]);
    insert into public.profiles values ('${ADMIN}', 'admin'), ('${FREMD}', 'creator');
    insert into public.portal_settings values (array['${ADMIN}'::uuid]);
    create function public.portal_is_allowed_admin() returns boolean language sql stable as
      $$ select exists (select 1 from public.portal_settings s join public.profiles p on p.id = auth.uid() where p.role='admin' and p.id = any(s.admin_ids)) $$;
  `)
  await pg.exec(r('0070_push_planung.sql'))
  await pg.exec(r('0077_push_geraeteversand.sql'))
  await pg.exec(`grant all on all tables in schema public to service_role;`)   // Supabase-Standardrechte nachbilden
  await pg.exec(r('0086_push_send_orders.sql'))
  await pg.exec(`create or replace function public.push_clock() returns timestamptz language sql stable as
    $$ select coalesce(nullif(current_setting('test.now', true), '')::timestamptz, now()) $$;`)
  const one = async (sql, p = []) => Object.values((await pg.query(sql, p)).rows[0])[0]
  const uid = (u) => pg.query(`select set_config('test.uid', $1, false)`, [u ?? ''])
  await uid(ADMIN)
  const camp = await one(`select public.push_admin_campaign('DE', (current_date + ((10 - extract(isodow from current_date)::int) % 7 + 7))::date)`)
  const week = await one(`select week_start::text from public.push_campaigns where id = $1`, [camp.campaign_id])
  const rows = JSON.stringify([[A, 'test_a'], [B, 'test_b']].map(([creator_id, handle]) => ({creator_id, handle, language: 'DE', origin: 'test', eligible: true})))
  assert.equal((await one(`select public.push_admin_roster($1, $2::jsonb, now(), true, 'test')`, [camp.campaign_id, rows])).ok, true)
  await uid(null)
  // Anlegen nur in einer Admin-Sitzung: auth.uid() wird gesetzt, danach wieder geleert (Worker hat keine Sitzung)
  const req = async (ids, best, admin = ADMIN) => {
    await uid(admin)
    try { return await one(`select public.push_send_request($1::date, $2::text[], $3)`, [week, ids, best]) } finally { await uid(null) }
  }
  const claim = () => one(`select public.push_send_claim()`)
  const hb = (id, t) => one(`select public.push_send_heartbeat($1, $2)`, [id, t])
  const fin = (id, t, s) => one(`select public.push_send_finish($1, $2, $3, 'test')`, [id, t, s])
  return {pg, one, uid, cid: camp.campaign_id, week, req, claim, hb, fin}
}

test('Ohne Nesips Auftrag kein Versand: falscher Admin, falsche Bestätigung, leere Liste', async () => {
  const d = await setup()
  assert.equal((await d.req([A], 'SENDEN 1', FREMD)).reason, 'forbidden')
  assert.equal((await d.req([A], 'SENDEN 2')).reason, 'not_confirmed')
  assert.equal((await d.req([A], 'senden 1')).reason, 'not_confirmed')
  assert.equal((await d.req([], 'SENDEN 0')).reason, 'bad_count')
  const c = await d.claim()
  assert.equal(c.order, null)                                   // nichts abzuholen
})

test('Auftrag einmalig: anlegen, doppelt, abholen mit Token, busy, Heartbeat nur mit Token, Abschluss nur mit Token', async () => {
  const d = await setup()
  const r1 = await d.req([A, B], 'SENDEN 2')
  assert.deepEqual([r1.ok, r1.created, r1.duplicates], [true, 2, 0])
  assert.equal((await d.req([A], 'SENDEN 1')).duplicates, 1)  // offener Auftrag je Creator nur einmal
  const c1 = await d.claim()
  assert.equal(c1.order.creator_id, A); assert.ok(c1.order.token)
  assert.equal((await d.claim()).reason, 'busy')              // nie zwei gleichzeitig
  assert.equal((await d.hb(c1.order.id, randomUUID())).ok, false)
  assert.equal((await d.hb(c1.order.id, c1.order.token)).ok, true)
  assert.equal((await d.fin(c1.order.id, randomUUID(), 'gesendet')).ok, false)
  assert.equal((await d.fin(c1.order.id, c1.order.token, 'gesendet')).ok, true)
  assert.equal((await d.fin(c1.order.id, c1.order.token, 'gesendet')).ok, false)   // kein zweiter Abschluss
  const c2 = await d.claim()
  assert.equal(c2.order.creator_id, B)
})

test('Nicht sendbar -> ganze Anfrage verworfen (Antwort da, Geräteversand läuft, Kopierweg-Link aktiv)', async () => {
  const d = await setup()
  await d.uid(ADMIN)
  assert.equal((await d.one(`select public.push_admin_link($1, $2, $3)`, [d.cid, A, hash('k'.repeat(40))])).ok, true)
  await d.uid(null)
  await assert.rejects(() => d.req([A, B], 'SENDEN 2'), /nicht sendbar \(link_manual\)/)
  assert.equal(await d.one(`select count(*)::int from public.push_send_orders`), 0)
})

test('Abgelaufene Lease: Storno erst nach +5 Min. als unklar; Heartbeat danach false', async () => {
  const d = await setup()
  await d.req([A], 'SENDEN 1')
  const c = await d.claim()
  await d.pg.query(`update public.push_send_orders set lease_until = now() - interval '6 minutes' where id = $1`, [c.order.id])
  assert.equal((await d.hb(c.order.id, c.order.token)).ok, false)
  await d.uid(ADMIN)
  assert.equal((await d.one(`select public.push_send_cancel($1)`, [c.order.id])).ok, true)
  assert.equal(await d.one(`select status from public.push_send_orders where id = $1`, [c.order.id]), 'unklar')
})

test('Rechte: Anlegen/Abholen/Heartbeat/Abschluss nur service_role; Storno nur authenticated (Admin)', async () => {
  const d = await setup()
  for (const f of ['push_send_claim()', 'push_send_heartbeat(bigint, uuid)', 'push_send_finish(bigint, uuid, text, text)']) {
    for (const role of ['anon', 'authenticated']) assert.equal(await d.one(`select has_function_privilege($1, $2, 'execute')`, [role, 'public.' + f]), false, role + f)
    assert.equal(await d.one(`select has_function_privilege('service_role', $1, 'execute')`, ['public.' + f]), true)
  }
  assert.equal(await d.one(`select has_function_privilege('anon', 'public.push_send_cancel(bigint)', 'execute')`), false)
})

test('Codex P2: abgestürzter Worker blockiert nicht; Plan kennzeichnet Kopierweg-Link und offenen Auftrag', async () => {
  const d = await setup()
  await d.req([A, B], 'SENDEN 2')
  const c = await d.claim()
  await d.pg.query(`update public.push_send_orders set lease_until = now() - interval '6 minutes' where id = $1`, [c.order.id])
  const c2 = await d.claim()                                   // alter Lauf -> unklar, nächster Auftrag kommt dran
  assert.equal(c2.order.creator_id, B)
  assert.equal(await d.one(`select status from public.push_send_orders where id = $1`, [c.order.id]), 'unklar')
  const p = await d.one(`select public.push_device_plan('DE', $1::date)`, [d.week])
  const b = p.rows.find((r) => r.creator_id === B)
  assert.equal(b.order_offen, true); assert.equal(b.link_manual, false)
})

test('Codex P2: nach Fehlschlag von Hand neu ausgestellter Link -> link_manual in Plan und Anfrage', async () => {
  const d = await setup()
  await d.req([A], 'SENDEN 1')
  const c = await d.claim()
  const cl = await d.one(`select public.push_device_claim($1, $2, 'zoe_sender', 'test_a')`, [d.cid, A])
  await d.one(`select public.push_device_issue($1, $2, $3, $4)`, [d.cid, A, hash('g'.repeat(40)), cl.link_revision])
  await d.one(`select public.push_device_mark($1, $2, 'fehlgeschlagen')`, [d.cid, A])
  await d.fin(c.order.id, c.order.token, 'fehler')
  await d.uid(ADMIN)
  assert.equal((await d.one(`select public.push_admin_link($1, $2, $3, 1)`, [d.cid, A, hash('h'.repeat(40))])).ok, true)
  await d.uid(null)
  const p = await d.one(`select public.push_device_plan('DE', $1::date)`, [d.week])
  assert.equal(p.rows.find((r) => r.creator_id === A).link_manual, true)
  await assert.rejects(() => d.req([A], 'SENDEN 1'), /link_manual/)
})

test('0086 Migration und Rückweg: laufen, wiederholbar, push_device_plan danach exakt wie 0077, Rechte nur service_role', async () => {
  const pg = new PGlite()
  await pg.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
    create table public.profiles (id uuid primary key, role text); create table public.portal_settings (admin_ids uuid[]);
    create function public.portal_is_allowed_admin() returns boolean language sql stable as $$ select false $$;`)
  await pg.exec(r('0070_push_planung.sql'))
  await pg.exec(r('0077_push_geraeteversand.sql'))
  const q1 = async (sql) => Object.values((await pg.query(sql)).rows[0])[0]
  const planHash = () => q1(`select md5(replace(prosrc, chr(13), '')) from pg_proc where proname = 'push_device_plan'`)
  const vorher = await planHash()
  const rb = readFileSync(new URL('../supabase/rueckweg/0086_rueckweg.sql', import.meta.url), 'utf8')
  for (let i = 0; i < 2; i++) {                                   // zweimal: Migration und Rückweg wiederholbar
    await pg.exec(r('0086_push_send_orders.sql'))
    await pg.exec(r('0086_push_send_orders.sql'))
    assert.notEqual(await planHash(), vorher)                     // 0086 erweitert den Plan
    assert.equal(await q1(`select has_function_privilege('service_role', 'public.push_send_request(date, text[], text)', 'execute')`), false)
    assert.equal(await q1(`select has_function_privilege('authenticated', 'public.push_send_request(date, text[], text)', 'execute')`), true)
    for (const f of ['push_send_claim()', 'push_send_heartbeat(bigint, uuid)',
                     'push_send_finish(bigint, uuid, text, text)', 'push_send_stand(date)', 'push_device_plan(text, date)']) {
      for (const role of ['anon', 'authenticated']) assert.equal(await q1(`select has_function_privilege('${role}', 'public.${f}', 'execute')`), false, role + f)
      assert.equal(await q1(`select has_function_privilege('service_role', 'public.${f}', 'execute')`), true, f)
    }
    await pg.exec(rb)
    await pg.exec(rb)
    assert.equal(await planHash(), vorher)                         // exakt wie 0077
    assert.equal(await q1(`select to_regclass('public.push_send_orders')`), null)
    assert.equal(await q1(`select count(*)::int from pg_proc where proname like 'push_send%'`), 0)
    assert.equal(await q1(`select has_function_privilege('authenticated', 'public.push_device_plan(text, date)', 'execute')`), false)
    assert.equal(await q1(`select has_function_privilege('service_role', 'public.push_device_claim(uuid, text, text, text)', 'execute')`), true)   // Rechte wie 0077
    assert.equal(await q1(`select to_regclass('public.push_send_settings')`), null)
  }
})

test('Codex P1: Gerätewege nur mit laufendem Auftrag + Token; alter Weg ohne Auftrag für service_role gesperrt', async () => {
  const d = await setup()
  for (const f of ['push_device_claim(uuid, text, text, text)', 'push_device_issue(uuid, text, text, integer)', 'push_device_mark(uuid, text, text, text)']) {
    assert.equal(await d.one(`select has_function_privilege('service_role', $1, 'execute')`, ['public.' + f]), false, f)
  }
  // 0 Aufträge: nichts geht
  assert.equal((await d.one(`select public.push_send_device_claim(1, $1, 'zoelandoo', 'test_a')`, [randomUUID()])).reason, 'no_order')
  assert.equal((await d.one(`select public.push_send_device_issue(1, $1, $2, 0)`, [randomUUID(), hash('x'.repeat(40))])).reason, 'no_order')
  await d.req([A], 'SENDEN 1')
  const o = (await d.claim()).order
  const dc = (sender, chat, tok = o.token) => d.one(`select public.push_send_device_claim($1, $2, $3, $4)`, [o.id, tok, sender, chat])
  assert.equal((await dc('zoelandoo', 'test_a', randomUUID())).reason, 'no_order')     // falscher Token
  assert.equal((await dc('stiive42', 'test_a')).reason, 'wrong_sender')                 // Stiive gesperrt
  assert.equal((await dc('anderes_konto', 'test_a')).reason, 'wrong_sender')           // nur festes DE-Konto
  assert.equal((await dc('zoelandoo', 'test_b')).reason, 'wrong_recipient')            // Empfänger aus dem Auftrag
  const ok = await dc('ZOELANDOO', 'TEST_A')
  assert.equal(ok.ok, true)
  const iss = await d.one(`select public.push_send_device_issue($1, $2, $3, $4)`, [o.id, o.token, hash('y'.repeat(40)), ok.link_revision])
  assert.equal(iss.ok, true)
  assert.equal(iss.week_start, d.week)                                    // Woche aus dem Auftrag
  assert.equal((await d.one(`select public.push_send_device_mark($1, $2, 'gesendet_unbestaetigt')`, [o.id, o.token])).ok, true)
  // nach Abschluss oder abgelaufener Lease: kein Gerätezugriff mehr
  await d.fin(o.id, o.token, 'gesendet')
  assert.equal((await d.one(`select public.push_send_device_mark($1, $2, 'unklar')`, [o.id, o.token])).reason, 'no_order')
  assert.equal(await d.one(`select has_function_privilege('service_role', 'public.push_send_device_claim(bigint, uuid, text, text)', 'execute')`), true)
  assert.equal(await d.one(`select has_function_privilege('authenticated', 'public.push_send_device_claim(bigint, uuid, text, text)', 'execute')`), false)
})


test('Codex-P1 7.2 R2: Anlegen nur in Admin-Sitzung - service_role/Worker ohne Sitzung kann keinen Auftrag anlegen', async () => {
  const d = await setup()
  assert.equal(await d.one(`select has_function_privilege('service_role', 'public.push_send_request(date, text[], text)', 'execute')`), false)
  assert.equal(await d.one(`select to_regprocedure('public.push_send_request(uuid, date, text[], text)')`), null)   // alte Variante mit Admin-ID weg
  await d.uid(null)                                               // keine Sitzung (wie der Worker mit service_role)
  const r = await d.one(`select public.push_send_request($1::date, $2::text[], 'SENDEN 1')`, [d.week, [A]])
  assert.equal(r.reason, 'forbidden')
  assert.equal((await d.req([A], 'SENDEN 1', FREMD)).reason, 'forbidden')   // angemeldet, aber kein Admin
  assert.equal(await d.one(`select count(*)::int from public.push_send_orders`), 0)
  assert.equal((await d.claim()).order, null)                     // also auch keine Lease
  assert.equal((await d.req([A], 'SENDEN 1')).created, 1)        // nur Nesips Sitzung legt an
})


test('Codex-P1 7.2 R3: Worker-Schlüssel (service_role) ohne direkten Schreibzugriff auf Aufträge und Push-Tabellen', async () => {
  const d = await setup()
  for (const t of ['push_send_orders', 'push_send_log', 'push_send_settings']) {
    for (const p of ['select', 'insert', 'update', 'delete']) {
      assert.equal(await d.one(`select has_table_privilege('service_role', $1, $2)`, ['public.' + t, p]), false, t + ' ' + p)
    }
  }
  for (const t of ['push_campaigns', 'push_recipients', 'push_plan_slots', 'push_plan_log', 'push_device_sends']) {
    for (const p of ['insert', 'update', 'delete']) {
      assert.equal(await d.one(`select has_table_privilege('service_role', $1, $2)`, ['public.' + t, p]), false, t + ' ' + p)
    }
    assert.equal(await d.one(`select has_table_privilege('service_role', $1, 'select')`, ['public.' + t]), true, t + ' lesen')
  }
  // Nachstellung: als service_role direkt einen Auftrag eintragen -> verweigert
  await d.pg.exec(`set role service_role`)
  await assert.rejects(() => d.pg.query(`insert into public.push_send_orders (campaign_id, creator_id, handle, created_by)
    values ($1, $2, 'test_a', gen_random_uuid())`, [d.cid, A]), /permission denied/)
  await assert.rejects(() => d.pg.query(`update public.push_recipients set token_hash = $1 where creator_id = $2`, [hash('z'.repeat(40)), A]), /permission denied/)
  await d.pg.exec(`reset role`)
})
