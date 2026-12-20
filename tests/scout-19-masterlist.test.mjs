// ZOE Scout 1.9b · Empfang der Health-Zeile service=master_list (Nenner "aktive
// Masterliste" je Markt) in einer ISOLIERTEN Testdatenbank (PGlite, nur 0068).
// Keine Verbindung zu Supabase.
// Aufruf: node --test tests/scout-19-masterlist.test.mjs
// Optional: SCOUT19_FANG=<fang.json> prueft zusaetzlich eine lokal mitgeschnittene
// Lieferung des Sync-Dienstes (nur Health-Zeilen werden gelesen, keine Handles).
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'

const M0068 = readFileSync(new URL('../supabase/migrations/0068_live_scouting.sql', import.meta.url), 'utf8')
// wie HealthSchema in app/api/sync/live-rooms/route.ts
const SERVICE_RE = /^[a-z0-9_]{2,40}$/

async function db() {
  const pg = new PGlite()
  await pg.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
    create function public.portal_is_allowed_admin() returns boolean language sql stable as $$ select false $$;
    create function public.portal_access_ok() returns boolean language sql stable as $$ select true $$;
  `)
  await pg.exec(M0068)
  return pg
}

const ingest = (pg, health) =>
  pg.query(`select public.live_ingest($1::jsonb) as w`,
    [JSON.stringify({rooms: [], metrics: [], events: [], checks: [], team: [], health})])

const zeilen = async (pg) =>
  (await pg.query(`select market, state, rooms_seen, last_success_at, coverage_note
                     from public.live_source_health where service = 'master_list' order by market`)).rows

// So baut live_raster_sync.py (Patch 1.9b) die Zeilen
function zeile(markt, anzahl, {reportedAgoS = 0, standAgoS = 3600} = {}) {
  const t = (s) => new Date(Date.now() - s * 1000).toISOString()
  return {service: 'master_list', market: markt, state: 'ok', reported_at: t(reportedAgoS),
    last_success_at: t(standAgoS), rooms_seen: anzahl,
    coverage_note: `Aktive eindeutige Masterprofile (Scoring_Active, Sprache ${markt.toLowerCase()})`}
}

test('Empfang je Land: Markt, Nenner, Zeit', async () => {
  const pg = await db()
  await ingest(pg, [zeile('DE', 23998), zeile('FR', 275)])
  const z = await zeilen(pg)
  assert.deepEqual(z.map((r) => [r.market, r.state, r.rooms_seen]), [['DE', 'ok', 23998], ['FR', 'ok', 275]])
  for (const r of z) assert.ok(r.last_success_at instanceof Date)
})

test('Aelterer Nachzuegler ueberschreibt den Nenner nicht', async () => {
  const pg = await db()
  await ingest(pg, [zeile('DE', 23998)])
  await ingest(pg, [zeile('DE', 100, {reportedAgoS: 600})])
  assert.equal((await zeilen(pg))[0].rooms_seen, 23998)
})

test('Fehlerzeile macht den Nenner unbekannt (keine alte Zahl als aktuell)', async () => {
  const pg = await db()
  await ingest(pg, [zeile('FR', 275, {reportedAgoS: 60})])
  await ingest(pg, [{service: 'master_list', market: 'FR', state: 'error', reported_at: new Date().toISOString(),
    last_error_at: new Date().toISOString(), last_error_kind: 'master_unreadable'}])
  const r = (await zeilen(pg))[0]
  assert.equal(r.state, 'error')
  assert.equal(r.rooms_seen, null)
  // letzte erfolgreiche Zeit bleibt sichtbar
  assert.ok(r.last_success_at instanceof Date)
})

test('Echte Null bleibt Null', async () => {
  const pg = await db()
  await ingest(pg, [zeile('FR', 0)])
  assert.equal((await zeilen(pg))[0].rooms_seen, 0)
})

test('Mitschnitt des Sync-Dienstes (optional, SCOUT19_FANG)', {skip: !process.env.SCOUT19_FANG}, async () => {
  const fang = JSON.parse(readFileSync(process.env.SCOUT19_FANG, 'utf8'))
  const health = fang.body.health
  assert.ok(health.length <= 20, 'zod: hoechstens 20 Health-Zeilen')
  for (const h of health) assert.match(h.service, SERVICE_RE)
  const ml = health.filter((h) => h.service === 'master_list')
  assert.deepEqual(ml.map((h) => h.market).sort(), ['DE', 'FR'])
  // keine Handles in den Zeilen
  for (const h of ml) assert.deepEqual(Object.keys(h).sort().filter((k) => /handle|user/i.test(k)), [])
  const pg = await db()
  await ingest(pg, health)
  const z = await zeilen(pg)
  console.log('# Empfang', JSON.stringify(z.map((r) => ({markt: r.market, state: r.state, nenner: r.rooms_seen,
    stand: r.last_success_at?.toISOString()}))))
  for (const r of z) assert.equal(r.state, 'ok')
})
