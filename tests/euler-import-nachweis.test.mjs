// Euler · Nachweis mit TESTDATEN: Adapter-Ausgabe (tools/zoe_euler.py, Room.convert + batches) erreicht ueber den
// bestehenden Import-Vertrag (/api/sync/live-rooms: BodySchema + EventSchema aus dem Originalquelltext) die
// Datenbank (live_ingest in der DEPLOYTEN Fassung vom 23.12., PGlite im Speicher). Eigene (is_team) und fremde Creator, DE und FR.
// Keine Raumverbindung, kein Netz, keine Produktion. Aufruf: node --test tests/euler-import-nachweis.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {stripTypeScriptTypes} from 'node:module'
import {PGlite} from '@electric-sql/pglite'
import {z} from 'zod'
import {createHash} from 'node:crypto'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const TOOLS = fileURLToPath(new URL('../tools/', import.meta.url))
const NOW = Date.now() - 60_000
const HOST_OWN = 'A'.repeat(24), HOST_FREMD = 'C'.repeat(24), SENDER = 'B'.repeat(24), OTHER = 'D'.repeat(24)
const ROOMS = [['DE', '9007199254740993101', HOST_OWN, true], ['DE', '9007199254740993102', HOST_FREMD, false],
  ['FR', '9007199254740993201', HOST_OWN, true], ['FR', '9007199254740993202', HOST_FREMD, false]]

// 1) Adapter-Ausgabe erzeugen (Python, isoliert, nur Testdaten)
function adapterRows() {
  const code = `
import json, sys
sys.path.insert(0, sys.argv[1])
import zoe_euler as e
NOW = int(sys.argv[2]); rooms = json.loads(sys.argv[3])
SENDER, OTHER = "${SENDER}", "${OTHER}"
LIST = dict(generated_at=e.iso(NOW), count=1, items=[dict(id=19, supporter_id=SENDER, activated_at=e.iso(NOW-600000))])
def msg(room, host, i, kind="Gift", sender=SENDER, **extra):
    data = dict(common=dict(roomId=room, msgId=str(i), createTime=str(NOW)), user=dict(secUid=sender),
                toUser=dict(secUid=host, id="6900000000000000001"), gift=dict(name="Rose", diamondCount=10),
                repeatEnd=1, repeatCount=3)
    data.update(extra)
    return dict(type="Webcast"+kind+"Message", data=data)
seen, out = set(), []
for market, room, host, team in rooms:
    r = e.Room(market, room, host, e.iso(NOW-3600000), host_id="6900000000000000001", host_sec_uid=host, seen=seen)
    rows = r.convert(dict(messages=[msg(room, host, 1), msg(room, host, 2, "Member", action=1),
                                    msg(room, host, 3, sender=OTHER), msg(room, host, 4, "Like", total="19"),
                                    msg(room, host, 5, "RoomUserSeq", total="7")]), LIST, NOW)
    for part in e.batches(rows):
        out.append(part)
print(json.dumps(out))
`
  const r = spawnSync('python', ['-I', '-c', code, TOOLS, String(NOW), JSON.stringify(ROOMS)], {encoding: 'utf8'})
  assert.equal(r.status, 0, r.stderr)
  return JSON.parse(r.stdout)
}

// 2) Import-Vertrag aus dem Originalquelltext der Route
const DEPLOYED = read('tests/fixtures/live_ingest_deployed_2026-12-23.sql')
const ROUTE = read('app/api/sync/live-rooms/route.ts')
const schemaSrc = ROUTE.slice(ROUTE.indexOf('const MAX_BODY_BYTES'), ROUTE.indexOf('export async function POST'))
const S = new Function('z', 'normalizeLiveHandle', stripTypeScriptTypes(schemaSrc) + '; return {BodySchema, EventSchema, HealthSchema, MAX_BODY_BYTES}')(
  z, (h) => String(h).toLowerCase())

async function db() {
  const pg = new PGlite()
  await pg.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
    create function public.portal_is_allowed_admin() returns boolean language sql stable as $$ select false $$;
    create function public.portal_access_ok() returns boolean language sql stable as $$ select true $$;
  `)
  await pg.exec(read('supabase/migrations/0068_live_scouting.sql'))
  // deployte live_ingest (weicht von 0068 ab): per pg_get_functiondef am 23.12. gelesen, md5 unten geprueft
  await pg.exec(DEPLOYED)
  for (const [market, room, host, team] of ROOMS)
    await pg.query(`insert into public.live_rooms (market, room_id, creator_id, handle, handle_seen_at, started_at, first_seen_at,
      status, status_at, in_master, is_team, source) values ($1,$2,$3,$4,now(),$5,$5,'live',now(),$6,$7,'room_ws')`,
      [market, room, host, (team ? 'eigen' : 'fremd') + market.toLowerCase(), new Date(NOW - 3600000).toISOString(), !team, team])
  return pg
}

test('Euler-Ausgabe besteht den Import-Vertrag (BodySchema + EventSchema), Groessen eingehalten, keine Klarnamen', () => {
  const parts = adapterRows()
  assert.ok(parts.length >= 2)
  for (const part of parts) {
    const text = JSON.stringify(part)
    assert.ok(Buffer.byteLength(text) < S.MAX_BODY_BYTES)
    const body = S.BodySchema.parse(part)
    for (const ev of body.events) S.EventSchema.parse(ev)       // Route prueft Ereignisse einzeln
    for (const id of [HOST_OWN, HOST_FREMD, SENDER, OTHER]) assert.ok(!text.includes(id), 'sec_uid im Paket')
  }
})

test('Import bis Datenbank: markierte Geschenke und Besuche bei eigenen und fremden Creatorn, DE und FR, idempotent', async () => {
  const parts = adapterRows()
  const pg = await db()
  const ingest = async () => {
    for (const part of parts) {
      const body = S.BodySchema.parse(part)
      const events = body.events.map((x) => S.EventSchema.parse(x))
      await pg.query(`select public.live_ingest($1::jsonb)`, [JSON.stringify({rooms: [], metrics: body.metrics, events, checks: [], health: []})])
    }
  }
  await ingest()
  const ev = (await pg.query(`select market, room_id, kind, recipient_role, supporter_ref, supporter_marked, gift_count
    from public.live_room_events order by market, room_id, kind`)).rows
  for (const [market, room] of ROOMS) {
    const mine = ev.filter((x) => x.market === market && x.room_id === room)
    assert.deepEqual(mine.map((x) => x.kind), ['gift', 'visit'], market + room)       // unmarkierter Absender fehlt
    for (const x of mine) assert.deepEqual([x.supporter_ref, x.supporter_marked], ['wl:19', true], market + room)
    assert.equal(mine.find((x) => x.kind === 'gift').gift_count, 3)
  }
  const metrics = (await pg.query(`select market, room_id, viewers_now, likes_total from public.live_room_metrics order by 1, 2`)).rows
  assert.equal(metrics.length, 4)
  for (const m of metrics) assert.deepEqual([m.viewers_now, Number(m.likes_total)], [7, 19])
  await ingest()                                                                       // zweite Lieferung
  assert.equal((await pg.query(`select count(*)::int n from public.live_room_events`)).rows[0].n, ev.length)
})

test('Fixture ist die deployte live_ingest (md5 aus pg_get_functiondef der Produktion, 23.12.)', () => {
  assert.equal(createHash('md5').update(DEPLOYED).digest('hex'), '91c091ba2420339dacab88ab64a99d89')
  assert.equal(DEPLOYED.length, 13677)
})

test('health_row-Zeilen bestehen HealthSchema und landen per live_ingest in live_source_health', async () => {
  const code = `
import json, sys
sys.path.insert(0, sys.argv[1])
import zoe_euler as e
NOW = int(sys.argv[2])
print(json.dumps([e.health_row("DE", "verbunden", NOW, importiert=True, abdeckung=(1, 1)),
                  e.health_row("FR", "euler_abgelehnt", NOW, grund="handshake_403"),
                  e.health_row("DE", "lokale_startsperre", NOW + 1, sperre="lokal")]))
`
  const r = spawnSync('python', ['-I', '-c', code, TOOLS, String(NOW)], {encoding: 'utf8'})
  assert.equal(r.status, 0, r.stderr)
  const rows = JSON.parse(r.stdout)
  for (const row of rows) S.HealthSchema.parse(row)
  const pg = await db()
  await pg.query(`select public.live_ingest($1::jsonb)`, [JSON.stringify({health: rows.slice(0, 2)})])
  await pg.query(`select public.live_ingest($1::jsonb)`, [JSON.stringify({health: rows.slice(2)})])
  const got = (await pg.query(`select market, state, last_error_kind from public.live_source_health where service = 'room_euler' order by market`)).rows
  assert.deepEqual(got.map((x) => [x.market, x.state, x.last_error_kind]), [['DE', 'degraded', 'lokale_startsperre'], ['FR', 'blocked', 'handshake_403']])
})
