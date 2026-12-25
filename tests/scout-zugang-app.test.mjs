// Scout-Bereich, App-Lesepfad (lib/scout/zugang.ts, SCOUTRECHTE-0538 Vorgaben 3, 7, 9): nur rpc auf die
// 0089-Funktionen, nie Tabellen. Widerruf, Pausen- und Marktverweigerung -> "kein_zugang".
// Ohne Netz und Datenbank (falscher Client). Aufruf: node --test tests/scout-zugang-app.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

const src = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')
const url = (js) => 'data:text/javascript;base64,' + Buffer.from(js).toString('base64')
const sel = url(stripTypeScriptTypes(src('lib/live/selection.ts')))
const view = url(stripTypeScriptTypes(src('lib/live/view.ts')))
const model = url(stripTypeScriptTypes(src('lib/zoe-ui/model.ts')))
const M = await import(model)
const Z = await import(url(stripTypeScriptTypes(src('lib/scout/zugang.ts'))
  .replace('"@/lib/live/selection"', JSON.stringify(sel)).replace('"@/lib/live/view"', JSON.stringify(view))
  .replace('"@/lib/zoe-ui/model"', JSON.stringify(model))))

const now = Date.parse('2026-12-25T11:00:00Z')   // 12:00 Berlin, im Scout-Fenster
const iso = (minAgo) => new Date(now - minAgo * 60_000).toISOString()
const daten = (over = {}) => ({
  scout_rooms: [{market: 'DE', room_id: '1001', creator_id: 'secA', handle: 'probe_a', status: 'live', status_at: iso(1),
    started_at: iso(30), first_seen_at: iso(30), in_master: true, labels: [], viewers_now: 42, source: 'scout_feed'},
  {market: 'DE', room_id: '1002', creator_id: 'secB', handle: 'probe_b', status: 'live', status_at: iso(1),
    started_at: iso(30), first_seen_at: iso(30), in_master: true, labels: [], viewers_now: 7, source: 'scout_feed'}],
  scout_checks: [{market: 'DE', creator_id: 'secA', room_id: '1001', result: 'eligible', checked_at: iso(2), invite: 'premium'},
    {market: 'DE', creator_id: 'secB', room_id: '1002', result: 'eligible', checked_at: iso(2), invite: null}],
  scout_profile_values: [], scout_decision_states: [], scout_my_decisions: [], scout_my_hides: [],
  scout_feed_state: [{state: 'ok', last_success_at: iso(2), reported_at: iso(2), last_error_kind: null}],
  ...over,
})
function client(d, {verweigert = new Set(), fehler = new Set()} = {}) {
  const calls = []
  return {
    calls,
    rpc(fn, args) {
      calls.push([fn, args])
      if (verweigert.has(fn) || verweigert.has('*')) return Promise.resolve({data: null, error: {code: '42501', message: 'not_allowed'}})
      if (fehler.has(fn)) return Promise.resolve({data: null, error: {code: 'XX000', message: 'kaputt'}})
      return Promise.resolve({data: fn in d ? d[fn] : {ok: true, version: 1}, error: null})
    },
    from() { throw new Error('Tabellenzugriff verboten') },   // Vorgabe 9: nie .from
  }
}

test('Normalbetrieb: zwei freie Profile, Einladungsart aus der Pruefung, nur oeffentliche Werte', async () => {
  const sb = client(daten())
  const r = await Z.loadScout(sb, 'DE', now, 'u-s1')
  assert.equal(r.ok, true)
  assert.equal(r.feed, 'ok')
  const live = r.profiles.filter((p) => p.eligible === 'free' && p.live === true)
  assert.deepEqual(live.map((p) => p.handle).sort(), ['probe_a', 'probe_b'])
  assert.equal(live.find((p) => p.handle === 'probe_a').invitation, 'premium')
  assert.equal(live.find((p) => p.handle === 'probe_b').invitation, undefined)
  assert.ok(live.every((p) => p.diamonds === null && p.likes === null && p.supporter === null))
  // jede Lesefunktion genau einmal, immer mit dem Markt
  assert.deepEqual(sb.calls.map((c) => c[0]).sort(), ['scout_checks', 'scout_decision_states', 'scout_feed_state',
    'scout_my_decisions', 'scout_my_hides', 'scout_profile_values', 'scout_rooms'])
  assert.ok(sb.calls.every((c) => c[1].p_market === 'DE'))
})

test('Widerruf / Portalpause / fremder Markt: Datenbank verweigert -> kein_zugang, keine Daten', async () => {
  for (const fn of ['*', 'scout_rooms', 'scout_feed_state']) {
    const r = await Z.loadScout(client(daten(), {verweigert: new Set([fn])}), 'DE', now, 'u-s1')
    assert.deepEqual(r, {ok: false, market: 'DE', reason: 'kein_zugang'}, fn)
  }
  const f = await Z.loadScout(client(daten(), {fehler: new Set(['scout_checks'])}), 'DE', now, 'u-s1')
  assert.deepEqual(f, {ok: false, market: 'DE', reason: 'lesefehler'})
})

test('Marktwechsel: DE verweigert, FR geliefert', async () => {
  const fr = daten({scout_rooms: [{...daten().scout_rooms[0], market: 'FR', room_id: '2001', creator_id: 'secF', handle: 'probe_f'}],
    scout_checks: [{market: 'FR', creator_id: 'secF', room_id: '2001', result: 'eligible', checked_at: iso(2)}]})
  const sbDe = client(daten(), {verweigert: new Set(['*'])})
  assert.equal((await Z.loadScout(sbDe, 'DE', now, 'u-s1')).ok, false)
  const r = await Z.loadScout(client(fr), 'FR', now, 'u-s1')
  assert.deepEqual(r.profiles.filter((p) => p.eligible === 'free').map((p) => p.handle), ['probe_f'])
  assert.ok(r.profiles.every((p) => p.market === 'FR'))
})

test('Fremdes Gruen = vergeben (ohne Besitzer), eigenes Gruen = Meine Auswahl, Ausblendung nur fuer mich', async () => {
  const r = await Z.loadScout(client(daten({
    scout_decision_states: [{creator_id: 'secA', state: 'green', version: 1}, {creator_id: 'secB', state: 'green', version: 4}],
    scout_my_decisions: [{creator_id: 'secB', state: 'green', version: 4}],
  })), 'DE', now, 'u-s1')
  const a = r.profiles.find((p) => p.id === 'secA'), b = r.profiles.find((p) => p.id === 'secB')
  assert.equal(a.status, 'taken')
  assert.equal(b.status, 'mine')
  assert.equal(b.version, 4)
  const h = await Z.loadScout(client(daten({scout_my_hides: [{creator_id: 'secA', market: 'DE', handle: 'probe_a'}]})), 'DE', now, 'u-s1')
  assert.equal(h.profiles.find((p) => p.id === 'secA').hidden, true)
  assert.equal(h.profiles.find((p) => p.id === 'secB').hidden, false)
})

test('Ohne aktuellen Feed keine freien Profile (fail-closed)', async () => {
  for (const feed of [[], [{state: 'error', last_success_at: iso(60), reported_at: iso(1), last_error_kind: 'x'}],
    [{state: 'ok', last_success_at: iso(30), reported_at: iso(30), last_error_kind: null}]]) {
    const r = await Z.loadScout(client(daten({scout_feed_state: feed})), 'DE', now, 'u-s1')
    assert.ok(r.ok && r.feed !== 'ok')
    assert.equal(r.profiles.filter((p) => p.eligible === 'free').length, 0, JSON.stringify(feed))
  }
})

test('Pruefung fuer anderen Raum gibt nicht frei (raumgenau, gemeinsamer Code)', async () => {
  const r = await Z.loadScout(client(daten({scout_checks: [{market: 'DE', creator_id: 'secA', room_id: '9999', result: 'eligible', checked_at: iso(2)}]})),
    'DE', now, 'u-s1')
  assert.equal(r.profiles.filter((p) => p.eligible === 'free').length, 0)
})

test('Aktionen nur ueber die Datenbankfunktionen, Verweigerung als kein_zugang', async () => {
  const sb = client({live_decide: {ok: false, reason: 'limit_reached'}})
  assert.deepEqual(await Z.scoutBestaetigen(sb, 'DE', 'secA', '1001', 0), {ok: false, reason: 'limit_reached'})
  assert.deepEqual(sb.calls[0], ['live_decide', {p_creator_id: 'secA', p_market: 'DE', p_room_id: '1001', p_action: 'green', p_expected_version: 0}])
  const nein = client({}, {verweigert: new Set(['*'])})
  for (const r of [await Z.scoutZurueckgeben(nein, 'DE', 'secA', 1), await Z.scoutAusblenden(nein, 'DE', 'secA', 'h'), await Z.scoutEinblenden(nein, 'secA')])
    assert.deepEqual(r, {ok: false, reason: 'kein_zugang'})
  assert.equal(typeof Z.SCOUT_MELDUNG.limit_reached, 'string')
})

test('Quelltext: kein Tabellenzugriff, keine Service-Rolle, keine Admin-Pruefung im Scout-Pfad', () => {
  const s = src('lib/scout/zugang.ts')
  assert.doesNotMatch(s, /\.from\(|SERVICE_ROLE|service_role|createSrClient|portal_is_allowed_admin|requireAdmin/)
})

test('Serverzugang: Pause ueber getAuthedProfile, zweiter Faktor aal2, dann portal_is_scout (fail-closed)', () => {
  const s = src('lib/scout/zugang-server.ts')
  const i = (t) => s.indexOf(t)
  assert.ok(i('await getAuthedProfile()') > 0 && i('getAuthenticatorAssuranceLevel()') > i('await getAuthedProfile()'))
  assert.match(s, /aal\?\.currentLevel !== "aal2"\) redirect\(SCOUT_MFA_PATH\)/)
  assert.ok(i('rpc("portal_is_scout")') > i('getAuthenticatorAssuranceLevel()'))
  assert.match(s, /if \(error \|\| ok !== true\) redirect\("\/portal"\)/)
  assert.doesNotMatch(s, /requireAdmin|portal_is_allowed_admin|SERVICE_ROLE/)
})

test('Pruefer P2-f: Fehler nach dem letzten Erfolg -> Feed nicht ok, keine freien Profile (wie Admin)', async () => {
  const r = await Z.loadScout(client(daten({scout_feed_state: [{state: 'degraded', last_success_at: iso(3), last_error_at: iso(1),
    reported_at: iso(1), last_error_kind: 'x'}]})), 'DE', now, 'u-s1')
  assert.ok(r.ok && r.feed !== 'ok')
  assert.equal(r.profiles.filter((p) => p.eligible === 'free').length, 0)
})

test('ANZEIGE-0632: Backstage-only nicht frei, neu (+backstage) frei, neu nicht bestaetigbar', async () => {
  const raum = (id, room, in_master, labels) => ({market: 'DE', room_id: room, creator_id: id, handle: 'h_' + id, status: 'live',
    status_at: iso(1), started_at: iso(30), first_seen_at: iso(30), in_master, labels, viewers_now: 1, source: 'scout_feed'})
  const pr = (id, room) => ({market: 'DE', creator_id: id, room_id: room, result: 'eligible', checked_at: iso(2)})
  const r = await Z.loadScout(client(daten({
    scout_rooms: [raum('secM', '1', true, []), raum('secN', '2', false, ['neu']), raum('secK', '3', false, ['backstage']),
      raum('secNK', '4', false, ['neu', 'backstage'])],
    scout_checks: [pr('secM', '1'), pr('secN', '2'), pr('secK', '3'), pr('secNK', '4')],
  })), 'DE', now, 'u-s1')
  const frei = r.profiles.filter((p) => p.eligible === 'free').map((p) => p.id).sort()
  assert.deepEqual(frei, ['secM', 'secN', 'secNK'])
  const by = Object.fromEntries(r.profiles.map((p) => [p.id, p]))
  assert.equal(Z.bestaetigbar(by.secM), true)
  assert.equal(Z.bestaetigbar(by.secN), false)
  assert.equal(Z.bestaetigbar(by.secNK), false)
  assert.equal(by.secNK.quelle, 'neu')
  // STUDIO-0652: Backstage-only sichtbar als Vorschlag "in Pruefung", nicht frei, nicht bestaetigbar
  assert.equal(by.secK.quelle, 'backstage')
  assert.equal(by.secK.eligible, 'unknown')
  assert.equal(Z.bestaetigbar(by.secK), false)
  const counts = M.countsFor(r.profiles, 'DE')
  assert.ok(counts.pruefung >= 1)
  assert.equal(Z.BESTAETIGUNG_GESPERRT, 'Bestätigung noch nicht freigeschaltet')
  // Feld fuer die gemeinsame Oberflaeche (00): nur bei frei + nicht bestaetigbar
  assert.equal(by.secN.bestaetigung, 'nicht_freigeschaltet')
  assert.equal(by.secNK.bestaetigung, 'nicht_freigeschaltet')
  assert.equal(by.secM.bestaetigung, undefined)
})
