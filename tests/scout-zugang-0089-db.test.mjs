// 0089 · Scout-Zugang nach SCOUTRECHTE-0538 (Bauleitung 25.12.): isolierte Testdatenbank (PGlite im
// Speicher), keine Verbindung zu Supabase, keine Produktivdaten, keine echten Konten.
// Stand wie Produktion 25.12.: 0068, 0071 v1.2, 0076-0087 (live-bezogen), danach Entwurf 0089.
// Testidentitaeten: A = Admin, S1 = Scout DE (max 1), S2 = Scout DE+FR (max 2), S3 = Scout FR (max 0),
// X = angemeldet ohne Zugang. Portalpause wie Produktion: portal_access_ok() = keine Pause oder Admin.
// Aufruf: node --test tests/scout-zugang-0089-db.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')
const SPAETER = ['0076_live_refresh_requests.sql', '0078_scout_profiles.sql', '0079_live_day_values.sql',
  '0081_backstage_extras.sql', '0084_live_refresh_laeuft_3min.sql', '0085_live_check_attempts.sql', '0087_live_check_block_9min.sql']
const A = '00000000-0000-4000-8000-0000000000aa'
const S1 = '00000000-0000-4000-8000-0000000000b1'
const S2 = '00000000-0000-4000-8000-0000000000b2'
const S3 = '00000000-0000-4000-8000-0000000000b3'
const X = '00000000-0000-4000-8000-0000000000cc'

async function db({mit0089 = true} = {}) {
  const pg = new PGlite()
  await pg.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create function auth.jwt() returns jsonb language sql stable as
      $$ select jsonb_build_object('aal', coalesce(nullif(current_setting('test.aal', true), ''), 'aal2')) $$;
    create function public.portal_is_allowed_admin() returns boolean language sql stable as $$ select auth.uid() = '${A}'::uuid $$;
    create function public.portal_access_ok() returns boolean language sql stable as
      $$ select coalesce(current_setting('test.pause', true), '') <> '1' or public.portal_is_allowed_admin() $$;
    grant usage on schema auth to authenticated; grant execute on function auth.uid() to authenticated;
    grant execute on function auth.jwt() to authenticated;
  `)
  await pg.exec(read('supabase/migrations/0068_live_scouting.sql'))
  await pg.exec(read('supabase/drafts/0071_zoe11_reservierung_ausblenden_ENTWURF.sql'))
  for (const f of SPAETER) await pg.exec(read('supabase/migrations/' + f))
  if (mit0089) {
    await pg.exec(read('supabase/drafts/0089_scout_rollen_neu_bestaetigen_ENTWURF.sql'))
    // Zuweisung NUR im Test (Service-Rolle), namentlich, mit Maerkten und Hoechstzahl
    await pg.query(`insert into public.portal_scout_access (user_id, label, granted_by, markets, max_reservierungen) values
      ($1, 'Test-Scout DE', $4, '{DE}', 1), ($2, 'Test-Scout DE+FR', $4, '{DE,FR}', 2), ($3, 'Test-Scout FR', $4, '{FR}', 0)`, [S1, S2, S3, A])
  }
  const as = (uid) => pg.query(`select set_config('test.uid', $1, false)`, [uid])
  const pause = (on) => pg.query(`select set_config('test.pause', $1, false)`, [on ? '1' : ''])
  const one = async (uid, sql, params = []) => { await as(uid); return Object.values((await pg.query(sql, params)).rows[0])[0] }
  const rows = async (uid, sql, params = []) => { await as(uid); return (await pg.query(sql, params)).rows }
  const sel = async (uid, sql) => {     // direktes Lesen als angemeldeter Nutzer (RLS aktiv)
    await as(uid); await pg.exec('set role authenticated')
    try { return (await pg.query(sql)).rows } finally { await pg.exec('reset role') }
  }
  const nein = async (uid, sql, params = []) => { await as(uid); await assert.rejects(pg.query(sql, params), /not_allowed/, `${uid} ${sql}`) }
  return {pg, as, pause, one, rows, sel, nein}
}

async function seed(pg, id, room, {market = 'DE', master = true, labels = [], team = false, check = 'eligible', checkAgeS = 5} = {}) {
  await pg.query(`insert into public.live_rooms (market, room_id, creator_id, handle, handle_seen_at, started_at, first_seen_at,
     status, status_at, in_master, is_team, source, check_requested_at, labels, viewers_now, diamonds_session)
   values ($1, $2, $3, $4, now(), now() - interval '10 minutes', now() - interval '10 minutes',
     'live', now() - interval '2 seconds', $5, $6, 'scout_feed', now() - interval '30 seconds', $7, 42, 999)`,
    [market, room, id, 't.' + room, master, team, labels])
  if (check) await pg.query(`insert into public.live_eligibility_checks (market, creator_id, room_id, result, checked_at, source, reason)
   values ($1, $2, $3, $4, now() - make_interval(secs => $5), 'backstage_pruefdienst', 'Verfügbar · zoe:invite:premium')`,
    [market, id, room, check, checkAgeS])
}
const green = (d, uid, id, room, v = 0, market = 'DE') => d.one(uid, `select public.live_decide($1, $2, $3, 'green', $4)`, [id, market, room, v])
const undo = (d, uid, id, v, market = 'DE') => d.one(uid, `select public.live_decide($1, $2, '', 'undo', $3)`, [id, market, v])

// ── Vorgabe 1: Portalpause und Normalbetrieb ────────────────────────────────
const AKTIONEN = [
  [`select public.scout_rooms('DE')`], [`select public.scout_checks('DE')`], [`select public.scout_profile_values('DE')`],
  [`select public.live_reserved_ids('DE')`], [`select public.scout_my_decisions('DE')`], [`select public.scout_my_hides('DE')`],
  [`select public.live_hide_for_me('secA', 'DE', 'h')`], [`select public.live_decide('secA', 'DE', '1001', 'green', 0)`],
  [`select public.scout_decision_states('DE')`], [`select public.scout_feed_state('DE')`],
]

test('Normalbetrieb: Scout DE liest ueber die Funktionen und handelt im Markt DE', async () => {
  const d = await db()
  await seed(d.pg, 'secA', '1001')
  for (const [sql] of AKTIONEN.slice(0, 6)) await d.rows(S1, sql)   // kein Fehler
  await d.rows(S1, `select public.scout_decision_states('DE')`)
  assert.equal((await d.rows(S1, `select * from public.scout_rooms('DE')`)).length, 1)
  assert.equal((await d.one(S1, `select public.live_hide_for_me('secA', 'DE', 'h')`)).ok, true)
  assert.equal((await d.one(S1, `select public.live_unhide_for_me('secA')`)).ok, true)
  // Pruefanforderung bleibt Admin (kein Abruf ausserhalb des Raster-Budgets)
  await d.nein(S1, `select public.live_request_check('DE', '1001')`)
  assert.ok(await d.one(A, `select public.live_request_check('DE', '1001')`))
  assert.equal((await green(d, S1, 'secA', '1001')).ok, true)
})

test('Portalpause: Scouts bei JEDER Lese- und Aktionsfunktion abgewiesen, Admin unveraendert', async () => {
  const d = await db()
  await seed(d.pg, 'secA', '1001'); await seed(d.pg, 'secB', '1002')
  // Ausblendung vor der Pause, damit live_unhide_for_me etwas zu tun haette
  await d.one(S2, `select public.live_hide_for_me('secB', 'DE', 'h')`)
  await d.pause(true)
  for (const uid of [S1, S2]) {
    for (const [sql] of AKTIONEN) await d.nein(uid, sql)
    await d.nein(uid, `select public.live_unhide_for_me('secB')`)
    await d.nein(uid, `select public.live_decide('secB', 'DE', '', 'undo', 1)`)
  }
  // direkte Tabellen bleiben fuer Scouts ohnehin leer (keine Scout-Policy)
  assert.equal((await d.sel(S1, `select * from public.live_rooms`)).length, 0)
  // Admin arbeitet weiter
  assert.equal((await d.rows(A, `select * from public.scout_rooms('DE')`)).length, 2)
  assert.equal((await green(d, A, 'secA', '1001')).ok, true)
  // nach der Pause wieder normal
  await d.pause(false)
  assert.equal((await d.one(S2, `select public.live_unhide_for_me('secB')`)).ok, true)
})

// ── Vorgabe 2: persoenlich, widerrufbar, keine Selbstregistrierung ───────────
test('Widerruf wirkt sofort; Freigabeliste ist fuer angemeldete Nutzer weder lesbar noch schreibbar', async () => {
  const d = await db()
  await seed(d.pg, 'secA', '1001')
  await d.nein(X, `select public.scout_rooms('DE')`)
  await d.pg.query(`update public.portal_scout_access set revoked_at = now() where user_id = $1`, [S1])
  for (const [sql] of AKTIONEN) await d.nein(S1, sql)
  await d.as(S2); await d.pg.exec('set role authenticated')
  try {
    await assert.rejects(d.pg.query(`select * from public.portal_scout_access`))
    await assert.rejects(d.pg.query(`insert into public.portal_scout_access (user_id, label, granted_by, markets) values ($1, 'Ich', $1, '{DE,FR}')`, [X]))
    await assert.rejects(d.pg.query(`update public.portal_scout_access set markets = '{DE,FR}'`))
  } finally { await d.pg.exec('reset role') }
  // Pflichtfelder: ohne Namen bzw. ohne zuweisendes Konto keine Zeile
  await assert.rejects(d.pg.query(`insert into public.portal_scout_access (user_id, label, granted_by) values ($1, ' ', $2)`, [X, A]))
  await assert.rejects(d.pg.query(`insert into public.portal_scout_access (user_id, label) values ($1, 'Name')`, [X]))
  await assert.rejects(d.pg.query(`insert into public.portal_scout_access (user_id, label, granted_by, markets) values ($1, 'Name', $2, '{AT}')`, [X, A]))
})

// ── Vorgabe 3: Maerkte je Zugang, Marktwechsel ─────────────────────────────
test('Markt: Standard kein Markt, FR-Scout sieht DE nicht, Marktwechsel greift sofort', async () => {
  const d = await db()
  await seed(d.pg, 'secA', '1001'); await seed(d.pg, 'secF', '2001', {market: 'FR'})
  for (const [sql] of AKTIONEN) await d.nein(S3, sql)                       // S3 hat nur FR
  assert.equal((await d.rows(S3, `select * from public.scout_rooms('FR')`)).length, 1)
  await d.nein(S1, `select public.scout_rooms('FR')`)
  // Zugang ohne Markt (Standard) darf nichts
  await d.pg.query(`insert into public.portal_scout_access (user_id, label, granted_by) values ($1, 'Ohne Markt', $2)`, [X, A])
  for (const [sql] of AKTIONEN) await d.nein(X, sql)
  // S1 reserviert in DE, dann Wechsel DE -> FR
  assert.equal((await green(d, S1, 'secA', '1001')).ok, true)
  await d.pg.query(`update public.portal_scout_access set markets = '{FR}' where user_id = $1`, [S1])
  await d.nein(S1, `select public.scout_rooms('DE')`)
  await d.nein(S1, `select public.live_decide('secA', 'DE', '', 'undo', 1)`)   // Rueckgabe DE nicht mehr selbst
  assert.equal((await d.rows(S1, `select * from public.scout_rooms('FR')`)).length, 1)
  // Admin gibt nachvollziehbar frei
  assert.equal((await d.one(A, `select public.live_admin_release('secA', 1, 'RELEASE:secA', 'Marktwechsel Scout')`)).ok, true)
  // Ausblendung in einem nicht mehr zugewiesenen Markt laesst sich nicht selbst aufheben
  await d.one(S2, `select public.live_hide_for_me('secA', 'DE', 'h')`)
  await d.pg.query(`update public.portal_scout_access set markets = '{FR}' where user_id = $1`, [S2])
  await d.nein(S2, `select public.live_unhide_for_me('secA')`)
})

// ── Vorgabe 4: Reservierungsdauer unveraendert, Admin-Freigabe ─────────────
test('Reservierung ohne Frist; eigene Rueckgabe; Admin-Freigabe nur mit Bestaetigung und Begruendung', async () => {
  const d = await db()
  await seed(d.pg, 'secA', '1001')
  assert.equal((await green(d, S2, 'secA', '1001')).ok, true)
  // Nach 3 Tagen weiterhin Gruen (keine automatische Frist)
  await d.pg.query(`update public.live_decisions set decided_at = now() - interval '3 days' where creator_id = 'secA'`)
  assert.equal((await d.pg.query(`select state from public.live_decisions where creator_id = 'secA'`)).rows[0].state, 'green')
  await d.nein(S1, `select public.live_admin_release('secA', 1, 'RELEASE:secA', 'x x x')`)
  assert.equal((await d.one(A, `select public.live_admin_release('secA', 1, 'ja', 'Grund')`)).reason, 'confirm_required')
  assert.equal((await d.one(A, `select public.live_admin_release('secA', 1, 'RELEASE:secA', ' ')`)).reason, 'reason_required')
  assert.equal((await d.one(A, `select public.live_admin_release('secA', 9, 'RELEASE:secA', 'Grund')`)).reason, 'version_conflict')
  assert.deepEqual(await d.one(A, `select public.live_admin_release('secA', 1, 'RELEASE:secA', 'Doppelte Ansprache')`),
    {ok: true, version: 2, state: 'withdrawn'})
  const log = (await d.pg.query(`select state, reason, decided_by from public.live_decision_log where creator_id = 'secA' order by version`)).rows
  assert.deepEqual(log.map((l) => l.state), ['green', 'withdrawn'])
  assert.equal(log[1].reason, 'Freigabe durch Admin: Doppelte Ansprache')
  assert.equal(log[1].decided_by, A)
  assert.equal((await d.one(A, `select public.live_admin_release('secA', 2, 'RELEASE:secA', 'Grund')`)).reason, 'nothing_to_release')
})

// ── Vorgabe 5: Hoechstzahl je Scout ────────────────────────────────────────
test('Hoechstzahl: S1 max 1, S3 max 0, Admin ohne Grenze, Rueckgabe gibt Platz frei', async () => {
  const d = await db()
  await seed(d.pg, 'secA', '1001'); await seed(d.pg, 'secB', '1002'); await seed(d.pg, 'secC', '1003')
  await seed(d.pg, 'secF', '2001', {market: 'FR'})
  assert.equal((await green(d, S1, 'secA', '1001')).ok, true)
  assert.equal((await green(d, S1, 'secB', '1002')).reason, 'limit_reached')
  assert.equal((await undo(d, S1, 'secA', 1)).ok, true)
  assert.equal((await green(d, S1, 'secB', '1002')).ok, true)
  assert.equal((await green(d, S3, 'secF', '2001', 0, 'FR')).reason, 'limit_reached')
  for (const [id, room] of [['secA', '1001'], ['secC', '1003']]) {
    const v = (await d.pg.query(`select coalesce(max(version), 0)::int v from public.live_decisions where creator_id = $1`, [id])).rows[0].v
    assert.equal((await green(d, A, id, room, v)).ok, true, id)
  }
  // Grenze zaehlt marktuebergreifend je Konto (S2 max 2: DE + FR)
  await seed(d.pg, 'secG', '2002', {market: 'FR'}); await seed(d.pg, 'secH', '1004')
  assert.equal((await green(d, S2, 'secF', '2001', 0, 'FR')).ok, true)
  assert.equal((await green(d, S2, 'secH', '1004')).ok, true)
  assert.equal((await green(d, S2, 'secG', '2002', 0, 'FR')).reason, 'limit_reached')
})

// ── Vorgabe 6: neue Kandidaten, Backstage allein nicht ─────────────────────
test('Kandidat: neu mit frischer Raumpruefung ja, Backstage allein nein, eigene Creator nie', async () => {
  const d = await db()
  await seed(d.pg, 'secN', '1101', {master: false, labels: ['neu']})
  await seed(d.pg, 'secK', '1102', {master: false, labels: ['backstage']})
  await seed(d.pg, 'secT', '1103', {master: false, labels: ['neu'], team: true})
  await seed(d.pg, 'secO', '1104', {master: false, labels: ['fr_suche']})
  await seed(d.pg, 'secAlt', '1105', {master: false, labels: ['neu'], checkAgeS: 400})
  assert.equal((await green(d, S2, 'secN', '1101')).ok, true)
  assert.equal((await green(d, A, 'secK', '1102')).reason, 'not_candidate')
  assert.equal((await green(d, A, 'secT', '1103')).reason, 'not_candidate')
  assert.equal((await green(d, A, 'secO', '1104')).reason, 'not_candidate')
  assert.equal((await green(d, A, 'secAlt', '1105')).reason, 'check_not_fresh')
  // eigene Creator erscheinen nicht einmal in der Scout-Sicht
  assert.ok(!(await d.rows(S2, `select creator_id from public.scout_rooms('DE')`)).some((r) => r.creator_id === 'secT'))
})

// ── Vorgabe 7: nur oeffentliche, noetige Raumwerte ─────────────────────────
test('Scout-Sicht: feste Spalten ohne Diamanten, Einladungsart nur als Marke, keine fremden Auswahlen', async () => {
  const d = await db()
  await seed(d.pg, 'secA', '1001'); await seed(d.pg, 'secB', '1002')
  const raum = (await d.rows(S1, `select * from public.scout_rooms('DE')`))[0]
  assert.deepEqual(Object.keys(raum).sort(), ['creator_id', 'first_seen_at', 'handle', 'in_master', 'labels', 'market',
    'room_id', 'source', 'started_at', 'status', 'status_at', 'viewers_now'])
  assert.equal(raum.viewers_now, 42)
  const pr = (await d.rows(S1, `select * from public.scout_checks('DE')`))[0]
  assert.deepEqual(Object.keys(pr).sort(), ['checked_at', 'creator_id', 'invite', 'market', 'result', 'room_id'])
  assert.equal(pr.invite, 'premium')
  // fremde Auswahl: nur vergeben, ohne Besitzer
  assert.equal((await green(d, S2, 'secB', '1002')).ok, true)
  assert.deepEqual((await d.rows(S1, `select * from public.live_reserved_ids('DE')`)).map((r) => Object.values(r)[0]), ['secB'])
  assert.equal((await d.rows(S1, `select * from public.scout_my_decisions('DE')`)).length, 0)
  assert.equal((await d.rows(S2, `select * from public.scout_my_decisions('DE')`)).length, 1)
  // Admin-Tabellen bleiben fuer Scouts leer
  for (const t of ['live_rooms', 'live_eligibility_checks', 'live_decisions', 'live_room_events', 'live_alerts',
    'live_alert_settings', 'live_team_backstage', 'live_decision_log', 'scout_profiles', 'live_personal_hides'])
    assert.equal((await d.sel(S2, `select * from public.${t}`)).length, 0, t)
})

// ── Vorgabe 8: Admin-Protokoll ─────────────────────────────────────────────
test('Protokoll: nur Admin, mit Konto-Name und Aktion', async () => {
  const d = await db()
  await seed(d.pg, 'secA', '1001')
  await green(d, S1, 'secA', '1001'); await undo(d, S1, 'secA', 1)
  await d.nein(S1, `select public.live_scout_protokoll(null, 10)`)
  const p = await d.rows(A, `select * from public.live_scout_protokoll(now() - interval '1 hour', 10)`)
  assert.deepEqual(p.map((r) => [r.state, r.konto]), [['withdrawn', 'Test-Scout DE'], ['green', 'Test-Scout DE']])
})

test('Globales Rot bleibt Admin; Hilfsfunktionen sind nicht direkt aufrufbar', async () => {
  const d = await db()
  await seed(d.pg, 'secZ', '1003')
  assert.equal((await d.one(S2, `select public.live_decide('secZ', 'DE', '1003', 'red', 0)`)).reason, 'admin_action_required')
  await d.nein(S2, `select public.live_admin_global('secZ', 'DE', 'deactivate', 0, 'GLOBAL:deactivate:secZ', 'Test')`)
  for (const sql of [`select public.live_ist_kandidat('secZ', true, '{}')`, `select public.portal_scout_max()`]) {
    await d.as(S2); await d.pg.exec('set role authenticated')
    try { await assert.rejects(d.pg.query(sql), /permission denied/, sql) } finally { await d.pg.exec('reset role') }
  }
})

test('Admin-Verhalten von live_decide unveraendert gegen 0071 (Masterliste)', async () => {
  for (const mit of [false, true]) {
    const d = await db({mit0089: mit})
    await seed(d.pg, 'secA', '1001'); await seed(d.pg, 'secO', '1002', {master: false})
    await seed(d.pg, 'secS', '1003', {checkAgeS: 400})
    const r = [await green(d, A, 'secA', '1001'), await green(d, A, 'secO', '1002'), await green(d, A, 'secS', '1003'),
      await green(d, A, 'secA', '1001', 1)]
    assert.deepEqual(r.map((x) => x.ok ? 'ok' : x.reason), ['ok', 'not_candidate', 'check_not_fresh', 'already_decided'], String(mit))
  }
})

test('Rueckweg stellt live_decide und live_request_check wieder her (md5 normiert)', async () => {
  const q = `select p.proname, md5(regexp_replace(regexp_replace(replace(p.prosrc, chr(13), ''), '[ ]*--[^'||chr(10)||']*'||chr(10), '', 'g'), '[[:space:]]+', ' ', 'g')) h,
      pg_get_function_arguments(p.oid) args, p.prosecdef, p.proconfig, p.proacl::text acl
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('live_decide', 'live_hide_for_me', 'live_unhide_for_me', 'live_request_check') order by 1`
  const vorher = await db({mit0089: false})
  const basis = (await vorher.pg.query(q)).rows
  const d = await db()
  await d.pg.exec(read('supabase/drafts/0089_scout_rollen_neu_bestaetigen_rueckweg_ENTWURF.sql'))
  assert.deepEqual((await d.pg.query(q)).rows, basis)
  assert.equal((await d.pg.query(`select to_regclass('public.portal_scout_access') t`)).rows[0].t, null)
  // Kandidatenregel bleibt (gemeinsam mit 0088), weiter fuer Nutzer gesperrt
  assert.equal((await d.pg.query(`select count(*)::int n from pg_proc where proname = 'live_ist_kandidat'`)).rows[0].n, 1)
  await d.as(S1); await d.pg.exec('set role authenticated')
  try { await assert.rejects(d.pg.query(`select public.live_ist_kandidat('x', true, '{}')`), /permission denied/) } finally { await d.pg.exec('reset role') }
  // Produktion 25.12. (nur gelesen): normierte md5 von live_decide
  assert.equal(basis.find((r) => r.proname === 'live_decide').h, 'f00809b75e5f2d41d1495134bf394c41')
  assert.match(basis.find((r) => r.proname === 'live_hide_for_me').args, /p_handle text DEFAULT NULL/)
})

test('Gruen nach fremder Rueckgabe mit der Version aus scout_decision_states (ohne Besitzer)', async () => {
  const d = await db()
  await seed(d.pg, 'secA', '1001')
  assert.equal((await green(d, S2, 'secA', '1001')).ok, true)
  assert.equal((await undo(d, S2, 'secA', 1)).ok, true)
  const st = await d.rows(S1, `select * from public.scout_decision_states('DE')`)
  assert.deepEqual(st, [{creator_id: 'secA', state: 'withdrawn', version: 2}])   // kein Besitzer
  assert.equal((await green(d, S1, 'secA', '1001', st[0].version)).ok, true)
})

test('Rechte: RPCs als Rolle authenticated (Grants), anon ohne Zugriff', async () => {
  const d = await db()
  await seed(d.pg, 'secA', '1001')
  await d.as(S2); await d.pg.exec('set role authenticated')
  try {
    assert.equal((await d.pg.query(`select * from public.scout_rooms('DE')`)).rows.length, 1)
    assert.equal((await d.pg.query(`select public.live_decide('secA', 'DE', '1001', 'green', 0) r`)).rows[0].r.ok, true)
    assert.equal((await d.pg.query(`select public.live_hide_for_me('secX', 'DE', 'h') r`)).rows[0].r.ok, true)
    assert.equal((await d.pg.query(`select public.live_unhide_for_me('secX') r`)).rows[0].r.ok, true)
  } finally { await d.pg.exec('reset role') }
  await d.as(''); await d.pg.exec('set role anon')
  try {
    for (const sql of [`select public.scout_rooms('DE')`, `select public.portal_is_scout()`, `select public.live_reserved_ids('DE')`,
      `select public.scout_decision_states('DE')`, `select public.live_admin_release('secA', 1, 'RELEASE:secA', 'Grund')`])
      await assert.rejects(d.pg.query(sql), /permission denied/, sql)
  } finally { await d.pg.exec('reset role') }
})

test('Widerruf mit offener Reservierung: Admin gibt nachvollziehbar frei', async () => {
  const d = await db()
  await seed(d.pg, 'secA', '1001')
  assert.equal((await green(d, S1, 'secA', '1001')).ok, true)
  await d.pg.query(`update public.portal_scout_access set revoked_at = now() where user_id = $1`, [S1])
  await d.nein(S1, `select public.live_decide('secA', 'DE', '', 'undo', 1)`)
  assert.equal((await d.one(A, `select public.live_admin_release('secA', 1, 'RELEASE:secA', 'Zugang widerrufen')`)).ok, true)
  assert.equal((await green(d, S2, 'secA', '1001', 2)).ok, true)
})

test('Pruefer-Runde 2: Rueckgabe nach Marktentzug, lange Begruendung, Creator in beiden Maerkten', async () => {
  const d = await db()
  await seed(d.pg, 'secF', '2001', {market: 'FR'})
  assert.equal((await green(d, S2, 'secF', '2001', 0, 'FR')).ok, true)
  await d.pg.query(`update public.portal_scout_access set markets = '{DE}' where user_id = $1`, [S2])
  // P2-a: Rueckgabe ueber den Markt DE gibt die FR-Reservierung nicht frei
  await d.nein(S2, `select public.live_decide('secF', 'DE', '', 'undo', 1)`)
  // P2-e: 178 Zeichen gehen, 179 nicht (kein Abbruch mit Check-Verletzung)
  assert.equal((await d.one(A, `select public.live_admin_release('secF', 1, 'RELEASE:secF', $1)`, ['x'.repeat(179)])).reason, 'reason_required')
  assert.equal((await d.one(A, `select public.live_admin_release('secF', 1, 'RELEASE:secF', $1)`, ['x'.repeat(178)])).ok, true)
  // P2-c: in FR entschieden, jetzt in DE live -> DE-Scout sieht Stand und Vergabe
  await seed(d.pg, 'secF', '1001')
  await d.pg.query(`update public.live_decisions set state = 'green', version = 3, market = 'FR', checked_at = now() where creator_id = 'secF'`)
  assert.deepEqual((await d.rows(S2, `select * from public.live_reserved_ids('DE')`)).map((r) => Object.values(r)[0]), ['secF'])
  assert.deepEqual(await d.rows(S2, `select * from public.scout_decision_states('DE')`), [{creator_id: 'secF', state: 'green', version: 3}])
})

test('Pruefer-Runde 3: ohne zweiten Faktor (aal1) kein Scout-Zugriff, Admin unberuehrt; Feed-Fehlerzeit; Team nie im Stand', async () => {
  const d = await db()
  await seed(d.pg, 'secA', '1001')
  await d.pg.query(`select set_config('test.aal', 'aal1', false)`)
  for (const [sql] of AKTIONEN) await d.nein(S2, sql)
  await d.nein(S2, `select public.live_unhide_for_me('secA')`)
  await d.nein(S2, `select public.live_decide('secA', 'DE', '', 'undo', 1)`)
  assert.equal(await d.one(S2, `select public.portal_is_scout()`), false)
  assert.equal((await d.rows(A, `select * from public.scout_rooms('DE')`)).length, 1)
  await d.pg.query(`select set_config('test.aal', '', false)`)
  assert.equal((await d.rows(S2, `select * from public.scout_rooms('DE')`)).length, 1)
  // Feed-Zustand mit Fehlerzeit
  await d.pg.query(`insert into public.live_source_health (service, market, state, last_success_at, last_error_at, reported_at)
    values ('scout_feed', 'DE', 'degraded', now() - interval '3 minutes', now() - interval '1 minute', now())`)
  const f = await d.rows(S2, `select * from public.scout_feed_state('DE')`)
  assert.ok(f[0].last_error_at)
  // eigener Creator mit Entscheidungszeile erscheint weder im Stand noch in der Vergabe
  await seed(d.pg, 'secT', '1009', {team: true})
  await d.pg.query(`insert into public.live_decisions (creator_id, handle, market, room_id, state, version, decided_by)
    values ('secT', 't.1009', 'DE', '1009', 'red', 1, $1)`, [A])
  assert.ok(!(await d.rows(S2, `select * from public.scout_decision_states('DE')`)).some((r) => r.creator_id === 'secT'))
  assert.ok(!(await d.rows(S2, `select * from public.live_reserved_ids('DE')`)).some((r) => Object.values(r)[0] === 'secT'))
})

// REGEL-0646 (Bauleitung 25.12., Variante A): live_decide('green') behandelt "neu" nach derselben
// Kandidatenregel wie Klick und Abschluss (0088). Jede Abweisung einzeln, fuer einen "neu"-Raum.
test('REGEL-0646: jede Abweisung einzeln fuer neue Kandidaten (Scout und Admin)', async () => {
  const d = await db()
  const neu = (id, room, over = {}) => seed(d.pg, id, room, {master: false, labels: ['neu'], ...over})
  // Positivkontrolle
  await neu('secOK', '3000')
  assert.equal((await green(d, S2, 'secOK', '3000')).ok, true)
  // Backstage allein
  await seed(d.pg, 'secBS', '3001', {master: false, labels: ['backstage']})
  for (const u of [S2, A]) assert.equal((await green(d, u, 'secBS', '3001')).reason, 'not_candidate', u)
  // eigener Creator (auch wenn die Teamzeile in einem anderen Raum/Markt steht)
  await neu('secTM', '3002')
  await seed(d.pg, 'secTM', '4002', {market: 'FR', master: false, team: true, check: null})
  for (const u of [S2, A]) assert.equal((await green(d, u, 'secTM', '3002')).reason, 'not_candidate', u)
  // falscher Markt: Scout ohne Markt FR; Raum gibt es im angefragten Markt nicht
  await neu('secFR', '4003', {market: 'FR'})
  await d.nein(S1, `select public.live_decide('secFR', 'FR', '4003', 'green', 0)`)
  assert.equal((await green(d, S2, 'secFR', '4003', 0, 'DE')).reason, 'room_unknown')
  // fehlende Berechtigung: ohne Zugang, widerrufen, Pause, ohne zweiten Faktor
  await neu('secRE', '3004')
  await d.nein(X, `select public.live_decide('secRE', 'DE', '3004', 'green', 0)`)
  await d.pause(true); await d.nein(S2, `select public.live_decide('secRE', 'DE', '3004', 'green', 0)`); await d.pause(false)
  await d.pg.query(`select set_config('test.aal', 'aal1', false)`)
  await d.nein(S2, `select public.live_decide('secRE', 'DE', '3004', 'green', 0)`)
  await d.pg.query(`select set_config('test.aal', '', false)`)
  // fehlender Raumbeleg (keine Pruefung)
  await neu('secNO', '3005', {check: null})
  for (const u of [S2, A]) assert.equal((await green(d, u, 'secNO', '3005')).reason, 'check_not_fresh', u)
  // veralteter Raumbeleg (Pruefung > 3 Min.)
  await neu('secOLD', '3006', {checkAgeS: 200})
  for (const u of [S2, A]) assert.equal((await green(d, u, 'secOLD', '3006')).reason, 'check_not_fresh', u)
  // fremder Raumbeleg (juengste Pruefung fuer einen anderen Raum)
  await neu('secFX', '3007')
  await d.pg.query(`insert into public.live_eligibility_checks (market, creator_id, room_id, result, checked_at, source)
    values ('DE', 'secFX', '3999', 'eligible', now() - interval '1 second', 'backstage_pruefdienst')`)
  for (const u of [S2, A]) assert.equal((await green(d, u, 'secFX', '3007')).reason, 'check_not_fresh', u)
  // negativer Befund
  await neu('secNEG', '3008', {check: 'not_eligible'})
  assert.equal((await green(d, S2, 'secNEG', '3008')).reason, 'check_not_fresh')
  // Raum endet bzw. Sichtung alt
  await neu('secEND', '3009')
  await d.pg.query(`update public.live_rooms set status_at = now() - interval '4 minutes' where room_id = '3009'`)
  assert.equal((await green(d, S2, 'secEND', '3009')).reason, 'live_not_fresh')
  // keine Pruefanforderung
  await neu('secRQ', '3010')
  await d.pg.query(`update public.live_rooms set check_requested_at = null where room_id = '3010'`)
  assert.equal((await green(d, S2, 'secRQ', '3010')).reason, 'check_not_requested')
})

test('Codex P2: live_ist_kandidat nie NULL (NULL-Elemente, NULL-Array)', async () => {
  const d = await db()
  const k = async (m, l) => (await d.pg.query(`select public.live_ist_kandidat('secQ', $1, $2::text[]) k`, [m, l])).rows[0].k
  assert.equal(await k(false, ['backstage', null]), false)
  assert.equal(await k(false, null), false)
  assert.equal(await k(null, null), false)
  assert.equal(await k(false, [null]), false)
  assert.equal(await k(false, ['neu', null]), true)
  assert.equal(await k(true, null), true)
  // ueber live_decide: Backstage mit NULL-Element wird abgelehnt, neu mit NULL-Element angenommen
  await seed(d.pg, 'secBN', '5001', {master: false, labels: ['backstage', null]})
  await seed(d.pg, 'secNN', '5002', {master: false, labels: ['neu', null]})
  for (const u of [S2, A]) assert.equal((await green(d, u, 'secBN', '5001')).reason, 'not_candidate', u)
  assert.equal((await green(d, S2, 'secNN', '5002')).ok, true)
})

test('Rueckweg-Reihenfolge: mit vorhandenem 0088 (live_take_click) bricht der 0089-Rueckweg ab, nichts geaendert', async () => {
  const d = await db()
  const stand = async () => (await d.pg.query(`select (select count(*)::int from pg_proc where proname in ('portal_is_scout','scout_rooms','live_admin_release')) f,
    to_regclass('public.portal_scout_access') is not null t, (select md5(prosrc) from pg_proc where proname = 'live_decide') h`)).rows[0]
  const vorher = await stand()
  await d.pg.exec(`create function public.live_take_click() returns void language sql as $$ select $$`)
  await assert.rejects(d.pg.exec(read('supabase/drafts/0089_scout_rollen_neu_bestaetigen_rueckweg_ENTWURF.sql')), /Rückweg 0089 erst nach Rückweg 0088/)
  await d.pg.exec('rollback')   // die Datei laeuft in begin/commit; nach dem Abbruch wird die Transaktion verworfen
  assert.deepEqual(await stand(), vorher)
  // ohne 0088 laeuft der Rueckweg wie bisher
  await d.pg.exec(`drop function public.live_take_click()`)
  await d.pg.exec(read('supabase/drafts/0089_scout_rollen_neu_bestaetigen_rueckweg_ENTWURF.sql'))
  assert.equal((await stand()).t, false)
})
