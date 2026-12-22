// Update 7 · Abnahme Migration 0081 (Backstage-Extras je Markt) in einer ISOLIERTEN
// Testdatenbank (PGlite, im Arbeitsspeicher). Keine Verbindung zu Supabase.
// Aufruf: node --test tests/backstage-extras-0081-db.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'

const M = readFileSync(new URL('../supabase/migrations/0081_backstage_extras.sql', import.meta.url), 'utf8')
const BACK = readFileSync(new URL('../supabase/rueckweg/0081_rueckweg.sql', import.meta.url), 'utf8')
const A = '00000000-0000-4000-8000-00000000000a'
const C = '00000000-0000-4000-8000-00000000000c'

async function db({paused = false} = {}) {
  const pg = new PGlite()
  await pg.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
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
    as(role, null, `select public.backstage_extra_ingest($1::jsonb) n`, [JSON.stringify(items)]).then((r) => r[0].n)
  const read = (market = 'DE') => as('authenticated', A, `select payload from public.backstage_extras where market = $1`, [market]).then((r) => r[0]?.payload ?? null)
  return {pg, as, ingest, read}
}
const iso = (min) => new Date(Date.now() + min * 60_000).toISOString()
const ex = (over = {}) => ({market: 'DE', scraped_at: iso(-5), notices: {total: 3, unread: 1, items: []},
  review: {items: [{item_key: 1, label: 'Bewerbungen', count: 2}], applicants: {scraped_at: iso(-5), items: [{handle: 'anna', applied_at: null, metrics: {}}]}}, ...over})

test('anon und Nicht-Admin ohne Rechte, Admin liest', async () => {
  const {as, ingest, read} = await db()
  await assert.rejects(ingest([ex()], 'anon'), /permission denied/)
  await assert.rejects(ingest([ex()], 'authenticated'), /permission denied/)
  await assert.rejects(as('anon', null, `select * from public.backstage_extras`), /permission denied/)
  assert.equal(await ingest([ex()]), 1)
  assert.equal((await read()).notices.unread, 1)
  assert.equal((await as('authenticated', C, `select count(*)::int n from public.backstage_extras`))[0].n, 0)
})

test('nur neuere Messung ersetzt, Zukunft verworfen, hoechstens zwei Eintraege', async () => {
  const {ingest, read} = await db()
  await ingest([ex({scraped_at: iso(-5)})])
  assert.equal(await ingest([ex({scraped_at: iso(-10), notices: {total: 9, unread: 9, items: []}})]), 0)
  assert.equal(await ingest([ex({scraped_at: iso(10)})]), 0)
  assert.equal((await read()).notices.total, 3)
  await assert.rejects(ingest([ex(), ex({market: 'FR'}), ex()]), /bad_payload/)
  assert.equal(await ingest([ex({market: 'XX'})]), 0)
})

test('applicants: fehlt der Teil, bleiben die alten Namen; mitgeschickt (auch leer) ersetzt er sie', async () => {
  const {ingest, read} = await db()
  await ingest([ex({scraped_at: iso(-30)})])
  await ingest([ex({scraped_at: iso(-20), review: {items: [{item_key: 1, label: 'Bewerbungen', count: 2}]}})])
  assert.deepEqual((await read()).review.applicants.items.map((a) => a.handle), ['anna'])
  await ingest([ex({scraped_at: iso(-10), review: {items: [], applicants: {scraped_at: iso(-10), items: []}}})])
  assert.deepEqual((await read()).review.applicants.items, [])
})

test('Portalpause: Nicht-Admin gesperrt, Admin liest', async () => {
  const {as, ingest} = await db({paused: true})
  await ingest([ex()])
  assert.equal((await as('authenticated', A, `select count(*)::int n from public.backstage_extras`))[0].n, 1)
  assert.equal((await as('authenticated', C, `select count(*)::int n from public.backstage_extras`))[0].n, 0)
})

test('Rueckweg entfernt alles aus 0081', async () => {
  const {pg} = await db()
  await pg.exec(BACK)
  assert.equal((await pg.query(`select to_regclass('public.backstage_extras') t`)).rows[0].t, null)
  assert.equal((await pg.query(`select count(*)::int n from pg_proc where proname = 'backstage_extra_ingest'`)).rows[0].n, 0)
})

// Teil 2: vollstaendige Lead-Liste
const leads = (items, over = {}) => ({market: 'DE', scraped_at: iso(-5), full: false, items, ...over})
const lead = (handle, over = {}) => ({handle, applied_at: iso(-60), invite_check_status: 1, has_joined_agency: 0, is_applied: 1, ...over})

test('Leads: anon/Nicht-Admin ohne Rechte, Admin liest, Handles normalisiert und geprueft', async () => {
  const {as} = await db()
  const ing = (p, role = 'service_role') => as(role, null, `select public.backstage_leads_ingest($1::jsonb) n`, [JSON.stringify(p)]).then((r) => r[0].n)
  await assert.rejects(ing([leads([lead('a')])], 'anon'), /permission denied/)
  await assert.rejects(ing([leads([lead('a')])], 'authenticated'), /permission denied/)
  assert.equal(await ing([leads([lead('Anna'), lead('bert'), lead('bad handle!')])]), 2)
  const rows = await as('authenticated', A, `select handle from public.backstage_leads order by handle`)
  assert.deepEqual(rows.map((r) => r.handle), ['anna', 'bert'])
  assert.equal((await as('authenticated', C, `select count(*)::int n from public.backstage_leads`))[0].n, 0)
})

test('Leads: Komplettlauf setzt full_at, nicht mehr gelieferte bleiben als "nicht mehr in Backstage" erkennbar', async () => {
  const {as} = await db()
  const ing = (p) => as('service_role', null, `select public.backstage_leads_ingest($1::jsonb) n`, [JSON.stringify(p)]).then((r) => r[0].n)
  await ing([leads([lead('anna'), lead('bert')], {scraped_at: iso(-60), full: true})])
  const t5 = iso(-5) // alle Teile eines Laufs tragen dieselbe Messzeit
  await ing([leads([lead('anna')], {scraped_at: t5, full: false})]) // Teil 1
  await ing([leads([lead('cara')], {scraped_at: t5, full: true})])  // letzter Teil
  const run = (await as('authenticated', A, `select full_at from public.backstage_lead_runs where market = 'DE'`))[0].full_at
  const rows = await as('authenticated', A, `select handle, last_seen_at >= $1 aktuell from public.backstage_leads order by handle`, [run])
  assert.deepEqual(rows.map((r) => [r.handle, r.aktuell]), [['anna', true], ['bert', false], ['cara', true]])
  // aelterer Komplettlauf setzt full_at nicht zurueck, Zukunft verworfen
  await ing([leads([lead('dora')], {scraped_at: iso(-120), full: true})])
  assert.equal(String((await as('authenticated', A, `select full_at from public.backstage_lead_runs`))[0].full_at), String(run))
  assert.equal(await ing([leads([lead('eva')], {scraped_at: iso(10)})]), 0)
})

test('Leads: Rueckweg entfernt beide Tabellen und die Funktion', async () => {
  const {pg} = await db()
  await pg.exec(BACK)
  for (const t of ['backstage_leads', 'backstage_lead_runs'])
    assert.equal((await pg.query(`select to_regclass('public.${t}') t`)).rows[0].t, null)
  assert.equal((await pg.query(`select count(*)::int n from pg_proc where proname = 'backstage_leads_ingest'`)).rows[0].n, 0)
})

// Teil 3: Tageskennzahlen in live_day_values (setzt 0079 voraus)
test('Kennzahlen: metrics je Messung gespeichert, Rueckweg stellt 0079-Fassung wieder her', async () => {
  const pg = new PGlite()
  await pg.exec(`create role anon; create role authenticated; create role service_role bypassrls; create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
    create function public.portal_is_allowed_admin() returns boolean language sql stable as $$ select true $$;
    create function public.portal_access_ok() returns boolean language sql stable as $$ select true $$;`)
  await pg.exec(readFileSync(new URL('../supabase/migrations/0079_live_day_values.sql', import.meta.url), 'utf8'))
  await pg.exec(M)
  const day = new Date(Date.now() - 3_600_000).toISOString()
  const it = (min, metrics) => ({market: 'DE', diamonds: 100, source_at: iso(min), scraped_at: iso(min), day_start: day, metrics})
  const ing = (p) => pg.query(`select public.live_day_value_ingest($1::jsonb) n`, [JSON.stringify(p)]).then((r) => r.rows[0].n)
  assert.equal(await ing([it(-3, {active_creators: {value: 43, same_period: 40, change_pct: 7.5}})]), 1)
  const tooMany = Object.fromEntries(Array.from({length: 11}, (_, i) => ['k' + i, {value: i}]))
  assert.equal(await ing([it(-2, tooMany)]), 1)
  const rows = (await pg.query(`select metrics from public.live_day_values order by source_at`)).rows
  assert.equal(rows[0].metrics.active_creators.value, 43)
  assert.equal(rows[1].metrics, null) // mehr als 10 Indikatoren: nicht gespeichert, Diamanten schon
  await pg.exec(BACK)
  const col = (await pg.query(`select count(*)::int n from information_schema.columns where table_name = 'live_day_values' and column_name = 'metrics'`)).rows[0].n
  assert.equal(col, 0)
  assert.equal(await ing([it(-1)]), 1) // 0079-Fassung arbeitet wieder
})
