// R2 (03/21) · A/B-Szenario Scouting-Entscheidungen in einer ISOLIERTEN Testdatenbank (PGlite,
// Migration 0068 + Entwurf 0071). Zwei Testsitzungen A und B, keine echten Nutzer oder Daten.
// Ergaenzt scout-0071-db.test.mjs um den zusammenhaengenden Ablauf aus dem R2-Auftrag:
// Gruen exklusiv, B kann weder uebernehmen noch freigeben, Raumwechsel bricht ab, Rot nur fuer A,
// Ruecknahme, Wiederherstellen, global deaktiviert bleibt nach Neuladen, kein Ausblenden bei
// eigener Reservierung (DB und Oberflaeche).
// Aufruf: node --test tests/scout-r2-ab.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'

const M0068 = readFileSync(new URL('../supabase/migrations/0068_live_scouting.sql', import.meta.url), 'utf8')
const M0071 = readFileSync(new URL('../supabase/drafts/0071_zoe11_reservierung_ausblenden_ENTWURF.sql', import.meta.url), 'utf8')

// Test-Identitaeten (keine echten Nutzer)
const A = '00000000-0000-4000-8000-00000000000a'
const B = '00000000-0000-4000-8000-00000000000b'
const C = '00000000-0000-4000-8000-00000000000c' // angemeldet, aber kein freigegebener Admin

async function db() {
  const pg = new PGlite()
  // Supabase-Umgebung nachbilden: Rollen, auth.uid(), Portal-Funktionen aus 0066
  await pg.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create function public.portal_is_allowed_admin() returns boolean language sql stable as
      $$ select coalesce(auth.uid()::text = any(string_to_array(coalesce(current_setting('test.admins', true), ''), ',')), false) $$;
    create function public.portal_access_ok() returns boolean language sql stable as $$ select true $$;
    grant usage on schema auth to authenticated;
    grant execute on function auth.uid() to authenticated;
  `)
  await pg.exec(M0068)
  await pg.exec(M0071)
  await pg.query(`select set_config('test.admins', $1, false)`, [`${A},${B}`])
  const as = (uid) => pg.query(`select set_config('test.uid', $1, false)`, [uid])
  const call = async (uid, sql, params = []) => {
    await as(uid)
    return Object.values((await pg.query(sql, params)).rows[0])[0]
  }
  const decide = (uid, id, action, v, room = '1001', market = 'DE') =>
    call(uid, `select public.live_decide($1, $2, $3, $4, $5)`, [id, market, room, action, v])
  const hide = (uid, id, market = 'DE') =>
    call(uid, `select public.live_hide_for_me($1, $2, $3)`, [id, market, 'test.handle'])
  const unhide = (uid, id) => call(uid, `select public.live_unhide_for_me($1)`, [id])
  const global = (uid, id, action, v, confirm, reason = action === 'deactivate' ? 'Test-Begruendung' : null) =>
    call(uid, `select public.live_admin_global($1, 'DE', $2, $3, $4, $5)`, [id, action, v, confirm, reason])
  return {pg, as, call, decide, hide, unhide, global}
}

// Frischer Raum + frische positive Pruefung nach der Anforderung (Sekunden relativ zu now())
async function seed(pg, id, room, {checkAgeS = 5, reqAgeS = 30, master = true, team = false} = {}) {
  await pg.query(
    `insert into public.live_rooms (market, room_id, creator_id, handle, handle_seen_at, started_at, first_seen_at,
       status, status_at, in_master, is_team, source, check_requested_at)
     values ('DE', $1, $2, $3, now(), now() - interval '10 minutes', now() - interval '10 minutes',
       'live', now() - interval '2 seconds', $4, $5, 'scout_feed', now() - make_interval(secs => $6))`,
    [room, id, `t.${room}`, master, team, reqAgeS])
  await pg.query(
    `insert into public.live_eligibility_checks (market, creator_id, room_id, result, checked_at, source)
     values ('DE', $1, $2, 'eligible', now() - make_interval(secs => $3), 'test_check')`,
    [id, room, checkAgeS])
}


// "Neu laden": Sicht einer Sitzung auf den Bestand (Entscheidung, persoenlich ausgeblendet)
async function sicht(d, uid, id) {
  const dec = (await d.pg.query(`select state, decided_by, version from public.live_decisions where creator_id = $1`, [id])).rows[0] ?? null
  await d.as(uid)
  await d.pg.exec('set role authenticated')
  const hidden = (await d.pg.query(`select 1 from public.live_personal_hides where creator_id = $1`, [id])).rows.length === 1
  await d.pg.exec('reset role')
  const state = dec?.state ?? 'active'
  return {
    imScout: !hidden && (state === 'active' || state === 'withdrawn'),       // freie Kachel im Scout-Feed
    meineAuswahl: state === 'green' && dec.decided_by === uid,
    reserviertFremd: state === 'green' && dec.decided_by !== uid,
    globalAus: state === 'red', hidden, version: dec?.version ?? 0,
  }
}

test('R2 A/B: Gruen exklusiv, B kann weder uebernehmen noch freigeben, Rueckgabe, erneut pruefen', async () => {
  const d = await db()
  await seed(d.pg, 'secA1', '2001')
  assert.deepEqual(await d.decide(A, 'secA1', 'green', 0, '2001'), {ok: true, version: 1, state: 'green'})
  const a = await sicht(d, A, 'secA1'), b = await sicht(d, B, 'secA1')
  assert.equal(a.imScout || b.imScout, false)            // aus beiden Scout-Feeds entfernt
  assert.equal(a.meineAuswahl, true)                    // nur A in Meine Auswahl
  assert.equal(b.meineAuswahl, false)
  assert.equal(b.reserviertFremd, true)
  assert.equal((await d.decide(B, 'secA1', 'green', 1, '2001')).reason, 'already_decided')   // nicht uebernehmen
  assert.equal((await d.decide(B, 'secA1', 'undo', 1)).reason, 'not_owner')                 // nicht freigeben
  assert.deepEqual(await d.decide(A, 'secA1', 'undo', 1), {ok: true, version: 2, state: 'withdrawn'})
  assert.equal((await sicht(d, B, 'secA1')).imScout, true)                                  // wieder frei
  // erneut pruefen: alte Pruefung gilt nicht mehr fuer eine neue Reservierung nach Ablauf
  await d.pg.query(`update public.live_eligibility_checks set checked_at = now() - interval '10 minutes' where creator_id = 'secA1'`)
  assert.equal((await d.decide(B, 'secA1', 'green', 2, '2001')).reason, 'check_not_fresh')
})

test('R2 A/B: Raumwechsel bricht Gruen fuer den alten Raum ab', async () => {
  const d = await db()
  await seed(d.pg, 'secR', '2101')
  // Creator geht mit neuem Raum live; der alte Raum ist beendet
  await d.pg.query(`update public.live_rooms set status = 'ended', status_at = now() where room_id = '2101'`)
  await seed(d.pg, 'secR', '2102')
  const alt = await d.decide(A, 'secR', 'green', 0, '2101')
  assert.equal(alt.ok, false)
  assert.ok(['room_unknown', 'not_candidate', 'live_not_fresh', 'check_not_fresh'].includes(alt.reason), alt.reason)
  assert.equal((await d.decide(A, 'secR', 'green', 0, '2102')).ok, true)
})

test('R2 A/B: Rot nur fuer A, Wiederherstellen, global deaktiviert bleibt nach Neuladen', async () => {
  const d = await db()
  await seed(d.pg, 'secH', '2201')
  assert.deepEqual(await d.hide(A, 'secH'), {ok: true})
  assert.equal((await sicht(d, A, 'secH')).imScout, false)
  assert.equal((await sicht(d, B, 'secH')).imScout, true)                                   // B sieht weiter
  assert.deepEqual(await d.unhide(A, 'secH'), {ok: true})                                   // Wiederherstellen
  assert.equal((await sicht(d, A, 'secH')).imScout, true)
  // global deaktivieren nur ueber die bestaetigte Admin-Aktion; "Neuladen" = frische Sicht
  assert.equal((await d.global(A, 'secH', 'deactivate', 0, 'GLOBAL:deactivate:secH')).ok, true)
  for (const uid of [A, B]) {
    const s = await sicht(d, uid, 'secH')
    assert.equal(s.globalAus, true)
    assert.equal(s.imScout, false)
  }
})

test('R2: kein Ausblenden bei eigener Reservierung (Datenbank und Oberflaeche)', async () => {
  const d = await db()
  await seed(d.pg, 'secM', '2301')
  assert.equal((await d.decide(A, 'secM', 'green', 0, '2301')).ok, true)
  assert.equal((await d.hide(A, 'secM')).reason, 'undo_first')
  const ui = readFileSync(new URL('../vendor/zoe-ui/src/ui.js', import.meta.url), 'utf8')
  assert.match(ui, /bei eigener Reservierung kein Ausblenden, nur Zurück \*\/mine\?'':`<button data-a="off"/)
})

test('R2 + 22.12.: Masterliste getrennt, ehrliche Historie, kein Scout-Video mehr (nur externer Link)', () => {
  const ui = readFileSync(new URL('../vendor/zoe-ui/src/ui.js', import.meta.url), 'utf8')
  assert.match(ui, /'Aktiver Bestand \(Haupt-PC\): '\+t\+st\+' · Hier nur der 6-h-Ausschnitt: '/)
  assert.match(ui, /Suche, Sortierung und Seiten gelten nur für diesen Ausschnitt/)
  // 7.1.9 (Codex-Patch): statt Pauschaltext echte Raummeldungen der letzten 30 Tage, sofern vorhanden
  assert.match(readFileSync(new URL('../vendor/zoe-ui/src/creator-detail.js', import.meta.url), 'utf8'), /'<h3>Raummeldungen · '\+\(detail\.days===30\?'letzte 30 Tage':'aktueller Ausschnitt'\)/)
  // Vorgabe Nesip 22.12.: kein Videospieler und kein Platzhalter fuer fremde LIVEs
  assert.doesNotMatch(ui, /openScoutStream|scoutPlayer\(|noVideo\(/)
  assert.match(ui, /if\(p\.live&&p\.own\)cleanVideo=api\.attachPreview/)
  assert.match(ui, /LIVE öffnen · extern/)
  const ov = readFileSync(new URL('../components/zoe-ui/ZoeOverlay.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(ov, /openScoutStream/)
  const srv = readFileSync(new URL('../lib/zoe-ui/server.ts', import.meta.url), 'utf8')
  assert.match(srv, /\.\.\.\(recruiting \? \{ masterActive: masterListOf\(data, req\.market\) \} : \{\}\)/)
})
