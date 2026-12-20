// Push · Wochenempfänger vom Haupt-PC: Prüfung (zod) + pushRoster + echte SQL-Funktion push_sync_roster
// in isolierter PGlite-Datenbank. Keine Supabase-Verbindung, keine echten Daten.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync, writeFileSync, mkdirSync, rmSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import {PGlite} from '@electric-sql/pglite'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')
// Modul in einen Ordner im Projekt schreiben, damit "zod" aus node_modules aufgelöst wird
const dir = new URL('../.tmp-test/', import.meta.url)
mkdirSync(dir, {recursive: true})
writeFileSync(new URL('sync.mjs', dir), stripTypeScriptTypes(read('lib/push/sync.ts')))
const sync = await import(new URL('sync.mjs', dir).href)
test.after(() => rmSync(dir, {recursive: true, force: true}))

const row = (i, more = {}) => ({creator_id: String(7300000000000000000n + BigInt(i)), handle: `test.s${i}`, language: 'DE', origin: 'gruppe', eligible: true, ...more})
const payload = (more = {}) => ({market: 'DE', week_start: '2026-12-23', synced_at: '2026-12-19T21:00:00+01:00', complete: true, source: 'haupt-pc',
  rows: [row(1), row(2, {origin: 'einzeln'}), row(3, {eligible: false, blocked_reason: 'gesperrt'})], ...more})

async function fakeDb() {
  const pg = new PGlite()
  await pg.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
    create function public.portal_is_allowed_admin() returns boolean language sql stable as $$ select false $$;`)
  await pg.exec(read('supabase/migrations/0070_push_planung.sql'))
  await pg.exec(`create or replace function public.push_clock() returns timestamptz language sql volatile as $$ select '2026-12-19T22:00:00+01:00'::timestamptz $$;`)
  // Supabase-ähnliches rpc(): benannte Argumente -> Funktionsaufruf mit benannter Notation
  const sb = {rpc: async (name, args) => {
    const keys = Object.keys(args)
    const sql = `select public.${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`
    try {
      const vals = keys.map((k) => (typeof args[k] === 'object' && args[k] !== null ? JSON.stringify(args[k]) : args[k]))
      return {data: (await pg.query(sql, vals)).rows[0].r, error: null}
    } catch (e) { return {data: null, error: {message: e.message}} }
  }}
  return {pg, sb}
}

test('Prüfung: nur DE, nur gültige IDs/Handles, keine Zusatzfelder, je ID einmal', () => {
  assert.equal(sync.RosterPush.safeParse(payload()).success, true)
  assert.equal(sync.RosterPush.safeParse(payload({market: 'FR'})).success, false)
  assert.equal(sync.RosterPush.safeParse(payload({rows: [{...row(1), creator_id: 'abc'}]})).success, false)
  assert.equal(sync.RosterPush.safeParse(payload({rows: [{...row(1), email: 'x@y'}]})).success, false)
  assert.equal(sync.RosterPush.safeParse(payload({synced_at: 'gestern'})).success, false)
  assert.equal(sync.checkRoster(sync.RosterPush.parse(payload({rows: [row(1), row(1)]}))), 'duplicate_id')
  assert.equal(sync.checkRoster(sync.RosterPush.parse(payload({rows: [row(1), {...row(2), handle: 'TEST.S1'}]}))), 'duplicate_handle')
})

test('Haupt-PC -> push_sync_roster: Runde angelegt, Empfänger geschrieben, Sperre, älterer Stand abgelehnt, FR gesperrt', async () => {
  const {pg, sb} = await fakeDb()
  const r = await sync.pushRoster(sb, sync.RosterPush.parse(payload()))
  assert.equal(r.ok, true); assert.equal(r.rows, 3)
  const rec = (await pg.query(`select creator_id, origin, eligible from push_recipients order by creator_id`)).rows
  assert.deepEqual(rec.map((x) => [x.origin, x.eligible]), [['gruppe', true], ['einzeln', true], ['gruppe', false]])
  const c = (await pg.query(`select roster_complete, roster_source from push_campaigns`)).rows[0]
  assert.equal(c.roster_complete, true); assert.equal(c.roster_source, 'haupt-pc')
  // Austritt: Person 2 fehlt im nächsten Abgleich -> nicht mehr berechtigt
  const r2 = await sync.pushRoster(sb, sync.RosterPush.parse(payload({synced_at: '2026-12-19T21:30:00+01:00', rows: [row(1), row(3)]})))
  assert.equal(r2.ok, true); assert.equal(r2.removed, 1)
  assert.equal((await pg.query(`select eligible from push_recipients where creator_id = $1`, [row(2).creator_id])).rows[0].eligible, false)
  // älterer Stand überschreibt keinen neueren
  const old = await sync.pushRoster(sb, sync.RosterPush.parse(payload({synced_at: '2026-12-19T20:00:00+01:00'})))
  assert.equal(old.ok, false); assert.equal(old.reason, 'stale_sync')
  // gleicher Zeitpunkt: identische Wiederholung ohne Änderung, abweichender Inhalt abgelehnt (Codex P2)
  const same = sync.RosterPush.parse(payload({synced_at: '2026-12-19T21:30:00+01:00', rows: [row(1), row(3)]}))
  const again = await sync.pushRoster(sb, same)
  assert.equal(again.ok, true); assert.equal(again.rows, 0)
  const other = await sync.pushRoster(sb, sync.RosterPush.parse(payload({synced_at: '2026-12-19T21:30:00+01:00'})))
  assert.equal(other.ok, false); assert.equal(other.reason, 'stale_sync')
  assert.equal((await pg.query(`select eligible from push_recipients where creator_id = $1`, [row(2).creator_id])).rows[0].eligible, false)
  // unvollständiger Abgleich ergänzt nur, entfernt niemanden (Codex P2)
  const inc = await sync.pushRoster(sb, sync.RosterPush.parse(payload({synced_at: '2026-12-19T21:40:00+01:00', complete: false, rows: [row(3)]})))
  assert.equal(inc.ok, true); assert.equal(inc.removed, 0)
  assert.equal((await pg.query(`select eligible from push_recipients where creator_id = $1`, [row(1).creator_id])).rows[0].eligible, true)
  // Zeitpunkt in der Zukunft abgelehnt
  const fut = await sync.pushRoster(sb, sync.RosterPush.parse(payload({synced_at: '2026-12-20T10:00:00+01:00'})))
  assert.equal(fut.ok, false); assert.equal(fut.reason, 'bad_request')
  // nur service_role darf push_sync_roster ausführen
  const g = (await pg.query(`select grantee from information_schema.routine_privileges where routine_name = 'push_sync_roster'`)).rows.map((x) => x.grantee)
  assert.ok(g.includes('service_role')); assert.ok(!g.includes('anon') && !g.includes('authenticated') && !g.includes('PUBLIC'))
})

test('Endpunkt: eigener Bearer ohne Rückfall, Größenlimit, Antwort nur Zähler, Pfad in der Pause offen', async () => {
  const route = read('app/api/sync/push-roster/route.ts'), auth = read('lib/security/sync-auth.ts')
  assert.match(route, /checkPushSyncAuth\(request\)/)
  assert.match(auth, /process\.env\.PUSH_SYNC_BEARER, "PUSH_SYNC_BEARER"/)
  assert.match(route, /MAX_BODY_BYTES = 200_000/)
  assert.doesNotMatch(route, /console\./)
  const {stripTypeScriptTypes: st} = await import('node:module')
  const w = await import('data:text/javascript;base64,' + Buffer.from(st(read('lib/portal-window.ts'))).toString('base64'))
  assert.equal(w.classifyPaused('/api/sync/push-roster', false), 'open')
})

test('Gruppenstand aus Backstage (ohne Fold): Quelle wird gespeichert und in der Planung gekennzeichnet', async () => {
  const {pg, sb} = await fakeDb()
  const r = await sync.pushRoster(sb, sync.RosterPush.parse(payload({source: 'backstage-teamliste'})))
  assert.equal(r.ok, true)
  assert.equal((await pg.query(`select roster_source from push_campaigns`)).rows[0].roster_source, 'backstage-teamliste')
  assert.match(read('app/portal/admin/planung/page.tsx'), /Gruppenstand aus Backstage \(ohne Fold\)/)
  const sender = read('tools/push/push_roster_sync.py'), bs = read('tools/push/push_roster_backstage.py')
  assert.match(sender, /rosterSource"\) == "backstage-teamliste"/)
  assert.match(bs, /len\(ids\) == total/)
})
