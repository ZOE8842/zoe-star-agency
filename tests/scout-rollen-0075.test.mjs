// ZOE · Entwurf 0075 (zwei eingeschraenkte Scout-Zugaenge) in einer ISOLIERTEN PGlite-
// Datenbank. Zwei fiktive Scouts (S1, S2), ein Admin (A), ein Unbefugter (X). Keine
// echten Konten, keine Produktivdaten. Reihenfolge wie in Produktion: 0068 -> 0071 -> 0075.
// Aufruf: node --test tests/scout-rollen-0075.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')
const A = '00000000-0000-4000-8000-0000000000aa'
const S1 = '00000000-0000-4000-8000-0000000000b1'
const S2 = '00000000-0000-4000-8000-0000000000b2'
const X = '00000000-0000-4000-8000-0000000000cc'

async function db() {
  const pg = new PGlite()
  await pg.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create function public.portal_is_allowed_admin() returns boolean language sql stable as $$ select auth.uid() = '${A}'::uuid $$;
    create function public.portal_access_ok() returns boolean language sql stable as $$ select true $$;
    grant usage on schema auth to authenticated; grant execute on function auth.uid() to authenticated;
    -- Platzhalter fuer eine Finanztabelle mit reiner Admin-Policy (wie die echten Admin-Tabellen)
    create table public.finanz_platzhalter (id int primary key, betrag numeric);
    alter table public.finanz_platzhalter enable row level security;
    grant select on public.finanz_platzhalter to authenticated;
    create policy admin_read on public.finanz_platzhalter for select to authenticated using ((select public.portal_is_allowed_admin()));
    insert into public.finanz_platzhalter values (1, 100);
  `)
  await pg.exec(read('supabase/migrations/0068_live_scouting.sql'))
  await pg.exec(read('supabase/drafts/0071_zoe11_reservierung_ausblenden_ENTWURF.sql'))
  await pg.exec(read('supabase/drafts/0075_scout_rollen_ENTWURF.sql'))
  // Freigabe NUR im Test: zwei fiktive Scouts
  await pg.query(`insert into public.portal_scout_access (user_id, label) values ($1, 'Test-Scout 1'), ($2, 'Test-Scout 2')`, [S1, S2])
  const as = (uid) => pg.query(`select set_config('test.uid', $1, false)`, [uid])
  const one = async (uid, sql, params = []) => { await as(uid); return Object.values((await pg.query(sql, params)).rows[0])[0] }
  // als angemeldeter Nutzer (RLS aktiv) lesen
  const sel = async (uid, sql, params = []) => {
    await as(uid); await pg.exec('set role authenticated')
    try { return (await pg.query(sql, params)).rows } finally { await pg.exec('reset role') }
  }
  return {pg, as, one, sel}
}

async function seed(pg, id, room, handle = 't.' + room) {
  await pg.query(`insert into public.live_rooms (market, room_id, creator_id, handle, handle_seen_at, started_at, first_seen_at,
     status, status_at, in_master, is_team, source, check_requested_at)
   values ('DE', $1, $2, $3, now(), now() - interval '10 minutes', now() - interval '10 minutes',
     'live', now() - interval '2 seconds', true, false, 'scout_feed', now() - interval '30 seconds')`, [room, id, handle])
  await pg.query(`insert into public.live_eligibility_checks (market, creator_id, room_id, result, checked_at, source)
   values ('DE', $1, $2, 'eligible', now() - interval '5 seconds', 'test_check')`, [id, room])
}
const green = (d, uid, id, room, v = 0) => d.one(uid, `select public.live_decide($1, 'DE', $2, 'green', $3)`, [id, room, v])
const undo = (d, uid, id, v) => d.one(uid, `select public.live_decide($1, 'DE', '', 'undo', $2)`, [id, v])

test('Rot nur fuer die handelnde Person, Gruen atomar fuer alle, Rueckgabe nur Besitzer', async () => {
  const d = await db()
  await seed(d.pg, 'secA', '1001'); await seed(d.pg, 'secB', '1002')
  // Rot: S1 blendet secA aus; S2 sieht davon nichts und kann reservieren
  assert.deepEqual(await d.one(S1, `select public.live_hide_for_me('secA', 'DE', 'h')`), {ok: true})
  assert.equal((await d.sel(S2, `select * from public.live_personal_hides`)).length, 0)
  assert.equal((await d.sel(S1, `select * from public.live_personal_hides`)).length, 1)
  // Gruen: S2 reserviert secB, S1 bekommt Konflikt
  assert.equal((await green(d, S2, 'secB', '1002')).ok, true)
  assert.equal((await green(d, S1, 'secB', '1002')).reason, 'already_decided')
  // vergeben ist fuer alle sichtbar, aber ohne Besitzer
  assert.deepEqual((await d.sel(S1, `select * from public.live_reserved_ids('DE')`)).map((r) => Object.values(r)[0]), ['secB'])
  // Rueckgabe: nur S2
  assert.equal((await undo(d, S1, 'secB', 1)).reason, 'not_owner')
  assert.equal((await undo(d, S2, 'secB', 1)).ok, true)
  assert.equal((await d.sel(S1, `select * from public.live_reserved_ids('DE')`)).length, 0)
  assert.equal((await green(d, S1, 'secB', '1002', 2)).ok, true) // wieder frei
})

test('Fremde Auswahllisten, Finanzen und Systemverwaltung bleiben gesperrt', async () => {
  const d = await db()
  await seed(d.pg, 'secA', '1001'); await seed(d.pg, 'secB', '1002')
  await green(d, S1, 'secA', '1001'); await green(d, S2, 'secB', '1002')
  // jeder Scout liest nur die eigene Reservierung
  assert.deepEqual((await d.sel(S1, `select creator_id from public.live_decisions`)).map((r) => r.creator_id), ['secA'])
  assert.deepEqual((await d.sel(S2, `select creator_id from public.live_decisions`)).map((r) => r.creator_id), ['secB'])
  // Admin liest alles
  assert.equal((await d.sel(A, `select creator_id from public.live_decisions`)).length, 2)
  // Finanzen (Admin-Tabelle): Scout sieht nichts, Admin sieht die Zeile
  assert.equal((await d.sel(S1, `select * from public.finanz_platzhalter`)).length, 0)
  assert.equal((await d.sel(A, `select * from public.finanz_platzhalter`)).length, 1)
  // Admin-only-Tabellen aus 0068 bleiben fuer Scouts leer (Team, Alarme, Einstellungen)
  for (const t of ['live_team_backstage', 'live_alerts', 'live_alert_settings', 'live_decision_log'])
    assert.equal((await d.sel(S1, `select * from public.${t}`)).length, 0, t)
  // Freigabeliste selbst: weder lesen noch schreiben
  await d.as(S1); await d.pg.exec('set role authenticated')
  await assert.rejects(d.pg.query(`select * from public.portal_scout_access`))
  await assert.rejects(d.pg.query(`insert into public.portal_scout_access (user_id) values ($1)`, [X]))
  await d.pg.exec('reset role')
  // Scouting-Daten lesen darf der Scout
  assert.equal((await d.sel(S1, `select * from public.live_rooms`)).length, 2)
})

test('Globale Deaktivierung nur durch die Administration, uebersteht neue Importe', async () => {
  const d = await db()
  await seed(d.pg, 'secZ', '1003')
  // Scout: kein globales Rot, weder ueber live_decide noch ueber live_admin_global
  assert.equal((await d.one(S1, `select public.live_decide('secZ', 'DE', '1003', 'red', 0)`)).reason, 'admin_action_required')
  await d.as(S1)
  await assert.rejects(d.pg.query(`select public.live_admin_global('secZ', 'DE', 'deactivate', 0, 'GLOBAL:deactivate:secZ', 'Test')`), /not_allowed/)
  // Admin deaktiviert global
  assert.equal((await d.one(A, `select public.live_admin_global('secZ', 'DE', 'deactivate', 0, 'GLOBAL:deactivate:secZ', 'Test')`)).ok, true)
  // neuer Import desselben Creators in einem neuen Raum (live_ingest, Service-Rolle)
  await d.as(''); await d.pg.exec('set role service_role')
  await d.pg.query(`select public.live_ingest($1::jsonb)`, [JSON.stringify({rooms: [{market: 'DE', room_id: '1999', creator_id: 'secZ',
    handle: 't.neu', status: 'live', status_at: new Date().toISOString(), in_master: true, is_team: false, source: 'scout_feed'}],
    metrics: [], events: [], checks: [], health: [], team: []})])
  await d.pg.exec('reset role')
  const row = (await d.pg.query(`select state, version from public.live_decisions where creator_id = 'secZ'`)).rows[0]
  assert.deepEqual(row, {state: 'red', version: 1})
  assert.equal((await d.pg.query(`select count(*)::int n from public.live_rooms where creator_id = 'secZ'`)).rows[0].n, 2)
  // auch der Scout kann den Ausschluss nicht aufheben, sieht ihn aber als vergeben
  assert.equal((await undo(d, S1, 'secZ', 1)).reason, 'admin_action_required')
  assert.deepEqual((await d.sel(S2, `select * from public.live_reserved_ids('DE')`)).map((r) => Object.values(r)[0]), ['secZ'])
})

test('Unbefugte und widerrufene Scouts haben keinen Zugriff', async () => {
  const d = await db()
  await seed(d.pg, 'secA', '1001')
  await d.as(X)
  await assert.rejects(d.pg.query(`select public.live_decide('secA', 'DE', '1001', 'green', 0)`), /not_allowed/)
  await assert.rejects(d.pg.query(`select public.live_reserved_ids('DE')`), /not_allowed/)
  assert.equal((await d.sel(X, `select * from public.live_rooms`)).length, 0)
  // Widerruf: S2 verliert sofort den Zugang
  await d.pg.query(`update public.portal_scout_access set revoked_at = now() where user_id = $1`, [S2])
  assert.equal((await d.sel(S2, `select * from public.live_rooms`)).length, 0)
  await d.as(S2)
  await assert.rejects(d.pg.query(`select public.live_hide_for_me('secA', 'DE', 'h')`), /not_allowed/)
})

test('Entwurf vergibt keine Rechte: Freigabeliste leer, Admin-Funktion unveraendert', async () => {
  const pg = new PGlite()
  const sql = read('supabase/drafts/0075_scout_rollen_ENTWURF.sql')
  assert.doesNotMatch(sql, /insert into public\.portal_scout_access/i)
  assert.doesNotMatch(sql, /create or replace function public\.live_admin_global/)
  await pg.close()
})
