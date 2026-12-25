// Paralleltest ENTWURF 0088 v6.8 gegen eine LOKALE Wegwerf-Postgres (embedded-postgres, nur 127.0.0.1, eigener Port,
// kein Dienst). Nur Testdaten. Keine Produktionsverbindung, keine Zugangsdaten.
// Aufruf (nur in einem Wegwerf-Ordner C:\Projects\_pgtest mit embedded-postgres@17.12.0-beta.19 und pg@8.13.1,
// nicht im Repo): node par.mjs <Worktree> [basis|89vor88]
//   basis    eingespielte Funktionen aus der Fixture (Produktion 23.12., ohne 0089): 0088 muss beim Einspielen
//            abbrechen, nichts angelegt (Entscheidung 00: feste Reihenfolge 0089 vor 0088)
//   89vor88  REGEL-0646: Produktionskette (0068, 0071 v1.2, 0076-0087), dann 0089 (git show ZOE_0089_REF, Standard
//            3222120), dann 0088; zusaetzlich Fall 12 ("neu" gegen live_decide) und Rueckwege in beiden Reihenfolgen
//   (88vor89 entfaellt: 0088 bricht ohne 0089 ab)
// v6.8: Datenordner frisch unter dem Temp-Ordner (mkdtemp), nach bestaetigtem Stopp entfernt.
import EmbeddedPostgres from 'embedded-postgres'
import pg from 'pg'
import {readFileSync, lstatSync, realpathSync, existsSync, mkdtempSync, rmSync} from 'node:fs'
import {join, dirname, resolve, basename} from 'node:path'
import {fileURLToPath} from 'node:url'
import {tmpdir} from 'node:os'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'

const WT = process.argv[2]
// Codex-P2: Worktree exakt einer der erlaubten Pfade (nach realpath), kein Link
const ERLAUBT = ['c:\\projects\\zoe-wt-klick', 'c:\\projects\\zoe-wt-klickapp']
assert.ok(WT && !lstatSync(resolve(WT)).isSymbolicLink() && ERLAUBT.includes(realpathSync(resolve(WT)).toLowerCase()), 'Worktree muss C:\\Projects\\zoe-wt-klick(app) sein')
const rd = (p) => readFileSync(join(WT, p), 'utf8').replace(/\r\n/g, '\n')
const M = rd('supabase/entwurf/0088_live_take_orders_ENTWURF.sql')
const FIX = rd('tests/fixtures/0088_eingespielt_2026-12-23.sql')
const T = rd('tests/b1-klick-0088-db.test.mjs')
const part = (name) => { const a = T.indexOf(`const ${name} = \``), b = T.indexOf('`\n', a + name.length + 10); assert.ok(a > 0 && b > a, name); return T.slice(a + name.length + 10, b) }
const BASE = part('BASE'), FIX_GRANTS = part('FIX_GRANTS'), KETTE_VOR = part('KETTE_VOR'), NORM = part('NORM')
assert.match(BASE, /create table public\.live_check_attempts/)
const MODUS = process.argv[3] || 'basis'
assert.ok(['basis', '89vor88'].includes(MODUS), 'Modus basis|89vor88')
const REF89 = process.env.ZOE_0089_REF || '834a472'
assert.match(REF89, /^[0-9a-f]{7,40}$/, 'ZOE_0089_REF muss ein Commit sein')
const ausGit = (p) => execFileSync('git', ['-C', WT, 'show', REF89 + ':' + p], {encoding: 'utf8'}).replace(/\r\n/g, '\n')
const SPAETER = JSON.parse(T.match(/const SPAETER = (\[[^\]]*\])/)[1].replace(/'/g, '"').replace(/\s+/g, ' '))
const BACK = rd('supabase/entwurf/0088_rueckweg_ENTWURF.sql')
const M89 = MODUS === 'basis' ? null : ausGit('supabase/drafts/0089_scout_rollen_neu_bestaetigen_ENTWURF.sql')
const BACK89 = MODUS === 'basis' ? null : ausGit('supabase/drafts/0089_scout_rollen_neu_bestaetigen_rueckweg_ENTWURF.sql')
const KETTE = MODUS === 'basis' ? [] : [rd('supabase/migrations/0068_live_scouting.sql'),
  rd('supabase/drafts/0071_zoe11_reservierung_ausblenden_ENTWURF.sql'), ...SPAETER.map((f) => rd('supabase/migrations/' + f))]
const EIN = [M89, M]
const A = '00000000-0000-4000-8000-00000000000a', B = '00000000-0000-4000-8000-00000000000b'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const HERE = dirname(fileURLToPath(import.meta.url))
const PORT = 55432
assert.equal(realpathSync(HERE).toLowerCase(), 'c:\\projects\\_pgtest', 'Skript nicht im Wegwerf-Ordner')
// v6.8: Datenordner frisch und eindeutig unter dem Temp-Ordner (mkdtemp legt ihn neu an, nie ein bestehender Ordner).
// Geloescht wird nur dieser Ordner und nur nach bestaetigtem Start UND Stopp (Codex-P1 Nachpruefung 2).
const TMP = realpathSync(tmpdir())
const DIR = mkdtempSync(join(TMP, 'zoe0088pg-'))
assert.ok(dirname(DIR).toLowerCase() === TMP.toLowerCase() && basename(DIR).startsWith('zoe0088pg-'), 'Datenordner nicht unter Temp')
// Windows: Dateisperren (EPERM/EBUSY) kurz nach dem Stopp -> bis 60 s mit Pausen wiederholen
const aufraeumen = async () => {
  if (!(dirname(DIR).toLowerCase() === TMP.toLowerCase() && basename(DIR).startsWith('zoe0088pg-'))) return
  for (let i = 0; i < 60 && existsSync(DIR); i++) {
    try { rmSync(DIR, {recursive: true, force: true}) } catch (e) { if (i === 59) throw e; await sleep(1000) }
  }
  console.log('Datenordner entfernt: ' + DIR + ' (vorhanden: ' + existsSync(DIR) + ')')
}
// Codex-P2 (Nachpruefung): persistent true -> die Bibliothek loescht den Datenordner nicht
const server = new EmbeddedPostgres({databaseDir: DIR, user: 'postgres', password: 'nur_test', port: PORT, persistent: true,
  // v6.8: UTF8 wie Supabase (0089 enthaelt Zeichen ausserhalb von WIN1252)
  initdbFlags: ['--encoding=UTF8', '--locale=C'],
  postgresFlags: ['-c', 'listen_addresses=127.0.0.1', '-c', 'max_connections=80']})
const guard = setTimeout(async () => {
  console.log('ABBRUCH Gesamt-Timeout')
  let gestoppt = false
  try { await Promise.race([server.stop().then(() => { gestoppt = true }), sleep(10000)]) } catch (e) { console.log('stop: ' + e) }
  // Codex-P2: nur loeschen, wenn der Server bestaetigt gestoppt ist
  if (gestartet && gestoppt) await aufraeumen()
  else console.log('Datenordner bleibt: ' + DIR + ' (gestartet ' + gestartet + ', gestoppt ' + gestoppt + '), von Hand pruefen')
  process.exit(2)
}, 300000)
const results = []
// Codex-P1 (Nachpruefung 2): geloescht wird nur, wenn der Server nachweislich gestartet UND danach gestoppt wurde
let gestartet = false
const ok = (name, cond, info = '') => { results.push([name, !!cond, info]); console.log((cond ? 'PASS ' : 'FAIL ') + name + (info ? ' · ' + info : '')) }

async function conn(uid, database = 'klick') {
  const c = new pg.Client({host: '127.0.0.1', port: PORT, user: 'postgres', password: 'nur_test', database, connectionTimeoutMillis: 5000})
  await c.connect()
  await c.query(`select set_config('test.admins', $1, false)`, [A + ',' + B])
  await c.query(`select set_config('test.uid', $1, false)`, [uid ?? ''])
  await c.query(`set statement_timeout = '10s'`)
  await c.query(`set deadlock_timeout = '200ms'`)
  return c
}
let ADMIN = null
async function blocked(promise) {
  let done = false
  promise.then(() => { done = true }, () => { done = true })
  await sleep(400)
  const w = (await ADMIN.query(`select count(*)::int n from pg_stat_activity where datname = 'klick' and wait_event_type = 'Lock'`)).rows[0].n
  return !done && w >= 1
}

try {
  await server.initialise()
  await server.start()
  gestartet = true
  // Codex-P2: Datenbank ueber 127.0.0.1 anlegen (createDatabase der Bibliothek nutzt localhost)
  { const c0 = new pg.Client({host: '127.0.0.1', port: PORT, user: 'postgres', password: 'nur_test', database: 'postgres', connectionTimeoutMillis: 5000})
    await c0.connect()
    for (const d of ['klick', 'rw_basis', 'rw_a', 'rw_b']) await c0.query('create database ' + d)
    await c0.end() }
  const admin = await conn(null)
  ADMIN = admin
  // Rollen sind clusterweit: nur beim ersten Aufbau anlegen
  const ohneRollen = (sql) => sql.replace(/create role [^;]*;/g, '')
  const kette = async (c, schritte, rollen = true) => {
    await c.query(rollen ? KETTE_VOR : ohneRollen(KETTE_VOR))
    for (const sql of [...KETTE, ...schritte]) await c.query(sql)
  }
  // Einspielpruefung: 0088 ohne 0089 bricht ab, die Transaktion ist zurueckgerollt, nichts angelegt
  const abbruch = async (c, name) => {
    let fehler = null
    try { await c.query(M) } catch (e) { fehler = e.message }
    await c.query('rollback')
    const r = (await c.query(`select to_regclass('public.live_take_orders')::text o, (select count(*)::int from pg_proc where proname like 'live_take%') f`)).rows[0]
    ok(name, /0088 abgebrochen: 0089/.test(fehler ?? '') && r.o === null && r.f === 0, JSON.stringify({fehler: (fehler ?? '').slice(0, 120), r}))
  }
  console.log('Modus ' + MODUS + (MODUS === 'basis' ? '' : ', 0089 @ ' + REF89) + ', Postgres ' + (await admin.query('show server_version')).rows[0].server_version)
  lauf: {
  if (MODUS === 'basis') {
    await admin.query(BASE)
    await admin.query(FIX)
    await admin.query(FIX_GRANTS)
    await abbruch(admin, 'B0 Produktion 23.12. ohne 0089: 0088 bricht beim Einspielen ab, nichts angelegt')
    break lauf
  }
  await kette(admin, EIN)
  const start = '2026-12-23T08:00:00Z'
  const reset = async () => {
    await admin.query(`truncate public.live_take_orders, public.live_decisions, public.live_decision_log, public.live_eligibility_checks, public.live_rooms, public.live_check_attempts restart identity cascade`)
    await admin.query(`insert into public.live_check_attempts (market, room_id, creator_id, kind, attempted_at) values ('FR','9999','sec_alt','neu', now() - interval '2 hours')`)
    await admin.query(`insert into public.live_rooms (market, room_id, creator_id, handle, handle_seen_at, source, started_at, first_seen_at, status, status_at, in_master, is_team)
      values ('DE','7001','sec_anna','anna',now(),'scout_feed',$1,$1,'live',now() - interval '20 seconds',true,false),
             ('DE','7101','sec_bert','bert',now(),'scout_feed',$1,$1,'live',now() - interval '20 seconds',true,false)`, [start])
  }
  const ms = Date.parse(start)
  const asAuth = async (c, sql, params) => { await c.query('set role authenticated'); try { return (await c.query(sql, params)).rows[0].r } finally { await c.query('reset role') } }
  const befund = (room = '7001', creator = 'sec_anna') => admin.query(`insert into public.live_eligibility_checks (market, creator_id, room_id, result, checked_at, source)
    values ('DE',$2,$1,'eligible',clock_timestamp(),'backstage_pruefdienst')`, [room, creator])
  const seen = () => admin.query(`update public.live_rooms set status_at = clock_timestamp()`)
  const raster = (c, room, creator, cap = 180) => c.query(`select public.live_check_attempt('DE',$1,$2,null,'neu',$3,30) r`, [room, creator, cap])

  // 1) Doppelklick in zwei Sitzungen (gleicher Nutzer)
  await reset()
  {
    const c1 = await conn(A), c2 = await conn(A)
    await c1.query('begin'); await c1.query('set local role authenticated')
    const r1 = (await c1.query(`select public.live_take_click('sec_anna','DE','7001',$1,0) r`, [ms])).rows[0].r
    await c2.query('begin'); await c2.query('set local role authenticated')
    const p2 = c2.query(`select public.live_take_click('sec_anna','DE','7001',$1,0) r`, [ms])
    const wartet = await blocked(p2)
    await c1.query('commit')
    const r2 = (await p2).rows[0].r
    await c2.query('commit')
    const n = (await admin.query(`select count(*)::int n from public.live_take_orders where state = 'offen'`)).rows[0].n
    const att = (await admin.query(`select count(*)::int n from public.live_check_attempts where market = 'DE'`)).rows[0].n
    ok('1 Doppelklick: zweite Sitzung wartet auf Sperre', wartet)
    ok('1 Doppelklick: derselbe Auftrag, eine Anforderung', r2.order === r1.order && r2.reused === true && n === 1 && att === 1, JSON.stringify({r1, r2, n, att}))
    await c1.end(); await c2.end()
  }

  // 2) Klick gegen Abschluss
  await reset()
  {
    const c1 = await conn(A), c2 = await conn(A)
    const r = await asAuth(c1, `select public.live_take_click('sec_anna','DE','7001',$1,0) r`, [ms])
    await seen(); await befund()
    await c1.query('begin'); await c1.query('set local role authenticated')
    const f = (await c1.query(`select public.live_take_finish($1) r`, [r.order])).rows[0].r
    await c2.query('begin'); await c2.query('set local role authenticated')
    const p2 = c2.query(`select public.live_take_click('sec_anna','DE','7001',$1,0) r`, [ms])
    const wartet = await blocked(p2)
    await c1.query('commit')
    const r2 = (await p2).rows[0].r
    await c2.query('commit')
    const d = (await admin.query(`select count(*)::int n from public.live_decisions where state = 'green'`)).rows[0].n
    ok('2 Klick gegen Abschluss: Klick wartet', wartet)
    ok('2 Klick gegen Abschluss: genau eine Reservierung, Klick danach already_decided', f.ok === true && r2.reason === 'already_decided' && d === 1, JSON.stringify({f, r2, d}))
    await c1.end(); await c2.end()
  }

  // 3) Abschluss gegen Abbruch
  await reset()
  {
    const c1 = await conn(A), c2 = await conn(A)
    const r = await asAuth(c1, `select public.live_take_click('sec_anna','DE','7001',$1,0) r`, [ms])
    await seen(); await befund()
    await c1.query('begin'); await c1.query('set local role authenticated')
    const cx = (await c1.query(`select public.live_take_cancel($1) r`, [r.order])).rows[0].r
    await c2.query('begin'); await c2.query('set local role authenticated')
    const p2 = c2.query(`select public.live_take_finish($1) r`, [r.order])
    const wartet = await blocked(p2)
    await c1.query('commit')
    const f = (await p2).rows[0].r
    await c2.query('commit')
    const d = (await admin.query(`select count(*)::int n from public.live_decisions`)).rows[0].n
    ok('3 Abbruch gegen Abschluss: abgebrochen, keine Reservierung', wartet && cx.ok === true && f.state === 'abgebrochen' && d === 0, JSON.stringify({wartet, cx, f, d}))
    await c1.end(); await c2.end()
  }

  // 4) Zwei Nutzer, derselbe Creator, gleichzeitiger Abschluss
  await reset()
  {
    const ca = await conn(A), cb = await conn(B)
    const ra = await asAuth(ca, `select public.live_take_click('sec_anna','DE','7001',$1,0) r`, [ms])
    const rb = await asAuth(cb, `select public.live_take_click('sec_anna','DE','7001',$1,0) r`, [ms])
    await seen(); await befund()
    await ca.query('begin'); await ca.query('set local role authenticated')
    const fa = (await ca.query(`select public.live_take_finish($1) r`, [ra.order])).rows[0].r
    await cb.query('begin'); await cb.query('set local role authenticated')
    const pb = cb.query(`select public.live_take_finish($1) r`, [rb.order])
    const wartet = await blocked(pb)
    await ca.query('commit')
    const fb = (await pb).rows[0].r
    await cb.query('commit')
    const d = (await admin.query(`select decided_by from public.live_decisions`)).rows
    ok('4 Zwei Nutzer: zweiter wartet, genau eine Reservierung (A), B version_conflict',
      wartet && fa.ok === true && fb.reason === 'version_conflict' && d.length === 1 && d[0].decided_by === A, JSON.stringify({fa, fb, d}))
    await ca.end(); await cb.end()
  }

  // 5) Kein Deadlock: zwei Klicks auf zwei Creator mit abgelaufenen Altauftraegen, gleichzeitig (gleiche Marktsperre)
  await reset()
  {
    const c1 = await conn(A), c2 = await conn(A)
    await asAuth(c1, `select public.live_take_click('sec_anna','DE','7001',$1,0) r`, [ms])
    await asAuth(c1, `select public.live_take_click('sec_bert','DE','7101',$1,0) r`, [ms])
    await admin.query(`update public.live_take_orders set clicked_at = clicked_at - interval '20 minutes', expires_at = expires_at - interval '20 minutes'`)
    // Protokolleintrag mitverschieben, sonst wirkt die eigene Anforderung fremd (v6.2/v6.3-Schutzregeln)
    await admin.query(`update public.live_check_attempts a set attempted_at = attempted_at - interval '20 minutes' from public.live_rooms r
      where a.room_id = r.room_id and a.creator_id = r.creator_id and a.attempted_at = r.check_requested_at`)
    await admin.query(`update public.live_rooms set check_requested_at = check_requested_at - interval '20 minutes'`)
    // v6: jeder RPC-Aufruf ist eine eigene Transaktion (wie PostgREST); die Marktsperre gilt bis zum Ende des Aufrufs.
    // Beide Klicks gleichzeitig ohne offene Transaktion: der zweite wartet hoechstens kurz, kein Deadlock.
    await c1.query('set role authenticated'); await c2.query('set role authenticated')
    let err = null
    const t0 = Date.now()
    const [a1, a2] = await Promise.all([
      c1.query(`select public.live_take_click('sec_anna','DE','7001',$1,0) r`, [ms]).catch((e) => { err = e; return null }),
      c2.query(`select public.live_take_click('sec_bert','DE','7101',$1,0) r`, [ms]).catch((e) => { err = e; return null }),
    ])
    const dauer = Date.now() - t0
    await c1.query('reset role'); await c2.query('reset role')
    const st = (await admin.query(`select state, count(*)::int n from public.live_take_orders group by state order by state`)).rows
    const fresh = a1 && a2 && a1.rows[0].r.ok === true && a2.rows[0].r.ok === true
    ok('5 Kein Deadlock bei gleichzeitigen Klicks auf zwei Creator (je Aufruf eigene Transaktion)', !err && fresh && dauer < 2000 && st.find((q) => q.state === 'abgelaufen')?.n === 2 && st.find((q) => q.state === 'offen')?.n === 2, err ? err.message : JSON.stringify({st, dauer}))
    await c1.end(); await c2.end()
  }

  // 6) Klick gegen Raster (live_check_attempt haelt die Marktsperre): Klick wartet, kein Deadlock, Budget gezaehlt
  await reset()
  {
    const cr = await conn(null), ck = await conn(A)
    await admin.query(`insert into public.live_check_attempts (market, room_id, creator_id, kind, attempted_at)
      select 'DE', (8000 + g)::text, 'c' || g, 'neu', now() - interval '30 minutes' from generate_series(1,178) g`)
    await admin.query(`insert into public.live_rooms (market, room_id, creator_id, handle, handle_seen_at, source, first_seen_at, status, status_at, in_master) values ('DE','7201','sec_carl','carl', now(), 'scout_feed', now(), 'live', now(), true)`)
    await cr.query('begin')
    const rr = (await raster(cr, '7201', 'sec_carl', 180)).rows[0].r
    await ck.query('begin'); await ck.query('set local role authenticated')
    const pk = ck.query(`select public.live_take_click('sec_anna','DE','7001',$1,0) r`, [ms])
    const wartet = await blocked(pk)
    await cr.query('commit')
    const k = (await pk).rows[0].r
    await ck.query('commit')
    const o = (await admin.query(`select request_kind from public.live_take_orders where id = $1`, [k.order])).rows[0]
    const n = (await admin.query(`select count(*)::int n from public.live_check_attempts where market = 'DE' and attempted_at > now() - interval '1 hour'`)).rows[0].n
    ok('6 Klick gegen Raster: Klick wartet auf Marktsperre, danach 180. Platz, nie darueber', rr === 'ok' && wartet && k.ok === true && o?.request_kind === 'neu' && n === 180, JSON.stringify({rr, k, o, n}))
    const k2 = await asAuth(ck, `select public.live_take_click('sec_bert','DE','7101',$1,0) r`, [ms])
    const n2 = (await admin.query(`select count(*)::int n from public.live_check_attempts where market = 'DE' and attempted_at > now() - interval '1 hour'`)).rows[0].n
    ok('6b Budget voll: Klick wartet (kein_pruefbudget), Protokoll bleibt bei 180', k2.waiting === 'kein_pruefbudget' && n2 === 180, JSON.stringify({k2, n2}))
    await cr.end(); await ck.end()
  }

  // 7) Klick gegen gleichzeitige zweite Anforderung (live_request_check, gleicher Raum, Zeilensperre gehalten)
  await reset()
  {
    const cq = await conn(B), ck = await conn(A)
    await cq.query('begin'); await cq.query('set local role authenticated')
    await cq.query(`select public.live_request_check('DE','7001')`)
    await ck.query('begin'); await ck.query('set local role authenticated')
    const pk = ck.query(`select public.live_take_click('sec_anna','DE','7001',$1,0) r`, [ms])
    const wartet = await blocked(pk)
    await cq.query('commit')
    const k = (await pk).rows[0].r
    await ck.query('commit')
    const o = (await admin.query(`select request_kind from public.live_take_orders where id = $1`, [k.order])).rows[0]
    const att = (await admin.query(`select count(*)::int n from public.live_check_attempts where market = 'DE'`)).rows[0].n
    ok('7 Klick gegen live_request_check: Klick wartet auf Zeilensperre, haengt sich an, keine zweite Anforderung',
      wartet && k.ok === true && o?.request_kind === 'angehaengt' && att === 0, JSON.stringify({wartet, k, o, att}))
    const cr = await conn(null)
    await admin.query(`insert into public.live_rooms (market, room_id, creator_id, handle, handle_seen_at, source, first_seen_at, status, status_at, in_master) values ('DE','7301','sec_dora','dora', now(), 'scout_feed', now(), 'live', now(), true)`)
    await cr.query('begin'); await cr.query(`select pg_advisory_xact_lock(hashtext('live_check_attempt:DE'))`)
    const t0 = Date.now()
    const q = await asAuth(cq, `select public.live_request_check('DE','7301') r`, [])
    const dt = Date.now() - t0
    await cr.query('commit')
    ok('7b Luecke benannt: live_request_check laeuft trotz gehaltener Marktsperre (je Aufruf hoechstens eine fremde Anforderung)', q !== null && dt < 2000, `${dt} ms`)
    await cq.end(); await ck.end(); await cr.end()
  }

  // 8) live_decide gegen live_take_finish auf denselben Creator: Creator-Sperre serialisiert, genau eine Reservierung
  await reset()
  {
    const ca = await conn(A), cb = await conn(B)
    const ra = await asAuth(ca, `select public.live_take_click('sec_anna','DE','7001',$1,0) r`, [ms])
    await seen(); await befund()
    await ca.query('begin'); await ca.query('set local role authenticated')
    const fa = (await ca.query(`select public.live_take_finish($1) r`, [ra.order])).rows[0].r
    await cb.query('begin'); await cb.query('set local role authenticated')
    const pb = cb.query(`select public.live_decide('sec_anna','DE','7001','green',0) r`)
    const wartet = await blocked(pb)
    await ca.query('commit')
    const dr = (await pb).rows[0].r
    await cb.query('commit')
    const d = (await admin.query(`select count(*)::int n from public.live_decisions where state = 'green'`)).rows[0].n
    ok('8 live_decide gegen finish: wartet, genau eine Reservierung, live_decide already_decided', wartet && fa.ok === true && dr.reason === 'already_decided' && d === 1, JSON.stringify({fa, dr, d}))
    await ca.end(); await cb.end()
  }

  // 9) Viele wartende Auftraege bremsen den Raster nicht: 20 Auftraege ohne Budget pollen gleichzeitig, Raster misst
  await reset()
  {
    await admin.query(`insert into public.live_check_attempts (market, room_id, creator_id, kind, attempted_at)
      select 'DE', (8000 + g)::text, 'c' || g, 'neu', now() - interval '30 minutes' from generate_series(1,180) g`)
    await admin.query(`insert into public.live_rooms (market, room_id, creator_id, handle, handle_seen_at, source, started_at, first_seen_at, status, status_at, in_master)
      select 'DE', (7400 + g)::text, 'sec_w' || g, 'w' || g, now(), 'scout_feed', $1, $1, 'live', now(), true from generate_series(1,20) g`, [start])
    const ck = await conn(A)
    const orders = []
    for (let g = 1; g <= 20; g++) orders.push((await asAuth(ck, `select public.live_take_click($1,'DE',$2,$3,0) r`, ['sec_w' + g, String(7400 + g), ms])).order)
    await admin.query(`update public.live_take_orders set attempt_at = attempt_at - interval '31 seconds'`)
    const polls = await Promise.all(orders.map(async () => conn(A)))
    const cr = await conn(null)
    const lat = []
    let stop = false
    const rasterLoop = (async () => { while (!stop) { const t = Date.now(); await raster(cr, '7001', 'sec_anna', 0); lat.push(Date.now() - t) } })()
    const t0 = Date.now()
    for (let runde = 0; runde < 3; runde++) await Promise.all(orders.map((id, i) => asAuth(polls[i], `select public.live_take_finish($1) r`, [id])))
    const dt = Date.now() - t0
    stop = true; await rasterLoop
    lat.sort((a, b) => a - b)
    const p95 = lat[Math.floor(lat.length * 0.95)] ?? 0, max = lat.at(-1) ?? 0
    const versuche = (await admin.query(`select count(*)::int n from public.live_take_orders where attempt_at > now() - interval '20 seconds'`)).rows[0].n
    const prot = (await admin.query(`select count(*)::int n from public.live_check_attempts where market='DE'`)).rows[0].n
    ok('9 20 wartende Auftraege x 3 Abrufe: Raster p95 < 300 ms, je Auftrag ein Versuch in 30 s, Protokoll unveraendert',
      p95 < 300 && versuche === 20 && prot === 180,
      `Raster ${lat.length} Aufrufe, p95 ${p95} ms, max ${max} ms, Abrufe gesamt ${dt} ms, Versuche ${versuche}, Protokoll ${prot}`)
    for (const p of polls) await p.end()
    await ck.end(); await cr.end()
  }
  // 10) B1-RASTER-1301: Auftrag wartet auf Budget; der Raster fordert denselben Raum an (Marktsperre in offener
  // Transaktion, ohne Creator-Sperre). finish wartet auf die Marktsperre und haengt sich danach an, ueberschreibt nie.
  await reset()
  {
    const ck = await conn(A), cr = await conn(null), cf = await conn(A)
    await admin.query(`insert into public.live_check_attempts (market,room_id,creator_id,kind,attempted_at)
      select 'DE',(8000+g)::text,'c'||g,'neu',now()-interval '8 minutes 45 seconds' from generate_series(1,30) g`)
    const k = await asAuth(ck, `select public.live_take_click('sec_anna','DE','7001',$1,0) r`, [ms])
    await admin.query(`update public.live_check_attempts set attempted_at=attempted_at-interval '31 seconds' where market='DE'`)
    await admin.query(`update public.live_take_orders set attempt_at=attempt_at-interval '31 seconds' where id=$1`, [k.order])
    await cr.query('begin')
    const rr = (await cr.query(`select public.live_check_attempt('DE','7001','sec_anna',null,'neu',180,30) r`)).rows[0].r
    const pf = (async () => { await cf.query('set role authenticated'); try { return (await cf.query(`select public.live_take_finish($1) r`, [k.order])).rows[0].r } finally { await cf.query('reset role') } })()
    const wartet = await blocked(pf)
    const reqRaster = (await cr.query(`select check_requested_at t from public.live_rooms where room_id='7001'`)).rows[0].t
    await cr.query('commit')
    const f = await pf
    const nach = (await admin.query(`select check_requested_at t from public.live_rooms where room_id='7001'`)).rows[0].t
    const o = (await admin.query(`select request_kind, request_at from public.live_take_orders where id=$1`, [k.order])).rows[0]
    const att = (await admin.query(`select count(*)::int n from public.live_check_attempts where market='DE'`)).rows[0].n
    ok('10 finish gegen Raster-Anforderung: wartet auf Marktsperre, haengt sich an, ueberschreibt nicht, kein zweiter Versuch',
      k.waiting === 'kein_pruefbudget' && rr === 'ok' && wartet && +nach === +reqRaster && o.request_kind === 'angehaengt' && +o.request_at === +reqRaster && att === 31 && f.state === 'offen',
      JSON.stringify({k: k.waiting, rr, wartet, f, o: o.request_kind, att, gleich: +nach === +reqRaster}))
    await ck.end(); await cr.end(); await cf.end()
  }
  // 11) v6.2 (Codex P2): Frist laeuft ab, waehrend finish auf die Marktsperre wartet. Danach liegen Anforderung, Befund
  // und Sichtung vor - finish darf trotzdem NICHT reservieren, sondern meldet abgelaufen.
  await reset()
  {
    const ck = await conn(A), cr = await conn(null), cf = await conn(A)
    await admin.query(`insert into public.live_check_attempts (market,room_id,creator_id,kind,attempted_at)
      select 'DE',(8000+g)::text,'c'||g,'neu',now()-interval '8 minutes 45 seconds' from generate_series(1,30) g`)
    const k = await asAuth(ck, `select public.live_take_click('sec_anna','DE','7001',$1,0) r`, [ms])
    await admin.query(`update public.live_check_attempts set attempted_at=attempted_at-interval '31 seconds' where market='DE'`)
    await admin.query(`update public.live_take_orders set attempt_at=attempt_at-interval '31 seconds', expires_at = clock_timestamp() + interval '600 milliseconds' where id=$1`, [k.order])
    await cr.query('begin')
    await cr.query(`select public.live_check_attempt('DE','7001','sec_anna',null,'neu',180,30)`)
    await cr.query(`insert into public.live_eligibility_checks (market, creator_id, room_id, result, checked_at, source) values ('DE','sec_anna','7001','eligible',clock_timestamp(),'backstage_pruefdienst')`)
    await cr.query(`update public.live_rooms set status_at = clock_timestamp() where room_id = '7001'`)
    const pf = (async () => { await cf.query('set role authenticated'); try { return (await cf.query(`select public.live_take_finish($1) r`, [k.order])).rows[0].r } finally { await cf.query('reset role') } })()
    const wartet = await blocked(pf)
    await sleep(800)                                   // Frist ist jetzt abgelaufen, Sperre noch gehalten
    await cr.query('commit')
    const f = await pf
    const d = (await admin.query(`select count(*)::int n from public.live_decisions`)).rows[0].n
    ok('11 Frist laeuft waehrend der Sperrwartezeit ab: finish meldet abgelaufen, keine Reservierung',
      k.waiting === 'kein_pruefbudget' && wartet && f.state === 'abgelaufen' && d === 0, JSON.stringify({wartet, f, d}))
    await ck.end(); await cr.end(); await cf.end()
  }
  {
    // 14) Einspielpruefung: md5(prosrc) von live_ist_kandidat und live_decide (Postgres 17, CR-frei) = Werte im Entwurf
    {
      const r = (await admin.query(`select proname, md5(prosrc) n, position(chr(13) in prosrc) cr from pg_proc
        where oid in ('public.live_decide(text,text,text,text,integer)'::regprocedure, 'public.live_ist_kandidat(text,boolean,text[])'::regprocedure)`)).rows
      ok('14 Einspielpruefung: Werte im Entwurf = md5(prosrc) der 0089-Fassung (Postgres 17)', r.length === 2 && r.every((x) => x.cr === 0 && M.includes(`'${x.n}'`)), JSON.stringify(r))
    }
    // 12) REGEL-0646: "neu" ohne Master. Klick/Abschluss und live_decide nach derselben Regel; gleichzeitig auf
    // denselben Creator genau eine Reservierung; "backstage" allein und eigener Creator lehnen beide Wege ab.
    await reset()
    {
      await admin.query(`update public.live_rooms set in_master = false, labels = '{neu}'`)
      const ca = await conn(A), cb = await conn(B)
      const ra = await asAuth(ca, `select public.live_take_click('sec_anna','DE','7001',$1,0) r`, [ms])
      // live_decide verlangt eine Anforderung: fuer sec_bert ueber den Klick-Weg desselben Admins B
      const rb = await asAuth(cb, `select public.live_take_click('sec_bert','DE','7101',$1,0) r`, [ms])
      await seen(); await befund(); await befund('7101', 'sec_bert')
      // live_decide (B) auf sec_bert, gleichzeitig live_take_finish (A) auf sec_anna, dann beide auf denselben Creator
      const db = await asAuth(cb, `select public.live_decide('sec_bert','DE','7101','green',0) r`, [])
      await ca.query('begin'); await ca.query('set local role authenticated')
      const fa = (await ca.query(`select public.live_take_finish($1) r`, [ra.order])).rows[0].r
      await cb.query('begin'); await cb.query('set local role authenticated')
      const pb = cb.query(`select public.live_decide('sec_anna','DE','7001','green',0) r`)
      const wartet = await blocked(pb)
      await ca.query('commit')
      const da = (await pb).rows[0].r
      await cb.query('commit')
      const g = (await admin.query(`select creator_id, decided_by from public.live_decisions where state = 'green' order by 1`)).rows
      const m = (await admin.query(`select count(*)::int n from public.live_rooms where in_master`)).rows[0].n
      ok('12 REGEL-0646 "neu": Klick und Abschluss reservieren wie live_decide, gleichzeitig genau eine Reservierung, Masterliste unveraendert',
        ra.ok === true && rb.ok === true && db.ok === true && fa.ok === true && wartet && da.reason === 'already_decided'
          && g.length === 2 && g[0].creator_id === 'sec_anna' && g[0].decided_by === A && g[1].decided_by === B && m === 0,
        JSON.stringify({ra: ra.ok, db, fa, wartet, da, g, m}))
      await ca.end(); await cb.end()
    }
    await reset()
    {
      await admin.query(`update public.live_rooms set in_master = false, labels = '{backstage}' where room_id = '7001'`)
      await admin.query(`update public.live_rooms set in_master = false, labels = '{neu}' where room_id = '7101'`)
      await admin.query(`insert into public.live_rooms (market, room_id, creator_id, handle, handle_seen_at, source, first_seen_at, status, status_at, is_team)
        values ('FR','4002','sec_bert','bert',now(),'scout_feed',now() - interval '1 hour','ended',now() - interval '1 hour',true)`)
      await admin.query(`update public.live_rooms set check_requested_at = now() - interval '30 seconds' where market = 'DE'`)
      await seen(); await befund(); await befund('7101', 'sec_bert')
      const ca = await conn(A)
      const k1 = await asAuth(ca, `select public.live_take_click('sec_anna','DE','7001',$1,0) r`, [ms])
      const k2 = await asAuth(ca, `select public.live_take_click('sec_bert','DE','7101',$1,0) r`, [ms])
      const d1 = await asAuth(ca, `select public.live_decide('sec_anna','DE','7001','green',0) r`, [])
      const d2 = await asAuth(ca, `select public.live_decide('sec_bert','DE','7101','green',0) r`, [])
      const n = (await admin.query(`select count(*)::int n from public.live_decisions`)).rows[0].n
      ok('12b REGEL-0646 Backstage allein und eigener Creator (Teamzeile FR): beide Wege not_candidate',
        [k1.reason, k2.reason, d1.reason, d2.reason].every((x) => x === 'not_candidate') && n === 0, JSON.stringify({k1, k2, d1, d2, n}))
      await ca.end()
    }
    // 13) Rueckweg 0088 dann 0089 gegen den Ausgangsstand (Produktionskette ohne 0088/0089), normierte md5
    {
      const cBasis = await conn(null, 'rw_basis')
      await kette(cBasis, [], false)
      const basis = (await cBasis.query(NORM)).rows
      // 13a) Kette ohne 0089: 0088 bricht ab
      await abbruch(cBasis, '13a Produktionskette ohne 0089: 0088 bricht beim Einspielen ab, nichts angelegt')
      await cBasis.end()
      // 15) 0089-Rueckweg bei bestehendem 0088: Abbruch, nichts geaendert (Sperre im 0089-Rueckweg, 03+21)
      {
        const c = await conn(null, 'rw_b')
        await kette(c, EIN, false)
        const vor = (await c.query(NORM)).rows
        let fehler = null
        try { await c.query(BACK89) } catch (e) { fehler = e.message }
        await c.query('rollback')
        const nach = (await c.query(NORM)).rows
        const klick = (await c.query(`select to_regprocedure('public.live_take_click(text,text,text,bigint,integer)')::text k`)).rows[0].k
        ok('15 0089-Rueckweg bei bestehendem 0088: Abbruch, nichts geaendert', fehler !== null && JSON.stringify(vor) === JSON.stringify(nach) && klick !== null,
          JSON.stringify({fehler: (fehler ?? '').slice(0, 140), klick}))
        await c.end()
      }
      for (const [db, zur, name] of [['rw_a', [BACK, BACK89], 'Rueckweg 0088 dann 0089']]) {
        const c = await conn(null, db)
        await kette(c, [...EIN, ...zur], false)
        const ist = (await c.query(NORM)).rows
        const rest = (await c.query(`select (select count(*)::int from pg_proc where proname like 'live_take%') take,
          to_regclass('public.live_take_orders')::text o, to_regclass('public.portal_scout_access')::text s,
          to_regprocedure('public.live_ist_kandidat(text,boolean,text[])')::text k,
          has_function_privilege('authenticated', 'public.live_ist_kandidat(text,boolean,text[])', 'execute') auth_darf,
          has_function_privilege('anon', 'public.live_ist_kandidat(text,boolean,text[])', 'execute') anon_darf`)).rows[0]
        const ld = ist.find((r) => r.proname === 'live_decide')?.h
        ok(`13 ${MODUS} ${name}: Ausgangsstand normiert (live_decide ${ld}), live_ist_kandidat bleibt gesperrt`,
          JSON.stringify(ist) === JSON.stringify(basis) && ld === 'f00809b75e5f2d41d1495134bf394c41' && rest.take === 0 && rest.o === null
            && rest.s === null && rest.k === 'live_ist_kandidat(text,boolean,text[])' && rest.auth_darf === false && rest.anon_darf === false,
          JSON.stringify(rest))
        await c.end()
      }
    }
  }
  }
  await admin.end()
} catch (e) {
  console.log('ABBRUCH ' + (e?.stack || e))
  results.push(['Lauf', false, String(e)])
} finally {
  let gestoppt = false
  try { await Promise.race([server.stop().then(() => { gestoppt = true }), sleep(15000).then(() => { throw new Error('stop timeout') })]) } catch (e) { console.log('stop: ' + e) }
  clearTimeout(guard)
  if (!(gestartet && gestoppt)) {
    results.push(['Stopp', false, 'nicht bestaetigt'])
    console.log('Datenordner bleibt: ' + DIR + ' (von Hand loeschen, wenn kein postgres-Prozess mehr laeuft)')
  } else {
    try { await aufraeumen() } catch (e) { results.push(['Aufraeumen', false, String(e)]) }
  }
}
const fail = results.filter((r) => !r[1]).length
for (const r of results) if (!r[1]) console.log('NICHT BESTANDEN ' + r[0] + ' · ' + r[2])
console.log(`ERGEBNIS ${results.length - fail}/${results.length} bestanden`)
process.exit(fail ? 1 : 0)
