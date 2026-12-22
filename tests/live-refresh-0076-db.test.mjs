// Update 2 · Abnahme Migration 0076 (Aktualisierung auf Knopfdruck) in einer ISOLIERTEN
// Testdatenbank (PGlite, im Arbeitsspeicher). Keine Verbindung zu Supabase.
// Aufruf: node --test tests/live-refresh-0076-db.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'

const M0076 = readFileSync(new URL('../supabase/migrations/0076_live_refresh_requests.sql', import.meta.url), 'utf8')
const BACK = readFileSync(new URL('../supabase/rueckweg/0076_rueckweg.sql', import.meta.url), 'utf8')

const A = '00000000-0000-4000-8000-00000000000a' // freigegebener Admin
const C = '00000000-0000-4000-8000-00000000000c' // angemeldet, kein Admin

async function db() {
  const pg = new PGlite()
  // Supabase-Umgebung nachbilden: Rollen, auth.uid(), Admin-Pruefung aus 0066
  await pg.exec(`
    create role anon; create role authenticated; create role service_role bypassrls; -- wie Supabase
    create schema auth;
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create function public.portal_is_allowed_admin() returns boolean language sql stable as
      $$ select coalesce(auth.uid()::text = any(string_to_array(coalesce(current_setting('test.admins', true), ''), ',')), false) $$;
    grant usage on schema auth to anon, authenticated;
    grant usage on schema public to anon, authenticated, service_role;
    grant execute on function auth.uid() to anon, authenticated;
    grant execute on function public.portal_is_allowed_admin() to anon, authenticated;
  `)
  await pg.exec(M0076)
  await pg.query(`select set_config('test.admins', $1, false)`, [A])
  // Aufruf als Rolle + Nutzer; danach zurueck zur Eigentuemerrolle
  const as = async (role, uid, sql, params = []) => {
    await pg.query(`select set_config('test.uid', $1, false)`, [uid ?? ''])
    await pg.exec(`set role ${role}`)
    try { return (await pg.query(sql, params)).rows }
    finally { await pg.exec('reset role') }
  }
  const req = (uid, market = 'DE', bereich = 'jetzt_live', role = 'authenticated') =>
    as(role, uid, `select public.live_request_refresh($1, $2) r`, [market, bereich]).then((r) => r[0].r)
  return {pg, as, req}
}

test('anon hat keine Rechte, weder Tabelle noch RPC', async () => {
  const {as} = await db()
  await assert.rejects(as('anon', null, `select public.live_request_refresh('DE', 'jetzt_live')`), /permission denied/)
  await assert.rejects(as('anon', null, `select * from public.live_refresh_requests`), /permission denied/)
})

test('angemeldet ohne Admin-Freigabe wird abgewiesen, Tabelle direkt gesperrt', async () => {
  const {as, req} = await db()
  await assert.rejects(req(C), /not_allowed/)
  await assert.rejects(as('authenticated', C, `select public.live_refresh_status('DE', 'jetzt_live')`), /not_allowed/)
  await assert.rejects(as('authenticated', A, `select * from public.live_refresh_requests`), /permission denied/)
  await assert.rejects(
    as('authenticated', A, `insert into public.live_refresh_requests (market, bereich) values ('DE', 'events')`),
    /permission denied/)
})

test('Admin legt an, Duplikat liefert die vorhandene id, je Markt und Bereich getrennt', async () => {
  const {pg, req} = await db()
  const a = await req(A)
  assert.equal(a.ok, true); assert.equal(a.status, 'offen'); assert.equal(a.vorhanden, false)
  const b = await req(A)
  assert.equal(b.id, a.id); assert.equal(b.vorhanden, true)
  const ev = await req(A, 'DE', 'events')
  const fr = await req(A, 'FR')
  assert.notEqual(ev.id, a.id); assert.notEqual(fr.id, a.id)
  const n = (await pg.query(`select count(*)::int n from public.live_refresh_requests`)).rows[0].n
  assert.equal(n, 3)
  // requested_by = auth.uid()
  const by = (await pg.query(`select requested_by from public.live_refresh_requests where id = $1`, [a.id])).rows[0]
  assert.equal(by.requested_by, A)
})

test('ungueltige Eingaben werden abgewiesen', async () => {
  const {req} = await db()
  await assert.rejects(req(A, 'XX'), /bad_market/)
  await assert.rejects(req(A, 'DE', 'alles'), /bad_bereich/)
})

test('Auftrag verfaellt nach 10 Minuten, danach neuer Auftrag; Status-RPC zeigt verfallen', async () => {
  const {pg, as, req} = await db()
  const a = await req(A)
  await pg.query(`update public.live_refresh_requests set requested_at = now() - interval '11 minutes' where id = $1`, [a.id])
  const s = (await as('authenticated', A, `select public.live_refresh_status('DE', 'jetzt_live') r`))[0].r
  assert.equal(s.status, 'verfallen')
  const b = await req(A)
  assert.notEqual(b.id, a.id); assert.equal(b.vorhanden, false)
  const old = (await pg.query(`select status from public.live_refresh_requests where id = $1`, [a.id])).rows[0]
  assert.equal(old.status, 'verfallen')
})

test('Quittung durch die Service-Rolle, danach neuer Auftrag moeglich', async () => {
  const {pg, as, req} = await db()
  const a = await req(A)
  await as('service_role', null, `update public.live_refresh_requests set status = 'erledigt', finished_at = now() where id = $1`, [a.id])
  const s = (await as('authenticated', A, `select public.live_refresh_status('DE', 'jetzt_live') r`))[0].r
  assert.equal(s.status, 'erledigt')
  const b = await req(A)
  assert.notEqual(b.id, a.id)
  // ungueltiger Grund wird von der Pruefbedingung abgewiesen
  await assert.rejects(pg.query(`update public.live_refresh_requests set reason = 'Text mit Leerzeichen' where id = $1`, [b.id]))
})

test('Rueckweg entfernt alles aus 0076', async () => {
  const {pg} = await db()
  await pg.exec(BACK)
  const t = (await pg.query(`select to_regclass('public.live_refresh_requests') t`)).rows[0].t
  assert.equal(t, null)
  const f = (await pg.query(`select count(*)::int n from pg_proc where proname in ('live_request_refresh', 'live_refresh_status')`)).rows[0].n
  assert.equal(f, 0)
})

test('Codex-P2: Status je id, ein neuerer Auftrag verdeckt die Quittung nicht', async () => {
  const {as, req} = await db()
  const a = await req(A)
  await as('service_role', null, `update public.live_refresh_requests set status = 'erledigt', finished_at = now() where id = $1`, [a.id])
  const b = await req(A)
  assert.notEqual(b.id, a.id)
  const s = (await as('authenticated', A, `select public.live_refresh_status('DE', 'jetzt_live', $1) r`, [a.id]))[0].r
  assert.equal(s.id, a.id); assert.equal(s.status, 'erledigt')
  const latest = (await as('authenticated', A, `select public.live_refresh_status('DE', 'jetzt_live') r`))[0].r
  assert.equal(latest.id, b.id)
  // fremder Markt mit dieser id liefert nichts
  const fr = (await as('authenticated', A, `select public.live_refresh_status('FR', 'jetzt_live', $1) r`, [a.id]))[0].r
  assert.equal(fr.id, null)
})

test('0084: laufender Auftrag ohne Quittung verfaellt nach 3 Min., offener erst nach 10 Min.; Rueckweg', async () => {
  const {pg, as, req} = await db()
  const M84 = readFileSync(new URL('../supabase/migrations/0084_live_refresh_laeuft_3min.sql', import.meta.url), 'utf8')
  const B84 = readFileSync(new URL('../supabase/rueckweg/0084_rueckweg.sql', import.meta.url), 'utf8')
  await pg.exec(M84)
  const a = await req(A)
  // Haupt-PC nimmt an, quittiert aber nicht
  await pg.query(`update public.live_refresh_requests set status = 'laeuft', started_at = now() - interval '4 minutes', requested_at = now() - interval '4 minutes' where id = $1`, [a.id])
  const s = (await as('authenticated', A, `select public.live_refresh_status('DE', 'jetzt_live', $1) r`, [a.id]))[0].r
  assert.equal(s.status, 'verfallen')
  const b = await req(A)
  assert.notEqual(b.id, a.id)
  assert.equal(b.vorhanden, false)
  // offener Auftrag nach 4 Min. bleibt bestehen (erst nach 10 Min.)
  await pg.query(`update public.live_refresh_requests set requested_at = now() - interval '4 minutes' where id = $1`, [b.id])
  assert.equal((await req(A)).id, b.id)
  await pg.exec(B84)
  const c = await req(A, 'FR')
  await pg.query(`update public.live_refresh_requests set status = 'laeuft', started_at = now() - interval '4 minutes' where id = $1`, [c.id])
  assert.equal((await req(A, 'FR')).id, c.id) // 0076-Fassung: erst nach 10 Min.
})
