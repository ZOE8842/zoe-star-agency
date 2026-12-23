// B1 · ENTWURF 0088 (manueller Klick als gebundener Auftrag, Variante B) in einer ISOLIERTEN
// Testdatenbank (PGlite, im Arbeitsspeicher). Keine Verbindung zu Supabase. Nichts wird eingespielt.
// Aufruf: node --test tests/b1-klick-0088-db.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'

const M = readFileSync(new URL('../supabase/entwurf/0088_live_take_orders_ENTWURF.sql', import.meta.url), 'utf8').replace(/\r\n/g, '\n')   // Zeilenenden unabhaengig von autocrlf
const BACK = readFileSync(new URL('../supabase/entwurf/0088_rueckweg_ENTWURF.sql', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const A = '00000000-0000-4000-8000-00000000000a'   // Admin Nesip
const B = '00000000-0000-4000-8000-00000000000b'   // zweiter Admin
const SEC = 'sec_anna', ROOM = '7001'

// Bestand wie in Produktion (nur die Spalten, die 0088 nutzt; Constraints laut pg_constraint 23.12.)
const BASE = `
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
  create function public.portal_is_allowed_admin() returns boolean language sql stable as
    $$ select coalesce(auth.uid()::text = any(string_to_array(coalesce(current_setting('test.admins', true), ''), ',')), false) $$;
  create function public.live_lock_creator(p text) returns void language sql as $$ select pg_advisory_xact_lock(hashtext(p)) $$;
  create table public.live_rooms (id uuid primary key default gen_random_uuid(), market text not null, room_id text not null,
    creator_id text, handle text not null, started_at timestamptz, first_seen_at timestamptz not null, status text not null,
    status_at timestamptz not null, in_master boolean not null default true, is_team boolean not null default false,
    check_requested_at timestamptz, unique (market, room_id));
  create table public.live_decisions (creator_id text primary key, handle text not null, market text not null, room_id text,
    room_started_at timestamptz, state text not null check (state in ('green','red','withdrawn')), version integer not null check (version >= 1),
    checked_at timestamptz, decided_by uuid, decided_at timestamptz not null, check (state <> 'green' or checked_at is not null));
  create table public.live_decision_log (id bigint generated always as identity primary key, creator_id text, version integer, state text,
    market text, room_id text, checked_at timestamptz, decided_by uuid, unique (creator_id, version));
  create table public.live_eligibility_checks (id bigint generated always as identity primary key, market text not null, creator_id text not null,
    handle text, room_id text, result text not null check (result in ('eligible','not_eligible','unknown','error')), checked_at timestamptz not null,
    source text not null check (source ~ '^[a-z0-9_]{2,40}$'), reason text, created_at timestamptz not null default now(),
    unique (market, creator_id, source, checked_at));
  create table public.live_personal_hides (user_id uuid not null, creator_id text not null, market text, handle text,
    primary key (user_id, creator_id));
  grant usage on schema auth to anon, authenticated; grant usage on schema public to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated;
  grant execute on function public.portal_is_allowed_admin() to anon, authenticated;
`

async function db({rule = 'streng'} = {}) {
  const pg = new PGlite()
  await pg.exec(BASE)
  await pg.exec(M)
  if (rule !== 'streng') await pg.exec(`create or replace function public.live_take_live_rule() returns text language sql immutable as $$ select '${rule}'::text $$`)
  await pg.query(`select set_config('test.admins', $1, false)`, [A + ',' + B])
  const as = async (role, uid, sql, params = []) => {
    await pg.query(`select set_config('test.uid', $1, false)`, [uid ?? ''])
    await pg.exec(`set role ${role}`)
    try { return (await pg.query(sql, params)).rows }
    finally { await pg.exec('reset role') }
  }
  const start = Date.parse('2026-12-23T08:00:00Z')
  const room = (over = {}) => pg.query(`insert into public.live_rooms (market, room_id, creator_id, handle, started_at, first_seen_at, status, status_at, in_master, is_team)
    values ($1,$2,$3,$4,$5,$5,$6,now() - $9::interval,$7,$8)`,
    [over.market ?? 'DE', over.room ?? ROOM, over.creator ?? SEC, over.handle ?? 'anna', new Date(over.start ?? start).toISOString(),
     over.status ?? 'live', over.inMaster ?? true, over.isTeam ?? false, over.ago ?? '30 seconds'])
  const click = (uid = A, o = {}) => as('authenticated', uid, `select public.live_take_click($1,$2,$3,$4,$5) r`,
    [o.creator ?? SEC, o.market ?? 'DE', o.room ?? ROOM, o.session ?? start, o.version ?? 0]).then((r) => r[0].r)
  const finish = (id, uid = A) => as('authenticated', uid, `select public.live_take_finish($1) r`, [id]).then((r) => r[0].r)
  const report = (id, result = 'eligible', o = {}) => as('service_role', null,
    `select public.live_take_report($1,$2,now(),$3,'pruefdienst_de',null) r`, [id, result, o.room ?? ROOM]).then((r) => r[0].r)
  const auto = (result, ago = '5 seconds') => pg.query(`insert into public.live_eligibility_checks (market, creator_id, room_id, result, checked_at, source)
    values ('DE',$1,$2,$3, now() - $4::interval, 'pruefdienst_auto')`, [SEC, ROOM, result, ago])
  const order = (id) => pg.query(`select * from public.live_take_orders where id = $1`, [id]).then((r) => r.rows[0])
  const decision = () => pg.query(`select * from public.live_decisions where creator_id = $1`, [SEC]).then((r) => r.rows[0])
  // Klickzeit kuenstlich in die Vergangenheit legen (now() ist in PGlite nicht steuerbar)
  const age = (id, interval) => pg.query(`update public.live_take_orders set clicked_at = clicked_at - $2::interval, expires_at = expires_at - $2::interval where id = $1`, [id, interval])
  // neue Sichtung des geklickten Raums nach dem Klick (Regel 'streng' verlangt sie, Codex 0800-1)
  const seen = (roomId = ROOM) => pg.query(`update public.live_rooms set status_at = clock_timestamp() where room_id = $1`, [roomId])
  return {pg, as, room, click, finish, report, auto, order, decision, age, start, seen}
}

test('Rechte: anon und Nicht-Admin duerfen nichts, Pruefdienst-Funktionen nur service_role', async () => {
  const {as, room, click} = await db()
  await room()
  await assert.rejects(as('anon', null, `select public.live_take_click('sec_anna','DE','7001',0,0)`), /permission denied/)
  await assert.rejects(as('authenticated', '00000000-0000-4000-8000-0000000000ff', `select public.live_take_click('sec_anna','DE','7001',0,0)`), /not_allowed/)
  await assert.rejects(as('authenticated', A, `select * from public.live_take_open('DE')`), /permission denied/)
  await assert.rejects(as('authenticated', A, `select public.live_take_report(1,'eligible',now(),'7001','x1',null)`), /permission denied/)
  await assert.rejects(as('authenticated', A, `select * from public.live_take_orders`), /permission denied/)
  assert.equal((await click()).ok, true)
})

test('Gluecksfall: Klick, Ergebnis genau dieses Auftrags, Abschluss reserviert einmal (Replay ohne Wirkung)', async () => {
  const t = await db()
  await t.room()
  const c = await t.click()
  await t.seen()
  assert.equal((await t.finish(c.order)).reason, 'wartet')
  assert.equal((await t.as('service_role', null, `select * from public.live_take_open('DE')`)).length, 1)
  assert.equal(await t.report(c.order), 'ok')
  assert.equal(await t.report(c.order), 'ok')                 // weitere Meldung erlaubt (Befundhistorie)
  const f = await t.finish(c.order)
  assert.deepEqual([f.ok, f.state, f.version], [true, 'erledigt', 1])
  assert.equal((await t.decision()).decided_by, A)
  const again = await t.finish(c.order)                      // Replay
  assert.deepEqual([again.ok, again.state], [false, 'erledigt'])
  assert.equal((await t.pg.query(`select count(*)::int n from public.live_decision_log`)).rows[0].n, 1)
})

test('Doppel-Tab: gleicher Klick liefert denselben Auftrag, Frist wird NICHT erneuert', async () => {
  const t = await db()
  await t.room()
  const a = await t.click()
  await t.age(a.order, '2 minutes')
  const before = (await t.order(a.order)).expires_at
  const b = await t.click()
  assert.deepEqual([b.order, b.reused], [a.order, true])
  assert.equal((await t.order(a.order)).expires_at.getTime(), before.getTime())
})

test('automatische Pruefung (ohne Auftrags-ID) erledigt den Auftrag nicht', async () => {
  const t = await db()
  await t.room()
  const c = await t.click()
  await t.seen()
  await t.auto('eligible')
  assert.equal((await t.finish(c.order)).reason, 'wartet')
  assert.equal(await t.decision(), undefined)
})

test('negativer bzw. widersprechender Befund nach dem Klick beendet (auch aus automatischer Pruefung)', async () => {
  for (const kind of ['manuell', 'auto']) {
    const t = await db()
    await t.room()
    const c = await t.click()
    if (kind === 'manuell') await t.report(c.order, 'not_eligible')
    else { await t.report(c.order, 'eligible'); await t.auto('not_eligible', '0 seconds') }
    const f = await t.finish(c.order)
    assert.deepEqual([f.ok, f.state, f.reason], [false, 'abgelehnt', 'negativ'], kind)
    assert.equal(await t.decision(), undefined, kind)
  }
})

test('Frist ab Klick: abgelaufen sichtbar, Ergebnis danach wird nicht mehr angenommen', async () => {
  const t = await db()
  await t.room()
  const c = await t.click()
  await t.age(c.order, '16 minutes')
  assert.equal(await t.report(c.order), 'stored_closed')   // gespeichert (Befundhistorie), erledigt aber nichts
  const f = await t.finish(c.order)
  assert.deepEqual([f.state, f.reason], ['abgelaufen', 'frist'])
})

test('Abbruch: danach keine automatische Reservierung', async () => {
  const t = await db()
  await t.room()
  const c = await t.click()
  assert.equal((await t.as('authenticated', A, `select public.live_take_cancel($1) r`, [c.order]))[0].r.ok, true)
  assert.equal(await t.report(c.order), 'stored_closed')
  assert.equal((await t.finish(c.order)).state, 'abgebrochen')
  assert.equal(await t.decision(), undefined)
})

test('Bindung: falscher Markt, falscher Raum, andere Sitzung, alte Version, LIVE beim Klick nicht frisch', async () => {
  const t = await db()
  await t.room()
  assert.equal((await t.click(A, {market: 'FR'})).reason, 'room_unknown')
  assert.equal((await t.click(A, {room: '7002'})).reason, 'room_unknown')
  assert.equal((await t.click(A, {session: t.start + 1})).reason, 'session_changed')
  assert.equal((await t.click(A, {version: 3})).reason, 'version_conflict')
  await t.pg.query(`update public.live_rooms set status_at = now() - interval '4 minutes'`)
  assert.equal((await t.click()).reason, 'live_not_fresh')
  // Ergebnis fuer einen anderen Raum wird nicht zugeordnet
  await t.pg.query(`update public.live_rooms set status_at = now()`)
  const c = await t.click()
  assert.equal(await t.report(c.order, 'eligible', {room: '7002'}), 'wrong_room')
})

test('nach dem Klick: Ende, Sitzungswechsel, anderer Raum, Teamwechsel, Fremdreservierung stoppen', async () => {
  const cases = {
    ended: (t) => t.pg.query(`update public.live_rooms set status = 'ended'`),
    session_changed: (t) => t.pg.query(`update public.live_rooms set started_at = started_at + interval '1 minute'`),
    anderer_raum: (t) => t.room({room: '7009', ago: '0 seconds'}),
    not_candidate: (t) => t.room({room: '7010', creator: SEC, market: 'FR', isTeam: true}),
    version_conflict: (t) => t.pg.query(`insert into public.live_decisions values ($1,'anna','DE','7001',now(),'green',1,now(),$2,now())`, [SEC, B]),
  }
  for (const [reason, change] of Object.entries(cases)) {
    const t = await db()
    await t.room()
    const c = await t.click()
    await t.report(c.order)
    await change(t)
    const f = await t.finish(c.order)
    assert.deepEqual([f.ok, f.state, f.reason], [false, 'abgelehnt', reason], reason)
  }
})

test('LIVE-Regel: streng verlangt frische Sichtung auch beim Abschluss, beim_klick (Variante B) nicht; altes Pruefergebnis nie', async () => {
  const s = await db()
  await s.room()
  const e = await s.click()
  await s.report(e.order)
  await s.pg.query(`update public.live_rooms set status_at = now() - interval '12 minutes'`)   // keine neue Sichtung
  assert.deepEqual(await s.finish(e.order), {ok: false, state: 'offen', reason: 'live_nicht_frisch'})
  assert.equal(await s.decision(), undefined)
  await s.pg.query(`update public.live_rooms set status_at = now()`)                          // neue Sichtung
  assert.equal((await s.finish(e.order)).ok, true)
  const t = await db({rule: 'beim_klick'})
  await t.room()
  const c = await t.click()
  await t.report(c.order)
  await t.pg.query(`update public.live_rooms set status_at = now() - interval '12 minutes'`)
  assert.equal((await t.finish(c.order)).ok, true)
  const u = await db()
  await u.room()
  const d = await u.click()
  await u.report(d.order)
  await u.pg.query(`update public.live_take_results set checked_at = now() - interval '4 minutes'`)
  await u.pg.query(`update public.live_take_orders set clicked_at = clicked_at - interval '5 minutes'`)
  // Pruefer-P2 (6d28d6d): altes Ergebnis schliesst nicht, Auftrag bleibt offen und wird erneut zur Pruefung geliefert
  assert.deepEqual({...(await u.finish(d.order))}, {ok: false, state: 'offen', reason: 'beleg_alt'})
  const open = await u.as('service_role', null, `select * from public.live_take_open('DE')`)
  assert.deepEqual(open.map((x) => [Number(x.order_id), x.needs_check]), [[d.order, true]])
  await u.seen()
  assert.equal(await u.report(d.order), 'ok')
  assert.equal((await u.finish(d.order)).ok, true)
})

test('fremder Admin kann Auftrag weder abschliessen noch abbrechen; neuer Klick ersetzt eigenen alten Auftrag', async () => {
  const t = await db()
  await t.room()
  const c = await t.click()
  assert.equal((await t.finish(c.order, B)).reason, 'not_owner')
  assert.equal((await t.as('authenticated', B, `select public.live_take_cancel($1) r`, [c.order]))[0].r.ok, false)
  await t.pg.query(`update public.live_rooms set started_at = started_at + interval '1 minute', first_seen_at = first_seen_at + interval '1 minute'`)
  const n = await t.click(A, {session: t.start + 60000})
  assert.notEqual(n.order, c.order)
  assert.deepEqual([(await t.order(c.order)).state, (await t.order(c.order)).reason], ['abgebrochen', 'neuer_klick'])
})

test('Rueckweg entfernt alle neuen Objekte, Bestand bleibt', async () => {
  const t = await db()
  await t.room()
  const c = await t.click()
  await t.seen()
  await t.report(c.order)
  await t.finish(c.order)
  await t.pg.exec(BACK)
  const left = await t.pg.query(`select count(*)::int n from pg_proc where proname like 'live_take%'`)
  assert.equal(left.rows[0].n, 0)
  assert.equal((await t.pg.query(`select to_regclass('public.live_take_orders') r`)).rows[0].r, null)
  assert.equal((await t.pg.query(`select to_regclass('public.live_take_results') r`)).rows[0].r, null)
  assert.equal((await t.decision()).state, 'green')                        // gesetzte Reservierung bleibt
  const cols = await t.pg.query(`select count(*)::int n from information_schema.columns where table_name = 'live_eligibility_checks'`)
  assert.equal(cols.rows[0].n, 10)                                          // Bestandstabelle unveraendert
})

test('Codex-P1: spaeterer Negativbefund nach positivem Ergebnis geht nicht verloren', async () => {
  const t = await db()
  await t.room()
  const c = await t.click()
  assert.equal(await t.report(c.order, 'eligible'), 'ok')
  assert.equal(await t.report(c.order, 'not_eligible'), 'ok')
  const f = await t.finish(c.order)
  assert.deepEqual([f.ok, f.state, f.reason], [false, 'abgelehnt', 'negativ'])
  assert.equal(await t.decision(), undefined)
})

test('Codex-P1: Negativbefund aus dem Auftrag eines anderen Admins beendet ebenfalls', async () => {
  const t = await db()
  await t.room()
  const a = await t.click(A)
  const b = await t.click(B)
  await t.report(a.order, 'eligible')
  await t.report(b.order, 'not_eligible')
  assert.equal((await t.finish(a.order)).reason, 'negativ')
})

test('Codex-P2: gleiches Ergebnis automatisch und manuell (gleiche Quelle, gleicher Zeitpunkt) ohne Konflikt', async () => {
  const t = await db()
  await t.room()
  const c = await t.click()
  await t.seen()
  const at = (await t.pg.query(`select clock_timestamp() t`)).rows[0].t
  await t.pg.query(`insert into public.live_eligibility_checks (market, creator_id, room_id, result, checked_at, source)
    values ('DE',$1,$2,'eligible',$3,'pruefdienst_de')`, [SEC, ROOM, at])
  const r = await t.as('service_role', null, `select public.live_take_report($1,'eligible',$2,$3,'pruefdienst_de',null) r`, [c.order, at, ROOM])
  assert.equal(r[0].r, 'ok')
  const d = await t.click(B)
  const r2 = await t.as('service_role', null, `select public.live_take_report($1,'eligible',clock_timestamp(),$2,'pruefdienst_de',null) r`, [d.order, ROOM])
  assert.equal(r2[0].r, 'ok')                                              // zweiter Auftrag, gleicher Befund
  assert.equal((await t.finish(c.order)).ok, true)
})

test('Codex-P1/P2 (statisch): Sperrreihenfolge Creator vor Auftrag, Zeit nach Sperre', () => {
  for (const fn of ['live_take_finish', 'live_take_report']) {
    const body = M.slice(M.indexOf('function public.' + fn + '('), M.indexOf('$$;', M.indexOf('function public.' + fn + '(')))
    const lock = body.indexOf('perform public.live_lock_creator(v_creator);')
    assert.ok(lock > 0 && lock < body.indexOf('for update'), fn)
    assert.ok(body.indexOf('v_now := clock_timestamp();') > lock, fn)
    assert.doesNotMatch(body, /v_now timestamptz := now\(\)/, fn)
  }
  // Standard ist die strenge LIVE-Regel (keine stillschweigende Lockerung)
  assert.match(M, /live_take_live_rule\(\) returns text\s+language sql immutable set search_path to 'pg_catalog' as \$\$ select 'streng'::text \$\$/)
})

test('Codex-P1 (3c0a3eb): verspaeteter Negativbefund eines abgebrochenen Auftrags beendet den parallelen Auftrag', async () => {
  const t = await db()
  await t.room()
  const a = await t.click(A)
  const b = await t.click(B)
  const at = (await t.pg.query(`select clock_timestamp() t`)).rows[0].t   // Befund vor dem Abbruch erhoben
  await t.report(a.order, 'eligible')
  await t.as('authenticated', B, `select public.live_take_cancel($1)`, [b.order])
  const r = await t.as('service_role', null, `select public.live_take_report($1,'not_eligible',$2,$3,'pruefdienst_de',null) r`, [b.order, at, ROOM])
  assert.equal(r[0].r, 'stored_closed')
  assert.equal((await t.finish(a.order)).reason, 'negativ')
  assert.equal(await t.decision(), undefined)
})

test('Codex-P2 (3c0a3eb, statisch): Aufraeumen beim Klick nur fuer den gesperrten Creator, Zeit nach den Sperren', () => {
  const body = M.slice(M.indexOf('function public.live_take_click('), M.indexOf('$$;', M.indexOf('function public.live_take_click(')))
  assert.match(body, /where user_id = v_uid and creator_id = p_creator_id and state = 'offen' and expires_at <= clock_timestamp\(\);/)
  assert.ok(body.lastIndexOf('v_now := clock_timestamp();') > body.indexOf("state = 'offen' for update;"))
})

test('Sichtung beim Klick zwischen 3 und 15 Min. alt: kein Auftrag, Grund live_not_fresh; Frist ist ein benannter Wert', async () => {
  for (const age of ['3 minutes 30 seconds', '10 minutes', '14 minutes 59 seconds']) {
    const t = await db()
    await t.room({ago: age})
    const r = await t.click()
    assert.deepEqual({...r}, {ok: false, reason: 'live_not_fresh'}, age)
    assert.equal((await t.pg.query(`select count(*)::int n from public.live_take_orders`)).rows[0].n, 0, age)
  }
  assert.match(M, /live_take_klick_frist\(\) returns interval\s+language sql immutable set search_path to 'pg_catalog' as \$\$ select interval '3 minutes' \$\$/)
  assert.match(M, /r\.status_at < v_now - public\.live_take_klick_frist\(\)/)
})

test('Codex 0800-1: streng verlangt eine Sichtung NACH dem Klick; erneute Sichtung danach bleibt erfolgreich', async () => {
  for (const market of ['DE', 'FR']) {
    const t = await db()
    await t.room({market, ago: '100 seconds'})
    const c = await t.click(A, {market})
    await t.as('service_role', null, `select public.live_take_report($1,'eligible',clock_timestamp(),$2,'pruefdienst_x',null)`, [c.order, ROOM])
    assert.deepEqual({...(await t.finish(c.order))}, {ok: false, state: 'offen', reason: 'live_nicht_frisch'}, market)
    await t.pg.query(`update public.live_rooms set status_at = clock_timestamp()`)           // neue Sichtung nach dem Klick
    assert.equal((await t.finish(c.order)).ok, true, market)
  }
})

test('Codex 0800-2: neuerer Raum desselben Creators schon VOR dem Klick -> kein Auftrag; Gleichstand wie Client', async () => {
  for (const market of ['DE', 'FR']) {
    const t = await db()
    await t.room({market, ago: '100 seconds'})
    await t.room({market, room: '7002', ago: '15 seconds', start: Date.parse('2026-12-23T08:30:00Z')})
    const r = await t.click(A, {market})
    assert.deepEqual({...r}, {ok: false, reason: 'anderer_raum'}, market)
    assert.equal((await t.pg.query(`select count(*)::int n from public.live_take_orders`)).rows[0].n, 0)
  }
  // Gleichstand: gleiche Sichtungszeit, groessere Raum-ID gewinnt (wie buildCandidates)
  const g = await db()
  await g.room({ago: '20 seconds'})
  await g.room({room: '7002', ago: '20 seconds'})
  await g.pg.query(`update public.live_rooms set status_at = (select min(status_at) from public.live_rooms)`)
  assert.equal((await g.click()).reason, 'anderer_raum')                                    // 7001 < 7002
  assert.equal((await g.click(A, {room: '7002'})).ok, true)
})

test('Codex 0800-2: Abschluss sichert neu ab; Ende eines AELTEREN Raums stoppt nicht, neuer Raum gleichzeitig mit groesserer ID schon', async () => {
  const t = await db()
  await t.room({room: '6999', ago: '2 minutes', start: Date.parse('2026-12-23T07:00:00Z')})   // aelterer Raum
  await t.room({ago: '10 seconds'})
  const c = await t.click()
  assert.equal(c.ok, true)
  await t.pg.query(`update public.live_rooms set status = 'ended', status_at = clock_timestamp() where room_id = '6999'`)
  await t.report(c.order)
  await t.pg.query(`update public.live_rooms set status_at = clock_timestamp() where room_id = '7001'`)
  assert.equal((await t.finish(c.order)).ok, true)                                         // aelteres Ende stoppt nicht
  const u = await db()
  await u.room({ago: '10 seconds'})
  const d = await u.click()
  await u.pg.query(`insert into public.live_rooms (market, room_id, creator_id, handle, started_at, first_seen_at, status, status_at)
    select 'DE','7005',creator_id,handle,started_at,first_seen_at,'live',status_at from public.live_rooms where room_id = '7001'`)
  await u.report(d.order)
  assert.equal((await u.finish(d.order)).reason, 'anderer_raum')                            // gleicher Zeitpunkt, groessere ID
})

test('Pruefer-P1 (6d28d6d): Negativbefund mit Zukunftszeit zaehlt (automatisch und manuell), eligible aus der Zukunft nicht', async () => {
  const t = await db()
  await t.room()
  const c = await t.click()
  await t.seen()
  await t.pg.query(`insert into public.live_eligibility_checks (market, creator_id, room_id, result, checked_at, source)
    values ('DE',$1,$2,'not_eligible', clock_timestamp() + interval '60 seconds', 'pruefdienst_auto')`, [SEC, ROOM])
  await t.report(c.order, 'eligible')
  assert.equal((await t.finish(c.order)).reason, 'negativ')
  const u = await db()
  await u.room()
  const d = await u.click()
  await u.seen()
  const future = `select public.live_take_report($1,$2,clock_timestamp() + interval '30 seconds',$3,'pruefdienst_de',null) r`
  assert.equal((await u.as('service_role', null, future, [d.order, 'eligible', ROOM]))[0].r, 'bad_time')
  assert.equal((await u.as('service_role', null, future, [d.order, 'not_eligible', ROOM]))[0].r, 'ok')   // gekappt gespeichert
  await u.report(d.order, 'eligible')
  assert.equal((await u.finish(d.order)).reason, 'negativ')
  assert.equal(await u.decision(), undefined)
})

test('Pruefer-P2 (6d28d6d): nachgelieferter started_at ist dieselbe Sitzung; spaeterer Start nicht', async () => {
  for (const [delta, ok] of [[0, true], [-60000, true], [60000, false]]) {
    const t = await db()
    await t.room()
    await t.pg.query(`update public.live_rooms set started_at = null`)
    const c = await t.click()
    assert.equal(c.ok, true)
    assert.equal((await t.order(c.order)).started_known, false)
    await t.pg.query(`update public.live_rooms set started_at = first_seen_at + $1 * interval '1 millisecond'`, [delta])
    await t.seen()
    await t.report(c.order)
    const f = await t.finish(c.order)
    assert.equal(f.ok, ok, String(delta))
    if (!ok) assert.equal(f.reason, 'session_changed')
  }
})

test('Pruefer-P3: Status unknown/error ist kein Ende (offen), ended schon', async () => {
  for (const [status, state, reason] of [['unknown', 'offen', 'status_unklar'], ['error', 'offen', 'status_unklar'], ['ended', 'abgelehnt', 'ended']]) {
    const t = await db()
    await t.room()
    const c = await t.click()
    await t.report(c.order)
    await t.pg.query(`update public.live_rooms set status = $1`, [status])
    const f = await t.finish(c.order)
    assert.deepEqual([f.state, f.reason], [state, reason], status)
  }
})

test('Pruefer-P3: neuerer Raum im ANDEREN Markt -> kein Auftrag; p_session ausserhalb -> bad_request; Duplikat einmal', async () => {
  const t = await db()
  await t.room({ago: '60 seconds'})
  await t.room({market: 'FR', room: '8001', ago: '10 seconds'})
  assert.equal((await t.click()).reason, 'anderer_raum')
  const u = await db()
  await u.room()
  assert.equal((await u.click(A, {session: 253402300800000})).reason, 'bad_request')
  const c = await u.click()
  const at = (await u.pg.query(`select clock_timestamp() t`)).rows[0].t
  const q = `select public.live_take_report($1,'eligible',$2,$3,'pruefdienst_de',null) r`
  assert.equal((await u.as('service_role', null, q, [c.order, at, ROOM]))[0].r, 'ok')
  assert.equal((await u.as('service_role', null, q, [c.order, at, ROOM]))[0].r, 'duplicate')
  assert.equal((await u.pg.query(`select count(*)::int n from public.live_take_results`)).rows[0].n, 1)
})

test('Pruefer-P3 (statisch): benannte Belegfrist, Rechte service_role nur lesend, Schema-Neuladen, Rueckweg-Hinweis', () => {
  assert.match(M, /live_take_beleg_frist\(\) returns interval\s+language sql immutable set search_path to 'pg_catalog' as \$\$ select interval '3 minutes' \$\$/)
  assert.doesNotMatch(M.slice(M.indexOf('function public.live_take_finish(')), /interval '3 minutes'/)
  assert.match(M, /revoke insert, update, delete, truncate on table public\.live_take_orders from service_role;/)
  assert.match(M, /revoke insert, update, delete, truncate on table public\.live_take_results from service_role;/)
  assert.match(M, /notify pgrst, 'reload schema';\ncommit;/)
  assert.match(BACK, /notify pgrst, 'reload schema';\ncommit;/)
  assert.match(BACK, /VORHER die App zurückrollen/)
})

test('Pruefer-P2 (c82fdfc): live_take_open liefert keine Auftraege mit Negativbefund, Ende oder Ausblendung', async () => {
  const open = (t) => t.as('service_role', null, `select order_id from public.live_take_open('DE')`).then((r) => r.length)
  for (const change of [
    (t) => t.auto('not_eligible', '0 seconds'),
    (t) => t.pg.query(`update public.live_rooms set status = 'ended'`),
    (t) => t.pg.query(`insert into public.live_personal_hides values ($1,$2,'DE','anna')`, [A, SEC]),
  ]) {
    const t = await db()
    await t.room()
    await t.click()
    assert.equal(await open(t), 1)
    await change(t)
    assert.equal(await open(t), 0)
  }
})

test('Pruefer-P3 (7054c37): im zweiten Tab ausgeblendet -> nicht reserviert, Grund ausgeblendet', async () => {
  const t = await db()
  await t.room()
  const c = await t.click()
  await t.seen()
  await t.report(c.order)
  await t.pg.query(`insert into public.live_personal_hides values ($1,$2,'DE','anna')`, [A, SEC])
  const f = await t.finish(c.order)
  assert.deepEqual([f.ok, f.state, f.reason], [false, 'abgelehnt', 'ausgeblendet'])
  assert.equal(await t.decision(), undefined)
})
