// 0089 · Echter Paralleltest (Vorgabe 5 SCOUTRECHTE-0538: Konkurrenzfaelle atomar). Portables
// PostgreSQL 17 (embedded-postgres), nur 127.0.0.1, Datenordner wird am Ende geloescht. Keine
// Produktivdaten, keine echten Konten. Zwei ECHTE Verbindungen.
// Faelle: (1) derselbe Scout (max 1) reserviert zwei verschiedene Creator gleichzeitig -> genau 1;
// (2) zwei Scouts auf denselben Creator -> genau 1; (3) Admin-Freigabe gegen Rueckgabe des Besitzers.
// Aufruf: aus einem Ordner mit den Paketen embedded-postgres und pg, REPO oben anpassen.
// Ergebnis 25.12.: 3/3 bestanden (Postgres 17.12); Gegenprobe ohne Kontosperre: 57 Fehlrunden.
import EmbeddedPostgres from 'embedded-postgres'
import pg from 'pg'
import {readFileSync, rmSync, writeFileSync} from 'node:fs'
import {randomBytes} from 'node:crypto'

const REPO = 'C:/Projects/zoe-wt-r75/'
const DIR = new URL('./pgdata89', import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1')
const PORT = 54489
const PASS = randomBytes(18).toString('base64url')
const read = (p) => readFileSync(REPO + p, 'utf8')
const SPAETER = ['0076_live_refresh_requests.sql', '0078_scout_profiles.sql', '0079_live_day_values.sql',
  '0081_backstage_extras.sql', '0084_live_refresh_laeuft_3min.sql', '0085_live_check_attempts.sql', '0087_live_check_block_9min.sql']
const A = '00000000-0000-4000-8000-0000000000aa'
const S1 = '00000000-0000-4000-8000-0000000000b1'
const S2 = '00000000-0000-4000-8000-0000000000b2'
const out = {schritte: [], abweichungen: []}
const expect = (name, cond, info) => { out.schritte.push({name, ok: !!cond, ...info}); if (!cond) out.abweichungen.push(name) }

const server = new EmbeddedPostgres({databaseDir: DIR, user: 'postgres', password: PASS, port: PORT, persistent: false,
  initdbFlags: ['--encoding=UTF8', '--locale=C'], onLog: () => {}})
const client = () => {
  const c = new pg.Client({host: '127.0.0.1', port: PORT, user: 'postgres', password: PASS, database: 'zoe_test', client_encoding: 'UTF8'})
  c.on('error', (e) => out.abweichungen.push(`Verbindung: ${e.message}`))
  return c
}
async function seed(c, id, room) {
  await c.query(`insert into public.live_rooms (market, room_id, creator_id, handle, handle_seen_at, started_at, first_seen_at,
     status, status_at, in_master, is_team, source, check_requested_at)
   values ('DE', $1, $2, $3, now(), now() - interval '10 minutes', now() - interval '10 minutes',
     'live', now() - interval '2 seconds', true, false, 'scout_feed', now() - interval '30 seconds')`, [room, id, 't.' + room])
  await c.query(`insert into public.live_eligibility_checks (market, creator_id, room_id, result, checked_at, source)
   values ('DE', $1, $2, 'eligible', now() - interval '5 seconds', 'test_check')`, [id, room])
}
async function call(c, uid, sql, params) {
  await c.query('begin')
  await c.query(`select set_config('test.uid', $1, true)`, [uid])
  try {
    const r = (await c.query(sql, params)).rows[0].r
    await c.query('commit')
    return r
  } catch (e) { await c.query('rollback'); return {ok: false, reason: 'fehler:' + e.message} }
}
const green = (c, uid, id, room, v = 0) => call(c, uid, `select public.live_decide($1, 'DE', $2, 'green', $3) as r`, [id, room, v])
const jit = () => new Promise((r) => setTimeout(r, Math.floor(Math.random() * 4)))

try {
  await server.initialise(); await server.start(); await server.createDatabase('zoe_test')
  const setup = client(); await setup.connect()
  await setup.query(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create function auth.jwt() returns jsonb language sql stable as $$ select '{"aal": "aal2"}'::jsonb $$;
    create function public.portal_is_allowed_admin() returns boolean language sql stable as $$ select auth.uid() = '${A}'::uuid $$;
    create function public.portal_access_ok() returns boolean language sql stable as $$ select true $$;`)
  await setup.query(read('supabase/migrations/0068_live_scouting.sql'))
  await setup.query(read('supabase/drafts/0071_zoe11_reservierung_ausblenden_ENTWURF.sql'))
  for (const f of SPAETER) await setup.query(read('supabase/migrations/' + f))
  await setup.query(read('supabase/drafts/0089_scout_rollen_neu_bestaetigen_ENTWURF.sql'))
  await setup.query(`insert into public.portal_scout_access (user_id, label, granted_by, markets, max_reservierungen) values
    ($1, 'Test-Scout 1', $3, '{DE}', 1), ($2, 'Test-Scout 2', $3, '{DE}', 50)`, [S1, S2, A])
  out.postgres = (await setup.query('show server_version')).rows[0].server_version
  const ca = client(), cb = client(); await ca.connect(); await cb.connect()

  // (1) derselbe Scout, Hoechstzahl 1, zwei Creator gleichzeitig: genau ein Gruen, 30 Runden
  let fehl1 = 0
  for (let i = 0; i < 30; i++) {
    const a = `secX${i}`, b = `secY${i}`
    await seed(setup, a, String(7000 + 2 * i)); await seed(setup, b, String(7001 + 2 * i))
    const [x, y] = await Promise.all([
      (async () => { if (i % 2) await jit(); return green(ca, S1, a, String(7000 + 2 * i)) })(),
      (async () => { if (!(i % 2)) await jit(); return green(cb, S1, b, String(7001 + 2 * i)) })(),
    ])
    const greens = (await setup.query(`select count(*)::int n from public.live_decisions where decided_by = $1 and state = 'green'`, [S1])).rows[0].n
    const oks = [x, y].filter((r) => r.ok === true).length
    const anderer = [x, y].find((r) => r.ok !== true)
    if (oks !== 1 || greens !== 1 || anderer?.reason !== 'limit_reached') fehl1++
    // Platz wieder freigeben (Rueckgabe durch den Besitzer)
    const gewinner = x.ok === true ? a : b
    const r = await call(setup, S1, `select public.live_decide($1, 'DE', '', 'undo', 1) as r`, [gewinner])
    if (r.ok !== true) fehl1++
  }
  expect('hoechstzahl_parallel_30_runden', fehl1 === 0, {fehlrunden: fehl1})

  // (2) zwei Scouts auf denselben Creator: genau ein Gewinner, eine Logzeile, 30 Runden
  let fehl2 = 0
  await setup.query(`update public.portal_scout_access set max_reservierungen = 100 where user_id = $1`, [S1])
  for (let i = 0; i < 30; i++) {
    const id = `secZ${i}`, room = String(8000 + i)
    await seed(setup, id, room)
    const [x, y] = await Promise.all([
      (async () => { if (i % 2) await jit(); return green(ca, S1, id, room) })(),
      (async () => { if (!(i % 2)) await jit(); return green(cb, S2, id, room) })(),
    ])
    const logs = (await setup.query(`select count(*)::int n from public.live_decision_log where creator_id = $1`, [id])).rows[0].n
    if ([x, y].filter((r) => r.ok === true).length !== 1 || logs !== 1) fehl2++
  }
  expect('zwei_scouts_ein_creator_30_runden', fehl2 === 0, {fehlrunden: fehl2})

  // (3) Admin-Freigabe gleichzeitig mit der Rueckgabe des Besitzers: genau eine Aktion wirkt
  let fehl3 = 0
  for (let i = 0; i < 10; i++) {
    const id = `secR${i}`, room = String(8500 + i)
    await seed(setup, id, room)
    await green(setup, S2, id, room)
    const [x, y] = await Promise.all([
      call(ca, A, `select public.live_admin_release($1, 1, $2, 'Paralleltest') as r`, [id, 'RELEASE:' + id]),
      call(cb, S2, `select public.live_decide($1, 'DE', '', 'undo', 1) as r`, [id]),
    ])
    const st = (await setup.query(`select state, version from public.live_decisions where creator_id = $1`, [id])).rows[0]
    if ([x, y].filter((r) => r.ok === true).length !== 1 || st.state !== 'withdrawn' || st.version !== 2) fehl3++
  }
  expect('freigabe_gegen_rueckgabe_10_runden', fehl3 === 0, {fehlrunden: fehl3})

  await ca.end(); await cb.end(); await setup.end()
} catch (e) {
  out.abweichungen.push(`Abbruch: ${e.message}`)
} finally {
  try { await server.stop() } catch {}
  // 00 P3c: unter Windows kurz nach dem Serverstopp teils EPERM -> mit kurzer Wartezeit wiederholen
  for (let i = 0; i < 10; i++) {
    try { rmSync(DIR, {recursive: true, force: true}); break }
    catch (e) { if (i === 9) out.abweichungen.push(`Aufraeumen: ${e.code || e.message}`); else await new Promise((r) => setTimeout(r, 300 * (i + 1))) }
  }
  out.ergebnis = out.abweichungen.length ? 'abweichung' : 'bestanden'
  writeFileSync(new URL('./ergebnis_parallel_0089.json', import.meta.url), JSON.stringify(out, null, 1))
  console.log(JSON.stringify(out))
}
