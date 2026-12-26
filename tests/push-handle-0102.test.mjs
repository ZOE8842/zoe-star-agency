// 0102 (Aura/05, 26.12.2026): Push-Empfänger ohne Backstage-ID über „@handle“. Ganze Kette in isolierter PGlite:
// 0070 + 0077 + 0086 + Entwurf 0102 -> Abgleich (push_sync_roster), Auftrag (push_send_request), Geräteweg
// (push_send_device_claim/issue), Dubletten-Schutz (key_conflict), Rückweg. Dazu sync.ts/roster.ts ohne Datenbank.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync, writeFileSync, mkdirSync, rmSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import {randomUUID, createHash} from 'node:crypto'
import {PGlite} from '@electric-sql/pglite'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')
const mig = (p) => read('supabase/migrations/' + p)
const UP = read('supabase/entwurf/0102_push_empfaenger_handle_ENTWURF.sql')
const DOWN = read('supabase/entwurf/0102_push_empfaenger_handle_rueckweg_ENTWURF.sql')
const dir = new URL('../.tmp-test-0102/', import.meta.url)
mkdirSync(dir, {recursive: true})
writeFileSync(new URL('sync.mjs', dir), stripTypeScriptTypes(read('lib/push/sync.ts')))
const sync = await import(new URL('sync.mjs', dir).href)
test.after(() => rmSync(dir, {recursive: true, force: true}))

const ADMIN = randomUUID()
const ID = '7300000000000000001'
const hash = (s) => createHash('sha256').update(s).digest('hex')

async function db({mit0102 = true} = {}) {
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
  await pg.exec(`create or replace function public.push_clock() returns timestamptz language sql stable as
    $$ select coalesce(nullif(current_setting('test.now', true), '')::timestamptz, now()) $$;`)
  if (mit0102) { await pg.exec(UP); await pg.exec(UP) }                       // idempotent
  const one = async (sql, p = []) => Object.values((await pg.query(sql, p)).rows[0])[0]
  const sb = {rpc: async (name, args) => {
    const keys = Object.keys(args)
    try {
      const vals = keys.map((k) => (typeof args[k] === 'object' && args[k] !== null ? JSON.stringify(args[k]) : args[k]))
      const r = await pg.query(`select public.${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`, vals)
      return {data: r.rows[0].r, error: null}
    } catch (e) { return {data: null, error: {message: e.message, code: e.code}} }
  }}
  return {pg, one, sb}
}

// Mittwoch in 1–2 Wochen (Frist offen, Abgleich frisch)
const woche = () => {
  const d = new Date(); d.setUTCDate(d.getUTCDate() + ((10 - (d.getUTCDay() || 7)) % 7) + 7)
  return d.toISOString().slice(0, 10)
}
const zeile = (creator_id, handle, more = {}) => ({creator_id, handle, language: 'DE', origin: 'gruppe', eligible: true, ...more})
const abgleich = (rows, synced = new Date(Date.now() - 60000).toISOString()) =>
  ({market: 'DE', week_start: woche(), synced_at: synced, complete: true, source: 'gruppenlesung', rows})

test('sync.ts: @handle zulässig, muss zum Handle passen, Ziffern unverändert', () => {
  const ok = sync.RosterPush.safeParse(abgleich([zeile(ID, 'probe_a'), zeile('@julien.473', 'julien.473')]))
  assert.equal(ok.success, true)
  for (const [k, h] of [['@julien.473', 'julien'], ['@Julien.473', 'julien.473'], ['julien.473', 'julien.473'], ['@', 'a'],
                        ['@a b', 'a'], ['123', 'a'], ['@' + 'x'.repeat(25), 'x'.repeat(25)]]) {
    assert.equal(sync.RosterPush.safeParse(abgleich([zeile(k, h)])).success, false, k)
  }
  // Groß-/Kleinschreibung im Handle: Schlüssel ist immer klein
  assert.equal(sync.RosterPush.safeParse(abgleich([zeile('@julien.473', 'Julien.473')])).success, true)
  // gleicher Handle unter Ziffer und @ im selben Abgleich -> abgelehnt
  assert.equal(sync.checkRoster(abgleich([zeile(ID, 'julien.473'), zeile('@julien.473', 'julien.473')])), 'duplicate_handle')
})

test('Datenbank: Abgleich, Auftrag und Geräteweg mit @handle; Runde mit Ziffern bleibt lesbar', async () => {
  const {pg, one, sb} = await db()
  const r = await sync.pushRoster(sb, abgleich([zeile(ID, 'probe_a'), zeile('@julien.473', 'julien.473')]))
  assert.equal(r.ok, true, JSON.stringify(r))
  const plan = await one(`select public.push_device_plan('DE', $1::date)`, [woche()])
  assert.deepEqual(plan.rows.map((x) => x.creator_id).sort(), ['7300000000000000001', '@julien.473'])
  // Auftrag nur in Admin-Sitzung, auch für @handle
  await pg.query(`select set_config('test.uid', $1, false)`, [ADMIN])
  const auf = await one(`select public.push_send_request($1::date, $2::text[], 'SENDEN 1')`, [woche(), ['@julien.473']])
  assert.equal(auf.ok, true, JSON.stringify(auf))
  await pg.query(`select set_config('test.uid', '', false)`)
  const claim = await one(`select public.push_send_claim()`)
  assert.equal(claim.ok, true); assert.equal(claim.order.creator_id, '@julien.473')
  const c = await one(`select public.push_send_device_claim($1, $2::uuid, 'zoelandoo', 'julien.473')`, [claim.order.id, claim.order.token])
  assert.equal(c.ok, true, JSON.stringify(c))
  const i = await one(`select public.push_send_device_issue($1, $2::uuid, $3, $4)`, [claim.order.id, claim.order.token, hash('t'), c.link_revision ?? 0])
  assert.equal(i.ok, true, JSON.stringify(i)); assert.equal(i.handle, 'julien.473')
  // Ziffern-Schlüssel unverändert gültig
  assert.equal(await one(`select count(*)::int from public.push_recipients where creator_id = $1`, [ID]), 1)
})

test('Dublette verhindert: Schlüsselwechsel in derselben Runde -> key_conflict, Bestand unverändert', async () => {
  const {one, sb} = await db()
  const t0 = new Date(Date.now() - 120000).toISOString(), t1 = new Date(Date.now() - 60000).toISOString()
  assert.equal((await sync.pushRoster(sb, abgleich([zeile('@julien.473', 'julien.473')], t0))).ok, true)
  const r = await sync.pushRoster(sb, abgleich([zeile('7300000000000000099', 'julien.473')], t1))
  assert.deepEqual([r.ok, r.reason], [false, 'key_conflict'])
  const z = await one(`select jsonb_agg(jsonb_build_object('k', creator_id, 'e', eligible)) from public.push_recipients`)
  assert.deepEqual(z, [{k: '@julien.473', e: true}])
  // nächste Runde darf die echte ID nutzen (Schlüssel gilt je Runde)
})

test('Prüfregel: falsche @-Schlüssel scheitern in der Datenbank, ohne 0102 scheitert jedes @', async () => {
  const {pg} = await db()
  const camp = (await pg.query(`select (public.push_admin_campaign('DE', $1::date)) as c`, [woche()])).rows[0]
  void camp
  await pg.query(`insert into public.push_campaigns (market, week_start, deadline) values ('DE', '2031-01-01', now()) on conflict do nothing`)
  const cid = (await pg.query(`select id from public.push_campaigns where week_start = '2031-01-01'`)).rows[0].id
  const ins = (k, h) => pg.query(`insert into public.push_recipients (campaign_id, creator_id, handle, origin, eligible, synced_at) values ($1,$2,$3,'gruppe',true,now())`, [cid, k, h])
  await ins('@probe.b', 'probe.b')
  await assert.rejects(ins('@anders', 'probe.c'))
  await assert.rejects(ins('@Probe.d', 'Probe.d'))
  await assert.rejects(ins('probe.e', 'probe.e'))
  await assert.rejects(ins('7300000000000000077', 'probe.b'))      // gleicher Handle zweimal in einer Runde
  const ohne = await db({mit0102: false})
  await ohne.pg.query(`insert into public.push_campaigns (market, week_start, deadline) values ('DE', '2031-01-01', now())`)
  const cid2 = (await ohne.pg.query(`select id from public.push_campaigns`)).rows[0].id
  await assert.rejects(ohne.pg.query(`insert into public.push_recipients (campaign_id, creator_id, handle, origin, eligible, synced_at) values ($1,'@probe.b','probe.b','gruppe',true,now())`, [cid2]))
})

test('Rückweg: zweimal ausführbar ohne @-Daten, bricht mit @-Daten ab und ändert nichts', async () => {
  const {pg, one} = await db()
  await pg.exec(DOWN); await pg.exec(DOWN)
  await pg.exec(UP)
  await pg.query(`insert into public.push_campaigns (market, week_start, deadline) values ('DE', '2031-01-01', now())`)
  const cid = (await pg.query(`select id from public.push_campaigns`)).rows[0].id
  await pg.query(`insert into public.push_recipients (campaign_id, creator_id, handle, origin, eligible, synced_at) values ($1,'@probe.b','probe.b','gruppe',true,now())`, [cid])
  await assert.rejects(pg.exec(DOWN), /0102-Rückweg abgebrochen/)
  await pg.exec('rollback')                                           // abgebrochene Transaktion beenden (wie psql)
  assert.equal(await one(`select count(*)::int from public.push_recipients where creator_id = '@probe.b'`), 1)
  const def = await one(`select pg_get_constraintdef(oid) from pg_constraint where conname = 'push_recipients_creator_id_check'`)
  assert.match(def, /@/)                                              // Regel aus 0102 noch aktiv
})
