// Hotfix 7.1.8 · Abnahme Migration 0085 (Versuchsprotokoll, live_check_attempt) in einer ISOLIERTEN
// Testdatenbank (PGlite, im Arbeitsspeicher). Keine Verbindung zu Supabase.
// Aufruf: node --test tests/check-attempts-0085-db.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'

const M = readFileSync(new URL('../supabase/migrations/0085_live_check_attempts.sql', import.meta.url), 'utf8')
const BACK = readFileSync(new URL('../supabase/rueckweg/0085_rueckweg.sql', import.meta.url), 'utf8')

async function db() {
  const pg = new PGlite()
  await pg.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create table public.live_rooms (market text, room_id text, creator_id text, check_requested_at timestamptz);
  `)
  await pg.exec(M)
  return pg
}
const call = async (pg, room, old, kind, cap = 180, block = 30, creator = 'c' + room, market = 'DE') =>
  (await pg.query('select public.live_check_attempt($1,$2,$3,$4,$5,$6,$7) as r', [market, room, creator, old, kind, cap, block])).rows[0].r
const reqAt = async (pg, room) => (await pg.query('select check_requested_at from public.live_rooms where room_id=$1', [room])).rows[0].check_requested_at

test('Erstauftrag: setzt den Zeitstempel und protokolliert; zweiter Erstauftrag ist "stale"', async () => {
  const pg = await db()
  await pg.exec("insert into public.live_rooms values ('DE','1','c1',null)")
  assert.equal(await call(pg, '1', null, 'neu'), 'ok')
  assert.ok(await reqAt(pg, '1'))
  assert.equal(await call(pg, '1', null, 'neu'), 'stale')
  assert.equal((await pg.query('select count(*)::int n from public.live_check_attempts')).rows[0].n, 1)
})

test('Erneuerung nur gegen den alten Zeitstempel (atomar), sonst "stale"', async () => {
  const pg = await db()
  await pg.exec("insert into public.live_rooms values ('DE','2','c2','2026-12-22T10:00:00Z')")
  assert.equal(await call(pg, '2', '2026-12-22T09:00:00Z', 'zyklus'), 'stale')
  assert.equal(await call(pg, '2', '2026-12-22T10:00:00Z', 'zyklus'), 'ok')
})

test('Unbeantwortet hoechstens EINMAL je Raum und Creator', async () => {
  const pg = await db()
  await pg.exec("insert into public.live_rooms values ('DE','3','c3','2026-12-22T10:00:00Z')")
  assert.equal(await call(pg, '3', '2026-12-22T10:00:00Z', 'unbeantwortet'), 'ok')
  const neu = await reqAt(pg, '3')
  assert.equal(await call(pg, '3', neu, 'unbeantwortet'), 'retry_used')
  assert.equal(await call(pg, '3', neu, 'zyklus'), 'ok') // beantwortete Erneuerung bleibt erlaubt
})

test('Stundenbudget und 10-Min.-Block exakt in der Datenbank, je Markt getrennt', async () => {
  const pg = await db()
  for (let i = 0; i < 5; i++) await pg.exec(`insert into public.live_rooms values ('DE','b${i}','cb${i}',null), ('FR','b${i}','cb${i}',null)`)
  assert.equal(await call(pg, 'b0', null, 'neu', 2, 30, 'cb0'), 'ok')
  assert.equal(await call(pg, 'b1', null, 'neu', 2, 30, 'cb1'), 'ok')
  assert.equal(await call(pg, 'b2', null, 'neu', 2, 30, 'cb2'), 'budget')
  assert.equal(await call(pg, 'b2', null, 'neu', 180, 2, 'cb2'), 'block')
  assert.equal(await call(pg, 'b0', null, 'neu', 2, 30, 'cb0', 'FR'), 'ok') // FR eigenes Budget
})

test('Eingaben geprueft, Rechte nur service_role, Rueckweg entfernt alles', async () => {
  const pg = await db()
  assert.equal(await call(pg, 'x', null, 'zyklus'), 'bad_request')            // Erneuerung ohne alten Wert
  assert.equal(await call(pg, 'x', '2026-12-22T10:00:00Z', 'neu'), 'bad_request') // Erstauftrag mit altem Wert
  assert.equal(await call(pg, 'x', null, 'quatsch'), 'bad_request')
  assert.equal((await pg.query("select public.live_check_attempt('XX','x','c',null,'neu',180,30) r")).rows[0].r, 'bad_request')
  const grants = (await pg.query(`select grantee from information_schema.routine_privileges where routine_name='live_check_attempt'`)).rows.map((r) => r.grantee)
  assert.ok(grants.includes('service_role'))
  assert.ok(!grants.includes('anon') && !grants.includes('authenticated'))
  const tab = (await pg.query(`select grantee from information_schema.table_privileges where table_name='live_check_attempts'`)).rows.map((r) => r.grantee)
  assert.ok(!tab.includes('anon') && !tab.includes('authenticated'))
  await pg.exec(M) // wiederholbar
  await pg.exec(BACK)
  assert.equal((await pg.query("select count(*)::int n from information_schema.tables where table_name='live_check_attempts'")).rows[0].n, 0)
  assert.equal((await pg.query("select count(*)::int n from pg_proc where proname='live_check_attempt'")).rows[0].n, 0)
})

test('Codex-P2: service_role darf das Protokoll lesen; Nachweis "unbeantwortet" bleibt ueber 2 Tage', async () => {
  const pg = await db()
  await pg.exec("insert into public.live_rooms values ('DE','9','c9','2026-12-22T10:00:00Z')")
  await pg.exec("insert into public.live_check_attempts (market, room_id, creator_id, kind, attempted_at) values ('DE','9','c9','unbeantwortet', now() - interval '3 days'), ('DE','8','c8','neu', now() - interval '3 days')")
  assert.equal(await call(pg, '9', '2026-12-22T10:00:00Z', 'unbeantwortet'), 'retry_used')
  const left = (await pg.query("select kind from public.live_check_attempts where attempted_at < now() - interval '2 days'")).rows.map((r) => r.kind)
  assert.deepEqual(left, ['unbeantwortet'])                       // alter Normalversuch geloescht, Nachweis bleibt
  await pg.exec('set role service_role')
  assert.equal((await pg.query('select count(*)::int n from public.live_check_attempts')).rows[0].n >= 1, true)
})

// ── 0087: Blockfenster 9 statt 10 Minuten (C10) ──
const M87 = readFileSync(new URL('../supabase/migrations/0087_live_check_block_9min.sql', import.meta.url), 'utf8')
const BACK87 = readFileSync(new URL('../supabase/rueckweg/0087_rueckweg.sql', import.meta.url), 'utf8')
test('0087: Block nach 9 Min. wieder frei (vorher 10), Stundenbudget bleibt, Rueckweg stellt 10 Min. her', async () => {
  const pg = await db()
  await pg.exec(M87)
  for (let i = 0; i < 4; i++) await pg.exec(`insert into public.live_rooms values ('DE','n${i}','cn${i}',null)`)
  // zwei Versuche vor 9 Min. 30 s (alter Block)
  await pg.exec("insert into public.live_check_attempts (market, room_id, creator_id, kind, attempted_at) values ('DE','x1','cx1','neu', now() - interval '9 minutes 30 seconds'), ('DE','x2','cx2','neu', now() - interval '9 minutes 30 seconds')")
  assert.equal(await call(pg, 'n0', null, 'neu', 180, 2, 'cn0'), 'ok')        // 0087: Block frei
  assert.equal(await call(pg, 'n1', null, 'neu', 3, 30, 'cn1'), 'budget')     // Stunde zaehlt weiter alles (2 + 1 = 3)
  // innerhalb von 9 Min. weiter gesperrt
  await pg.exec("insert into public.live_check_attempts (market, room_id, creator_id, kind, attempted_at) values ('DE','x3','cx3','neu', now() - interval '8 minutes 50 seconds')")
  assert.equal(await call(pg, 'n2', null, 'neu', 180, 2, 'cn2'), 'block')     // n0 + x3 = 2 im Fenster
  // Rechte unveraendert
  const grants = (await pg.query(`select grantee from information_schema.routine_privileges where routine_name='live_check_attempt'`)).rows.map((r) => r.grantee)
  assert.ok(grants.includes('service_role') && !grants.includes('anon') && !grants.includes('authenticated'))
  // Rueckweg: wieder 10 Min., der Versuch von vor 9:30 sperrt erneut
  await pg.exec(BACK87)
  await pg.exec("delete from public.live_check_attempts where room_id in ('n0','x3')")
  assert.equal(await call(pg, 'n3', null, 'neu', 180, 2, 'cn3'), 'block')
  await pg.exec(M87) // wiederholbar
  assert.equal(await call(pg, 'n3', null, 'neu', 180, 2, 'cn3'), 'ok')
})
