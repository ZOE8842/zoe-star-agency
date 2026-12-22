// 0078 scout_profiles · isolierte Pruefung (PGlite, keine Verbindung zu Supabase, erfundene Daten)
// Aufruf: node --test tests/scout-profiles-0078.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'

const M0078 = readFileSync(new URL('../supabase/migrations/0078_scout_profiles.sql', import.meta.url), 'utf8')
const R0078 = readFileSync(new URL('../supabase/rueckweg/0078_rueckweg.sql', import.meta.url), 'utf8')
const ADMIN = '00000000-0000-4000-8000-0000000000a1'
const FREMD = '00000000-0000-4000-8000-0000000000c1'

async function db() {
  const pg = new PGlite()
  await pg.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create function public.portal_is_allowed_admin() returns boolean language sql stable as
      $$ select coalesce(auth.uid()::text = current_setting('test.admin', true), false) $$;
    create function public.portal_access_ok() returns boolean language sql stable as
      $$ select coalesce(current_setting('test.pause', true), '') <> 'an' $$;
    grant usage on schema auth to authenticated;
    grant execute on function auth.uid() to authenticated;
    grant execute on function public.portal_is_allowed_admin() to authenticated;
    grant execute on function public.portal_access_ok() to authenticated;
  `)
  await pg.exec(M0078)
  await pg.query(`select set_config('test.admin', $1, false)`, [ADMIN])
  return pg
}

const zeile = (o = {}) => ({market: 'DE', creator_id: 'MS4wLjABAAAAprobe01', handle: 'probe.eins', follower: 1200,
  seen_count: 7, first_seen: '2026-11-01T10:00:00Z', last_seen: '2026-12-21T19:00:00Z', ranking_position: 42,
  creator_type: 'Regular', quelle_stand: vor(2), ...o})
function vor(stunden) { return new Date(Date.now() - stunden * 3600_000).toISOString() }

async function alsService(pg, sql, params) {
  await pg.exec('set role service_role')
  try { return await pg.query(sql, params) } finally { await pg.exec('reset role') }
}
async function alsNutzer(pg, uid, sql, params = []) {
  await pg.query(`select set_config('test.uid', $1, false)`, [uid ?? ''])
  await pg.exec('set role authenticated')
  try { return await pg.query(sql, params) } finally { await pg.exec('reset role') }
}
const ingest = (pg, rows) => alsService(pg, `select public.scout_profiles_ingest($1::jsonb) as n`, [JSON.stringify(rows)])

test('Schreiben nur ueber service_role, neuere Staende gewinnen, Zukunft verworfen', async () => {
  const pg = await db()
  assert.equal((await ingest(pg, [zeile()])).rows[0].n, 1)
  // aelterer Stand ueberschreibt nicht
  assert.equal((await ingest(pg, [zeile({follower: 5, quelle_stand: vor(3)})])).rows[0].n, 0)
  // neuerer Stand ueberschreibt
  assert.equal((await ingest(pg, [zeile({follower: 1300, quelle_stand: vor(1)})])).rows[0].n, 1)
  // Zeit in der Zukunft wird verworfen
  const zukunft = new Date(Date.now() + 3600_000).toISOString()
  assert.equal((await ingest(pg, [zeile({follower: 9, quelle_stand: zukunft})])).rows[0].n, 0)
  const r = (await pg.query(`select follower, creator_type from public.scout_profiles`)).rows
  assert.equal(r.length, 1)
  assert.equal(r[0].creator_type, 'Regular')
  assert.equal(Number(r[0].follower), 1300)
})

test('Pruefregeln: ungueltiger Typ, Handle und zu grosse Lieferung abgelehnt', async () => {
  const pg = await db()
  await assert.rejects(ingest(pg, [zeile({creator_type: 'Elite'})]))
  await assert.rejects(ingest(pg, [zeile({handle: 'Bad Handle'})]))
  await assert.rejects(ingest(pg, Array.from({length: 501}, (_, i) => zeile({creator_id: 'id' + i}))), /bad_payload/)
})

test('Lesen nur Admin, Portalpause sperrt, Nutzer duerfen nicht schreiben', async () => {
  const pg = await db()
  await ingest(pg, [zeile()])
  assert.equal((await alsNutzer(pg, ADMIN, `select count(*)::int n from public.scout_profiles`)).rows[0].n, 1)
  assert.equal((await alsNutzer(pg, FREMD, `select count(*)::int n from public.scout_profiles`)).rows[0].n, 0)
  await pg.query(`select set_config('test.pause', 'an', false)`)
  assert.equal((await alsNutzer(pg, ADMIN, `select count(*)::int n from public.scout_profiles`)).rows[0].n, 0)
  await pg.query(`select set_config('test.pause', '', false)`)
  await assert.rejects(alsNutzer(pg, ADMIN, `insert into public.scout_profiles (market, creator_id, handle, quelle_stand) values ('DE','x','x', now())`))
  await assert.rejects(alsNutzer(pg, ADMIN, `select public.scout_profiles_ingest('[]'::jsonb)`))
  await pg.exec('set role anon')
  await assert.rejects(pg.query(`select * from public.scout_profiles`))
  await pg.exec('reset role')
})

test('Rueckweg entfernt Tabelle und Funktion', async () => {
  const pg = await db()
  await pg.exec(R0078)
  const t = (await pg.query(`select to_regclass('public.scout_profiles') as t`)).rows[0].t
  assert.equal(t, null)
  const f = (await pg.query(`select count(*)::int n from pg_proc where proname = 'scout_profiles_ingest'`)).rows[0].n
  assert.equal(f, 0)
})
