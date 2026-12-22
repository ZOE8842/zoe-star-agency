// Update 6 · Abnahme Migration 0079 (Tagesdiamanten als Verlauf) in einer ISOLIERTEN
// Testdatenbank (PGlite, im Arbeitsspeicher). Keine Verbindung zu Supabase.
// Aufruf: node --test tests/live-day-values-0079-db.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'

const M = readFileSync(new URL('../supabase/migrations/0079_live_day_values.sql', import.meta.url), 'utf8')
const BACK = readFileSync(new URL('../supabase/rueckweg/0079_rueckweg.sql', import.meta.url), 'utf8')
const A = '00000000-0000-4000-8000-00000000000a' // freigegebener Admin
const C = '00000000-0000-4000-8000-00000000000c' // angemeldet, kein Admin

async function db({paused = false} = {}) {
  const pg = new PGlite()
  await pg.exec(`
    create role anon; create role authenticated; create role service_role bypassrls; -- wie Supabase
    create schema auth;
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create function public.portal_is_allowed_admin() returns boolean language sql stable as
      $$ select coalesce(auth.uid()::text = any(string_to_array(coalesce(current_setting('test.admins', true), ''), ',')), false) $$;
    create function public.portal_access_ok() returns boolean language sql stable as
      $$ select coalesce(current_setting('test.paused', true), 'nein') <> 'ja' or public.portal_is_allowed_admin() $$;
    grant usage on schema auth to anon, authenticated;
    grant usage on schema public to anon, authenticated, service_role;
    grant execute on function auth.uid() to anon, authenticated;
    grant execute on function public.portal_is_allowed_admin() to anon, authenticated;
    grant execute on function public.portal_access_ok() to anon, authenticated;
  `)
  await pg.exec(M)
  await pg.query(`select set_config('test.admins', $1, false)`, [A])
  await pg.query(`select set_config('test.paused', $1, false)`, [paused ? 'ja' : 'nein'])
  const as = async (role, uid, sql, params = []) => {
    await pg.query(`select set_config('test.uid', $1, false)`, [uid ?? ''])
    await pg.exec(`set role ${role}`)
    try { return (await pg.query(sql, params)).rows }
    finally { await pg.exec('reset role') }
  }
  const ingest = (items, role = 'service_role') =>
    as(role, null, `select public.live_day_value_ingest($1::jsonb) n`, [JSON.stringify(items)]).then((r) => r[0].n)
  return {pg, as, ingest}
}

const iso = (min) => new Date(Date.now() + min * 60_000).toISOString()
const dayStart = () => new Date(Date.now() - 5 * 3_600_000).toISOString()
const item = (over = {}) => ({market: 'DE', diamonds: 123456, source_at: iso(-3), scraped_at: iso(-1), day_start: dayStart(),
  source: 'backstage_today_core_metrics', ...over})

test('anon und Nicht-Admin: keine Rechte auf Tabelle und Funktion', async () => {
  const {as, ingest} = await db()
  await assert.rejects(ingest([item()], 'anon'), /permission denied/)
  await assert.rejects(ingest([item()], 'authenticated'), /permission denied/)
  await assert.rejects(as('anon', null, `select * from public.live_day_values`), /permission denied/)
  await assert.rejects(as('authenticated', A, `insert into public.live_day_values (market, source_at, day_start, diamonds, scraped_at) values ('DE', now(), now(), 1, now())`), /permission denied/)
  assert.equal((await as('authenticated', C, `select count(*)::int n from public.live_day_values`))[0].n, 0)
})

test('Verlauf: jede Messung eine Zeile, gleiche Messung nur einmal, Admin liest', async () => {
  const {as, ingest} = await db()
  assert.equal(await ingest([item({source_at: iso(-20), scraped_at: iso(-19)})]), 1)
  const t10 = iso(-10) // feste Quellzeit, damit beide Lieferungen dieselbe Messung sind
  assert.equal(await ingest([item({source_at: t10, diamonds: 130000})]), 1)
  assert.equal(await ingest([item({source_at: t10, diamonds: 999})]), 0) // gleiche Messung: nichts ueberschrieben
  assert.equal(await ingest([item({market: 'FR', diamonds: 906})]), 1)
  const rows = await as('authenticated', A, `select market, diamonds from public.live_day_values order by market, source_at`)
  assert.deepEqual(rows.map((r) => [r.market, Number(r.diamonds)]), [['DE', 123456], ['DE', 130000], ['FR', 906]])
  assert.equal((await as('authenticated', C, `select count(*)::int n from public.live_day_values`))[0].n, 0) // RLS
})

test('Pruefungen: Zukunft, vor Tagesbeginn, negative Zahl, fremde Quelle, zu viele Eintraege', async () => {
  const {ingest} = await db()
  assert.equal(await ingest([item({scraped_at: iso(10), source_at: iso(9)})]), 0)
  assert.equal(await ingest([item({source_at: new Date(Date.now() - 6 * 3_600_000).toISOString()})]), 0)
  assert.equal(await ingest([item({source_at: iso(5), scraped_at: iso(1)})]), 0) // Quellzeit nach Messzeit + 2 Min.
  assert.equal(await ingest([item({diamonds: -1})]), 0)
  assert.equal(await ingest([item({source: 'hochrechnung'})]), 0)
  assert.equal(await ingest([item({market: 'XX'})]), 0)
  await assert.rejects(ingest([item(), item({market: 'FR'}), item({source_at: iso(-30)})]), /bad_payload/)
})

test('Portalpause: Nicht-Admin bleibt gesperrt, Admin liest weiter', async () => {
  const {as, ingest} = await db({paused: true})
  await ingest([item()])
  assert.equal((await as('authenticated', A, `select count(*)::int n from public.live_day_values`))[0].n, 1)
  assert.equal((await as('authenticated', C, `select count(*)::int n from public.live_day_values`))[0].n, 0)
})

test('Rueckweg entfernt alles aus 0079', async () => {
  const {pg} = await db()
  await pg.exec(BACK)
  assert.equal((await pg.query(`select to_regclass('public.live_day_values') t`)).rows[0].t, null)
  assert.equal((await pg.query(`select count(*)::int n from pg_proc where proname = 'live_day_value_ingest'`)).rows[0].n, 0)
})
