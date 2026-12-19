// Push 1.2 · Abnahme der Migration 0070 in einer ISOLIERTEN Testdatenbank (PGlite, im Speicher).
// Keine Verbindung zu Supabase, keine Produktivdaten. Aufruf: node --test tests/push-db.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash, randomBytes} from 'node:crypto'
import {PGlite} from '@electric-sql/pglite'

async function rules() {
  const {stripTypeScriptTypes} = await import('node:module')
  const js = stripTypeScriptTypes(readFileSync(new URL('../lib/push/rules.ts', import.meta.url), 'utf8'))
  return import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'))
}
const MIGRATION = readFileSync(new URL('../supabase/migrations/0070_push_planung.sql', import.meta.url), 'utf8')
const hash = (s) => createHash('sha256').update(s).digest('hex')
const CID = '7100000000000000001'   // Test-Creator ohne Portalprofil
const CID2 = '7100000000000000002'

async function db() {
  const pg = new PGlite()
  // Supabase-Umgebung nachbilden: Rollen, auth.uid(), portal_is_allowed_admin() (Migration 0066)
  await pg.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create function public.portal_is_allowed_admin() returns boolean language sql stable as $$ select coalesce(current_setting('test.admin', true), '') = '1' $$;
  `)
  await pg.exec(MIGRATION)
  // Uhr für Fristtests umstellbar machen (nur in der Testdatenbank)
  await pg.exec(`create or replace function public.push_clock() returns timestamptz language sql stable as
    $$ select coalesce(nullif(current_setting('test.now', true), '')::timestamptz, now()) $$;`)
  const q = async (sql, params = []) => (await pg.query(sql, params)).rows
  const one = async (sql, params) => Object.values((await q(sql, params))[0])[0]
  const setNow = (iso) => pg.query(`select set_config('test.now', $1, false)`, [iso])
  const admin = (on) => pg.query(`select set_config('test.admin', $1, false)`, [on ? '1' : ''])
  return {pg, q, one, setNow, admin}
}

const roster = (rows) => JSON.stringify(rows.map(([creator_id, handle, language, eligible = true]) =>
  ({creator_id, handle, language, origin: 'test', eligible})))

async function setup() {
  const d = await db()
  await d.setNow('2026-12-19T22:00:00+01:00') // Samstagabend Berlin
  await d.admin(true)
  const camp = await d.one(`select public.push_admin_campaign('DE', '2026-12-23')`)
  assert.equal(camp.ok, true)
  // Wochenempfänger aus (hier: Test-)Quelle, vollständig und frisch
  const ro = await d.one(`select public.push_admin_roster($1, $2::jsonb, '2026-12-19T21:00:00+01:00', true, 'test')`,
    [camp.campaign_id, roster([[CID, 'test.creator', 'DE'], [CID2, 'test.zwei', 'TR']])])
  assert.equal(ro.ok, true)
  const token = randomBytes(32).toString('base64url'), token2 = randomBytes(32).toString('base64url')
  assert.equal((await d.one(`select public.push_admin_link($1, $2, $3)`, [camp.campaign_id, CID, hash(token)])).ok, true)
  assert.equal((await d.one(`select public.push_admin_link($1, $2, $3)`, [camp.campaign_id, CID2, hash(token2)])).ok, true)
  await d.admin(false)
  const get = (t = token) => d.one(`select public.push_link_get($1)`, [hash(t)])
  const save = (decision, slots, v, t = token) => d.one(`select public.push_link_save($1, $2, $3, $4)`, [hash(t), decision, slots, v])
  return {...d, camp, token, token2, get, save}
}

test('Frist: Montag 00:00 Berlin als lokale Kalendergrenze (Winter und Sommerzeit)', async () => {
  const d = await db()
  assert.equal(new Date(await d.one(`select public.push_deadline('2026-12-23')`)).toISOString(), '2026-12-20T23:00:00.000Z')
  assert.equal(new Date(await d.one(`select public.push_deadline('2027-07-14')`)).toISOString(), '2027-07-11T22:00:00.000Z')
  // Woche über die Zeitumstellung Ende März 2027 (So 28.03.: Mo 29.03. 00:00 MESZ)
  assert.equal(new Date(await d.one(`select public.push_deadline('2027-03-31')`)).toISOString(), '2027-03-28T22:00:00.000Z')
})

test('Abnahme: Creator ohne Portalprofil, 5 Termine, neu laden, ändern, Tag löschen, Admin + Yang', async () => {
  const d = await setup()
  const first = await d.get()
  assert.equal(first.ok, true); assert.equal(first.open, true); assert.equal(first.version, 0); assert.equal(first.decision, null)
  // Linkaufruf allein speichert nichts
  assert.equal(await d.one(`select count(*)::int from public.push_plan_slots`), 0)
  let r = await d.save('times', ['20:30', '19:00', '21:15', '18:00', '00:10'], 0)
  assert.equal(r.ok, true); assert.equal(r.version, 1)
  const reload = await d.get()
  assert.deepEqual(reload.slots, ['20:30', '19:00', '21:15', '18:00', '00:10'])
  r = await d.save('times', ['20:30', '19:30', '21:15', '18:00', '00:10'], 1) // eine Zeit ändern
  assert.equal(r.version, 2)
  r = await d.save('times', ['20:30', '19:30', '', '18:00', '00:10'], 2)     // Freitag löschen
  assert.equal(r.version, 3)
  assert.deepEqual((await d.get()).slots, ['20:30', '19:30', '', '18:00', '00:10'])
  await d.admin(true)
  const ov = await d.one(`select public.push_admin_overview($1)`, [d.camp.campaign_id])
  const row = ov.rows.find((x) => x.creator_id === CID)
  assert.equal(row.status, 'gemeldet'); assert.deepEqual(row.slots, ['20:30', '19:30', '', '18:00', '00:10']); assert.equal(row.version, 3)
  assert.equal(ov.rows.find((x) => x.creator_id === CID2).status, 'offen')
  assert.ok(!JSON.stringify(ov).includes(hash(d.token)), 'kein Link-Hash in der Übersicht')
  // Protokoll: jede Änderung eine Zeile
  assert.equal(await d.one(`select count(*)::int from public.push_plan_log where creator_id = $1`, [CID]), 3)
  // Yang bekommt die Push-Zeit (nicht den LIVE-Start)
  const {yangLines} = await rules()
  assert.deepEqual(yangLines([{handle: row.handle, slots: row.slots}], '2026-12-23'),
    ['test.creator+23.12.2026+20:30', 'test.creator+24.12.2026+19:30', 'test.creator+26.12.2026+18:00', 'test.creator+27.12.2026+00:10'])
})

test('Verzicht, ungültige Eingaben, ungültiger und widerrufener Link', async () => {
  const d = await setup()
  assert.equal((await d.save('no_push', ['', '', '', '', ''], 0)).ok, true)
  await d.admin(true)
  assert.equal((await d.one(`select public.push_admin_overview($1)`, [d.camp.campaign_id])).rows.find((x) => x.creator_id === CID).status, 'verzichtet')
  await d.admin(false)
  assert.equal((await d.save('no_push', ['20:00', '', '', '', ''], 1)).reason, 'bad_slots')
  assert.equal((await d.save('times', ['', '', '', '', ''], 1)).reason, 'bad_slots')
  assert.equal((await d.save('times', ['24:00', '', '', '', ''], 1)).reason, 'bad_slots')
  assert.equal((await d.save('times', ['20:00'], 1)).reason, 'bad_slots')
  assert.equal((await d.save('times', ['20:00', '', '', '', ''], 1, 'falsch')).reason, 'invalid')
  assert.equal((await d.get('falsch')).reason, 'invalid')
  await d.admin(true)
  assert.equal((await d.one(`select public.push_admin_revoke($1, $2)`, [d.camp.campaign_id, CID])).ok, true)
  await d.admin(false)
  assert.equal((await d.get()).reason, 'invalid')
  assert.equal((await d.save('times', ['20:00', '', '', '', ''], 1)).reason, 'invalid')
})

test('Fremde Daten und fremde Woche: Link sieht nur die eigene Antwort seiner Runde', async () => {
  const d = await setup()
  await d.save('times', ['20:00', '', '', '', ''], 0)
  const other = await d.get(d.token2)
  assert.equal(other.handle, 'test.zwei'); assert.equal(other.decision, null); assert.equal(other.version, 0)
  // neue Runde: alter Link springt nicht auf die nächste Woche
  await d.admin(true)
  const next = await d.one(`select public.push_admin_campaign('DE', '2026-12-30')`)
  await d.admin(false)
  assert.equal((await d.get()).week_start, '2026-12-23')
  assert.notEqual(next.campaign_id, d.camp.campaign_id)
  // Link-Funktionen sind nicht für anon/authenticated freigegeben
  const grants = await d.q(`select grantee, privilege_type from information_schema.routine_privileges
                            where routine_name in ('push_link_get','push_link_save') and grantee in ('anon','authenticated','PUBLIC')`)
  assert.equal(grants.length, 0)
  // keine Tabellenrechte für anon/authenticated
  const tg = await d.q(`select grantee from information_schema.role_table_grants
                        where table_name like 'push_%' and grantee in ('anon','authenticated')`)
  assert.equal(tg.length, 0)
})

test('Doppelte Abgabe: zweiter Stand mit alter Version ergibt sichtbaren Konflikt', async () => {
  const d = await setup()
  assert.equal((await d.save('times', ['20:00', '', '', '', ''], 0)).ok, true)
  const dup = await d.save('times', ['21:00', '', '', '', ''], 0)
  assert.equal(dup.ok, false); assert.equal(dup.reason, 'conflict'); assert.equal(dup.version, 1)
  assert.deepEqual((await d.get()).slots, ['20:00', '', '', '', ''])
})

test('FR gesperrt: keine Runde, keine Einladung', async () => {
  const d = await db()
  await d.admin(true)
  assert.equal((await d.one(`select public.push_admin_campaign('FR', '2026-12-23')`)).reason, 'market_locked')
  await d.admin(false)
  assert.equal((await d.one(`select public.push_admin_campaign('DE', '2026-12-23')`)).reason, 'forbidden')
})

test('Fristwechsel: So 23:59:59 zulässig, Mo 00:00:00 geschlossen, Nachfrist nur gezielt', async () => {
  const d = await setup()
  await d.setNow('2026-12-20T23:59:59+01:00')
  assert.equal((await d.get()).open, true)
  assert.equal((await d.save('times', ['20:00', '', '', '', ''], 0)).ok, true)
  await d.setNow('2026-12-21T00:00:00+01:00')
  assert.equal((await d.get()).open, false)
  assert.equal((await d.save('times', ['21:00', '', '', '', ''], 1)).reason, 'closed')
  await d.admin(true)
  await d.one(`select public.push_admin_grace($1, '2026-12-21T18:00:00+01:00')`, [d.camp.campaign_id])
  await d.admin(false)
  const late = await d.save('times', ['21:00', '', '', '', ''], 1)
  assert.equal(late.ok, true); assert.equal(late.late, true)
  await d.admin(true)
  assert.equal((await d.one(`select public.push_admin_overview($1)`, [d.camp.campaign_id])).rows.find((x) => x.creator_id === CID).status, 'verspaetet')
  await d.admin(false)
  await d.setNow('2026-12-21T18:00:00+01:00')
  assert.equal((await d.save('times', ['22:00', '', '', '', ''], 2)).reason, 'closed')
})

test('Antwort 23:30: NULL-Version, offen ohne Antwort, Abgleich alt/unvollständig, Austritt widerruft Link', async () => {
  const d = await setup()
  assert.equal((await d.save('times', ['20:00', '', '', '', ''], null)).reason, 'bad_request')
  await d.admin(true)
  let ov = await d.one(`select public.push_admin_overview($1)`, [d.camp.campaign_id])
  assert.deepEqual(ov.rows.map((r) => [r.handle, r.status, r.link]), [['test.creator', 'offen', 'aktiv'], ['test.zwei', 'offen', 'aktiv']])
  assert.equal(ov.campaign.roster_complete, true)
  // Austritt von test.zwei: Berechtigung weg, Link widerrufen
  await d.one(`select public.push_admin_roster($1, $2::jsonb, '2026-12-19T22:00:00+01:00', true, 'test')`,
    [d.camp.campaign_id, roster([[CID, 'test.creator', 'DE']])])
  ov = await d.one(`select public.push_admin_overview($1)`, [d.camp.campaign_id])
  const zwei = ov.rows.find((r) => r.creator_id === CID2)
  assert.equal(zwei.eligible, false); assert.equal(zwei.link, 'widerrufen')
  await d.admin(false)
  assert.equal((await d.get(d.token2)).reason, 'invalid')
  // unvollständiger Abgleich sperrt Schreiben
  await d.admin(true)
  await d.one(`select public.push_admin_roster($1, $2::jsonb, '2026-12-19T22:00:00+01:00', false, 'test')`,
    [d.camp.campaign_id, roster([[CID, 'test.creator', 'DE']])])
  await d.admin(false)
  assert.equal((await d.save('times', ['20:00', '', '', '', ''], 0)).reason, 'roster_stale')
  // zu alter Abgleich (über 48 h) sperrt ebenfalls
  await d.admin(true)
  await d.one(`select public.push_admin_roster($1, $2::jsonb, '2026-12-17T20:00:00+01:00', true, 'test')`,
    [d.camp.campaign_id, roster([[CID, 'test.creator', 'DE']])])
  await d.admin(false)
  assert.equal((await d.save('times', ['20:00', '', '', '', ''], 0)).reason, 'roster_stale')
})

test('Antwort 23:30: Tabellen-CHECK mit derselben Prüffunktion, leeres Array abgewiesen', async () => {
  const d = await db()
  for (const [dec, sl, ok] of [['times', '{20:00,"","","",""}', true], ['no_push', '{"","","","",""}', true],
    ['times', '{}', false], ['times', '{"","","","",""}', false], ['no_push', '{20:00,"","","",""}', false],
    ['times', '{{20:00,"","","",""}}', false], ['times', '{20:00,NULL,"","",""}', false], ['x', '{"","","","",""}', false]]) {
    assert.equal(await d.one(`select public.push_slots_ok($1, $2::text[])`, [dec, sl]), ok, dec + ' ' + sl)
  }
  const chk = await d.q(`select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'push_plan_slots_valid'`)
  assert.match(chk[0].def, /push_slots_ok/)
})

test('Antwort 23:30: Yang-Bestätigung nur per Admin, Änderung macht wieder ungesendet, Protokoll bleibt', async () => {
  const d = await setup()
  await d.save('times', ['20:00', '', '', '', ''], 0)
  await d.admin(true)
  assert.equal((await d.one(`select public.push_admin_mark_sent($1, $2, 1)`, [d.camp.campaign_id, CID])).ok, true)
  assert.ok((await d.one(`select public.push_admin_overview($1)`, [d.camp.campaign_id])).rows[0].sent_to_yang_at)
  await d.admin(false)
  await d.save('times', ['20:15', '', '', '', ''], 1)
  await d.admin(true)
  const row = (await d.one(`select public.push_admin_overview($1)`, [d.camp.campaign_id])).rows[0]
  assert.equal(row.sent_to_yang_at, null); assert.equal(row.version, 2)
  assert.deepEqual((await d.q(`select action from public.push_plan_log where creator_id = $1 order by id`, [CID])).map((x) => x.action),
    ['save', 'sent_to_yang', 'save'])
  // Admin-Korrektur über dieselbe Speicherlogik
  const a = await d.one(`select public.push_admin_save($1, $2, 'no_push', '{"","","","",""}', 2)`, [d.camp.campaign_id, CID])
  assert.equal(a.ok, true); assert.equal(a.status, 'verzichtet')
  assert.equal((await d.q(`select source from public.push_plan_log order by id desc limit 1`))[0].source, 'admin')
  await d.admin(false)
  assert.equal((await d.one(`select public.push_admin_save($1, $2, 'no_push', '{"","","","",""}', 3)`, [d.camp.campaign_id, CID])).reason, 'forbidden')
})

test('Zwei Sitzungen: parallele Erstabgabe ergibt Konflikt, nichts doppelt', async () => {
  const d = await setup()
  const [a, b] = await Promise.all([d.save('times', ['20:00', '', '', '', ''], 0), d.save('times', ['21:00', '', '', '', ''], 0)])
  assert.equal([a.ok, b.ok].filter(Boolean).length, 1)
  assert.equal([a, b].find((x) => !x.ok).reason, 'conflict')
  assert.equal(await d.one(`select count(*)::int from public.push_plan_slots`), 1)
  assert.equal(await d.one(`select count(*)::int from public.push_plan_log`), 1)
})

test('Codex P2: NULL-Abgleich, Zukunft/unendlich, Widerruf nach Neuausstellung', async () => {
  const d = await setup()
  await d.admin(true)
  assert.equal((await d.one(`select public.push_admin_roster($1, null, '2026-12-19T21:00:00+01:00', true, 'test')`, [d.camp.campaign_id])).reason, 'bad_request')
  assert.equal((await d.one(`select public.push_admin_roster($1, '[]'::jsonb, 'infinity', true, 'test')`, [d.camp.campaign_id])).reason, 'bad_request')
  assert.equal((await d.one(`select public.push_admin_roster($1, '[]'::jsonb, '2027-01-01T00:00:00+01:00', true, 'test')`, [d.camp.campaign_id])).reason, 'bad_request')
  // niemand wurde durch die abgelehnten Aufrufe entfernt
  const ov = await d.one(`select public.push_admin_overview($1)`, [d.camp.campaign_id])
  assert.deepEqual(ov.rows.map((r) => r.eligible), [true, true])
  // Neuausstellung: alter Link speichert nicht mehr
  await d.one(`select public.push_admin_link($1, $2, $3)`, [d.camp.campaign_id, CID, hash('neu-' + d.token)])
  await d.admin(false)
  assert.equal((await d.save('times', ['20:00', '', '', '', ''], 0)).reason, 'invalid')
  assert.equal((await d.save('times', ['20:00', '', '', '', ''], 0, 'neu-' + d.token)).ok, true)
})
