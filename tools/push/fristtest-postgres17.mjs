// Aufruf wie paralleltest-postgres17.mjs (isolierter Ordner mit embedded-postgres + pg). Optional MIGRATION=<pfad> fuer Gegenprobe.
// Push 1.5 · Frist läuft ab, WÄHREND eine Abgabe auf die Sperre wartet (echtes Postgres 17, zwei+ Verbindungen).
// Die Uhr wird im Test über eine Tabelle verschoben (nur in dieser Wegwerf-Datenbank). Nur 127.0.0.1, Daten danach gelöscht.
import EmbeddedPostgres from 'embedded-postgres'
import pg from 'pg'
import {readFileSync, rmSync} from 'node:fs'
import {createHash, randomBytes} from 'node:crypto'

const MIGRATION = readFileSync(process.env.MIGRATION ?? 'C:/Projects/zoe-wt-planung/supabase/migrations/0070_push_planung.sql', 'utf8')
const DIR = 'C:/ZOE_RUNTIME/pgtest/data2'
const PORT = 54331
const hash = (s) => createHash('sha256').update(s).digest('hex')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const DEADLINE = '2027-01-04T00:00:00+01:00'        // Mo 00:00 Berlin für Mittwoch 06.01.2027
const db = new EmbeddedPostgres({databaseDir: DIR, user: 'test', password: 'test-lokal', port: PORT, persistent: false,
  postgresFlags: ['-c', 'listen_addresses=127.0.0.1']})
const log = []; let fail = 0
const check = (name, cond, detail) => { log.push(`${cond ? 'OK ' : 'FEHLER'} ${name}${cond ? '' : ' · ' + JSON.stringify(detail)}`); if (!cond) fail++ }

try {
  await db.initialise(); await db.start(); await db.createDatabase('push')
  const conn = async () => { const c = new pg.Client({host: '127.0.0.1', port: PORT, user: 'test', password: 'test-lokal', database: 'push'}); await c.connect(); return c }
  const S = await conn()
  await S.query(`create role anon; create role authenticated; create role service_role; create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
    create function public.portal_is_allowed_admin() returns boolean language sql stable as $$ select coalesce(current_setting('test.admin', true), '') = '1' $$;`)
  await S.query(MIGRATION)
  // Testuhr: Tabelle, von einer dritten Verbindung verstellbar (nur in dieser Wegwerf-Datenbank)
  await S.query(`create table test_clock(t timestamptz not null); insert into test_clock values ('${DEADLINE}'::timestamptz - interval '1 hour');
    create or replace function public.push_clock() returns timestamptz language sql volatile as $$ select t from test_clock $$;`)
  await S.query(`select set_config('test.admin', '1', false)`)
  const one = async (c, sql, p) => (await c.query(sql, p)).rows[0].r
  const camp = await one(S, `select public.push_admin_campaign('DE', '2027-01-06') as r`)
  const people = ['fristA', 'kontrolle', 'abgleich'].map((h, i) => ({creator_id: String(7400000000000000000n + BigInt(i)), handle: 'test.' + h, language: 'DE', origin: 'test', eligible: true}))
  await one(S, `select public.push_admin_roster($1, $2::jsonb, $3::timestamptz - interval '2 hours', true, 'test') as r`, [camp.campaign_id, JSON.stringify(people), DEADLINE])
  const tokens = {}
  for (const p of people) { tokens[p.creator_id] = randomBytes(32).toString('base64url'); await one(S, `select public.push_admin_link($1, $2, $3) as r`, [camp.campaign_id, p.creator_id, hash(tokens[p.creator_id])]) }
  const setClock = (iso) => S.query(`update test_clock set t = $1`, [iso])

  // Szenario: A hält die Empfängerzeile, B wartet mit seiner Abgabe, währenddessen springt die Uhr über die Frist
  async function scenario(person, startClock, jumpTo) {
    await setClock(startClock)
    const A = await conn(), B = await conn()
    await A.query('begin')
    await A.query(`select 1 from push_recipients where creator_id = $1 for update`, [person.creator_id])
    const pending = one(B, `select public.push_link_save($1, 'times', '{20:00,"","","",""}', 0) as r`, [hash(tokens[person.creator_id])])
    await sleep(300)                                   // B hängt jetzt an der Sperre
    const waiting = (await S.query(`select count(*)::int as n from pg_stat_activity where wait_event_type = 'Lock'`)).rows[0].n
    if (jumpTo) await setClock(jumpTo)
    await A.query('commit')
    const res = await pending
    await A.end(); await B.end()
    return {res, waiting}
  }

  const t1 = await scenario(people[0], '2027-01-03T23:59:59+01:00', '2027-01-04T00:00:01+01:00')
  check('B wartete wirklich auf die Sperre', t1.waiting >= 1, t1.waiting)
  check('Frist während des Wartens abgelaufen -> closed', t1.res.ok === false && t1.res.reason === 'closed', t1.res)
  check('keine Antwort gespeichert', (await S.query(`select count(*)::int n from push_plan_slots where creator_id = $1`, [people[0].creator_id])).rows[0].n === 0)

  const t2 = await scenario(people[1], '2027-01-03T23:59:58+01:00', null)
  check('Kontrolle ohne Uhrsprung -> gespeichert', t2.res.ok === true, t2.res)

  // Abgleich wird während des Wartens zu alt (über 48 h): Frist künstlich weit, nur Abgleichalter zählt
  await S.query(`update push_campaigns set grace_until = '2027-01-10T00:00:00+01:00' where id = $1`, [camp.campaign_id])
  const t3 = await scenario(people[2], '2027-01-03T23:59:00+01:00', '2027-01-05T23:00:00+01:00')
  check('Abgleich während des Wartens zu alt -> roster_stale', t3.res.ok === false && t3.res.reason === 'roster_stale', t3.res)
  await S.end()
} catch (e) { fail++; log.push('ABBRUCH: ' + (e?.message ?? e)) }
finally {
  try { await db.stop() } catch {}
  await sleep(2000)
  try { rmSync(DIR, {recursive: true, force: true, maxRetries: 10, retryDelay: 500}); log.push('Testdatenbank gelöscht') } catch (e) { log.push('Löschen fehlgeschlagen: ' + e.message) }
}
log.push(fail ? `ERGEBNIS: ${fail} Fehler` : 'ERGEBNIS: alles korrekt')
console.log(log.join('\n'))
process.exit(fail ? 1 : 0)
