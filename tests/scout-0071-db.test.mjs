// ZOE 1.4 · Abnahme des Migrationsentwurfs 0071 (Gruen "Zu mir", Rot "Fuer mich
// ausblenden", globale Admin-Aktion) in einer ISOLIERTEN Testdatenbank (PGlite,
// im Arbeitsspeicher). Keine Verbindung zu Supabase, keine Produktivdaten.
// Aufruf: node --test tests/scout-0071-db.test.mjs
//
// Zwei getrennte Testsitzungen = zwei Test-Nutzer-IDs (auth.uid() je Aufruf).
// PGlite hat genau eine Verbindung: "gleichzeitige" Klicks laufen hier als
// Promise.all hintereinander in der Warteschlange. Die echte Parallelitaet
// sichern in Postgres die Sperre je sec_uid (live_lock_creator) und das
// "on conflict ... where version = erwartet" ab; beides wird mit ausgefuehrt.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'

const M0068 = readFileSync(new URL('../supabase/migrations/0068_live_scouting.sql', import.meta.url), 'utf8')
const M0071 = readFileSync(new URL('../supabase/drafts/0071_zoe11_reservierung_ausblenden_ENTWURF.sql', import.meta.url), 'utf8')

// Test-Identitaeten (keine echten Nutzer)
const A = '00000000-0000-4000-8000-00000000000a'
const B = '00000000-0000-4000-8000-00000000000b'
const C = '00000000-0000-4000-8000-00000000000c' // angemeldet, aber kein freigegebener Admin

async function db() {
  const pg = new PGlite()
  // Supabase-Umgebung nachbilden: Rollen, auth.uid(), Portal-Funktionen aus 0066
  await pg.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create function public.portal_is_allowed_admin() returns boolean language sql stable as
      $$ select coalesce(auth.uid()::text = any(string_to_array(coalesce(current_setting('test.admins', true), ''), ',')), false) $$;
    create function public.portal_access_ok() returns boolean language sql stable as $$ select true $$;
    grant usage on schema auth to authenticated;
    grant execute on function auth.uid() to authenticated;
  `)
  await pg.exec(M0068)
  await pg.exec(M0071)
  await pg.query(`select set_config('test.admins', $1, false)`, [`${A},${B}`])
  const as = (uid) => pg.query(`select set_config('test.uid', $1, false)`, [uid])
  const call = async (uid, sql, params = []) => {
    await as(uid)
    return Object.values((await pg.query(sql, params)).rows[0])[0]
  }
  const decide = (uid, id, action, v, room = '1001', market = 'DE') =>
    call(uid, `select public.live_decide($1, $2, $3, $4, $5)`, [id, market, room, action, v])
  const hide = (uid, id, market = 'DE') =>
    call(uid, `select public.live_hide_for_me($1, $2, $3)`, [id, market, 'test.handle'])
  const unhide = (uid, id) => call(uid, `select public.live_unhide_for_me($1)`, [id])
  const global = (uid, id, action, v, confirm, reason = action === 'deactivate' ? 'Test-Begruendung' : null) =>
    call(uid, `select public.live_admin_global($1, 'DE', $2, $3, $4, $5)`, [id, action, v, confirm, reason])
  return {pg, as, call, decide, hide, unhide, global}
}

// Frischer Raum + frische positive Pruefung nach der Anforderung (Sekunden relativ zu now())
async function seed(pg, id, room, {checkAgeS = 5, reqAgeS = 30, master = true, team = false} = {}) {
  await pg.query(
    `insert into public.live_rooms (market, room_id, creator_id, handle, handle_seen_at, started_at, first_seen_at,
       status, status_at, in_master, is_team, source, check_requested_at)
     values ('DE', $1, $2, $3, now(), now() - interval '10 minutes', now() - interval '10 minutes',
       'live', now() - interval '2 seconds', $4, $5, 'scout_feed', now() - make_interval(secs => $6))`,
    [room, id, `t.${room}`, master, team, reqAgeS])
  await pg.query(
    `insert into public.live_eligibility_checks (market, creator_id, room_id, result, checked_at, source)
     values ('DE', $1, $2, 'eligible', now() - make_interval(secs => $3), 'test_check')`,
    [id, room, checkAgeS])
}

test('Gruen: global eindeutig, zweiter Klick bekommt Konflikt', async () => {
  const d = await db()
  await seed(d.pg, 'secX', '1001')
  const a = await d.decide(A, 'secX', 'green', 0)
  assert.deepEqual(a, {ok: true, version: 1, state: 'green'})
  // B mit veraltetem Stand (Version 0) und mit aktuellem Stand (1)
  assert.equal((await d.decide(B, 'secX', 'green', 0)).reason, 'already_decided')
  assert.equal((await d.decide(B, 'secX', 'green', 1)).reason, 'already_decided')
  // Besitzer kommt aus der Sitzung
  const row = (await d.pg.query(`select decided_by, state from public.live_decisions where creator_id = 'secX'`)).rows[0]
  assert.equal(row.decided_by, A)
  assert.equal(row.state, 'green')
})

test('Gruen: zwei gleichzeitige Klicks, genau einer gewinnt, Log ohne Dublette', async () => {
  const d = await db()
  await seed(d.pg, 'secY', '1002')
  // eigene Verbindung je Klick gibt es in PGlite nicht; Warteschlange wie zwei Anfragen
  // Nutzer je Transaktion (set_config(..., true) gilt nur in dieser Transaktion)
  const run = (uid) => d.pg.transaction(async (tx) => {
    await tx.query(`select set_config('test.uid', $1, true)`, [uid])
    return (await tx.query(`select public.live_decide('secY', 'DE', '1002', 'green', 0) as r`)).rows[0].r
  })
  const [ra, rb] = await Promise.all([run(A), run(B)])
  const oks = [ra, rb].filter((r) => r.ok === true)
  assert.equal(oks.length, 1)
  // Besitzer ist genau der Gewinner
  const winner = ra.ok === true ? A : B
  const owner = (await d.pg.query(`select decided_by from public.live_decisions where creator_id = 'secY'`)).rows[0].decided_by
  assert.equal(owner, winner)
  const other = [ra, rb].find((r) => r.ok !== true)
  assert.ok(['already_decided', 'version_conflict'].includes(other.reason))
  const log = (await d.pg.query(`select count(*)::int n from public.live_decision_log where creator_id = 'secY'`)).rows[0].n
  assert.equal(log, 1)
})

test('Rueckgabe: nur der Besitzer, danach wieder frei fuer andere', async () => {
  const d = await db()
  await seed(d.pg, 'secX', '1001')
  await d.decide(A, 'secX', 'green', 0)
  assert.equal((await d.decide(B, 'secX', 'undo', 1)).reason, 'not_owner')
  assert.deepEqual(await d.decide(A, 'secX', 'undo', 1), {ok: true, version: 2, state: 'withdrawn'})
  // B reserviert jetzt (Pruefung noch frisch)
  assert.deepEqual(await d.decide(B, 'secX', 'green', 2), {ok: true, version: 3, state: 'green'})
})

test('Rot = nur fuer mich: andere sehen weiter, Rueckgabe wahrt die Ablehnung', async () => {
  const d = await db()
  await seed(d.pg, 'secX', '1001')
  assert.deepEqual(await d.hide(A, 'secX'), {ok: true})
  // B kann weiter reservieren (keine globale Wirkung)
  assert.equal((await d.decide(B, 'secX', 'green', 0)).ok, true)
  // B kann waehrend eigener Reservierung nicht ausblenden
  assert.equal((await d.hide(B, 'secX')).reason, 'undo_first')
  assert.equal((await d.decide(B, 'secX', 'undo', 1)).ok, true)
  // persoenliche Ablehnung von A bleibt nach der Rueckgabe erhalten
  const n = (await d.pg.query(`select count(*)::int n from public.live_personal_hides where user_id = $1`, [A])).rows[0].n
  assert.equal(n, 1)
  // RLS: jeder liest nur die eigenen Zeilen
  await d.as(A)
  await d.pg.exec('set role authenticated')
  const ownA = (await d.pg.query(`select creator_id from public.live_personal_hides`)).rows
  await d.pg.exec('reset role')
  await d.as(B)
  await d.pg.exec('set role authenticated')
  const ownB = (await d.pg.query(`select creator_id from public.live_personal_hides`)).rows
  await d.pg.exec('reset role')
  assert.equal(ownA.length, 1)
  assert.equal(ownB.length, 0)
  // direktes Schreiben durch angemeldete Nutzer ist gesperrt
  await d.as(A)
  await d.pg.exec('set role authenticated')
  await assert.rejects(d.pg.query(`insert into public.live_personal_hides (user_id, creator_id, market) values ($1, 'secZ', 'DE')`, [A]))
  await d.pg.exec('reset role')
  // Wieder einblenden
  assert.deepEqual(await d.unhide(A, 'secX'), {ok: true})
  assert.equal((await d.pg.query(`select count(*)::int n from public.live_personal_hides`)).rows[0].n, 0)
})

test('Globales Rot nur ueber die bestaetigte Admin-Aktion', async () => {
  const d = await db()
  await seed(d.pg, 'secZ', '1003')
  await seed(d.pg, 'secG', '1004')
  assert.equal((await d.decide(A, 'secZ', 'red', 0)).reason, 'admin_action_required')
  assert.equal((await d.global(A, 'secZ', 'deactivate', 0, 'ja')).reason, 'confirm_required')
  // v1.2: ohne bzw. mit zu kurzer Begruendung nichts
  assert.equal((await d.global(A, 'secZ', 'deactivate', 0, 'GLOBAL:deactivate:secZ', null)).reason, 'reason_required')
  assert.equal((await d.global(A, 'secZ', 'deactivate', 0, 'GLOBAL:deactivate:secZ', '  x ')).reason, 'bad_request')
  assert.equal((await d.global(A, 'secZ', 'deactivate', 5, 'GLOBAL:deactivate:secZ')).reason, 'version_conflict')
  assert.deepEqual(await d.global(A, 'secZ', 'deactivate', 0, 'GLOBAL:deactivate:secZ'), {ok: true, version: 1, state: 'red'})
  const why = (await d.pg.query(`select reason, decided_by from public.live_decision_log where creator_id = 'secZ' and state = 'red'`)).rows[0]
  assert.equal(why.reason, 'Test-Begruendung')
  assert.equal(why.decided_by, A)
  // Rueckgabe eines globalen Rot geht nicht ueber live_decide
  assert.equal((await d.decide(B, 'secZ', 'undo', 1)).reason, 'admin_action_required')
  // eine Reservierung wird nie global ueberschrieben
  assert.equal((await d.decide(B, 'secG', 'green', 0, '1004')).ok, true)
  assert.equal((await d.global(A, 'secG', 'deactivate', 1, 'GLOBAL:deactivate:secG')).reason, 'reserved')
  // Reaktivieren mit Bestaetigung, persoenliche Ablehnung bleibt unberuehrt
  await d.hide(B, 'secZ')
  assert.deepEqual(await d.global(A, 'secZ', 'reactivate', 1, 'GLOBAL:reactivate:secZ'), {ok: true, version: 2, state: 'withdrawn'})
  assert.equal((await d.pg.query(`select count(*)::int n from public.live_personal_hides where creator_id = 'secZ'`)).rows[0].n, 1)
})

test('Gruen verlangt hoechstens 3 Minuten alte Bestaetigung', async () => {
  const d = await db()
  // Anforderung vor 5 min, Pruefung DANACH vor 4 min: mit 5-min-Frist erlaubt, mit 3 min nicht
  await seed(d.pg, 'secO', '1005', {checkAgeS: 240, reqAgeS: 300})
  assert.equal((await d.decide(A, 'secO', 'green', 0, '1005')).reason, 'check_not_fresh')
  // Pruefung knapp unter 3 min (2:50) -> erlaubt
  await d.pg.query(`insert into public.live_eligibility_checks (market, creator_id, room_id, result, checked_at, source)
                    values ('DE', 'secO', '1005', 'eligible', now() - interval '170 seconds', 'test_check')`)
  assert.equal((await d.decide(A, 'secO', 'green', 0, '1005')).ok, true)
})

test('Zugriff: nicht freigegebener Nutzer und eigene Creator', async () => {
  const d = await db()
  await seed(d.pg, 'secX', '1001')
  await seed(d.pg, 'secT', '1006', {team: true})
  await assert.rejects(d.decide(C, 'secX', 'green', 0), /not_allowed/)
  await assert.rejects(d.hide(C, 'secX'), /not_allowed/)
  await assert.rejects(d.global(C, 'secX', 'deactivate', 0, 'GLOBAL:deactivate:secX'), /not_allowed/)
  assert.equal((await d.decide(A, 'secT', 'green', 0, '1006')).reason, 'not_candidate')
})
