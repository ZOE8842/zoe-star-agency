// Paralleltest ENTWURF 0088 gegen eine LOKALE Wegwerf-Postgres (embedded-postgres, nur localhost,
// eigener Port, kein Dienst). Nur Testdaten. Keine Produktionsverbindung, keine Zugangsdaten.
// Aufruf (nur in einem Wegwerf-Ordner mit embedded-postgres@17.12.0-beta.19 und pg@8.13.1, nicht im Repo): node par.mjs <Worktree>
import EmbeddedPostgres from 'embedded-postgres'
import pg from 'pg'
import {readFileSync, rmSync} from 'node:fs'
import {join, dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'

const WT = process.argv[2]
assert.ok(WT && /zoe-wt-klick(app)?$/.test(WT), 'Worktree-Pfad erwartet (zoe-wt-klick oder zoe-wt-klickapp)')
const M = readFileSync(join(WT, 'supabase/entwurf/0088_live_take_orders_ENTWURF.sql'), 'utf8')
const T = readFileSync(join(WT, 'tests/b1-klick-0088-db.test.mjs'), 'utf8').replace(/\r\n/g, '\n')
const b0 = T.indexOf('const BASE = `'), b1 = T.indexOf('`\n', b0 + 14)
assert.ok(b0 > 0 && b1 > b0, 'BASE nicht gefunden')
const BASE = T.slice(b0 + 14, b1)
assert.match(BASE, /create table public\.live_rooms/)
const A = '00000000-0000-4000-8000-00000000000a', B = '00000000-0000-4000-8000-00000000000b'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const HERE = dirname(fileURLToPath(import.meta.url))
const PORT = 55432, DIR = join(HERE, 'data')
// nur den eigenen Wegwerf-Ordner loeschen
assert.ok(/[\\/]_pgtest[\\/]data$/.test(DIR), 'falscher Datenordner')
rmSync(DIR, {recursive: true, force: true})
const server = new EmbeddedPostgres({databaseDir: DIR, user: 'postgres', password: 'nur_test', port: PORT, persistent: false,
  postgresFlags: ['-c', 'listen_addresses=127.0.0.1']})
// Gesamt-Timeout: bei Haengern Server stoppen und Ordner loeschen
const guard = setTimeout(async () => {
  console.log('ABBRUCH Gesamt-Timeout')
  try { await Promise.race([server.stop(), sleep(10000)]) } catch (e) { console.log('stop: ' + e) }
  rmSync(DIR, {recursive: true, force: true})
  process.exit(2)
}, 180000)
const results = []
const ok = (name, cond, info = '') => { results.push([name, !!cond, info]); console.log((cond ? 'PASS ' : 'FAIL ') + name + (info ? ' · ' + info : '')) }

async function conn(uid) {
  const c = new pg.Client({host: '127.0.0.1', port: PORT, user: 'postgres', password: 'nur_test', database: 'klick'})
  await c.connect()
  await c.query(`select set_config('test.admins', $1, false)`, [A + ',' + B])
  await c.query(`select set_config('test.uid', $1, false)`, [uid ?? ''])
  await c.query(`set statement_timeout = '8s'`)
  return c
}
let ADMIN = null
// Statement starten und pruefen, ob es wirklich blockiert: nach 400 ms nicht fertig UND eine Sitzung wartet auf eine Sperre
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
  await server.createDatabase('klick')
  const admin = await conn(null)
  ADMIN = admin
  await admin.query(BASE)
  await admin.query(M)
  const start = '2026-12-23T08:00:00Z'
  const reset = async () => {
    await admin.query(`truncate public.live_take_results, public.live_take_orders, public.live_decisions, public.live_decision_log, public.live_eligibility_checks, public.live_rooms restart identity cascade`)
    await admin.query(`insert into public.live_rooms (market, room_id, creator_id, handle, started_at, first_seen_at, status, status_at, in_master, is_team)
      values ('DE','7001','sec_anna','anna',$1,$1,'live',now() - interval '20 seconds',true,false),
             ('DE','7101','sec_bert','bert',$1,$1,'live',now() - interval '20 seconds',true,false)`, [start])
  }
  const ms = Date.parse(start)
  const asAuth = async (c, sql, params) => { await c.query('set role authenticated'); try { return (await c.query(sql, params)).rows[0].r } finally { await c.query('reset role') } }
  const report = (orderId) => admin.query(`select public.live_take_report($1,'eligible',clock_timestamp(),'7001','pruefdienst_de',null) r`, [orderId]).then((r) => r.rows[0].r)
  const seen = () => admin.query(`update public.live_rooms set status_at = clock_timestamp()`)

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
    ok('1 Doppelklick: zweite Sitzung wartet auf Sperre', wartet)
    ok('1 Doppelklick: derselbe Auftrag, reused, ein offener Auftrag', r2.order === r1.order && r2.reused === true && n === 1, JSON.stringify({r1, r2, n}))
    await c1.end(); await c2.end()
  }

  // 2) Klick gegen Abschluss
  await reset()
  {
    const c1 = await conn(A), c2 = await conn(A)
    const r = await asAuth(c1, `select public.live_take_click('sec_anna','DE','7001',$1,0) r`, [ms])
    await seen(); await report(r.order)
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

  // 3) Abschluss gegen Abbruch (Abbruch zuerst, nicht festgeschrieben)
  await reset()
  {
    const c1 = await conn(A), c2 = await conn(A)
    const r = await asAuth(c1, `select public.live_take_click('sec_anna','DE','7001',$1,0) r`, [ms])
    await seen(); await report(r.order)
    await c1.query('begin'); await c1.query('set local role authenticated')
    const cx = (await c1.query(`select public.live_take_cancel($1) r`, [r.order])).rows[0].r
    await c2.query('begin'); await c2.query('set local role authenticated')
    const p2 = c2.query(`select public.live_take_finish($1) r`, [r.order])
    const wartet = await blocked(p2)
    await c1.query('commit')
    const f = (await p2).rows[0].r
    await c2.query('commit')
    const d = (await admin.query(`select count(*)::int n from public.live_decisions`)).rows[0].n
    ok('3 Abbruch gegen Abschluss: Abschluss wartet auf Zeilensperre', wartet)
    ok('3 Abbruch gegen Abschluss: abgebrochen, keine Reservierung', cx.ok === true && f.state === 'abgebrochen' && d === 0, JSON.stringify({cx, f, d}))
    await c1.end(); await c2.end()
  }
  // 3b) Abschluss zuerst, Abbruch danach
  await reset()
  {
    const c1 = await conn(A), c2 = await conn(A)
    const r = await asAuth(c1, `select public.live_take_click('sec_anna','DE','7001',$1,0) r`, [ms])
    await seen(); await report(r.order)
    await c1.query('begin'); await c1.query('set local role authenticated')
    const f = (await c1.query(`select public.live_take_finish($1) r`, [r.order])).rows[0].r
    await c2.query('begin'); await c2.query('set local role authenticated')
    const p2 = c2.query(`select public.live_take_cancel($1) r`, [r.order])
    const wartet = await blocked(p2)
    await c1.query('commit')
    const cx = (await p2).rows[0].r
    await c2.query('commit')
    const d = (await admin.query(`select count(*)::int n from public.live_decisions where state = 'green'`)).rows[0].n
    const st = (await admin.query(`select state from public.live_take_orders where id = $1`, [r.order])).rows[0].state
    ok('3b Abschluss vor Abbruch: Abbruch wartet, findet erledigt (ok false), genau eine Reservierung',
      wartet && f.ok === true && cx.ok === false && d === 1 && st === 'erledigt', JSON.stringify({f, cx, d, st}))
    await c1.end(); await c2.end()
  }

  // 4) Zwei Nutzer, derselbe Creator, gleichzeitiger Abschluss
  await reset()
  {
    const ca = await conn(A), cb = await conn(B)
    const ra = await asAuth(ca, `select public.live_take_click('sec_anna','DE','7001',$1,0) r`, [ms])
    const rb = await asAuth(cb, `select public.live_take_click('sec_anna','DE','7001',$1,0) r`, [ms])
    await seen(); await report(ra.order); await report(rb.order)
    await ca.query('begin'); await ca.query('set local role authenticated')
    const fa = (await ca.query(`select public.live_take_finish($1) r`, [ra.order])).rows[0].r
    await cb.query('begin'); await cb.query('set local role authenticated')
    const pb = cb.query(`select public.live_take_finish($1) r`, [rb.order])
    const wartet = await blocked(pb)
    await ca.query('commit')
    const fb = (await pb).rows[0].r
    await cb.query('commit')
    const d = (await admin.query(`select decided_by from public.live_decisions`)).rows
    ok('4 Zwei Nutzer: zweiter Abschluss wartet', wartet)
    ok('4 Zwei Nutzer: genau eine Reservierung (A), B version_conflict', fa.ok === true && fb.reason === 'version_conflict' && d.length === 1 && d[0].decided_by === A, JSON.stringify({fa, fb, d}))
    await ca.end(); await cb.end()
  }

  // 5) Kein Deadlock: zwei Klicks desselben Nutzers auf zwei Creator mit abgelaufenen Altauftraegen, ueberkreuzt
  await reset()
  {
    const c1 = await conn(A), c2 = await conn(A)
    const x = await asAuth(c1, `select public.live_take_click('sec_anna','DE','7001',$1,0) r`, [ms])
    const y = await asAuth(c1, `select public.live_take_click('sec_bert','DE','7101',$1,0) r`, [ms])
    await admin.query(`update public.live_take_orders set clicked_at = clicked_at - interval '20 minutes', expires_at = expires_at - interval '20 minutes'`)
    await c1.query('begin'); await c1.query('set local role authenticated')
    await c2.query('begin'); await c2.query('set local role authenticated')
    let err = null
    const [a1, a2] = await Promise.all([
      c1.query(`select public.live_take_click('sec_anna','DE','7001',$1,0) r`, [ms]).catch((e) => { err = e; return null }),
      c2.query(`select public.live_take_click('sec_bert','DE','7101',$1,0) r`, [ms]).catch((e) => { err = e; return null }),
    ])
    await c1.query(err ? 'rollback' : 'commit'); await c2.query(err ? 'rollback' : 'commit')
    const st = (await admin.query(`select state, count(*)::int n from public.live_take_orders group by state order by state`)).rows
    const fresh = a1 && a2 && a1.rows[0].r.ok === true && a2.rows[0].r.ok === true && a1.rows[0].r.reused === false && a2.rows[0].r.reused === false
    const expired = st.find((q) => q.state === 'abgelaufen')?.n, open = st.find((q) => q.state === 'offen')?.n
    ok('5 Kein Deadlock bei gleichzeitigen Klicks auf zwei Creator, Altauftraege abgelaufen, zwei neue offen',
      !err && fresh && expired === 2 && open === 2, err ? err.message : JSON.stringify(st))
    void x; void y
    await c1.end(); await c2.end()
  }
  await admin.end()
} catch (e) {
  console.log('ABBRUCH ' + (e?.stack || e))
  results.push(['Lauf', false, String(e)])
} finally {
  try { await Promise.race([server.stop(), sleep(15000).then(() => { throw new Error('stop timeout') })]) } catch (e) { console.log('stop: ' + e) }
  // Windows gibt den Ordner nach dem Stop verzoegert frei
  rmSync(DIR, {recursive: true, force: true, maxRetries: 20, retryDelay: 500})
  clearTimeout(guard)
}
const fail = results.filter((r) => !r[1]).length
console.log(`ERGEBNIS ${results.length - fail}/${results.length} bestanden`)
process.exit(fail ? 1 : 0)
