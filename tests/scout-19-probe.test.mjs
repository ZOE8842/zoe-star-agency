// ZOE Scout 1.9b · Lokale Probe "Pruefanforderung je LIVE-Raum" (Auftrag ChatGPT 04:00, Punkt 3)
// in einer ISOLIERTEN Testdatenbank (PGlite, im Arbeitsspeicher), nur Migration 0068.
// Keine Verbindung zu Supabase, keine Reservierungen, keine Nachrichten.
// Aufruf: node --test tests/scout-19-probe.test.mjs
//
// Beispiele je Land sind nach dem Aufbau echter Feed-Zeilen gebaut
// (seen_at, room_id 19-stellig, sec_uid "MS4w...", Zuschauer), aber mit
// erfundenen Handles und IDs - keine echten Creator im Repo.
//
// Geprueft wird:
//   1. Wirkung von live_request_check (setzt check_requested_at, nur Admin,
//      nur Raeume mit sec_uid)
//   2. Zeit bis zur Antwort (lokal: Datenbankaufruf; real: Pruefdienst-Takt)
//   3. room_id-Bezug (Anforderung und Ergebnis haengen am Raum, neuer Raum
//      desselben Creators startet ohne Anforderung)
//   4. Erneuerung erst nach 5 Minuten, vorher bleibt die Zeit stehen
//   5. Der Sender (live_ingest ueber den Sync) erhaelt check_requested_at
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'

const M0068 = readFileSync(new URL('../supabase/migrations/0068_live_scouting.sql', import.meta.url), 'utf8')

const ADMIN = '00000000-0000-4000-8000-0000000000a1'
const FREMD = '00000000-0000-4000-8000-0000000000c1' // angemeldet, kein Admin

// Je Land ein Beispiel im Format der Feed-Mitschrift (erfundene Werte)
const BEISPIEL = {
  DE: {room_id: '7721172113290400001', sec_uid: 'MS4wLjABAAAAprobeDE0001', handle: 'probe.de.eins', zuschauer: 61},
  FR: {room_id: '7721172113290400002', sec_uid: 'MS4wLjABAAAAprobeFR0001', handle: 'probe.fr.un', zuschauer: 14},
}

async function db() {
  const pg = new PGlite()
  // Supabase-Umgebung nachbilden: Rollen, auth.uid(), Portal-Funktionen aus 0066
  await pg.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create function public.portal_is_allowed_admin() returns boolean language sql stable as
      $$ select coalesce(auth.uid()::text = current_setting('test.admin', true), false) $$;
    create function public.portal_access_ok() returns boolean language sql stable as $$ select true $$;
    grant usage on schema auth to authenticated;
    grant execute on function auth.uid() to authenticated;
  `)
  await pg.exec(M0068)
  await pg.query(`select set_config('test.admin', $1, false)`, [ADMIN])
  const als = (uid) => pg.query(`select set_config('test.uid', $1, false)`, [uid ?? ''])
  return {pg, als}
}

// Eine Sync-Lieferung wie live_raster_sync.py sie sendet (nur die Raum-Felder,
// die live_ingest liest). statusAgoS = Alter der Meldung in Sekunden.
function lieferung(markt, b, {statusAgoS = 0, room = b.room_id, sec = b.sec_uid} = {}) {
  const t = new Date(Date.now() - statusAgoS * 1000).toISOString()
  return {
    rooms: [{
      market: markt, room_id: room, creator_id: sec, handle: b.handle,
      started_at: t, first_seen_at: t, status: 'live', status_at: t,
      in_master: true, is_team: false, source: 'scout_feed',
      viewers_now: b.zuschauer, measured_at: t,
    }],
    metrics: [], events: [], checks: [], health: [], team: [],
  }
}

async function ingest(d, p) {
  await d.als(null)
  return (await d.pg.query(`select public.live_ingest($1::jsonb) as w`, [JSON.stringify(p)])).rows[0].w
}

async function anfordern(d, uid, markt, room) {
  await d.als(uid)
  const t0 = performance.now()
  const r = (await d.pg.query(`select public.live_request_check($1, $2) as at`, [markt, room])).rows[0].at
  return {at: r, ms: performance.now() - t0}
}

const zeile = async (d, markt, room) =>
  (await d.pg.query(`select room_id, creator_id, check_requested_at from public.live_rooms where market = $1 and room_id = $2`,
    [markt, room])).rows[0]

// Abfrage wie syncLiveRooms (pending_checks an den Dienst)
const offen = async (d) =>
  (await d.pg.query(`select market, room_id, creator_id as sec_uid, check_requested_at
                       from public.live_rooms
                      where check_requested_at >= now() - interval '5 minutes'
                        and status in ('live','unknown','error')
                      order by check_requested_at desc limit 50`)).rows

for (const markt of ['DE', 'FR']) {
  const b = BEISPIEL[markt]

  test(`${markt}: Wirkung von live_request_check und Zeit bis zur Antwort`, async () => {
    const d = await db()
    await ingest(d, lieferung(markt, b))
    assert.equal((await zeile(d, markt, b.room_id)).check_requested_at, null)

    // Nicht-Admin wird abgewiesen, Zeile bleibt unveraendert
    await assert.rejects(anfordern(d, FREMD, markt, b.room_id), /not_allowed/)
    assert.equal((await zeile(d, markt, b.room_id)).check_requested_at, null)

    const r = await anfordern(d, ADMIN, markt, b.room_id)
    assert.ok(r.at instanceof Date)
    assert.equal((await zeile(d, markt, b.room_id)).check_requested_at.getTime(), r.at.getTime())
    // Antwort der Datenbank lokal deutlich unter einer Sekunde
    assert.ok(r.ms < 1000, `Antwortzeit ${r.ms} ms`)
    console.log(`# ${markt} live_request_check lokal ${r.ms.toFixed(1)} ms`)

    // Der Dienst bekommt den Auftrag mit sec_uid und room_id
    const p = await offen(d)
    assert.deepEqual(p.map((x) => [x.market, x.room_id, x.sec_uid]), [[markt, b.room_id, b.sec_uid]])
  })

  test(`${markt}: Raum ohne sec_uid und unbekannter Raum bekommen keinen Auftrag`, async () => {
    const d = await db()
    await ingest(d, lieferung(markt, b, {sec: null, room: '7721172113290499999'}))
    assert.equal((await anfordern(d, ADMIN, markt, '7721172113290499999')).at, null)
    assert.equal((await anfordern(d, ADMIN, markt, '1')).at, null)
    assert.equal((await offen(d)).length, 0)
  })

  test(`${markt}: Erneuerung erst nach 5 Minuten`, async () => {
    const d = await db()
    await ingest(d, lieferung(markt, b))
    const erst = (await anfordern(d, ADMIN, markt, b.room_id)).at
    // zweiter Klick innerhalb von 5 min: Zeit bleibt stehen
    const zweit = (await anfordern(d, ADMIN, markt, b.room_id)).at
    assert.equal(zweit.getTime(), erst.getTime())
    // Anforderung kuenstlich altern lassen (6 min) -> naechster Klick erneuert
    await d.pg.query(`update public.live_rooms set check_requested_at = now() - interval '6 minutes'
                       where market = $1 and room_id = $2`, [markt, b.room_id])
    assert.equal((await offen(d)).length, 0) // abgelaufen: Dienst sieht ihn nicht mehr
    const neu = (await anfordern(d, ADMIN, markt, b.room_id)).at
    const z = await zeile(d, markt, b.room_id)
    assert.ok(Date.now() - z.check_requested_at.getTime() < 60_000, 'erneuert auf jetzt')
    assert.equal(z.check_requested_at.getTime(), neu.getTime())
    assert.equal((await offen(d)).length, 1)
  })

  test(`${markt}: Sender erhaelt check_requested_at bei der Aktualisierung`, async () => {
    const d = await db()
    await ingest(d, lieferung(markt, b, {statusAgoS: 60}))
    const at = (await anfordern(d, ADMIN, markt, b.room_id)).at
    // naechster Sync-Lauf meldet denselben Raum neuer (5-min-Takt) und mit neuen Zuschauern
    await ingest(d, lieferung(markt, {...b, zuschauer: 99}))
    // aelterer Nachzuegler darf ebenfalls nichts loeschen
    await ingest(d, lieferung(markt, b, {statusAgoS: 600}))
    const z = await zeile(d, markt, b.room_id)
    assert.equal(z.check_requested_at.getTime(), at.getTime())
    assert.equal(z.creator_id, b.sec_uid)
  })

  test(`${markt}: room_id-Bezug - neuer Raum desselben Creators startet ohne Auftrag`, async () => {
    const d = await db()
    await ingest(d, lieferung(markt, b))
    await anfordern(d, ADMIN, markt, b.room_id)
    // Creator beendet und geht mit neuem Raum wieder LIVE
    const neuerRaum = b.room_id.slice(0, -1) + '9'
    await ingest(d, lieferung(markt, b, {room: neuerRaum}))
    assert.equal((await zeile(d, markt, neuerRaum)).check_requested_at, null)
    const p = await offen(d)
    assert.deepEqual(p.map((x) => x.room_id), [b.room_id])

    // Pruefergebnis kommt mit room_id zurueck und bleibt diesem Raum zugeordnet
    const erg = {rooms: [], metrics: [], events: [], health: [], team: [], checks: [{
      market: markt, creator_id: b.sec_uid, handle: b.handle, room_id: b.room_id,
      result: 'eligible', checked_at: new Date().toISOString(), source: 'pruefdienst_de', reason: null,
    }]}
    await ingest(d, erg)
    const c = (await d.pg.query(`select room_id, result from public.live_eligibility_checks where creator_id = $1`, [b.sec_uid])).rows
    assert.deepEqual(c, [{room_id: b.room_id, result: 'eligible'}])
  })
}
