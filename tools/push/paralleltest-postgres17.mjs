// Aufruf: in einem isolierten Ordner "npm i embedded-postgres@17.12.0-beta.19 pg", Datei dorthin kopieren, Pfad MIGRATION anpassen, "node paralleltest-postgres17.mjs".
// Push 1.5 · Paralleltest mit ECHTEM Postgres 17 (portabel per npm, nur 127.0.0.1, Daten danach gelöscht).
// Zwei echte Verbindungen, mehrere Runden: erste Einreichung je Runde/Person ist endgültig,
// zweite gleichzeitige Abgabe -> already_submitted; paralleler Link-Ersatz -> genau einer gewinnt.
// Keine Verbindung zu Supabase, keine echten Daten.
import EmbeddedPostgres from 'embedded-postgres'
import pg from 'pg'
import {readFileSync, rmSync} from 'node:fs'
import {createHash, randomBytes} from 'node:crypto'
import assert from 'node:assert/strict'

const MIGRATION = readFileSync('C:/Projects/zoe-wt-planung/supabase/migrations/0070_push_planung.sql', 'utf8')
const DIR = 'C:/ZOE_RUNTIME/pgtest/data'
const PORT = 54329
const hash = (s) => createHash('sha256').update(s).digest('hex')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const ROUNDS = 25

const db = new EmbeddedPostgres({databaseDir: DIR, user: 'test', password: 'test-lokal', port: PORT, persistent: false,
  postgresFlags: ['-c', 'listen_addresses=127.0.0.1']})
const log = []
let fail = 0
try {
  await db.initialise(); await db.start(); await db.createDatabase('push')
  const conn = async () => { const c = new pg.Client({host: '127.0.0.1', port: PORT, user: 'test', password: 'test-lokal', database: 'push'}); await c.connect(); return c }
  const setup = await conn()
  log.push('Postgres: ' + (await setup.query('select version()')).rows[0].version.split(',')[0])
  await setup.query(`create role anon; create role authenticated; create role service_role; create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
    create function public.portal_is_allowed_admin() returns boolean language sql stable as $$ select coalesce(current_setting('test.admin', true), '') = '1' $$;`)
  await setup.query(MIGRATION)
  await setup.query(`select set_config('test.admin', '1', false)`)
  const camp = (await setup.query(`select public.push_admin_campaign('DE', '2027-01-06') as r`)).rows[0].r
  const rows = Array.from({length: ROUNDS}, (_, i) => ({creator_id: String(7200000000000000000n + BigInt(i)), handle: `test.p${i}`, language: 'DE', origin: 'test', eligible: true}))
  const ro = (await setup.query(`select public.push_admin_roster($1, $2::jsonb, now() - interval '1 minute', true, 'test') as r`, [camp.campaign_id, JSON.stringify(rows)])).rows[0].r
  assert.equal(ro.ok, true)

  const A = await conn(), B = await conn()
  for (const c of [A, B]) await c.query(`select set_config('test.admin', '1', false)`)
  const one = async (c, sql, p) => (await c.query(sql, p)).rows[0].r

  // Runde 1: A hält die Transaktion offen, B wartet auf die Sperre, dann COMMIT von A
  // Runde 2: beide ohne explizite Transaktion exakt gleichzeitig
  let okHold = 0, okSim = 0
  for (let i = 0; i < ROUNDS; i++) {
    const id = rows[i].creator_id, token = randomBytes(32).toString('base64url')
    assert.equal((await one(setup, `select public.push_admin_link($1, $2, $3) as r`, [camp.campaign_id, id, hash(token)])).ok, true)
    const save = (c, dec, sl) => one(c, `select public.push_link_save($1, $2, $3::text[], 0) as r`, [hash(token), dec, sl])
    let ra, rb
    if (i % 2 === 0) {
      await A.query('begin'); await B.query('begin')
      ra = await save(A, 'times', '{20:00,"","","",""}')
      const pb = save(B, 'no_push', '{"","","","",""}')        // blockiert, bis A abschließt
      await sleep(150)
      await A.query('commit'); rb = await pb; await B.query('commit')
      if (ra.ok && !rb.ok && rb.reason === 'already_submitted') okHold++
      else { fail++; log.push(`Runde ${i} (gehalten) FEHLER: ${JSON.stringify([ra, rb])}`) }
    } else {
      ;[ra, rb] = await Promise.all([save(A, 'times', '{21:00,"","","",""}'), save(B, 'no_push', '{"","","","",""}')])
      const oks = [ra, rb].filter((x) => x.ok).length, other = [ra, rb].find((x) => !x.ok)
      if (oks === 1 && other.reason === 'already_submitted') okSim++
      else { fail++; log.push(`Runde ${i} (gleichzeitig) FEHLER: ${JSON.stringify([ra, rb])}`) }
    }
    const n = (await setup.query(`select (select count(*) from push_plan_slots where creator_id = $1)::int as s, (select count(*) from push_plan_log where creator_id = $1)::int as l`, [id])).rows[0]
    if (n.s !== 1 || n.l !== 1) { fail++; log.push(`Runde ${i}: ${n.s} Antworten, ${n.l} Protokolleinträge`) }
    // danach: weder UPDATE noch DELETE möglich
    try { await setup.query(`update push_plan_slots set decision = 'times', slots = '{23:59,23:59,"","",""}' where creator_id = $1`, [id]); fail++; log.push(`Runde ${i}: UPDATE möglich`) } catch {}
    try { await setup.query(`delete from push_plan_slots where creator_id = $1`, [id]); fail++; log.push(`Runde ${i}: DELETE möglich`) } catch {}
  }
  log.push(`Erste Einreichung: ${okHold}/${Math.ceil(ROUNDS / 2)} Runden mit gehaltener Transaktion, ${okSim}/${Math.floor(ROUNDS / 2)} Runden gleichzeitig ohne Transaktion korrekt (genau 1 Antwort, zweite = already_submitted, 1 Protokolleintrag, UPDATE/DELETE gesperrt)`)

  // Paralleler Link-Ersatz: eine noch offene Person, beide Verbindungen mit Revision 1
  const extra = {creator_id: '7299999999999999999', handle: 'test.link', language: 'DE', origin: 'test', eligible: true}
  await one(setup, `select public.push_admin_roster($1, $2::jsonb, now() - interval '1 minute', true, 'test') as r`, [camp.campaign_id, JSON.stringify([...rows, extra])])
  let linkOk = 0
  for (let i = 0; i < 10; i++) {
    const rev = (await one(setup, `select public.push_admin_week('DE', '2027-01-06') as r`)).rows.find((r) => r.creator_id === extra.creator_id).link_revision
    const t1 = randomBytes(32).toString('base64url'), t2 = randomBytes(32).toString('base64url')
    const call = (c, t) => one(c, `select public.push_admin_link($1, $2, $3, $4) as r`, [camp.campaign_id, extra.creator_id, hash(t), rev === 0 ? null : rev])
    const [x, y] = await Promise.all([call(A, t1), call(B, t2)])
    const oks = [x, y].filter((v) => v.ok).length
    // Erstausstellung (rev 0, beide ohne Revision): zweiter Aufruf sieht einen Link -> stale_revision
    if (oks === 1 && [x, y].find((v) => !v.ok).reason === 'stale_revision') linkOk++
    else { fail++; log.push(`Link-Runde ${i} FEHLER: ${JSON.stringify([x, y])}`) }
  }
  log.push(`Paralleler Link-Ersatz: ${linkOk}/10 Runden genau ein gültiger Link`)
  await A.end(); await B.end(); await setup.end()
} catch (e) {
  fail++; log.push('ABBRUCH: ' + (e?.message ?? e))
} finally {
  try { await db.stop() } catch {}
  await sleep(2000)
  try { rmSync(DIR, {recursive: true, force: true, maxRetries: 10, retryDelay: 500}); log.push('Testdatenbank gelöscht') } catch (e) { log.push('Löschen fehlgeschlagen: ' + e.message) }
}
log.push(fail ? `ERGEBNIS: ${fail} Fehler` : 'ERGEBNIS: alles korrekt')
console.log(log.join('\n'))
process.exit(fail ? 1 : 0)
