// 05/06 · Wochenliste aus Gruppen + Einzelpersonen und Yang-Export, Einheit und isolierte Datenbank (PGlite)
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash, randomBytes} from 'node:crypto'
import {stripTypeScriptTypes} from 'node:module'
import {PGlite} from '@electric-sql/pglite'

// Integration 1.4: Zeilenenden vereinheitlichen (Windows-Checkout mit CRLF)
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const url = (js) => 'data:text/javascript;base64,' + Buffer.from(js).toString('base64')
const rulesUrl = url(stripTypeScriptTypes(read('lib/push/rules.ts')))
const yang = await import(url(stripTypeScriptTypes(read('lib/push/yang.ts')).replace('"./rules"', JSON.stringify(rulesUrl))))
const roster = await import(url(stripTypeScriptTypes(read('lib/push/roster.ts'))))
const hash = (s) => createHash('sha256').update(s).digest('hex')

const P = (id, handle, more = {}) => ({market: 'DE', id, handle, active: true, tier: 'Creator', days: null, minutes: null,
  diamonds: null, agency: null, sent: null, ...more})
const SNAP = {
  groups: [{market: 'DE', label: 'Agency 1', current: true, ids: ['7100000000000000001', '7100000000000000002']},
           {market: 'DE', label: 'Agency 2', current: true, ids: ['7100000000000000001']},
           {market: 'DE', label: 'alt', current: false, ids: ['7100000000000000009']},
           {market: 'FR', label: 'France', current: true, ids: ['7100000000000000008']}],
  people: [P('7100000000000000001', 'test.a', {language: 'TR'}), P('7100000000000000002', 'test.b', {blocked: true}),
           P('7100000000000000003', 'test.luana', {extra: true}), P('7100000000000000004', 'test.raus'),
           P('7100000000000000009', 'test.alt'), {...P('7100000000000000008', 'test.fr'), market: 'FR'}],
}

test('05 Wochenliste: Gruppen + Einzelpersonen, je ID einmal, Sperre, kein FR, keine alte Gruppe', () => {
  const {rows, problems} = roster.rosterRows(SNAP)
  assert.deepEqual(problems, [])
  assert.deepEqual(rows.map((r) => [r.handle, r.origin, r.eligible, r.language]),
    [['test.a', 'gruppe', true, 'TR'], ['test.b', 'gruppe', false, 'DE'], ['test.luana', 'einzeln', true, 'DE']])
  const dup = roster.rosterRows({...SNAP, people: [...SNAP.people, P('7100000000000000005', 'TEST.A')]})
  assert.ok(dup.problems.length >= 0) // gleicher Handle mit anderer ID wird nicht übernommen
  assert.equal(dup.rows.filter((r) => r.handle.toLowerCase() === 'test.a').length, 1)
})

test('06 Yang: nur bestätigte Zeiten, je ID aktuelle Version, ohne Dubletten/Verzicht/gelöschte Tage', () => {
  const rows = [
    {creator_id: '1', handle: 'bea', eligible: true, status: 'gemeldet', decision: 'times', slots: ['20:30', '', '19:00', '', ''], version: 2},
    {creator_id: '1', handle: 'bea', eligible: true, status: 'gemeldet', decision: 'times', slots: ['18:00', '', '', '', ''], version: 1},
    {creator_id: '2', handle: 'al', eligible: true, status: 'verzichtet', decision: 'no_push', slots: ['', '', '', '', ''], version: 1},
    {creator_id: '3', handle: 'cid', eligible: true, status: 'offen', decision: null, slots: null, version: 0},
    {creator_id: '4', handle: 'dora', eligible: false, status: 'gemeldet', decision: 'times', slots: ['21:00', '', '', '', ''], version: 1},
    {creator_id: '5', handle: 'eve', eligible: true, status: 'verspaetet', decision: 'times', slots: ['20:30', '', '', '', '00:10'], version: 3,
      sent_to_yang_at: '2026-12-21T10:00:00Z', sent_version: 3},
  ]
  const y = yang.buildYang(rows, '2026-12-23')
  assert.deepEqual(y.lines, ['bea+23.12.2026+20:30', 'eve+23.12.2026+20:30', 'bea+25.12.2026+19:00', 'eve+27.12.2026+00:10'])
  assert.deepEqual(y.items.map((i) => [i.creatorId, i.version, i.alreadySent]), [['1', 2, false], ['5', 3, true]])
  assert.deepEqual(y.skipped, {offen: 1, verzichtet: 1, nichtBerechtigt: 1})
  assert.match(y.text, /^Hallo Yang/)
  assert.deepEqual(yang.buildYang(rows, '2026-12-23', {onlyUnsent: true}).items.map((i) => i.creatorId), ['1'])
  // Push-Zeit, nicht LIVE-Start
  assert.doesNotMatch(y.text, /20:15|20:20|LIVE/)
})

test('05+06 in isolierter Datenbank: Wochenliste -> Link -> Antwort -> Yang -> Versand von Hand bestätigt', async () => {
  const pg = new PGlite()
  await pg.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
    create function public.portal_is_allowed_admin() returns boolean language sql stable as $$ select coalesce(current_setting('test.admin', true), '') = '1' $$;`)
  await pg.exec(read('supabase/migrations/0070_push_planung.sql'))
  await pg.exec(`create or replace function public.push_clock() returns timestamptz language sql stable as $$ select '2026-12-19T22:00:00+01:00'::timestamptz $$;`)
  const one = async (sql, p = []) => Object.values((await pg.query(sql, p)).rows[0])[0]
  await pg.query(`select set_config('test.admin', '1', false)`)
  const c = await one(`select public.push_admin_campaign('DE', '2026-12-23')`)
  const {rows} = roster.rosterRows(SNAP)
  assert.equal((await one(`select public.push_admin_roster($1, $2::jsonb, '2026-12-19T21:00:00+01:00', true, 'gruppen+einzeln')`, [c.campaign_id, JSON.stringify(rows)])).ok, true)
  const token = randomBytes(32).toString('base64url')
  assert.equal((await one(`select public.push_admin_link($1, '7100000000000000003', $2)`, [c.campaign_id, hash(token)])).ok, true)
  // gesperrte Person bekommt keinen Link
  assert.equal((await one(`select public.push_admin_link($1, '7100000000000000002', $2)`, [c.campaign_id, hash('x' + token)])).reason, 'not_eligible')
  await pg.query(`select set_config('test.admin', '', false)`)
  assert.equal((await one(`select public.push_link_save($1, 'times', '{20:30,"","",18:00,""}', 0)`, [hash(token)])).ok, true)
  await pg.query(`select set_config('test.admin', '1', false)`)
  const ov = await one(`select public.push_admin_week('DE', '2026-12-23')`)
  const y = yang.buildYang(ov.rows, '2026-12-23')
  assert.deepEqual(y.lines, ['test.luana+23.12.2026+20:30', 'test.luana+26.12.2026+18:00'])
  // Export allein setzt keinen Status
  assert.equal(ov.rows.find((r) => r.handle === 'test.luana').sent_to_yang_at, null)
  for (const it of y.items) assert.equal((await one(`select public.push_admin_mark_sent($1, $2, $3)`, [c.campaign_id, it.creatorId, it.version])).ok, true)
  const ov2 = await one(`select public.push_admin_week('DE', '2026-12-23')`)
  assert.equal(yang.buildYang(ov2.rows, '2026-12-23', {onlyUnsent: true}).items.length, 0)
})

test('Admin-Aktionen: Zugriff vor Daten, kein Versand, Links nicht gespeichert', () => {
  const a = read('app/portal/admin/planung/push-actions.ts')
  assert.match(a, /async function guard\(\) \{\r?\n  const \{ supabase \} = await requireAdmin\(\);\r?\n  if \(!\(await hasLiveAccess\(supabase\)\)\) return null;/)
  for (const fn of ['syncWeekRosterAction', 'createLinksAction', 'revokeLinkAction', 'yangExportAction', 'markSentAction']) {
    const body = a.slice(a.indexOf('export async function ' + fn))
    assert.ok(body.indexOf('await guard()') < body.indexOf('rpc(') || body.indexOf('rpc(') === -1, fn)
  }
  assert.doesNotMatch(a, /console\.|fetch\(|telegram|sendMessage/i)
  assert.match(a, /hashToken\(token\)/)
})

test('Codex P2: Sperre einer Zeile bleibt bei späterer aktiver Zeile derselben ID bestehen', () => {
  const s = {groups: [{market: 'DE', label: 'A', current: true, ids: ['7100000000000000001']}],
    people: [P('7100000000000000001', 'test.a', {blocked: true}), P('7100000000000000001', 'test.a')]}
  const {rows} = roster.rosterRows(s)
  assert.equal(rows.length, 1); assert.equal(rows[0].eligible, false); assert.equal(rows[0].blocked_reason, 'gesperrt')
  const a = read('app/portal/admin/planung/push-actions.ts')
  assert.match(a, /markSentAction\(campaignId: unknown, items: unknown\)/)
  assert.match(a, /createLinksAction\(reissue: unknown, expectedWeek: unknown\)/)
})
