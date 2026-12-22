// Akademie 0074 ENTWURF · Abnahme in ISOLIERTER Testdatenbank (PGlite) + Loader-Reihenfolge + Endpunkt-Regeln.
// Nichts gegen eine echte Datenbank. Aufruf: node --test tests/akademie-db.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes, createRequire} from 'node:module'
import {pathToFileURL} from 'node:url'
import {PGlite} from '@electric-sql/pglite'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')
const DRAFT = read('supabase/migrations/0074_academy_snapshots.sql')
const url = (js) => 'data:text/javascript;base64,' + Buffer.from(js).toString('base64')
const zod = pathToFileURL(createRequire(import.meta.url).resolve('zod')).href
const core = url(stripTypeScriptTypes(read('lib/planung/core.ts')))
const S = await import(url(stripTypeScriptTypes(read('lib/akademie/snapshot.ts'))
  .replace('"zod"', JSON.stringify(zod)).replace('"@/lib/planung/core"', JSON.stringify(core))
  .replace('"@/lib/push/admin"', JSON.stringify(url('export const ROSTER_MAX_AGE_MS = 48 * 3600 * 1000')))))

// kleiner gültiger Datenstand
const SNAP = {
  kind: 'akademie_snapshot', version: '1.4', today: '2026-12-20', asOf: 'Test', market: 'DE',
  rosterAt: '2026-12-20T02:00:00+01:00', rosterComplete: true, listAt: '2026-12-18T05:56:50+01:00',
  groups: [{market: 'DE', label: 'Agency 1', current: true, ids: ['7000000000000000001']}],
  people: [{market: 'DE', id: '7000000000000000001', idSource: 'backstage', handle: 'mila', active: true, extra: false, blocked: false,
    sent: ['T1'], sentAt: {T1: '2026-12-19T10:00+01:00'}, history: 'confirmed', groups: ['Agency 1'], backstage: true}],
  lessons: [{id: 'T1', title: 'T1'}, {id: 'R1', title: 'R1'}], lessonDays: {T1: 0, R1: 1}, unresolved: [], plans: {},
}

async function db() {
  const pg = new PGlite()
  await pg.exec(`
    create role anon; create role authenticated; create role service_role;
    create function public.portal_is_allowed_admin() returns boolean language sql stable as $$ select coalesce(current_setting('test.admin', true), '') = '1' $$;
    create function public.portal_access_ok() returns boolean language sql stable as $$ select coalesce(current_setting('test.pause', true), '') <> '1' $$;
  `)
  await pg.exec(DRAFT)
  await pg.exec(`grant usage on schema public to authenticated`)
  return pg
}
const ins = (pg, payload, sha) => pg.query(
  `insert into public.academy_snapshots (list_at, payload, payload_sha256) values ($1, $2::jsonb, $3)`,
  ['2026-12-18T05:56:50+01:00', JSON.stringify(payload), sha])
const SHA = 'a'.repeat(64)

test('0074: speichert gültigen Datenstand, gleicher Inhalt nur einmal, falsche Art abgelehnt', async () => {
  const pg = await db()
  await ins(pg, SNAP, SHA)
  await assert.rejects(ins(pg, SNAP, SHA)) // gleicher SHA -> unique
  await assert.rejects(ins(pg, {...SNAP, kind: 'anders'}, 'b'.repeat(64)))
  await assert.rejects(ins(pg, SNAP, 'kein-sha'))
  await pg.exec(DRAFT) // mehrfach ausführbar
  assert.equal((await pg.query(`select count(*)::int as n from public.academy_snapshots`)).rows[0].n, 1)
})

test('0074: lesen nur freigegebene Admins, nie während der Portalpause, schreiben nie über authenticated', async () => {
  const pg = await db()
  await ins(pg, SNAP, SHA)
  const asUser = async (admin, pause) => {
    await pg.exec(`select set_config('test.admin', '${admin ? '1' : ''}', false); select set_config('test.pause', '${pause ? '1' : ''}', false); set role authenticated;`)
    try { return (await pg.query(`select count(*)::int as n from public.academy_snapshots`)).rows[0].n } finally { await pg.exec('reset role') }
  }
  assert.equal(await asUser(false, false), 0)
  assert.equal(await asUser(true, false), 1)
  assert.equal(await asUser(true, true), 0)
  await pg.exec(`select set_config('test.admin', '1', false); set role authenticated;`)
  await assert.rejects(ins(pg, SNAP, 'c'.repeat(64)))
  await pg.exec('reset role')
  await pg.exec(`set role anon;`)
  await assert.rejects(pg.query(`select * from public.academy_snapshots`))
  await pg.exec('reset role')
})

// Supabase-Client-Attrappe: from().select().order().limit() -> {data, error}
const fakeSb = (result, seen = []) => {
  const q = {order: (col) => (seen.push(col), q), limit: async () => result}
  return {from: () => ({select: () => q})}
}

test('Loader: Datenbank zuerst, fehlende Tabelle -> Datei bzw. nicht verbunden, andere Fehler -> nicht lesbar', async () => {
  const NOW = Date.parse('2026-12-20T03:00:00+01:00')
  const prev = process.env.ZOE_AKADEMIE_SNAPSHOT
  delete process.env.ZOE_AKADEMIE_SNAPSHOT
  try {
    const cols = []
    const okDb = await S.loadAkademie(NOW, fakeSb({data: [{payload: SNAP, received_at: '2026-12-20T02:30:00Z'}], error: null}, cols))
    assert.deepEqual(cols, ['list_at', 'roster_at', 'received_at']) // Quellzeit vor Ankunftszeit
    assert.deepEqual([okDb.kind, okDb.meta.source, okDb.meta.receivedAt], ['ok', 'datenbank', '2026-12-20T02:30:00Z'])
    const missing = await S.loadAkademie(NOW, fakeSb({data: null, error: {code: '42P01', message: 'relation "public.academy_snapshots" does not exist'}}))
    assert.equal(missing.kind, 'not_connected')
    const empty = await S.loadAkademie(NOW, fakeSb({data: [], error: null}))
    assert.equal(empty.kind, 'not_connected')
    const denied = await S.loadAkademie(NOW, fakeSb({data: null, error: {code: '42501', message: 'permission denied for table academy_snapshots'}}))
    assert.deepEqual([denied.kind, denied.message], ['failed', 'Akademie-Datenstand in der Datenbank nicht lesbar.'])
    const bad = await S.loadAkademie(NOW, fakeSb({data: [{payload: {kind: 'akademie_snapshot'}, received_at: null}], error: null}))
    assert.equal(bad.kind, 'failed')
  } finally {
    if (prev !== undefined) process.env.ZOE_AKADEMIE_SNAPSHOT = prev
  }
})

test('Endpunkt: eigener Schlüssel fail-closed, gleiche Prüfung wie die Seite, keine Personendaten in der Antwort', () => {
  const r = read('app/api/sync/akademie/route.ts'), auth = read('lib/security/sync-auth.ts'), page = read('app/portal/admin/akademie/page.tsx')
  assert.ok(r.includes('checkAkademieSyncAuth(request)') && r.includes('parseAkademie(raw)'))
  assert.ok(r.includes('update(canonical(raw)'))
  assert.ok(auth.includes('process.env.AKADEMIE_SYNC_BEARER, "AKADEMIE_SYNC_BEARER"'))
  assert.equal(/console\.(log|info|error)/.test(r), false)
  assert.equal(/handle|people/.test(r.split('export async function POST')[1].match(/NextResponse\.json\([^)]*\)/g).join(' ')), false)
  assert.ok(page.includes('Schulungsliste nicht verbunden') && page.includes('role="status"'))
  assert.ok(page.includes('ladeAkademieZeilen(supabase)') && read('lib/akademie/laden.ts').includes('loadAkademie(now, sb)'))
  assert.ok(read('supabase/migrations/0074_academy_snapshots.sql').includes('create table if not exists public.academy_snapshots')) // Einspielpaket unter migrations
})

test('1.7: Datenstand mit Star-Quelle nur für DE wird angenommen', () => {
  const st = S.parseAkademie({...SNAP, starSource: {DE: {file: 'creator_vergleich_2026-12-12.xlsx', at: '2026-12-12', rows: 71}}}, Date.parse('2026-12-20T03:00:00+01:00'))
  assert.equal(st.kind, 'ok')
  assert.equal(st.starSource.DE.file, 'creator_vergleich_2026-12-12.xlsx')
})

test('0074: service_role darf ausdrücklich lesen und einfügen (unabhängig von Supabase-Standardrechten)', async () => {
  const pg = await db()
  const r = await pg.query(`select has_table_privilege('service_role', 'public.academy_snapshots', 'insert') as ins,
    has_table_privilege('service_role', 'public.academy_snapshots', 'select') as sel,
    has_table_privilege('service_role', 'public.academy_snapshots', 'delete') as del`)
  assert.deepEqual(r.rows[0], {ins: true, sel: true, del: false})
})

test('0074: fremde Policy auf vorhandener Tabelle -> Migration bricht ab statt die Admin-Prüfung zu umgehen', async () => {
  const pg = await db()
  await pg.exec(`create policy alt_offen on public.academy_snapshots for select to authenticated using (true)`)
  await assert.rejects(pg.exec(DRAFT), /unerwartete Policies/)
})

test('0074: Größengrenze lässt Platz für JSONB-Aufschlag über der HTTP-Grenze von 600 KB', async () => {
  const pg = await db()
  const big = {...SNAP, asOf: 'x'.repeat(150), people: Array.from({length: 1}, () => SNAP.people[0]), pad: 'y'.repeat(580000)}
  await ins(pg, big, 'd'.repeat(64)) // ca. 580 KB Text: muss gespeichert werden
})
