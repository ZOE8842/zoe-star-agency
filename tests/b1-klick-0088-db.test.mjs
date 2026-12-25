// B1 · ENTWURF 0088 v6 (einheitlicher Weg) in einer ISOLIERTEN Testdatenbank (PGlite, im Arbeitsspeicher).
// Keine Verbindung zu Supabase. Nichts wird eingespielt. Die eingespielten Produktionsfunktionen live_decide,
// live_lock_creator, live_request_check und live_check_attempt kommen unverändert aus der Fixture
// tests/fixtures/0088_eingespielt_2026-12-23.sql (nur Code). Tabellen wie in Produktion (pg_constraint 23.12.).
// Aufruf: node --test tests/b1-klick-0088-db.test.mjs   (ZOE_0088_SQL=<Datei> prüft eine andere Fassung)
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {PGlite} from '@electric-sql/pglite'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const M = process.env.ZOE_0088_SQL ? readFileSync(process.env.ZOE_0088_SQL, 'utf8').replace(/\r\n/g, '\n')
  : read('supabase/entwurf/0088_live_take_orders_ENTWURF.sql')
const BACK = read('supabase/entwurf/0088_rueckweg_ENTWURF.sql')
const FIX = read('tests/fixtures/0088_eingespielt_2026-12-23.sql')
// REGEL-0646: 0089 (Scout-Zugang, gemeinsame Kandidatenregel live_ist_kandidat) wird NICHT ins Repo kopiert,
// sondern per git show aus dem 0089-Stand geladen (ZOE_0089_REF, Standard 3222120).
const REF89 = process.env.ZOE_0089_REF || '3222120'
const ausGit = (p) => execFileSync('git', ['show', REF89 + ':' + p], {cwd: new URL('..', import.meta.url), encoding: 'utf8'}).replace(/\r\n/g, '\n')
let M89, BACK89
const lade89 = () => {
  M89 ??= ausGit('supabase/drafts/0089_scout_rollen_neu_bestaetigen_ENTWURF.sql')
  BACK89 ??= ausGit('supabase/drafts/0089_scout_rollen_neu_bestaetigen_rueckweg_ENTWURF.sql')
}
// Migrationskette wie Produktion 25.12. (wie tests/scout-zugang-0089-db.test.mjs): 0068, 0071 v1.2, 0076-0087
const SPAETER = ['0076_live_refresh_requests.sql', '0078_scout_profiles.sql', '0079_live_day_values.sql',
  '0081_backstage_extras.sql', '0084_live_refresh_laeuft_3min.sql', '0085_live_check_attempts.sql', '0087_live_check_block_9min.sql']
const KETTE_VOR = `
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
  create function auth.jwt() returns jsonb language sql stable as $$ select jsonb_build_object('aal', 'aal2') $$;
  create function public.portal_is_allowed_admin() returns boolean language sql stable as
    $$ select coalesce(auth.uid()::text = any(string_to_array(coalesce(current_setting('test.admins', true), ''), ',')), false) $$;
  create function public.portal_access_ok() returns boolean language sql stable as $$ select true $$;
  grant usage on schema auth to anon, authenticated; grant usage on schema public to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated; grant execute on function auth.jwt() to anon, authenticated;
  grant execute on function public.portal_is_allowed_admin() to anon, authenticated;
  grant execute on function public.portal_access_ok() to anon, authenticated;
`
// Schritte einer Kette: '88' = Entwurf 0088, '89' = Entwurf 0089, 'r88'/'r89' = Rueckwege
const schritt = (s) => { lade89(); return {'88': M, '89': M89, 'r88': BACK, 'r89': BACK89}[s] }
// normierte md5 wie im 0089-Test (CR, Zeilenkommentare, Leerraum entfernt)
const NORM = `select p.proname, md5(regexp_replace(regexp_replace(replace(p.prosrc, chr(13), ''), '[ ]*--[^'||chr(10)||']*'||chr(10), '', 'g'), '[[:space:]]+', ' ', 'g')) h,
    pg_get_function_arguments(p.oid) args, p.prosecdef, p.proconfig, p.proacl::text acl
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname in ('live_decide', 'live_hide_for_me', 'live_unhide_for_me', 'live_request_check',
    'live_check_attempt', 'live_lock_creator') order by 1`
const A = '00000000-0000-4000-8000-00000000000a'   // Admin Nesip
const B = '00000000-0000-4000-8000-00000000000b'   // zweiter Admin
const SEC = 'sec_anna', ROOM = '7001'

// Bestand wie in Produktion (Spalten, Constraints, Defaults, Rechte laut information_schema/pg_constraint 23.12.)
const BASE = `
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
  create function public.portal_is_allowed_admin() returns boolean language sql stable as
    $$ select coalesce(auth.uid()::text = any(string_to_array(coalesce(current_setting('test.admins', true), ''), ',')), false) $$;
  create table public.live_rooms (id uuid primary key default gen_random_uuid(), market text not null check (market in ('DE','FR')),
    room_id text not null check (room_id ~ '^[0-9]{1,32}$'), creator_id text check (creator_id is null or creator_id ~ '^[A-Za-z0-9_.-]{1,128}$'),
    handle text not null check (handle ~ '^[a-z0-9._]{1,64}$'), handle_seen_at timestamptz not null default now(),
    started_at timestamptz, first_seen_at timestamptz not null, status text not null default 'unknown' check (status in ('live','ended','unknown','error')),
    status_at timestamptz not null, in_master boolean not null default false, is_team boolean not null default false,
    source text not null default 'scout_feed', labels text[] not null default '{}', check_requested_at timestamptz,
    updated_at timestamptz not null default now(), unique (market, room_id));
  create table public.live_decisions (creator_id text primary key check (creator_id ~ '^[A-Za-z0-9_.-]{1,128}$'), handle text not null,
    market text not null check (market in ('DE','FR')), room_id text, room_started_at timestamptz,
    state text not null check (state in ('green','red','withdrawn')), version integer not null check (version >= 1),
    checked_at timestamptz, decided_by uuid, decided_at timestamptz not null default now(), check (state <> 'green' or checked_at is not null));
  create table public.live_decision_log (id bigint generated always as identity primary key, creator_id text not null, version integer not null,
    state text not null check (state in ('green','red','withdrawn')), market text not null, room_id text, checked_at timestamptz,
    decided_by uuid, decided_at timestamptz not null default now(), reason text, unique (creator_id, version));
  create table public.live_eligibility_checks (id bigint generated always as identity primary key, market text not null check (market in ('DE','FR')),
    creator_id text not null, handle text, room_id text check (room_id is null or room_id ~ '^[0-9]{1,32}$'),
    result text not null check (result in ('eligible','not_eligible','unknown','error')), checked_at timestamptz not null,
    source text not null check (source ~ '^[a-z0-9_]{2,40}$'), reason text, created_at timestamptz not null default now(),
    purge_after timestamptz, unique (market, creator_id, source, checked_at));
  create table public.live_personal_hides (user_id uuid not null, creator_id text not null, market text not null default 'DE', handle text,
    hidden_at timestamptz not null default now(), primary key (user_id, creator_id));
  create table public.live_check_attempts (id bigserial primary key, market text not null check (market in ('DE','FR')),
    room_id text not null, creator_id text not null, kind text not null check (kind in ('neu','zyklus','alarm','unbeantwortet')),
    attempted_at timestamptz not null default now());
  alter table public.live_rooms enable row level security; alter table public.live_decisions enable row level security;
  alter table public.live_decision_log enable row level security; alter table public.live_eligibility_checks enable row level security;
  alter table public.live_personal_hides enable row level security; alter table public.live_check_attempts enable row level security;
  grant usage on schema auth to anon, authenticated; grant usage on schema public to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated;
  grant execute on function public.portal_is_allowed_admin() to anon, authenticated;
`
const FIX_GRANTS = `
  revoke all on function public.live_lock_creator(text) from public;
  revoke all on function public.live_check_attempt(text,text,text,timestamptz,text,integer,integer) from public;
  grant execute on function public.live_check_attempt(text,text,text,timestamptz,text,integer,integer) to service_role;
  revoke all on function public.live_decide(text,text,text,text,integer) from public;
  grant execute on function public.live_decide(text,text,text,text,integer) to authenticated, service_role;
  revoke all on function public.live_request_check(text,text) from public;
  grant execute on function public.live_request_check(text,text) to authenticated, service_role;
`

async function db({rule = 'streng', protokoll = true, kette = null} = {}) {
  const pg = new PGlite()
  if (kette) {
    // REGEL-0646: Produktionskette statt Fixture, danach die Schritte in der angegebenen Reihenfolge
    await pg.exec(KETTE_VOR)
    await pg.exec(read('supabase/migrations/0068_live_scouting.sql'))
    await pg.exec(read('supabase/drafts/0071_zoe11_reservierung_ausblenden_ENTWURF.sql'))
    for (const f of SPAETER) await pg.exec(read('supabase/migrations/' + f))
    for (const s of kette) await pg.exec(schritt(s))
  } else {
    await pg.exec(BASE)
    await pg.exec(FIX)
    await pg.exec(FIX_GRANTS)
    await pg.exec(M)
  }
  if (rule !== 'streng') await pg.exec(`create or replace function public.live_take_live_rule() returns text language sql immutable as $$ select '${rule}'::text $$`)
  await pg.query(`select set_config('test.admins', $1, false)`, [A + ',' + B])
  // Versuchsprotokoll laeuft laenger als eine Stunde (Raster: vollStunde), anderer Markt/Raum
  if (protokoll) await pg.query(`insert into public.live_check_attempts (market, room_id, creator_id, kind, attempted_at) values ('FR','9999','sec_alt','neu', now() - interval '2 hours')`)
  const as = async (role, uid, sql, params = []) => {
    await pg.query(`select set_config('test.uid', $1, false)`, [uid ?? ''])
    await pg.exec(`set role ${role}`)
    try { return (await pg.query(sql, params)).rows }
    finally { await pg.exec('reset role') }
  }
  const start = Date.parse('2026-12-23T08:00:00Z')
  const room = (over = {}) => pg.query(`insert into public.live_rooms (market, room_id, creator_id, handle, handle_seen_at, started_at, first_seen_at, status, status_at, in_master, is_team, check_requested_at, labels, source)
    values ($1,$2,$3,$4,now(),$5,$5,$6,now() - $9::interval,$7,$8,$10,$11,'scout_feed')`,
    [over.market ?? 'DE', over.room ?? ROOM, over.creator === undefined ? SEC : over.creator, over.handle ?? 'anna', new Date(over.start ?? start).toISOString(),
     over.status ?? 'live', over.inMaster ?? true, over.isTeam ?? false, over.ago ?? '30 seconds', over.req ?? null, over.labels ?? []])
  const click = (uid = A, o = {}) => as('authenticated', uid, `select public.live_take_click($1,$2,$3,$4,$5) r`,
    [o.creator ?? SEC, o.market ?? 'DE', o.room ?? ROOM, o.session ?? start, o.version ?? 0]).then((r) => r[0].r)
  const finish = (id, uid = A) => as('authenticated', uid, `select public.live_take_finish($1) r`, [id]).then((r) => r[0].r)
  // eingespielte live_decide('green') auf denselben Daten, ohne Wirkung (Transaktion zurueckgerollt)
  const decide = async (o = {}, uid = A, role = 'authenticated') => {
    await pg.exec('begin')
    try {
      return (await as(role, uid, `select public.live_decide($1,$2,$3,'green',$4) r`,
        [o.creator ?? SEC, o.market ?? 'DE', o.room ?? ROOM, o.version ?? 0]))[0].r
    } finally { await pg.exec('rollback') }
  }
  // Pruefdienst schreibt wie heute nach live_eligibility_checks
  const befund = (result, {ago = '0 seconds', roomId = ROOM, source = 'backstage_pruefdienst', creator = SEC, market = 'DE'} = {}) =>
    pg.query(`insert into public.live_eligibility_checks (market, creator_id, room_id, result, checked_at, source)
      values ($1,$2,$3,$4, clock_timestamp() - $5::interval, $6)`, [market, creator, roomId, result, ago, source])
  const seen = (roomId = ROOM, ago = '0 seconds') => pg.query(`update public.live_rooms set status_at = clock_timestamp() - $2::interval where room_id = $1`, [roomId, ago])
  const order = (id) => pg.query(`select * from public.live_take_orders where id = $1`, [id]).then((r) => r.rows[0])
  const req = () => pg.query(`select check_requested_at from public.live_rooms where room_id = $1`, [ROOM]).then((r) => r.rows[0].check_requested_at)
  const attempts = () => pg.query(`select count(*)::int n from public.live_check_attempts where market = 'DE'`).then((r) => r.rows[0].n)
  const decision = () => pg.query(`select * from public.live_decisions where creator_id = $1`, [SEC]).then((r) => r.rows[0])
  // Zeit kuenstlich verschieben (now() in PGlite nicht steuerbar): Auftrag, Anforderung und Befund gemeinsam
  const shift = async (id, interval) => {
    await pg.query(`update public.live_take_orders set clicked_at = clicked_at - $2::interval, expires_at = expires_at - $2::interval,
      request_at = request_at - $2::interval, attempt_at = attempt_at - $2::interval where id = $1`, [id, interval])
    // Protokolleintrag mitverschieben, sonst wirkt die eigene Anforderung fremd (v6.2-Schutzregel)
    await pg.query(`update public.live_check_attempts a set attempted_at = attempted_at - $1::interval from public.live_rooms r
      where r.room_id = $2 and a.room_id = r.room_id and a.creator_id = r.creator_id and a.attempted_at = r.check_requested_at`, [interval, ROOM])
    await pg.query(`update public.live_rooms set check_requested_at = check_requested_at - $1::interval where room_id = $2`, [interval, ROOM])
    await pg.query(`update public.live_eligibility_checks set checked_at = checked_at - $1::interval where creator_id = $2`, [interval, SEC])
  }
  return {pg, as, room, click, finish, decide, befund, seen, order, req, attempts, decision, shift, start}
}

test('Rechte: anon und Nicht-Admin duerfen nichts, Hilfsfunktionen und Tabelle nicht fuer authenticated', async () => {
  const {as, room} = await db()
  await room()
  await assert.rejects(as('anon', null, `select public.live_take_click('sec_anna','DE','7001',0,0)`), /permission denied/)
  await assert.rejects(as('authenticated', '00000000-0000-4000-8000-0000000000ff', `select public.live_take_click('sec_anna','DE','7001',0,0)`), /not_allowed/)
  for (const f of [`public.live_take_anfordern('DE','7001','sec_anna')`, `public.live_take_belege('DE','sec_anna','7001',now())`,
                   `public.live_take_close(1,'abgelehnt','x')`, `public.live_take_beantwortet('DE','sec_anna','7001',now(),now())`,
                   `public.live_take_halten('DE','7001','sec_anna',now(),now())`])
    for (const role of ['authenticated', 'service_role'])
      await assert.rejects(as(role, A, `select ${f}`), /permission denied/, f + ' ' + role)
  await assert.rejects(as('authenticated', A, `select * from public.live_take_orders`), /permission denied/)
  await assert.rejects(as('service_role', null, `insert into public.live_take_orders (user_id) values ('${A}')`), /permission denied/)
  assert.deepEqual(await as('service_role', null, `select count(*)::int n from public.live_take_orders`), [{n: 0}])
})

test('v6: live_take_open, live_take_report und live_take_results gibt es nicht mehr', async () => {
  const {pg} = await db()
  const r = await pg.query(`select to_regclass('public.live_take_results') t, to_regprocedure('public.live_take_open(text)') o,
    to_regprocedure('public.live_take_report(bigint,text,timestamptz,text,text,text)') p`)
  assert.deepEqual(r.rows[0], {t: null, o: null, p: null})
})

test('Budgetwerte stehen fest in der Datenbank und gleichen lib/live/selection.ts', async () => {
  const {pg} = await db()
  const sel = read('lib/live/selection.ts')
  const hour = Number(sel.match(/export const CHECK_HOUR_CAP = (\d+);/)[1]), block = Number(sel.match(/export const CHECK_BLOCK = (\d+);/)[1])
  const r = (await pg.query(`select public.live_take_stunden_budget() h, public.live_take_block_budget() b`)).rows[0]
  assert.deepEqual([r.h, r.b], [hour, block])
  assert.deepEqual([hour, block], [180, 30])
  // kein Parameter fuer Budget in den Browser-Funktionen
  assert.doesNotMatch(M, /create or replace function public\.live_take_click\([^)]*(cap|budget|block)/i)
})

test('Fall a: ohne Anforderung fordert der Klick budgetiert ueber live_check_attempt an (Protokoll, kein fremder Weg)', async () => {
  const {room, click, order, req, attempts, pg} = await db()
  await room()
  const n0 = await attempts()
  const c = await click()
  assert.equal(c.ok, true, JSON.stringify(c))
  const o = await order(c.order)
  assert.equal(o.request_kind, 'neu')
  assert.ok(o.request_at)
  assert.equal(+(await req()), +o.request_at)
  assert.equal(await attempts(), n0 + 1)
  const a = (await pg.query(`select kind, room_id, creator_id from public.live_check_attempts where market='DE' order by id desc limit 1`)).rows[0]
  assert.deepEqual(a, {kind: 'neu', room_id: ROOM, creator_id: SEC})
})

test('Fall a: fremde Anforderung aelter als 60 Min. - beantwortet => zyklus, unbeantwortet => unbeantwortet; retry_used gilt auch fuer den Klick', async () => {
  for (const beantwortet of [true, false]) {
    const {room, click, order, befund} = await db()
    await room({req: new Date(Date.now() - 61 * 60_000).toISOString()})
    if (beantwortet) await befund('eligible', {ago: '60 minutes'})
    const c = await click()
    assert.equal(c.ok, true, JSON.stringify(c))
    assert.equal((await order(c.order)).request_kind, beantwortet ? 'zyklus' : 'unbeantwortet')
  }
  const {room, click, pg} = await db()
  await room({req: new Date(Date.now() - 61 * 60_000).toISOString()})
  await pg.query(`insert into public.live_check_attempts (market, room_id, creator_id, kind, attempted_at) values ('DE',$1,$2,'unbeantwortet', now() - interval '20 minutes')`, [ROOM, SEC])
  const c = await click()
  assert.deepEqual([c.ok, c.reason], [false, 'pruefung_gesperrt'])
  assert.equal((await pg.query(`select count(*)::int n from public.live_take_orders`)).rows[0].n, 0)
})

test('Fall b: Anforderung hoechstens 5 Min. alt und unbeantwortet -> Auftrag haengt sich an, nichts geaendert', async () => {
  const {room, click, order, req, attempts} = await db()
  const r0 = new Date(Date.now() - 2 * 60_000).toISOString()
  await room({req: r0})
  const n0 = await attempts()
  const c = await click()
  assert.equal(c.ok, true)
  const o = await order(c.order)
  assert.deepEqual([o.request_kind, +o.request_at], ['angehaengt', +new Date(r0)])
  assert.equal(+(await req()), +new Date(r0))
  assert.equal(await attempts(), n0)
})

test('Fall c: gerade beantwortet - mit ausreichenden Belegen Auftrag (reserviert), sonst sofort gerade_geprueft ohne Auftrag', async () => {
  {
    // Befund eligible nach der Anforderung, aber Sichtung VOR der Anforderung -> ablehnen
    const {room, click, befund, pg} = await db()
    await room({req: new Date(Date.now() - 60_000).toISOString(), ago: '90 seconds'})
    await befund('eligible', {ago: '10 seconds'})
    const c = await click()
    assert.deepEqual([c.ok, c.reason, c.detail], [false, 'gerade_geprueft', 'live_not_fresh'])
    // v6.2: Anforderung nicht im Protokoll = fremd -> geschuetzt bis 60 Min. nach dem Zeitstempel (wie Raster)
    assert.ok(c.retry_in_s > 3400 && c.retry_in_s <= 3600, String(c.retry_in_s))
    assert.equal((await pg.query(`select count(*)::int n from public.live_take_orders`)).rows[0].n, 0)
  }
  {
    // alle Regeln erfuellt -> Auftrag, finish reserviert sofort; live_decide haette ebenfalls reserviert
    const {room, click, befund, finish, decide, decision} = await db()
    await room({req: new Date(Date.now() - 60_000).toISOString(), ago: '10 seconds'})
    await befund('eligible', {ago: '5 seconds'})
    assert.equal((await decide()).ok, true)
    const c = await click()
    assert.equal(c.ok, true)
    const f = await finish(c.order)
    assert.deepEqual([f.ok, f.state], [true, 'erledigt'])
    assert.equal((await decision()).state, 'green')
  }
  {
    // beantwortet mit not_eligible -> ablehnen
    const {room, click, befund} = await db()
    await room({req: new Date(Date.now() - 60_000).toISOString(), ago: '10 seconds'})
    await befund('not_eligible', {ago: '5 seconds'})
    const c = await click()
    assert.deepEqual([c.ok, c.reason, c.detail], [false, 'gerade_geprueft', 'check_not_fresh'])
  }
})

test('Fall d: Raumzeile oder creator_id fehlt, Anforderung in der Zukunft -> ablehnen, kein Auftrag', async () => {
  const {room, click, pg} = await db()
  assert.equal((await click()).reason, 'room_unknown')
  await room({creator: null})
  assert.equal((await click()).reason, 'room_unknown')
  await pg.query(`delete from public.live_rooms`)
  await room({req: new Date(Date.now() + 60_000).toISOString()})
  assert.deepEqual(await click().then((c) => [c.ok, c.reason]), [false, 'anforderung_zukunft'])
  assert.equal((await pg.query(`select count(*)::int n from public.live_take_orders`)).rows[0].n, 0)
})

test('5-Minuten-Grenze: knapp unter 5 Min. haengt an, knapp ueber 5 Min. fordert neu an (wie live_request_check)', async () => {
  // eigene (protokollierte) Anforderung, beantwortet mit gueltigen Belegen
  // v6.3 (Pruefer B P1): gueltige Belege werden nie durch eine Erneuerung zerstoert -> beidseits der Grenze anhaengen
  for (const [ms, kind] of [[5 * 60_000 - 1500, 'angehaengt'], [5 * 60_000 + 1500, 'angehaengt']]) {
    const {room, click, order, pg, befund, seen} = await db()
    const r0 = new Date(Date.now() - ms).toISOString()
    await room({req: r0})
    await pg.query(`insert into public.live_check_attempts (market, room_id, creator_id, kind, attempted_at) values ('DE',$1,$2,'neu',$3)`, [ROOM, SEC, r0])
    await befund('eligible', {ago: '10 seconds'}); await seen()
    const c = await click()
    assert.equal(c.ok, true, JSON.stringify(c))
    assert.equal((await order(c.order)).request_kind, kind, String(ms))
  }
  for (const [ms, bleibt] of [[5 * 60_000 - 1500, true], [5 * 60_000 + 1500, false]]) {
    const {room, as, req} = await db()
    const r0 = new Date(Date.now() - ms).toISOString()
    await room({req: r0})
    await as('authenticated', A, `select public.live_request_check('DE', $1)`, [ROOM])
    assert.equal(+(await req()) === +new Date(r0), bleibt, String(ms))
  }
})

test('Budget ausgeschoepft: kein Erzwingen, kein Protokoll, Versuch hoechstens alle 30 s, Ende nach 15 Min. mit kein_pruefbudget', async () => {
  const {room, click, finish, order, attempts, pg, req, shift} = await db()
  await room()
  await pg.query(`insert into public.live_check_attempts (market, room_id, creator_id, kind, attempted_at)
    select 'DE', (8000 + g)::text, 'c' || g, 'neu', now() - interval '30 minutes' from generate_series(1,180) g`)
  const n0 = await attempts()
  const c = await click()
  assert.deepEqual([c.ok, c.waiting], [true, 'kein_pruefbudget'])
  assert.equal((await order(c.order)).request_at, null)
  assert.equal(await req(), null)
  assert.equal(await attempts(), n0)
  const at0 = (await order(c.order)).attempt_at
  assert.equal((await finish(c.order)).reason, 'kein_pruefbudget')
  assert.equal(+(await order(c.order)).attempt_at, +at0)
  await pg.query(`update public.live_take_orders set attempt_at = attempt_at - interval '31 seconds' where id = $1`, [c.order])
  await finish(c.order)
  assert.ok((await order(c.order)).attempt_at > at0)
  assert.equal(await attempts(), n0)
  await shift(c.order, '16 minutes')
  assert.deepEqual(await finish(c.order).then((f) => [f.state, f.reason]), ['abgelaufen', 'kein_pruefbudget'])
})

test('Budget: fremde Anforderungen werden abgezogen; Uebergang ohne volles Protokoll fail-closed', async () => {
  {
    const {room, click, order, pg} = await db()
    await room()
    await pg.query(`insert into public.live_check_attempts (market, room_id, creator_id, kind, attempted_at)
      select 'DE', (8000 + g)::text, 'c' || g, 'neu', now() - interval '30 minutes' from generate_series(1,179) g`)
    await pg.query(`insert into public.live_rooms (market, room_id, creator_id, handle, first_seen_at, status, status_at, in_master, check_requested_at)
      values ('DE','7100','sec_bert','bert', now(), 'live', now(), true, now() - interval '20 minutes')`)
    const c = await click()
    assert.equal((await order(c.order)).request_at, null)
  }
  {
    const {room, click, order} = await db({protokoll: false})
    await room()
    const c = await click()
    assert.deepEqual([c.ok, c.waiting], [true, 'kein_pruefbudget'])
    assert.equal((await order(c.order)).request_at, null)
  }
})

test('Abschluss: reserviert nur mit live_decide-Belegen; Grundsatz: lehnt live_decide ab, reserviert live_take nie', async () => {
  {
    const {room, click, befund, seen, finish, decide} = await db()
    await room()
    const c = await click()
    assert.equal((await finish(c.order)).reason, 'wartet')
    await seen(); await befund('eligible')
    assert.equal((await decide()).ok, true)
    assert.deepEqual(await finish(c.order).then((f) => [f.ok, f.state]), [true, 'erledigt'])
  }
  const faelle = {
    // Codex P2-2: Befund vor dem Sitzungsbeginn. Sitzung in Raum und Auftrag auf DENSELBEN Wert (sonst greift
    // schon session_changed und der Fall waere nicht belegt; Mutation M1 hat das gezeigt)
    vor_sitzung: async (h) => { await h.seen(); await h.befund('eligible'); const t = new Date(Date.now() + 60_000).toISOString()
      await h.pg.query(`update public.live_rooms set started_at = $1, first_seen_at = $1`, [t]); await h.pg.query(`update public.live_take_orders set room_started_at = $1`, [t]) },
    anderer_raum: async (h) => { await h.seen(); await h.befund('eligible', {ago: '2 seconds'}); await h.befund('eligible', {roomId: '7002', source: 'pruefdienst_auto'}) },
    // kurze Pause: sonst koennen Sichtung und erneuerte Anforderung bei grober Zeitaufloesung zeitgleich sein
    erneuert: async (h) => { await h.seen(); await h.befund('eligible', {ago: '1 second'}); await h.pg.query(`select pg_sleep(0.02)`); await h.pg.query(`update public.live_rooms set check_requested_at = clock_timestamp()`) },
    sichtung_vor_anforderung: async (h) => { await h.seen(ROOM, '20 seconds'); await h.befund('eligible') },
    widerspruch_gleiche_zeit: async (h) => {
      await h.seen()
      await h.pg.query(`insert into public.live_eligibility_checks (market, creator_id, room_id, result, checked_at, source)
        select 'DE', $1, $2, x.r, t.t, x.s from (select clock_timestamp() t) t, (values ('eligible','pruefdienst_a'), ('unknown','pruefdienst_b')) x(r,s)`, [SEC, ROOM]) },
    befund_alt: async (h) => {
      await h.seen(); await h.befund('eligible')
      await h.pg.query(`update public.live_eligibility_checks set checked_at = checked_at - interval '4 minutes'`)
      await h.pg.query(`update public.live_rooms set check_requested_at = check_requested_at - interval '5 minutes'`)
      await h.pg.query(`update public.live_take_orders set request_at = request_at - interval '5 minutes'`) },
  }
  for (const [name, setup] of Object.entries(faelle)) {
    const h = await db()
    await h.room({ago: '10 seconds'})
    const c = await h.click()
    assert.equal(c.ok, true, name)
    await setup(h)
    const d = await h.decide()
    assert.equal(d.ok, false, name + ': live_decide muss ablehnen ' + JSON.stringify(d))
    const f = await h.finish(c.order)
    assert.notEqual(f.state, 'erledigt', name + ' ' + JSON.stringify(f))
    // der Fall muss aus dem GEPRUEFTEN Grund ablehnen (nicht zufaellig aus einem anderen, z. B. session_changed)
    const soll = {vor_sitzung: ['check_not_fresh', 'wartet_beleg_ungueltig'], anderer_raum: ['check_not_fresh', 'wartet'],
      erneuert: ['live_not_fresh', 'anforderung_erneuert'], sichtung_vor_anforderung: ['live_not_fresh', 'wartet_sichtung_fehlt'],
      widerspruch_gleiche_zeit: ['check_not_fresh', 'nicht_einladbar'], befund_alt: ['check_not_fresh', 'beleg_ungueltig']}[name]
    assert.deepEqual([d.reason, f.reason], soll, name)
    assert.equal(await h.decision(), undefined, name)
  }
})

test('Bed. 4/5: beantwortet nicht einladbar/unknown/error -> sofort Ende; einladbar ohne Sichtung -> warten, dann sichtung_fehlt', async () => {
  for (const res of ['not_eligible', 'unknown', 'error']) {
    const {room, click, befund, finish} = await db()
    await room()
    const c = await click()
    await befund(res)
    assert.deepEqual(await finish(c.order).then((f) => [f.state, f.reason]), ['abgelehnt', 'nicht_einladbar'], res)
  }
  const {room, click, befund, finish, pg, order} = await db()
  await room({ago: '10 seconds'})
  const c = await click()
  await befund('eligible')
  assert.deepEqual(await finish(c.order).then((f) => [f.state, f.reason]), ['offen', 'wartet_sichtung_fehlt'])
  await pg.query(`update public.live_eligibility_checks set checked_at = checked_at - interval '4 minutes'`)
  await pg.query(`update public.live_rooms set check_requested_at = check_requested_at - interval '4 minutes', status_at = status_at - interval '4 minutes'`)
  await pg.query(`update public.live_take_orders set request_at = request_at - interval '4 minutes', clicked_at = clicked_at - interval '4 minutes', click_live_at = click_live_at - interval '4 minutes'`)
  assert.deepEqual(await finish(c.order).then((f) => [f.state, f.reason]), ['abgelehnt', 'sichtung_fehlt'])
  assert.equal((await order(c.order)).request_kind, 'neu')
})

test('Bed. 6: erneuerte Anforderung von aussen verlaengert die Frist nicht; Ende anforderung_erneuert', async () => {
  const {room, click, finish, pg, order} = await db()
  await room()
  const c = await click()
  const e0 = (await order(c.order)).expires_at
  await pg.query(`update public.live_rooms set check_requested_at = clock_timestamp()`)
  assert.equal((await finish(c.order)).reason, 'anforderung_erneuert')
  assert.equal(+(await order(c.order)).expires_at, +e0)
  await pg.query(`update public.live_take_orders set expires_at = clock_timestamp() - interval '1 second', clicked_at = clicked_at - interval '15 minutes' where id = $1`, [c.order])
  assert.deepEqual(await finish(c.order).then((f) => [f.state, f.reason]), ['abgelaufen', 'anforderung_erneuert'])
})

test('Ablauf ohne Raster-Lauf: Seite geschlossen -> nichts reserviert; naechster Klick schliesst abgelaufen und darf neu', async () => {
  const {room, click, order, shift, befund, seen, decision} = await db()
  await room()
  const c = await click()
  await seen(); await befund('eligible')
  await shift(c.order, '16 minutes')
  assert.equal(await decision(), undefined)
  const c2 = await click()
  assert.equal((await order(c.order)).state, 'abgelaufen')
  assert.equal(c2.ok, true)
  assert.notEqual(c2.order, c.order)
})

test('Doppelklick und zweiter Admin: gleicher Auftrag ohne neue Anforderung; je Auftrag hoechstens eine Anforderung', async () => {
  const {room, click, attempts} = await db()
  await room()
  const a = await click()
  const n = await attempts()
  const a2 = await click()
  assert.deepEqual([a2.order, a2.reused], [a.order, true])
  assert.equal(await attempts(), n)
  const b = await click(B)
  assert.equal(b.ok, true)
  assert.equal(await attempts(), n)
})

test('Rueckweg entfernt nur die neuen Objekte; eingespielte Funktionen bleiben bytegleich', async () => {
  const {pg} = await db()
  const defs = async () => (await pg.query(`select p.proname, md5(pg_get_functiondef(p.oid)) m from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('live_decide','live_request_check','live_check_attempt','live_lock_creator') order by 1`)).rows
  const vor = await defs()
  await pg.exec(BACK)
  assert.deepEqual(await defs(), vor)
  assert.deepEqual((await pg.query(`select proname from pg_proc where proname like 'live_take%'`)).rows, [])
  assert.equal((await pg.query(`select to_regclass('public.live_take_orders') t`)).rows[0].t, null)
  // REGEL-0646: die gemeinsame Kandidatenregel bleibt (kein Rueckweg loescht sie)
  assert.notEqual((await pg.query(`select to_regprocedure('public.live_ist_kandidat(text,boolean,text[])') f`)).rows[0].f, null)
  await pg.exec(BACK)
})

// B1-RASTER-1301 (Codex 23.12.): wartet ein Auftrag auf Budget und fordert inzwischen jemand anderes denselben Raum an
// (Raster ueber live_check_attempt oder klassisch ueber live_request_check), haengt sich der Auftrag an diese Anforderung
// (wie Fall b). finish fordert dann NICHT erneut an und ueberschreibt check_requested_at nie.
async function budgetWartend(h) {
  await h.room()
  // Block voll (30 Versuche in den letzten 9 Min.), Stundenbudget frei
  await h.pg.query("insert into public.live_check_attempts (market,room_id,creator_id,kind,attempted_at) select 'DE',(8000+g)::text,'c'||g,'neu',now()-interval '8 minutes 45 seconds' from generate_series(1,30) g")
  const c = await h.click()
  assert.equal(c.waiting, 'kein_pruefbudget')
  // 31 s spaeter: Block wieder frei, 30-s-Abstand des Auftrags erreicht
  await h.pg.query("update public.live_check_attempts set attempted_at=attempted_at-interval '31 seconds' where market='DE'")
  await h.pg.query("update public.live_take_orders set clicked_at=clicked_at-interval '31 seconds', expires_at=expires_at-interval '31 seconds', attempt_at=attempt_at-interval '31 seconds' where id=$1", [c.order])
  return c
}

test('B1-RASTER-1301 (Codex): Raster fordert denselben Raum an, der Klick ueberschreibt den frischen Befund nicht', async () => {
  const h = await db()
  const c = await budgetWartend(h)
  assert.equal((await h.pg.query("select public.live_check_attempt('DE',$1,$2,null,'neu',180,30) as res", [ROOM, SEC])).rows[0].res, 'ok')
  await h.befund('eligible')
  await h.seen()
  const before = await h.req()
  const response = await h.finish(c.order)
  assert.equal(await h.attempts(), 31)
  assert.equal(+(await h.req()), +before)
  assert.equal(response.ok, true, JSON.stringify(response))
  assert.equal((await h.order(c.order)).request_kind, 'angehaengt')
})

test('B1-RASTER-1301: Rasteranforderung noch unbeantwortet -> anhaengen und warten, kein zweiter Versuch', async () => {
  const h = await db()
  const c = await budgetWartend(h)
  await h.pg.query("select public.live_check_attempt('DE',$1,$2,null,'neu',180,30)", [ROOM, SEC])
  const before = await h.req()
  const f = await h.finish(c.order)
  assert.deepEqual([f.state, f.reason], ['offen', 'wartet'])
  assert.equal(await h.attempts(), 31)
  assert.equal(+(await h.req()), +before)
  const o = await h.order(c.order)
  assert.deepEqual([o.request_kind, +o.request_at], ['angehaengt', +before])
  await h.pg.query("update public.live_take_orders set attempt_at = attempt_at - interval '31 seconds' where id=$1", [c.order])
  await h.finish(c.order)
  assert.equal(await h.attempts(), 31)                    // auch nach 30 s kein eigener Versuch
})

test('B1-RASTER-1301: Rasteranforderung beantwortet mit not_eligible/unknown/error -> Auftrag endet mit Grund', async () => {
  for (const res of ['not_eligible', 'unknown', 'error']) {
    const h = await db()
    const c = await budgetWartend(h)
    await h.pg.query("select public.live_check_attempt('DE',$1,$2,null,'neu',180,30)", [ROOM, SEC])
    await h.befund(res)
    const f = await h.finish(c.order)
    assert.deepEqual([f.state, f.reason], ['abgelehnt', 'nicht_einladbar'], res)
    assert.equal(await h.attempts(), 31, res)
  }
})

test('B1-RASTER-1301: Anforderung ueber live_request_check statt Raster -> gleiches Verhalten', async () => {
  const h = await db()
  const c = await budgetWartend(h)
  await h.as('authenticated', B, "select public.live_request_check('DE', $1)", [ROOM])
  await h.befund('eligible')
  await h.seen()
  const before = await h.req()
  const f = await h.finish(c.order)
  assert.equal(f.ok, true, JSON.stringify(f))
  assert.equal(await h.attempts(), 30)                    // live_request_check schreibt kein Protokoll, finish auch nicht
  assert.equal(+(await h.req()), +before)
})

test('B1-RASTER-1301: check_requested_at in der Zukunft -> nicht anhaengen, nicht ueberschreiben, mit Grund ablehnen', async () => {
  const h = await db()
  const c = await budgetWartend(h)
  await h.pg.query("update public.live_rooms set check_requested_at = clock_timestamp() + interval '2 minutes' where room_id = $1", [ROOM])
  const before = await h.req()
  const f = await h.finish(c.order)
  assert.deepEqual([f.state, f.reason], ['abgelehnt', 'anforderung_zukunft'])
  assert.equal(+(await h.req()), +before)
  assert.equal(await h.attempts(), 30)
})

// ---- v6.2 (Befunde Codex/Pruefer A/B zu 4bb6e13) ----
test('v6.2 Zeitbasis: Belege nach Transaktionsbeginn (now()) zaehlen nicht - wie live_decide', async () => {
  const h = await db()
  await h.room({ago: '10 seconds'})
  const c = await h.click()
  await h.pg.exec('begin')
  try {
    await h.pg.query(`select pg_sleep(0.3)`)
    await h.seen(); await h.befund('eligible')                     // clock_timestamp() > now() dieser Transaktion
    const d = (await h.as('authenticated', A, `select public.live_decide($1,'DE',$2,'green',0) r`, [SEC, ROOM]))[0].r
    assert.equal(d.ok, false, JSON.stringify(d))
    await h.pg.exec('savepoint s')
    const f = await h.finish(c.order)
    assert.notEqual(f.state, 'erledigt', JSON.stringify(f))
  } finally { await h.pg.exec('rollback') }
})

test('v6.2 P2 (Wettlauf): fremde Anforderung mit Zeitstempel VOR clicked_at wird angehaengt, nicht ueberschrieben', async () => {
  const h = await db()
  const c = await budgetWartend(h)
  await h.pg.query(`update public.live_rooms set check_requested_at = (select clicked_at - interval '2 seconds' from public.live_take_orders where id = $1) where room_id = $2`, [c.order, ROOM])
  const before = await h.req()
  const f = await h.finish(c.order)
  assert.deepEqual([f.state, f.reason], ['offen', 'wartet'], JSON.stringify(f))
  assert.equal(+(await h.req()), +before)
  assert.equal(await h.attempts(), 30)
  assert.equal((await h.order(c.order)).request_kind, 'angehaengt')
})

test('v6.2 P2 (Budget): fremde Anforderung der letzten Stunde wird nie ueberschrieben - unbeantwortet anhaengen, beantwortet gerade_geprueft', async () => {
  {
    // 10 Min.: fremd und unbeantwortet, der Pruefdienst holt sie noch (bis 15 Min.) -> anhaengen (v6.3: > 15 Min. siehe unten)
    const h = await db()
    const r0 = new Date(Date.now() - 10 * 60_000).toISOString()
    await h.room({req: r0})
    const c = await h.click()
    assert.equal(c.ok, true)
    assert.equal((await h.order(c.order)).request_kind, 'angehaengt')
    assert.equal(+(await h.req()), +new Date(r0))
    assert.equal(await h.attempts(), 0)
  }
  {
    const h = await db()
    await h.room({req: new Date(Date.now() - 20 * 60_000).toISOString()})
    await h.befund('eligible', {ago: '19 minutes'})
    const c = await h.click()
    assert.deepEqual([c.ok, c.reason], [false, 'gerade_geprueft'])
    assert.ok(c.retry_in_s > 2300 && c.retry_in_s <= 2400, String(c.retry_in_s))   // bis die Anforderung 60 Min. alt ist
    assert.equal(await h.attempts(), 0)
  }
})

test('v6.2 P3: eigene unbeantwortete Anforderung erst nach 15 Min. wiederholen (wie Raster)', async () => {
  for (const [min, kind] of [[6, 'angehaengt'], [16, 'unbeantwortet']]) {
    const h = await db()
    const r0 = new Date(Date.now() - min * 60_000).toISOString()
    await h.room({req: r0})
    await h.pg.query(`insert into public.live_check_attempts (market, room_id, creator_id, kind, attempted_at) values ('DE',$1,$2,'neu',$3)`, [ROOM, SEC, r0])
    const c = await h.click()
    assert.equal((await h.order(c.order)).request_kind, kind, String(min))
  }
})

test('v6.2 Mutationsschutz: Befund vor der Anforderung zaehlt nicht (Sichtung danach vorhanden)', async () => {
  const h = await db()
  await h.room({ago: '10 seconds'})
  const c = await h.click()
  const o = await h.order(c.order)
  await h.pg.query(`insert into public.live_eligibility_checks (market, creator_id, room_id, result, checked_at, source) values ('DE',$1,$2,'eligible',$3::timestamptz - interval '1 second','backstage_pruefdienst')`, [SEC, ROOM, o.request_at])
  await h.seen()
  assert.equal((await h.decide()).reason, 'check_not_fresh')
  const f = await h.finish(c.order)
  assert.notEqual(f.state, 'erledigt', JSON.stringify(f))
})

test('v6.2 Mutationsschutz: neuester Befund des Creators fuer einen anderen Raum, beide nach der Anforderung', async () => {
  const h = await db()
  await h.room({ago: '10 seconds'})
  const c = await h.click()
  await h.seen()
  await h.befund('eligible')
  await h.befund('eligible', {roomId: '7002', source: 'pruefdienst_auto'})
  assert.equal((await h.decide()).reason, 'check_not_fresh')
  const f = await h.finish(c.order)
  assert.notEqual(f.state, 'erledigt', JSON.stringify(f))
})

test('v6.2 Mutationsschutz: Widerspruch bei gleichem checked_at im Klickfall c -> gerade_geprueft', async () => {
  const h = await db()
  await h.room({req: new Date(Date.now() - 60_000).toISOString(), ago: '5 seconds'})
  await h.pg.query(`insert into public.live_eligibility_checks (market, creator_id, room_id, result, checked_at, source)
    select 'DE', $1, $2, x.r, t.t, x.s from (select clock_timestamp() - interval '3 seconds' t) t, (values ('unknown','pruefdienst_b'), ('eligible','pruefdienst_a')) x(r,s) order by x.r desc`, [SEC, ROOM])
  // eligible hat die hoehere id und ist damit der "neueste" Befund: nur die Widerspruchsregel lehnt ab
  assert.equal((await h.pg.query(`select result from public.live_eligibility_checks order by checked_at desc, id desc limit 1`)).rows[0].result, 'eligible')
  await h.seen()
  const c = await h.click()
  assert.deepEqual([c.ok, c.reason], [false, 'gerade_geprueft'], JSON.stringify(c))
})

test('v6.2 P3: Befund ohne Raum ist kein anderer Raum (beleg_ungueltig)', async () => {
  const h = await db()
  await h.room({ago: '10 seconds'})
  const c = await h.click()
  await h.seen()
  await h.pg.query(`insert into public.live_eligibility_checks (market, creator_id, room_id, result, checked_at, source) values ('DE',$1,null,'eligible',clock_timestamp(),'backstage_pruefdienst')`, [SEC])
  assert.deepEqual(await h.finish(c.order).then((f) => [f.state, f.reason]), ['offen', 'wartet_beleg_ungueltig'])
})

test('v6.2 P3: Blockbudget zieht fremde Anforderungen der letzten 9 Min. ab', async () => {
  const h = await db()
  await h.room()
  await h.pg.query(`insert into public.live_check_attempts (market, room_id, creator_id, kind, attempted_at)
    select 'DE', (8000 + g)::text, 'c' || g, 'neu', now() - interval '5 minutes' from generate_series(1,29) g`)
  await h.pg.query(`insert into public.live_rooms (market, room_id, creator_id, handle, first_seen_at, status, status_at, in_master, check_requested_at)
    values ('DE','7100','sec_bert','bert', now(), 'live', now(), true, now() - interval '2 minutes')`)
  const c = await h.click()
  assert.deepEqual([c.ok, c.waiting], [true, 'kein_pruefbudget'])
  assert.equal(await h.attempts(), 29)
})

test('v6.2 P3: wiederverwendeter Klick nennt den Budget-Wartezustand', async () => {
  const h = await db()
  await h.room()
  await h.pg.query(`insert into public.live_check_attempts (market, room_id, creator_id, kind, attempted_at)
    select 'DE', (8000 + g)::text, 'c' || g, 'neu', now() - interval '30 minutes' from generate_series(1,180) g`)
  const a = await h.click()
  const b = await h.click()
  assert.deepEqual([b.reused, b.waiting], [true, 'kein_pruefbudget'])
  assert.equal(a.order, b.order)
})

test('v6.2 P3: Anforderung in der Zukunft bei Auftrag mit Anforderung -> anforderung_zukunft (einheitlich)', async () => {
  const h = await db()
  await h.room()
  const c = await h.click()
  await h.pg.query(`update public.live_rooms set check_requested_at = clock_timestamp() + interval '2 minutes'`)
  assert.deepEqual(await h.finish(c.order).then((f) => [f.state, f.reason]), ['abgelehnt', 'anforderung_zukunft'])
})

// ---- v6.3 (Pruefer B P1/P2/P3, Codex P2/P3 zu 78d26f9) ----
test('v6.3 P1: beantwortete Anforderung mit gueltigen Belegen wird nie erneuert - Klick haengt an, finish reserviert', async () => {
  const h = await db()
  const r0 = new Date(Date.now() - 6 * 60_000).toISOString()
  await h.room({req: r0})
  await h.pg.query(`insert into public.live_check_attempts (market, room_id, creator_id, kind, attempted_at) values ('DE',$1,$2,'neu',$3)`, [ROOM, SEC, r0])
  await h.befund('eligible', {ago: '60 seconds'}); await h.seen(ROOM, '10 seconds')
  assert.equal((await h.decide()).ok, true)
  const n0 = await h.attempts()
  const c = await h.click()
  assert.equal(c.ok, true, JSON.stringify(c))
  assert.equal((await h.order(c.order)).request_kind, 'angehaengt')
  assert.equal(+(await h.req()), +new Date(r0))
  assert.equal(await h.attempts(), n0)
  assert.deepEqual(await h.finish(c.order).then((f) => [f.ok, f.state]), [true, 'erledigt'])
})

test('v6.3 P1: beantwortet ohne ausreichende Belege - Erneuerung erst nach 10 Min. und neuer Sichtung (wie Raster zyklus)', async () => {
  {
    // Antwort 2 Min. alt, Sichtung vor der Anforderung -> gerade_geprueft bis Antwort + 10 Min.
    const h = await db()
    const r0 = new Date(Date.now() - 6 * 60_000).toISOString()
    await h.room({req: r0, ago: '7 minutes'})
    await h.pg.query(`insert into public.live_check_attempts (market, room_id, creator_id, kind, attempted_at) values ('DE',$1,$2,'neu',$3)`, [ROOM, SEC, r0])
    await h.befund('not_eligible', {ago: '2 minutes'})
    await h.seen(ROOM, '30 seconds')
    const c = await h.click()
    assert.deepEqual([c.ok, c.reason], [false, 'gerade_geprueft'], JSON.stringify(c))
    assert.ok(c.retry_in_s > 400 && c.retry_in_s <= 480, String(c.retry_in_s))
    assert.equal(+(await h.req()), +new Date(r0))
  }
  {
    // Antwort 11 Min. alt, Sichtung danach -> zyklus erlaubt
    const h = await db()
    const r0 = new Date(Date.now() - 20 * 60_000).toISOString()
    await h.room({req: r0})
    await h.pg.query(`insert into public.live_check_attempts (market, room_id, creator_id, kind, attempted_at) values ('DE',$1,$2,'neu',$3)`, [ROOM, SEC, r0])
    await h.befund('not_eligible', {ago: '11 minutes'})
    await h.seen(ROOM, '10 seconds')
    const c = await h.click()
    assert.equal(c.ok, true, JSON.stringify(c))
    assert.equal((await h.order(c.order)).request_kind, 'zyklus')
  }
})

test('v6.3 P2: fremde unbeantwortete Anforderung aelter als 21 Min. (Pruefdienst verwirft sie, v6.6 inkl. Sync) -> pruefung_nicht_moeglich, kein Auftrag', async () => {
  const h = await db()
  const r0 = new Date(Date.now() - 22 * 60_000).toISOString()
  await h.room({req: r0})
  const c = await h.click()
  assert.deepEqual([c.ok, c.reason], [false, 'pruefung_nicht_moeglich'], JSON.stringify(c))
  assert.ok(c.retry_in_s > 2180 && c.retry_in_s <= 2280, String(c.retry_in_s))   // v6.6: 22 Min. alt -> 38 Min. bis 60
  assert.equal(+(await h.req()), +new Date(r0))
  assert.equal((await h.pg.query(`select count(*)::int n from public.live_take_orders`)).rows[0].n, 0)
})

test('v6.3 P3: Befund mit Zeit in der Zukunft -> befund_zukunft, keine Anforderung, Wiederholung bleibt', async () => {
  const h = await db()
  const r0 = new Date(Date.now() - 16 * 60_000).toISOString()
  await h.room({req: r0})
  await h.pg.query(`insert into public.live_check_attempts (market, room_id, creator_id, kind, attempted_at) values ('DE',$1,$2,'neu',$3)`, [ROOM, SEC, r0])
  await h.pg.query(`insert into public.live_eligibility_checks (market, creator_id, room_id, result, checked_at, source) values ('DE',$1,$2,'eligible',clock_timestamp() + interval '2 minutes','backstage_pruefdienst')`, [SEC, ROOM])
  const n0 = await h.attempts()
  const c = await h.click()
  assert.deepEqual([c.ok, c.reason], [false, 'befund_zukunft'], JSON.stringify(c))
  assert.equal(await h.attempts(), n0)
})

// Codex P2 (78d26f9): Obergrenzen gegen now() einzeln. Sichtung und Befund liegen jeweils NACH der Anforderung des
// Klicks; nur der geprüfte Wert entsteht nach dem Transaktionsbeginn. Die Obergrenze der Anforderung selbst ist nicht
// einzeln beobachtbar (Sichtung >= Anforderung und Sichtung <= now() schliessen sie schon ein) - gleichwertige Mutation.
for (const name of ['Sichtung', 'Befund']) {
  test('v6.3 Zeitbasis einzeln: nur ' + name + ' nach Transaktionsbeginn -> keine Reservierung (wie live_decide)', async () => {
    const h = await db()
    await h.room({ago: '10 seconds'})
    const c = await h.click()
    await h.pg.query(`select pg_sleep(0.05)`)
    if (name !== 'Befund') await h.befund('eligible')
    if (name !== 'Sichtung') await h.seen()
    await h.pg.exec('begin')
    try {
      await h.pg.query(`select pg_sleep(0.3)`)
      if (name === 'Sichtung') await h.seen(); else await h.befund('eligible')
      const d = (await h.as('authenticated', A, `select public.live_decide($1,'DE',$2,'green',0) r`, [SEC, ROOM]))[0].r
      assert.equal(d.ok, false, JSON.stringify(d))
      const f = await h.finish(c.order)
      assert.notEqual(f.state, 'erledigt', name + ' ' + JSON.stringify(f))
    } finally { await h.pg.exec('rollback') }
    // Gegenprobe ohne Transaktion: dieselben Daten reservieren (der Fall ist sonst gueltig)
    assert.deepEqual(await h.finish(c.order).then((f) => [f.ok, f.state]), [false, 'offen'])
    if (name === 'Sichtung') await h.seen(); else await h.befund('eligible', {source: 'pruefdienst_neu'})
    assert.deepEqual(await h.finish(c.order).then((f) => [f.ok, f.state]), [true, 'erledigt'], name)
  })
}

// ---- v6.4 (Codex P2/P3, Pruefer B P3-1, Pruefer A P3-1 zu 4f8fde1) ----
test('v6.4 Codex P2: wartender Auftrag haengt sich nicht an eine tote fremde Anforderung (> 15 Min.) -> pruefung_nicht_moeglich', async () => {
  const h = await db()
  const c = await budgetWartend(h)
  await h.pg.query(`update public.live_rooms set check_requested_at = now() - interval '22 minutes' where room_id = $1`, [ROOM])
  const before = await h.req()
  const f = await h.finish(c.order)
  assert.deepEqual([f.state, f.reason], ['abgelehnt', 'pruefung_nicht_moeglich'], JSON.stringify(f))
  assert.equal(+(await h.req()), +before)
  assert.equal(await h.attempts(), 30)
})

test('v6.4 Codex P3: Befund in der Zukunft auch ohne bestehende Anforderung -> befund_zukunft, nichts angefordert', async () => {
  const h = await db()
  await h.room()
  await h.pg.query(`insert into public.live_eligibility_checks (market, creator_id, room_id, result, checked_at, source) values ('DE',$1,$2,'eligible',clock_timestamp() + interval '2 minutes','backstage_pruefdienst')`, [SEC, ROOM])
  const c = await h.click()
  assert.deepEqual([c.ok, c.reason], [false, 'befund_zukunft'], JSON.stringify(c))
  assert.equal(await h.req(), null)
  assert.equal(await h.attempts(), 0)
})

test('v6.4 Pruefer B P3-1: Sperrwartezeit verschiebt die 60-Min.-Grenze nicht (Schutz und Zaehlung gegen now())', async () => {
  {
    // fremde unbeantwortete Anforderung 59:59 vor Transaktionsbeginn, 2 s Wartezeit: bleibt geschuetzt
    const h = await db()
    await h.room()
    await h.pg.exec('begin')
    try {
      await h.pg.query(`update public.live_rooms set check_requested_at = now() - interval '59 minutes 59 seconds' where room_id = $1`, [ROOM])
      await h.seen()
      await h.pg.query(`select pg_sleep(2)`)
      const before = await h.req()
      const c = await h.click()
      assert.deepEqual([c.ok, c.reason], [false, 'pruefung_nicht_moeglich'], JSON.stringify(c))
      assert.equal(+(await h.req()), +before)
    } finally { await h.pg.exec('rollback') }
  }
  {
    // 179 Versuche + 1 fremde Anforderung bei -59:59 (anderer Raum), 2 s Wartezeit: Budget voll, kein 181.
    const h = await db()
    await h.room()
    await h.pg.query(`insert into public.live_check_attempts (market, room_id, creator_id, kind, attempted_at)
      select 'DE', (8000 + g)::text, 'c' || g, 'neu', now() - interval '30 minutes' from generate_series(1,179) g`)
    await h.pg.exec('begin')
    try {
      await h.pg.query(`insert into public.live_rooms (market, room_id, creator_id, handle, first_seen_at, status, status_at, in_master, check_requested_at)
        values ('DE','7100','sec_bert','bert', now(), 'live', now(), true, now() - interval '59 minutes 59 seconds')`)
      await h.seen()
      await h.pg.query(`select pg_sleep(2)`)
      const c = await h.click()
      assert.deepEqual([c.ok, c.waiting], [true, 'kein_pruefbudget'], JSON.stringify(c))
      assert.equal((await h.pg.query(`select count(*)::int n from public.live_check_attempts where market='DE'`)).rows[0].n, 179)
    } finally { await h.pg.exec('rollback') }
  }
})

test('v6.4 Pruefer A P3-1: Blockfenster zaehlt eine fremde Anforderung genau an der 9-Min.-Grenze mit (wie Raster .gte)', async () => {
  const h = await db()
  await h.room()
  await h.pg.exec('begin')
  try {
    await h.pg.query(`insert into public.live_check_attempts (market, room_id, creator_id, kind, attempted_at)
      select 'DE', (8000 + g)::text, 'c' || g, 'neu', now() - interval '5 minutes' from generate_series(1,29) g`)
    await h.pg.query(`insert into public.live_rooms (market, room_id, creator_id, handle, first_seen_at, status, status_at, in_master, check_requested_at)
      values ('DE','7100','sec_bert','bert', now(), 'live', now(), true, now() - interval '9 minutes')`)
    await h.seen()
    const c = await h.click()
    assert.deepEqual([c.ok, c.waiting], [true, 'kein_pruefbudget'], JSON.stringify(c))
  } finally { await h.pg.exec('rollback') }
})

test('v6.4 Randfall (Oberchat): Antwort > 10 Min. ohne Sichtung danach erreicht den Klick nicht; gerade_geprueft hat immer retry_in_s > 0', async () => {
  // Antwort 11 Min. alt, letzte Sichtung 12 Min. alt (vor der Antwort): die Klickregel (Sichtung <= 3 Min.) lehnt vorher ab
  const h = await db()
  const r0 = new Date(Date.now() - 20 * 60_000).toISOString()
  await h.room({req: r0, ago: '12 minutes'})
  await h.pg.query(`insert into public.live_check_attempts (market, room_id, creator_id, kind, attempted_at) values ('DE',$1,$2,'neu',$3)`, [ROOM, SEC, r0])
  await h.befund('not_eligible', {ago: '11 minutes'})
  const c = await h.click()
  assert.deepEqual([c.ok, c.reason], [false, 'live_not_fresh'], JSON.stringify(c))
  // jede gerade_geprueft-Antwort nennt eine Wartezeit > 0 (Antwort 9:50 alt -> ca. 10 s)
  const g = await db()
  const r1 = new Date(Date.now() - 15 * 60_000).toISOString()
  await g.room({req: r1, ago: '20 seconds'})
  await g.pg.query(`insert into public.live_check_attempts (market, room_id, creator_id, kind, attempted_at) values ('DE',$1,$2,'neu',$3)`, [ROOM, SEC, r1])
  await g.befund('not_eligible', {ago: '9 minutes 50 seconds'})
  const d = await g.click()
  assert.equal(d.reason, 'gerade_geprueft', JSON.stringify(d))
  assert.ok(d.retry_in_s > 0 && d.retry_in_s <= 15, String(d.retry_in_s))
})

// ---- v6.5 (Codex P2/P3, Pruefer B P2-1/P3, Pruefer A P3 zu 200cd31) ----
test('v6.5 Pruefer B P2-1: angehaengter Auftrag endet, sobald die unbeantwortete Anforderung tot ist (fremd > 15 Min.)', async () => {
  const h = await db()
  await h.room({req: new Date(Date.now() - 14 * 60_000).toISOString()})
  const c = await h.click()
  assert.equal((await h.order(c.order)).request_kind, 'angehaengt')
  // 2 Min. spaeter: Anforderung 16 Min. alt, weiter unbeantwortet
  await h.pg.query(`update public.live_rooms set check_requested_at = check_requested_at - interval '8 minutes'`)
  await h.pg.query(`update public.live_take_orders set request_at = request_at - interval '8 minutes', click_req_at = click_req_at - interval '8 minutes' where id = $1`, [c.order])
  assert.deepEqual(await h.finish(c.order).then((f) => [f.state, f.reason]), ['abgelehnt', 'pruefung_nicht_moeglich'])
})

test('v6.5 Pruefer B P2-1: eigene unbeantwortete Anforderung > 15 Min. mit verbrauchter Wiederholung -> pruefung_nicht_moeglich', async () => {
  const h = await db()
  const r0 = new Date(Date.now() - 14 * 60_000).toISOString()
  await h.room({req: r0})
  await h.pg.query(`insert into public.live_check_attempts (market, room_id, creator_id, kind, attempted_at) values ('DE',$1,$2,'unbeantwortet',$3)`, [ROOM, SEC, r0])
  const c = await h.click()
  assert.equal((await h.order(c.order)).request_kind, 'angehaengt')
  await h.pg.query(`update public.live_check_attempts set attempted_at = attempted_at - interval '8 minutes' where room_id = $1`, [ROOM])
  await h.pg.query(`update public.live_rooms set check_requested_at = check_requested_at - interval '8 minutes'`)
  await h.pg.query(`update public.live_take_orders set request_at = request_at - interval '8 minutes', click_req_at = click_req_at - interval '8 minutes' where id = $1`, [c.order])
  assert.deepEqual(await h.finish(c.order).then((f) => [f.state, f.reason]), ['abgelehnt', 'pruefung_nicht_moeglich'])
})

test('v6.5 Pruefer A/B P3: Befund aus der Sperrwartezeit ist kein Zukunftsbefund (Vergleich gegen die Uhrzeit)', async () => {
  const h = await db()
  await h.room()
  await h.pg.exec('begin')
  try {
    await h.pg.query(`select pg_sleep(0.3)`)
    await h.befund('eligible')                                    // checked_at = clock > now(), aber nicht in der Zukunft
    await h.seen()
    const c = await h.click()
    assert.notEqual(c.reason, 'befund_zukunft', JSON.stringify(c))
  } finally { await h.pg.exec('rollback') }
})

test('v6.5 Codex P2: fremde Anforderung aus der Sperrwartezeit (nach now()) zaehlt im Budget mit', async () => {
  const h = await db()
  await h.room()
  await h.pg.query(`insert into public.live_check_attempts (market, room_id, creator_id, kind, attempted_at)
    select 'DE', (8000 + g)::text, 'c' || g, 'neu', now() - interval '30 minutes' from generate_series(1,179) g`)
  await h.pg.exec('begin')
  try {
    await h.pg.query(`select pg_sleep(0.3)`)
    await h.pg.query(`insert into public.live_rooms (market, room_id, creator_id, handle, first_seen_at, status, status_at, in_master, check_requested_at)
      values ('DE','7100','sec_bert','bert', now(), 'live', now(), true, clock_timestamp())`)
    await h.seen()
    const c = await h.click()
    assert.deepEqual([c.ok, c.waiting], [true, 'kein_pruefbudget'], JSON.stringify(c))
    assert.equal((await h.pg.query(`select count(*)::int n from public.live_check_attempts where market='DE'`)).rows[0].n, 179)
  } finally { await h.pg.exec('rollback') }
})

test('v6.5 Pruefer A/B P3: Nachholweg fordert nur mit frischer Sichtung (<= 6 Min., wie Raster BOARD_ROOM_TTL_MS) an', async () => {
  const h = await db()
  const c = await budgetWartend(h)
  await h.pg.query(`update public.live_rooms set status_at = clock_timestamp() - interval '10 minutes' where room_id = $1`, [ROOM])
  const f = await h.finish(c.order)
  assert.equal(f.state, 'offen', JSON.stringify(f))
  assert.equal(await h.attempts(), 30)
  assert.equal(await h.req(), null)
})

// ---- v6.6 (Codex P2/P3 zu 9685996) ----
test('v6.6 Codex P2: eigene Anforderung > 15 Min., Antwort aus der Sperrwartezeit -> keine neue Anforderung', async () => {
  const h = await db()
  const r0 = new Date(Date.now() - 16 * 60_000).toISOString()
  await h.room({req: r0})
  await h.pg.query(`insert into public.live_check_attempts (market, room_id, creator_id, kind, attempted_at) values ('DE',$1,$2,'neu',$3)`, [ROOM, SEC, r0])
  await h.pg.exec('begin')
  try {
    await h.pg.query(`select pg_sleep(0.3)`)
    await h.befund('eligible')                                    // checked_at = Uhrzeit > now(): gerade eingetroffene Antwort
    await h.seen()
    const c = await h.click()
    assert.equal(await h.attempts(), 1, JSON.stringify(c))         // keine Erneuerung, Wiederholung nicht verbraucht
    assert.equal((await h.req()).toISOString(), r0)
  } finally { await h.pg.exec('rollback') }
})

test('v6.6 Codex P2: fremde Anforderung > 21 Min., Antwort aus der Sperrwartezeit -> kein pruefung_nicht_moeglich', async () => {
  const h = await db()
  const r0 = new Date(Date.now() - 22 * 60_000).toISOString()
  await h.room({req: r0})
  await h.pg.exec('begin')
  try {
    await h.pg.query(`select pg_sleep(0.3)`)
    await h.befund('eligible')
    await h.seen()
    const c = await h.click()
    assert.notEqual(c.reason, 'pruefung_nicht_moeglich', JSON.stringify(c))
    assert.equal((await h.req()).toISOString(), r0)
  } finally { await h.pg.exec('rollback') }
})

test('v6.6 Codex P2: angehaengter Auftrag endet nicht, wenn die Antwort in der Sperrwartezeit eintrifft', async () => {
  const h = await db()
  await h.room({req: new Date(Date.now() - 14 * 60_000).toISOString()})
  const c = await h.click()
  assert.equal((await h.order(c.order)).request_kind, 'angehaengt')
  await h.pg.query(`update public.live_rooms set check_requested_at = check_requested_at - interval '8 minutes'`)
  await h.pg.query(`update public.live_take_orders set request_at = request_at - interval '8 minutes', click_req_at = click_req_at - interval '8 minutes' where id = $1`, [c.order])
  await h.pg.exec('begin')
  try {
    await h.pg.query(`select pg_sleep(0.3)`)
    await h.befund('eligible')
    const f = await h.finish(c.order)
    assert.notEqual(f.reason, 'pruefung_nicht_moeglich', JSON.stringify(f))
    assert.equal(f.state, 'offen', JSON.stringify(f))
  } finally { await h.pg.exec('rollback') }
})

test('v6.6 Codex P3: Nachholweg fordert bei zukuenftiger Sichtung nicht an', async () => {
  const h = await db()
  const c = await budgetWartend(h)
  await h.pg.query(`update public.live_rooms set status_at = now() + interval '1 minute' where room_id = $1`, [ROOM])
  const f = await h.finish(c.order)
  assert.equal(f.state, 'offen', JSON.stringify(f))
  assert.equal(await h.attempts(), 30)
  assert.equal(await h.req(), null)
})

test('v6.6 Codex P3: Nachholweg fordert bei Sichtung genau 6 Min. alt nicht an (BOARD_ROOM_TTL_MS < 360000)', async () => {
  const h = await db()
  const c = await budgetWartend(h)
  await h.pg.exec('begin')
  try {
    await h.pg.query(`update public.live_rooms set status_at = now() - interval '6 minutes' where room_id = $1`, [ROOM])
    const f = await h.finish(c.order)
    assert.equal(f.state, 'offen', JSON.stringify(f))
    assert.equal(await h.attempts(), 30)
    assert.equal(await h.req(), null)
  } finally { await h.pg.exec('rollback') }
})

test('v6.6 Pruefer A P3-3: Nachholweg ohne frische Sichtung meldet eigenen Wartegrund (noch nicht geprueft)', async () => {
  const h = await db()
  const c = await budgetWartend(h)
  await h.pg.query(`update public.live_rooms set status_at = clock_timestamp() - interval '10 minutes' where room_id = $1`, [ROOM])
  assert.deepEqual(await h.finish(c.order).then((f) => [f.state, f.reason]), ['offen', 'wartet_sichtung_fuer_anforderung'])
})

test('v6.6 Pruefer A P3-6: eigene unbeantwortete Anforderung > 15 Min. mit freier Wiederholung -> Auftrag wartet', async () => {
  const h = await db()
  const r0 = new Date(Date.now() - 14 * 60_000).toISOString()
  await h.room({req: r0})
  await h.pg.query(`insert into public.live_check_attempts (market, room_id, creator_id, kind, attempted_at) values ('DE',$1,$2,'neu',$3)`, [ROOM, SEC, r0])
  const c = await h.click()
  assert.equal((await h.order(c.order)).request_kind, 'angehaengt')
  await h.pg.query(`update public.live_check_attempts set attempted_at = attempted_at - interval '8 minutes' where room_id = $1`, [ROOM])
  await h.pg.query(`update public.live_rooms set check_requested_at = check_requested_at - interval '8 minutes'`)
  await h.pg.query(`update public.live_take_orders set request_at = request_at - interval '8 minutes', click_req_at = click_req_at - interval '8 minutes' where id = $1`, [c.order])
  const f = await h.finish(c.order)
  assert.equal(f.state, 'offen', JSON.stringify(f))
  assert.equal(await h.attempts(), 1)
})

test('v6.6 (Oberchat SICHTUNG-1549): Schutzregel wertet eine Zukunftssichtung nicht als neue Sichtung nach der Antwort', async () => {
  const h = await db()
  const r0 = new Date(Date.now() - 20 * 60_000).toISOString()
  await h.room({req: r0})
  await h.pg.query(`insert into public.live_check_attempts (market, room_id, creator_id, kind, attempted_at) values ('DE',$1,$2,'neu',$3)`, [ROOM, SEC, r0])
  await h.befund('eligible', {ago: '12 minutes'})                 // beantwortet, Antwort aelter als ERNEUERN_AB_MS
  await h.pg.query(`update public.live_rooms set status_at = now() + interval '90 seconds' where room_id = $1`, [ROOM])
  const g = (await h.pg.query(`select p_grund from public.live_take_halten('DE',$1,$2,$3::timestamptz,now())`, [ROOM, SEC, r0])).rows[0].p_grund
  assert.equal(g, 'beantwortet')                                   // Zukunftssichtung zaehlt nicht (Raster: s.at <= now)
})

test('v6.6 Pruefer B P2-2: angehaengter Auftrag wartet bis 21 Min. (Antwort kann noch per Sync kommen), dann Ende', async () => {
  const h = await db()
  await h.room({req: new Date(Date.now() - 14 * 60_000).toISOString()})
  const c = await h.click()
  assert.equal((await h.order(c.order)).request_kind, 'angehaengt')
  const schiebe = (iv) => Promise.all([
    h.pg.query(`update public.live_rooms set check_requested_at = check_requested_at - $1::interval`, [iv]),
    h.pg.query(`update public.live_take_orders set request_at = request_at - $2::interval, click_req_at = click_req_at - $2::interval where id = $1`, [c.order, iv])])
  await schiebe('90 seconds')                                      // 15:30
  assert.equal((await h.finish(c.order)).state, 'offen')
  await schiebe('5 minutes')                                       // 20:30
  assert.equal((await h.finish(c.order)).state, 'offen')
  // Antwort trifft spaet ein, gepruefte Zeit 14:40 nach der Anforderung (vor der 15-Min.-Grenze)
  await h.pg.query(`insert into public.live_eligibility_checks (market, creator_id, room_id, result, checked_at, source)
    select 'DE', $1, $2, 'eligible', check_requested_at + interval '14 minutes 40 seconds', 'backstage_pruefdienst' from public.live_rooms where room_id = $2`, [SEC, ROOM])
  const f = await h.finish(c.order)
  assert.notEqual(f.reason, 'pruefung_nicht_moeglich', JSON.stringify(f))
})

test('v6.6 Pruefer B P2-2: fremde unbeantwortete Anforderung 20 Min. alt -> Klick haengt an (noch nicht tot)', async () => {
  const h = await db()
  await h.room({req: new Date(Date.now() - 20 * 60_000).toISOString()})
  const c = await h.click()
  assert.equal(c.ok, true, JSON.stringify(c))
  assert.equal((await h.order(c.order)).request_kind, 'angehaengt')
})

// ---- v6.7 (Codex P3 zu 4333a0d) ----
test('v6.7 Codex P3: Nachholweg prueft das Sichtungsalter gegen die Uhrzeit (Sichtung altert in der Sperrwartezeit)', async () => {
  const h = await db()
  const c = await budgetWartend(h)
  await h.pg.exec('begin')
  try {
    await h.pg.query(`update public.live_rooms set status_at = now() - interval '5 minutes 59 seconds' where room_id = $1`, [ROOM])
    await h.pg.query(`select pg_sleep(2)`)                          // Sichtung ist jetzt ueber 6 Min. alt
    const f = await h.finish(c.order)
    assert.deepEqual([f.state, f.reason], ['offen', 'wartet_sichtung_fuer_anforderung'], JSON.stringify(f))
    assert.equal(await h.attempts(), 30)
    assert.equal(await h.req(), null)
  } finally { await h.pg.exec('rollback') }
})

test('v6.7 Pruefer B P3-1: eigene Anforderung mit verbrauchter Wiederholung 16 Min. -> Klick haengt an, nach 21 Min. pruefung_gesperrt', async () => {
  for (const [min, erwartet] of [[16, 'angehaengt'], [22, 'pruefung_gesperrt']]) {
    const h = await db()
    const r0 = new Date(Date.now() - min * 60_000).toISOString()
    await h.room({req: r0})
    await h.pg.query(`insert into public.live_check_attempts (market, room_id, creator_id, kind, attempted_at) values ('DE',$1,$2,'unbeantwortet',$3)`, [ROOM, SEC, r0])
    const c = await h.click()
    if (erwartet === 'angehaengt') {
      assert.equal(c.ok, true, JSON.stringify(c))
      assert.equal((await h.order(c.order)).request_kind, 'angehaengt')
    } else assert.deepEqual([c.ok, c.reason], [false, 'pruefung_gesperrt'], JSON.stringify(c))
    assert.equal(await h.attempts(), 1)
    assert.equal((await h.req()).toISOString(), r0)
  }
})

test('v6.7 Pruefer B P3-2: neue Antwort aus der Sperrwartezeit -> Klick haengt an statt gerade_geprueft mit ~10 Min.', async () => {
  const h = await db()
  const r0 = new Date(Date.now() - 20 * 60_000).toISOString()
  await h.room({req: r0})                                          // fremd, unter 60 Min.
  await h.befund('eligible', {ago: '12 minutes'})                  // alte Antwort, Beleg nicht mehr frisch
  await h.pg.exec('begin')
  try {
    await h.pg.query(`select pg_sleep(0.3)`)
    await h.befund('eligible')                                     // neue Antwort im Wartefenster
    await h.seen()
    const c = await h.click()
    assert.equal(c.ok, true, JSON.stringify(c))
    assert.equal((await h.order(c.order)).request_kind, 'angehaengt')
    assert.equal((await h.req()).toISOString(), r0)
  } finally { await h.pg.exec('rollback') }
})

test('v6.7 Codex NACHWEIS-1635: Sichtung 359,90 s alt, 250 ms Sperrwartezeit -> Nachholweg fordert nicht an', async () => {
  const h = await db()
  const c = await budgetWartend(h)
  await h.pg.exec('begin')
  try {
    await h.pg.query(`update public.live_rooms set status_at = now() - interval '359.90 seconds' where room_id = $1`, [ROOM])
    await h.pg.query(`select pg_sleep(0.25)`)
    const f = await h.finish(c.order)
    assert.deepEqual([f.state, f.reason], ['offen', 'wartet_sichtung_fuer_anforderung'], JSON.stringify(f))
    assert.equal(await h.attempts(), 30)
  } finally { await h.pg.exec('rollback') }
})

test('v6.7 Pruefer A P3-2: Folge-finish nach dem Anhaengen in Fall c - positiv reserviert, negativ nicht_einladbar', async () => {
  for (const [ergebnis, erwartet] of [['eligible', [true, 'erledigt']], ['not_eligible', [false, 'abgelehnt', 'nicht_einladbar']]]) {
    const h = await db()
    const r0 = new Date(Date.now() - 20 * 60_000).toISOString()
    await h.room({req: r0})                                        // fremd, unter 60 Min.
    await h.befund('eligible', {ago: '12 minutes'})                // alte Antwort, Beleg nicht mehr frisch
    await h.pg.exec('begin')
    let c
    try {
      await h.pg.query(`select pg_sleep(0.3)`)
      await h.befund(ergebnis)                                     // neue Antwort im Wartefenster
      await h.seen()
      c = await h.click()
      await h.pg.exec('commit')
    } catch (e) { await h.pg.exec('rollback'); throw e }
    assert.equal((await h.order(c.order)).request_kind, 'angehaengt', ergebnis)
    const f = await h.finish(c.order)                              // naechste Transaktion: Folge-finish
    const ist = erwartet.length === 2 ? [f.ok, f.state] : [f.ok, f.state, f.reason]
    assert.deepEqual(ist, erwartet, ergebnis + ' ' + JSON.stringify(f))
    assert.equal((await h.decision()) !== undefined, ergebnis === 'eligible', ergebnis)
    // Codex FOLGETEST-1702: wiederholtes finish aendert die Entscheidung nicht, keine neue Pruefanforderung
    const d0 = await h.decision()
    await h.finish(c.order)
    assert.deepEqual(await h.decision(), d0, ergebnis)
    assert.equal(await h.attempts(), 0, ergebnis)
    assert.equal((await h.req()).toISOString(), r0, ergebnis)
  }
})

// ── REGEL-0646 (Bauleitung 25.12., Variante A) ─────────────────────────────────────────────────────────
// "neu" wird von live_decide('green') (0089) nach derselben Kandidatenregel behandelt wie im Klick und Abschluss
// (live_ist_kandidat). Gleichheit heisst auch: dieselben echten Abweisungen. Gepruefte Reihenfolgen: 0089 vor 0088
// und 0088 vor 0089 (Produktionskette 0068/0071/0076-0087, 0089 per git show aus REF89).
const REIHEN = [['89', '88'], ['88', '89']]
const NEU = {inMaster: false, labels: ['neu']}
const X = '00000000-0000-4000-8000-0000000000ff'   // angemeldet, kein Admin, kein Scout-Zugang
const masterZahl = (h) => h.pg.query(`select count(*)::int n from public.live_rooms where in_master`).then((r) => r.rows[0].n)
const fehler = async (p) => { try { await p; return 'kein_fehler' } catch (e) { return /permission denied/.test(e.message) ? 'permission_denied' : /not_allowed/.test(e.message) ? 'not_allowed' : e.message } }

test('REGEL-0646 Positivkontrolle: "neu" ohne Master, frische positive Pruefung, Markt -> Klick und Abschluss reservieren wie live_decide', async () => {
  for (const kette of REIHEN) {
    const h = await db({kette})
    await h.room(NEU)
    const c = await h.click()
    assert.equal(c.ok, true, kette + ' ' + JSON.stringify(c))
    await h.seen(); await h.befund('eligible')
    const d = await h.decide()
    assert.equal(d.ok, true, kette + ' live_decide ' + JSON.stringify(d))
    const f = await h.finish(c.order)
    assert.deepEqual([f.ok, f.state], [true, 'erledigt'], kette + ' ' + JSON.stringify(f))
    assert.equal((await h.decision()).state, 'green')
    assert.equal(await masterZahl(h), 0, kette + ': Masterliste unveraendert')
  }
})

// Abweisungen: [Fall, Vorbereitung vor dem Klick, Klick-Optionen, erwarteter Klickgrund (null = Klick ok),
//               Vorbereitung nach dem Klick (Abschluss), live_decide-Optionen, erwarteter live_decide-Grund,
//               erwarteter Abschluss [state, reason]]
const neuerRaum = (h) => h.room(NEU)
const belegFrisch = async (h) => { await h.seen(); await h.befund('eligible') }
const ABWEISUNG = [
  ['backstage_allein_klick', (h) => h.room({inMaster: false, labels: ['backstage'], req: new Date(Date.now() - 30_000).toISOString()}), {}, 'not_candidate',
    belegFrisch, {}, 'not_candidate', null],
  ['backstage_allein_abschluss', neuerRaum, {}, null,
    async (h) => { await h.pg.query(`update public.live_rooms set labels = '{backstage}'`); await belegFrisch(h) }, {}, 'not_candidate', ['abgelehnt', 'not_candidate']],
  ['eigener_creator_anderer_raum_klick', async (h) => { await h.room(NEU); await h.room({room: '7009', isTeam: true, inMaster: false, ago: '1 hour'}) }, {}, 'not_candidate',
    belegFrisch, {}, 'not_candidate', null],
  ['eigener_creator_fr_klick', async (h) => { await h.room(NEU); await h.room({market: 'FR', room: '4002', isTeam: true, inMaster: false, ago: '1 hour'}) }, {}, 'not_candidate',
    belegFrisch, {}, 'not_candidate', null],
  ['eigener_creator_fr_abschluss', neuerRaum, {}, null,
    async (h) => { await h.room({market: 'FR', room: '4002', isTeam: true, inMaster: false, ago: '1 hour'}); await belegFrisch(h) }, {}, 'not_candidate', ['abgelehnt', 'not_candidate']],
  ['falscher_markt_klick', neuerRaum, {market: 'FR'}, 'room_unknown', belegFrisch, {market: 'FR'}, 'room_unknown', null],
  ['falscher_markt_abschluss', neuerRaum, {}, null,
    async (h) => { await belegFrisch(h); await h.pg.query(`update public.live_rooms set market = 'FR'`) }, {}, 'room_unknown', ['abgelehnt', 'room_unknown']],
  ['beleg_fehlt', neuerRaum, {}, null, (h) => h.seen(), {}, 'check_not_fresh', ['offen', 'wartet']],
  ['beleg_veraltet', neuerRaum, {}, null, async (h) => {
    await belegFrisch(h)
    await h.pg.query(`update public.live_eligibility_checks set checked_at = checked_at - interval '4 minutes'`)
    await h.pg.query(`update public.live_rooms set check_requested_at = check_requested_at - interval '5 minutes'`)
    await h.pg.query(`update public.live_take_orders set request_at = request_at - interval '5 minutes'`) }, {}, 'check_not_fresh', ['abgelehnt', 'beleg_ungueltig']],
  ['beleg_fremd', neuerRaum, {}, null, async (h) => {
    await h.seen(); await h.befund('eligible', {ago: '2 seconds'}); await h.befund('eligible', {roomId: '7002', source: 'pruefdienst_auto'}) },
    {}, 'check_not_fresh', ['offen', 'wartet']],
  ['beleg_negativ', neuerRaum, {}, null, async (h) => { await h.seen(); await h.befund('not_eligible') }, {}, 'check_not_fresh', ['abgelehnt', 'nicht_einladbar']],
  ['live_alt_klick', (h) => h.room({...NEU, ago: '4 minutes', req: new Date(Date.now() - 30_000).toISOString()}), {}, 'live_not_fresh',
    (h) => h.befund('eligible'), {}, 'live_not_fresh', null],
  ['live_alt_abschluss', neuerRaum, {}, null, async (h) => {
    await belegFrisch(h); await h.pg.query(`update public.live_rooms set status_at = now() - interval '4 minutes'`) }, {}, 'live_not_fresh', ['offen', 'wartet_sichtung_fehlt']],
  ['keine_anforderung', neuerRaum, {}, null, async (h) => {
    await belegFrisch(h); await h.pg.query(`update public.live_rooms set check_requested_at = null`) }, {}, 'check_not_requested', ['offen', 'anforderung_unklar']],
]

test('REGEL-0646 Abweisungen: Klick und Abschluss lehnen ab, wo live_decide (0089) ablehnt - beide Reihenfolgen', async () => {
  for (const kette of REIHEN) {
    for (const [name, vor, klickOpt, klickSoll, nach, decOpt, decSoll, finSoll] of ABWEISUNG) {
      const h = await db({kette})
      await vor(h)
      const c = await h.click(A, klickOpt)
      const tag = kette + ' ' + name
      if (klickSoll) assert.deepEqual([c.ok, c.reason], [false, klickSoll], tag + ' Klick ' + JSON.stringify(c))
      else assert.equal(c.ok, true, tag + ' Klick ' + JSON.stringify(c))
      await nach(h)
      const d = await h.decide(decOpt)
      assert.deepEqual([d.ok, d.reason], [false, decSoll], tag + ' live_decide ' + JSON.stringify(d))
      if (finSoll) {
        const f = await h.finish(c.order)
        assert.deepEqual([f.state, f.reason], finSoll, tag + ' Abschluss ' + JSON.stringify(f))
        assert.equal((await h.finish(c.order)).state === 'erledigt', false, tag)
      }
      assert.equal(await h.decision(), undefined, tag + ': keine Reservierung')
      assert.equal(await masterZahl(h), 0, tag + ': Masterliste unveraendert')
    }
  }
})

test('REGEL-0646 fehlende Berechtigung: Nicht-Admin und anon - Klick, Abschluss und live_decide abgewiesen', async () => {
  for (const kette of REIHEN) {
    const h = await db({kette})
    await h.room(NEU)
    assert.equal(await fehler(h.click(X)), 'not_allowed', kette + ' Klick X')
    assert.equal(await fehler(h.as('anon', null, `select public.live_take_click($1,'DE',$2,$3,0)`, [SEC, ROOM, h.start])), 'permission_denied', kette + ' Klick anon')
    const c = await h.click()
    assert.equal(c.ok, true)
    await h.seen(); await h.befund('eligible')
    assert.equal(await fehler(h.finish(c.order, X)), 'not_allowed', kette + ' Abschluss X')
    assert.equal(await fehler(h.as('anon', null, `select public.live_take_finish($1)`, [c.order])), 'permission_denied', kette + ' Abschluss anon')
    assert.equal((await h.finish(c.order, B)).reason, 'not_owner', kette + ' Abschluss fremder Admin')
    // ohne Testtransaktion (decide rollt zurueck; ein Fehler darin wuerde das reset role verdecken), Aufruf wirkt nicht
    const dec = (role, uid) => h.as(role, uid, `select public.live_decide($1,'DE',$2,'green',0)`, [SEC, ROOM])
    assert.equal(await fehler(dec('authenticated', X)), 'not_allowed', kette + ' live_decide X')
    assert.equal(await fehler(dec('anon', null)), 'permission_denied', kette + ' live_decide anon')
    assert.equal(await h.decision(), undefined)
    // Gegenprobe: derselbe Auftrag reserviert fuer den berechtigten Admin
    assert.equal((await h.finish(c.order)).state, 'erledigt', kette)
  }
})

test('REGEL-0646 Reihenfolge: solange live_decide die gemeinsame Regel nicht nutzt, bleibt "neu" auch im Klick/Abschluss not_candidate', async () => {
  // Produktion (Fixture) + 0088 allein, Kette + 0088 allein, und 0089 wieder zurueckgerollt (beide Reihenfolgen)
  for (const opt of [{}, {kette: ['88']}, {kette: ['89', '88', 'r89']}, {kette: ['88', '89', 'r89']}]) {
    const tag = JSON.stringify(opt)
    {
      const h = await db(opt)
      await h.room(NEU)
      assert.equal((await h.click()).reason, 'not_candidate', tag + ' Klick')
      await belegFrisch(h)
      assert.equal((await h.decide()).reason, 'not_candidate', tag + ' live_decide')
    }
    {
      // Abschluss: Klick noch mit Master, danach faellt der Raum aus der Masterliste (nur "neu")
      const h = await db(opt)
      await h.room({inMaster: true, labels: ['neu']})
      const c = await h.click()
      assert.equal(c.ok, true, tag)
      await h.pg.query(`update public.live_rooms set in_master = false`)
      await belegFrisch(h)
      assert.equal((await h.decide()).reason, 'not_candidate', tag + ' live_decide')
      assert.deepEqual(await h.finish(c.order).then((f) => [f.state, f.reason]), ['abgelehnt', 'not_candidate'], tag + ' Abschluss')
      assert.equal(await h.decision(), undefined, tag)
    }
  }
})

test('REGEL-0646 Rechte: live_ist_kandidat und live_take_regel_aktiv fuer anon/authenticated gesperrt', async () => {
  for (const opt of [{}, {kette: ['89', '88']}, {kette: ['88', '89']}]) {
    const h = await db(opt)
    for (const f of [`public.live_ist_kandidat('sec_anna', true, '{}')`, `public.live_take_regel_aktiv()`])
      for (const role of ['anon', 'authenticated'])
        assert.equal(await fehler(h.as(role, A, `select ${f}`)), 'permission_denied', JSON.stringify(opt) + ' ' + f + ' ' + role)
    assert.equal((await h.pg.query(`select public.live_take_regel_aktiv() a`)).rows[0].a, !!opt.kette, JSON.stringify(opt))
  }
})

const kandBlock = (sql) => {
  const a = sql.indexOf('create or replace function public.live_ist_kandidat(')
  const e = sql.indexOf('from public, anon, authenticated;', sql.indexOf('revoke execute on function public.live_ist_kandidat', a))
  assert.ok(a >= 0 && e > a)
  return sql.slice(a, e + 'from public, anon, authenticated;'.length)
}
lade89()

test('REGEL-0646 live_ist_kandidat in 0088 wortgleich zu 0089 (inkl. revoke und Kommentarzeilen, 0089 @ ZOE_0089_REF)', async () => {
  assert.equal(kandBlock(M), kandBlock(M89))
  // Codex P2 zu 7f09680: Fassung mit coalesce (nie NULL)
  assert.match(kandBlock(M), /select coalesce\(/)
  // erste Nutzung erst nach der Definition
  assert.ok(M.indexOf('public.live_ist_kandidat(p_creator_id') > M.indexOf('create or replace function public.live_ist_kandidat('))
})

test('REGEL-0646 Rueckwege in allen vier Kombinationen: Ausgangsstand normiert, live_ist_kandidat bleibt gesperrt', async () => {
  const basis = (await (await db({kette: []})).pg.query(NORM)).rows
  assert.equal(basis.find((r) => r.proname === 'live_decide').h, 'f00809b75e5f2d41d1495134bf394c41')
  for (const ein of REIHEN) {
    for (const zur of [['r88', 'r89'], ['r89', 'r88']]) {
      const tag = ein.join('>') + ' / ' + zur.join('>')
      const h = await db({kette: [...ein, ...zur]})
      assert.deepEqual((await h.pg.query(NORM)).rows, basis, tag)
      assert.deepEqual((await h.pg.query(`select proname from pg_proc where proname like 'live_take%'`)).rows, [], tag)
      const r = (await h.pg.query(`select to_regclass('public.live_take_orders') o, to_regclass('public.portal_scout_access') s,
        to_regprocedure('public.live_ist_kandidat(text,boolean,text[])')::text k`)).rows[0]
      assert.deepEqual(r, {o: null, s: null, k: 'live_ist_kandidat(text,boolean,text[])'}, tag)
      for (const role of ['anon', 'authenticated'])
        assert.equal(await fehler(h.as(role, A, `select public.live_ist_kandidat('x', true, '{}')`)), 'permission_denied', tag + ' ' + role)
    }
  }
})

// ── Codex P1 zu 7f09680/6d28f7f: live_take_regel_aktiv erkennt nur bekannte 0089-Fassungen (exakt, fail-closed) ──
const DEF = `select pg_get_functiondef('public.live_decide(text,text,text,text,integer)'::regprocedure) d`
const AUFRUF = `if not public.live_ist_kandidat(p_creator_id, r.in_master, r.labels) then return jsonb_build_object('ok', false, 'reason', 'not_candidate'); end if;`
const aktiv = (h) => h.pg.query(`select public.live_take_regel_aktiv() a`).then((r) => r.rows[0].a)
// live_decide umschreiben (nur Testdatenbank): Text nach dem ersten "begin" der Funktion einfuegen bzw. ersetzen
const umschreiben = async (h, f) => {
  const d = (await h.pg.query(DEF)).rows[0].d
  const neu = f(d)
  assert.notEqual(neu, d)
  await h.pg.exec(neu)
}
const nachBegin = (zusatz) => (d) => d.replace(/\nbegin\n/, '\nbegin\n' + zusatz + '\n')
// "neu" im Abschluss: Klick noch mit Master, dann nur "neu" (Codex-Reproduktion)
const neuImAbschluss = async (h, tag) => {
  await h.room({inMaster: true, labels: ['neu']})
  const c = await h.click()
  assert.equal(c.ok, true, tag)
  await h.pg.query(`update public.live_rooms set in_master = false`)
  await h.seen(); await h.befund('eligible')
  return c
}

test('Codex P1: alte live_decide, auch mit Aufruf in Blockkommentar, Zeichenkette oder totem Code -> regel_aktiv false, kein "neu"', async () => {
  const VARIANTEN = {
    ohne: null,
    blockkommentar: nachBegin('  /* ' + AUFRUF + ' */'),
    zeichenkette: nachBegin(`  perform '${AUFRUF.replace(/'/g, "''")}';`),
    toter_code: nachBegin('  if false then ' + AUFRUF + ' end if;'),
  }
  for (const opt of [{}, {kette: ['88']}]) {
    for (const [name, f] of Object.entries(VARIANTEN)) {
      const tag = JSON.stringify(opt) + ' ' + name
      const h = await db(opt)
      if (f) await umschreiben(h, f)
      assert.equal(await aktiv(h), false, tag)
      const c = await neuImAbschluss(h, tag)
      assert.equal((await h.decide()).reason, 'not_candidate', tag + ' live_decide')
      assert.deepEqual(await h.finish(c.order).then((x) => [x.state, x.reason]), ['abgelehnt', 'not_candidate'], tag + ' Abschluss')
      assert.equal(await h.decision(), undefined, tag)
    }
  }
})

// Codex P1 zu 6d28f7f: KEINE Kommentar-Normierung mehr. Verglichen wird md5(prosrc ohne CR) gegen eine feste Liste,
// dazu exakt security definer, search_path, Sprache, Rueckgabetyp und Eigentuemer. Jede Textaenderung -> false.
const LDSIG = 'public.live_decide(text,text,text,text,integer)'
const LD = `'public.live_decide(text,text,text,text,integer)'::regprocedure`
test('Codex P1 (6d28f7f): 0089-live_decide unveraendert -> true (beide Reihenfolgen), nur CR -> true', async () => {
  for (const kette of REIHEN) assert.equal(await aktiv(await db({kette})), true, String(kette))
  const h = await db({kette: ['89', '88']})
  await umschreiben(h, (d) => d.replace(/\n/g, '\r\n'))
  assert.equal(await aktiv(h), true, 'nur CR (Einspielen aus CRLF-Datei)')
})

test('Codex P1 (6d28f7f): jede Textaenderung an live_decide -> false und kein "neu" (Gegenbeispiel gr/* Hinweis */een)', async () => {
  const GEAENDERT = {
    // Codex-Gegenbeispiel: Zeichenkette mit "Kommentar" - live_decide('green') lehnt dann mit bad_request ab
    gegenbeispiel_green: (d) => d.replaceAll(`'green'`, `'gr/* Hinweis */een'`),
    nur_blockkommentar: nachBegin('  /* nur Hinweis */'),
    nur_zeilenkommentar: nachBegin('  -- nur Hinweis'),
    nur_leerraum: nachBegin('  '),
    token_ohne_trennung: (d) => d.replace('if not public.live_ist_kandidat(', 'if/*x*/not public.live_ist_kandidat('),
    master_fest: (d) => d.replace('public.live_ist_kandidat(p_creator_id, r.in_master, r.labels)', 'public.live_ist_kandidat(p_creator_id, true, r.labels)'),
    zeile_tot: (d) => d.replace('if not public.live_ist_kandidat(p_creator_id, r.in_master, r.labels) then', 'if false and not public.live_ist_kandidat(p_creator_id, r.in_master, r.labels) then'),
    zeile_kommentiert: (d) => d.replace('if not public.live_ist_kandidat(p_creator_id, r.in_master, r.labels) then', 'if not r.in_master then /* public.live_ist_kandidat(p_creator_id, r.in_master, r.labels) */'),
  }
  for (const [name, f] of Object.entries(GEAENDERT)) {
    const h = await db({kette: ['89', '88']})
    await umschreiben(h, f)
    assert.equal(await aktiv(h), false, name)
    const c = await neuImAbschluss(h, name)
    // Ob die geaenderte live_decide "neu" annimmt, haengt von der Aenderung ab (Kommentar/Leerraum, Master fest, tote
    // Zeile: ja; Gegenbeispiel und Master-Zeile: nein). 0088 lehnt in JEDEM Fall ab (strenger, nie schwaecher).
    const nimmtAn = !['gegenbeispiel_green', 'zeile_kommentiert'].includes(name)
    const d = await h.decide()
    assert.equal(d.ok, nimmtAn, name + ' live_decide ' + JSON.stringify(d))
    if (name === 'gegenbeispiel_green') assert.equal(d.reason, 'bad_request', name)
    assert.deepEqual(await h.finish(c.order).then((x) => [x.state, x.reason]), ['abgelehnt', 'not_candidate'], name + ' Abschluss')
    assert.equal(await h.decision(), undefined, name + ': keine Reservierung')
  }
})

test('Codex P1 (6d28f7f): gleicher Rumpf, aber security invoker, anderer search_path, anderer Eigentuemer oder volatile -> false', async () => {
  const AENDERUNG = {
    invoker: `alter function ${LDSIG} security invoker`,
    search_path_umgedreht: `alter function ${LDSIG} set search_path = public, pg_catalog`,
    search_path_weg: `alter function ${LDSIG} reset search_path`,
    eigentuemer: `create role fremd_owner; alter function ${LDSIG} owner to fremd_owner`,
    stable: `alter function ${LDSIG} stable`,
  }
  for (const [name, sql] of Object.entries(AENDERUNG)) {
    const h = await db({kette: ['89', '88']})
    const vor = (await h.pg.query(`select md5(prosrc) m from pg_proc where oid = ${LD}`)).rows[0].m
    await h.pg.exec(sql)
    assert.equal((await h.pg.query(`select md5(prosrc) m from pg_proc where oid = ${LD}`)).rows[0].m, vor, name + ': Rumpf gleich')
    assert.equal(await aktiv(h), false, name)
  }
})

test('Codex P1 (6d28f7f): zurueckgerollt -> false; live_take_norm_md5 gibt es nicht mehr; Liste enthaelt den PGlite-Wert', async () => {
  for (const kette of [['89', '88', 'r89'], ['88', '89', 'r89']]) assert.equal(await aktiv(await db({kette})), false, String(kette))
  const h = await db({kette: ['89', '88']})
  assert.equal((await h.pg.query(`select to_regprocedure('public.live_take_norm_md5(text)') f`)).rows[0].f, null)
  assert.doesNotMatch(M, /live_take_norm_md5|regexp_replace\(p\.prosrc/)
  const n = (await h.pg.query(`select md5(replace(prosrc, chr(13), '')) n from pg_proc where oid = ${LD}`)).rows[0].n
  assert.ok(M.includes(`'${n}'`), 'md5(prosrc) der 0089-live_decide (PGlite) fehlt in der Liste: ' + n)
})

// ── Codex P2 zu 7f09680: labels mit NULL-Element / NULL ───────────────────────────────────────────────
test('Codex P2: labels mit NULL-Element - Klick und Abschluss wie live_decide, nie NULL', async () => {
  // Funktion direkt: nie NULL
  {
    const h = await db({kette: ['89', '88']})
    const q = (sql) => h.pg.query(sql).then((r) => r.rows[0].k)
    assert.equal(await q(`select public.live_ist_kandidat('x', false, array['backstage', null]) k`), false)
    assert.equal(await q(`select public.live_ist_kandidat('x', false, null) k`), false)
    assert.equal(await q(`select public.live_ist_kandidat('x', null, null) k`), false)
    assert.equal(await q(`select public.live_ist_kandidat('x', false, array['neu', null]) k`), true)
    // labels NULL ist in live_rooms nicht moeglich (not null)
    await assert.rejects(h.room({labels: null, inMaster: false}).then(() => h.pg.query(`update public.live_rooms set labels = null`)), /null value/)
  }
  for (const kette of REIHEN) {
    const decideFix = true   // 0088 und 0089 tragen dieselbe korrigierte Fassung
    for (const [labels, soll] of [[['backstage', null], 'nein'], [[null], 'nein'], [['neu', null], 'ja']]) {
      const tag = kette + ' ' + JSON.stringify(labels)
      {
        const h = await db({kette})
        await h.room({inMaster: false, labels, req: new Date(Date.now() - 30_000).toISOString()})
        await h.seen(); await h.befund('eligible')
        const c = await h.click()
        const d = await h.decide()
        if (soll === 'nein') {
          assert.deepEqual([c.ok, c.reason], [false, 'not_candidate'], tag + ' Klick')
          if (decideFix) assert.equal(d.reason, 'not_candidate', tag + ' live_decide')
        } else {
          assert.equal(c.ok, true, tag + ' Klick')
          assert.equal(d.ok, true, tag + ' live_decide')
        }
      }
      {
        const h = await db({kette})
        await h.room({inMaster: true, labels: ['neu']})
        const c = await h.click()
        await h.pg.query(`update public.live_rooms set in_master = false, labels = $1`, [labels])
        await h.seen(); await h.befund('eligible')
        const d = await h.decide()
        const f = await h.finish(c.order)
        if (soll === 'nein') {
          assert.deepEqual([f.state, f.reason], ['abgelehnt', 'not_candidate'], tag + ' Abschluss')
          if (decideFix) assert.equal(d.reason, 'not_candidate', tag + ' live_decide')
          assert.equal(await h.decision(), undefined, tag)
        } else {
          assert.equal(d.ok, true, tag + ' live_decide')
          assert.equal(f.state, 'erledigt', tag + ' Abschluss')
        }
      }
    }
  }
})
