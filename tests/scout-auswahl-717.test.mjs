// Scouting und Auswahl (Auftrag Oberchat 23.12., Aufteilung Punkt 1, Bereich 03+21): nur die echten
// Luecken. (1) Einladungsart nur aus der freigebenden Pruefzeile, (2) Tageswechsel negativ mit anderer
// Raum-ID, (3) zwei Testnutzer ueber alle Zustaende in der Ansicht. Ohne Netz, ohne Datenbank.
// Aufruf: node --test tests/scout-auswahl-717.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

const load = async (p) => import('data:text/javascript;base64,' +
  Buffer.from(stripTypeScriptTypes(readFileSync(new URL('../' + p, import.meta.url), 'utf8'))).toString('base64'))
const S = await load('lib/live/selection.ts')
const M = await load('lib/zoe-ui/model.ts')

const min = 60_000

// ── (1) Einladungsart ───────────────────────────────────────────────────
test('inviteAusReason: nur die feste Marke zaehlt', () => {
  assert.equal(S.inviteAusReason('Verfügbar · zoe:invite:premium'), 'premium')
  assert.equal(S.inviteAusReason('zoe:invite:regular'), 'regular')
  for (const r of [null, undefined, 42, '', 'Premium', 'Verfügbar', 'zoe:invite:elite', 'xzoe:invite:premium', 'zoe:invite:premiumx', 'zoe:invite:Premium'])
    assert.equal(S.inviteAusReason(r), null, String(r))
})

for (const m of ['DE', 'FR']) {
  const now = Date.parse('2026-12-23T10:00:00Z')
  const raum = (room, over = {}) => ({id: 'secA', market: m, room, handle: 'probe_' + m.toLowerCase(), status: 'live',
    at: now - min, start: now - 30 * min, startKnown: true, inMaster: true, isTeam: false, diamonds: null,
    viewersNow: null, viewersTotal: null, likes: null, ...over})
  const eingabe = (rooms, checks, extra = {}) => ({now, rooms, checks, freeIds: {DE: new Set(), FR: new Set(), [m]: new Set(['secA'])},
    decisions: [], watch: new Map(), own: [], ownStale: {DE: false, FR: false}, roomTTL: S.BOARD_SEEN_TTL_MS,
    checkTTL: S.BOARD_CHECK_TTL_MS, viewer: 'u-a', hidden: new Set(), ...extra})
  const profil = (inp) => M.buildCandidates(inp).find((p) => p.market === m && p.id === 'secA')

  test(`${m}: Einladungsart aus der freigebenden Pruefung desselben Raums`, () => {
    const p = profil(eingabe([raum('2001')], [{id: 'secA', market: m, room: '2001', eligible: true, at: now - 2 * min, invite: 'premium'}]))
    assert.equal(p.eligible, 'free')
    assert.equal(p.invitation, 'premium')
  })

  test(`${m}: keine Einladungsart aus anderem Raum, aelterer Sitzung oder ohne Marke`, () => {
    // Pruefung fuer einen anderen Raum
    let p = profil(eingabe([raum('2001')], [{id: 'secA', market: m, room: '1999', eligible: true, at: now - 2 * min, invite: 'premium'}]))
    assert.equal(p.invitation, undefined)
    // Pruefung vor Beginn der Sitzung
    p = profil(eingabe([raum('2001')], [{id: 'secA', market: m, room: '2001', eligible: true, at: now - 40 * min, invite: 'regular'}]))
    assert.equal(p.invitation, undefined)
    // Pruefung ohne Marke
    p = profil(eingabe([raum('2001')], [{id: 'secA', market: m, room: '2001', eligible: true, at: now - 2 * min}]))
    assert.equal(p.eligible, 'free')
    assert.equal(p.invitation, undefined)
    // Pruefer P2-5: neuere Pruefung nicht frei (mit Marke) -> keine Einladungsart
    p = profil(eingabe([raum('2001')], [{id: 'secA', market: m, room: '2001', eligible: true, at: now - 3 * min, invite: 'regular'},
      {id: 'secA', market: m, room: '2001', eligible: false, at: now - 1 * min, invite: 'premium'}]))
    assert.equal(p.invitation, undefined)
    // Pruefer P2-5: Marke aus dem anderen Markt zaehlt nie
    const anderer = m === 'DE' ? 'FR' : 'DE'
    p = profil(eingabe([raum('2001')], [{id: 'secA', market: m, room: '2001', eligible: true, at: now - 3 * min},
      {id: 'secA', market: anderer, room: '2001', eligible: true, at: now - 1 * min, invite: 'premium'}]))
    assert.equal(p.eligible, 'free')
    assert.equal(p.invitation, undefined)
  })

  test(`${m}: Durchlauf select() -> freeIds -> buildCandidates mit Marke`, () => {
    const pruef = [{id: 'secA', market: m, room: '2001', eligible: true, at: now - 2 * min, invite: 'regular'}]
    const r = S.select({market: m, rooms: [{id: 'secA', market: m, room: '2001', live: true, at: now - min, start: now - 30 * min}],
      checks: pruef, master: new Set(['secA']), roster: new Map(), decided: new Set(), blocked: new Set(), now,
      roomTTL: S.BOARD_SEEN_TTL_MS, checkTTL: S.BOARD_CHECK_TTL_MS})
    const freeIds = {DE: new Set(), FR: new Set(), [m]: new Set(r.scout.map((s) => s.id))}
    const p = profil(eingabe([raum('2001')], pruef, {freeIds}))
    assert.equal(p.eligible, 'free')
    assert.equal(p.invitation, 'regular')
  })

  // ── (2) Tageswechsel: alte Raeume bleiben gesperrt ──────────────────────
  test(`${m}: Tageswechsel negativ - neue Meldung mit ANDERER Raum-ID wird nicht durch die alte Pruefung frei`, () => {
    const vor = Date.parse('2026-12-22T22:58:00Z')   // 23:58 Berlin
    const nach = Date.parse('2026-12-22T23:04:00Z')  // 00:04 Berlin (23.12.)
    const alt = {id: 'secA', market: m, room: '3001', live: true, at: vor - min, start: vor - 60 * min}
    const neu = {id: 'secA', market: m, room: '3002', live: true, at: nach - min, start: nach - 2 * min}
    const pruefungAlt = {id: 'secA', market: m, room: '3001', eligible: true, at: vor - 30_000}
    const sel = (rooms, checks) => S.select({market: m, rooms, checks, master: new Set(['secA']), roster: new Map(),
      decided: new Set(), blocked: new Set(), now: nach, roomTTL: S.BOARD_SEEN_TTL_MS, checkTTL: S.BOARD_CHECK_TTL_MS})
    // neuer Raum, nur die alte Pruefung fuer Raum 3001: nicht frei, Pruefung offen
    let r = sel([alt, neu], [pruefungAlt])
    assert.deepEqual(r.scout.map((s) => s.room), [])
    assert.deepEqual(r.pending.map((s) => s.room), ['3002'])
    // Anzeige: alter Raum vom Vortag erscheint nicht, neuer Raum nicht als frei
    const cand = (room, at, start) => ({id: 'secA', market: m, room, handle: 'probe_x', status: 'live', at, start, startKnown: true,
      inMaster: true, isTeam: false, diamonds: null, viewersNow: null, viewersTotal: null, likes: null})
    const inp = {now: nach, rooms: [cand('3001', vor - min, vor - 60 * min), cand('3002', nach - min, nach - 2 * min)],
      checks: [{...pruefungAlt}], freeIds: {DE: new Set(), FR: new Set()}, decisions: [], watch: new Map(), own: [],
      ownStale: {DE: false, FR: false}, roomTTL: S.BOARD_SEEN_TTL_MS, checkTTL: S.BOARD_CHECK_TTL_MS, viewer: 'u-a', hidden: new Set()}
    const liste = M.buildCandidates(inp).filter((p) => p.market === m)
    assert.deepEqual(liste.map((p) => p.seenAt), [nach - min])            // nur der neue Raum, der Vortag bleibt aus
    assert.ok(liste.every((p) => p.eligible !== 'free'))
    assert.equal(M.queryProfiles(liste, {market: m, view: 'live', order: 'diamonds', offset: 0, limit: 24, search: ''}).total, 0)
    // Kein Zurueckdatieren: eine Pruefung fuer den NEUEN Raum vor dessen Beginn zaehlt nicht
    r = sel([alt, neu], [{id: 'secA', market: m, room: '3002', eligible: true, at: nach - 3 * min}])
    assert.deepEqual(r.scout.map((s) => s.room), [])
    // positiv: Pruefung fuer den neuen Raum nach dessen Beginn -> frei
    r = sel([alt, neu], [{id: 'secA', market: m, room: '3002', eligible: true, at: nach - 30_000}])
    assert.deepEqual(r.scout.map((s) => s.room), ['3002'])
  })

  // ── (3) Zwei isolierte Testnutzer ueber alle Zustaende ─────────────────
  test(`${m}: zwei Testnutzer - Gruen exklusiv, Rot persoenlich mit Ruecknahme, Ausgeblendet, Deaktiviert, Meine Auswahl`, () => {
    const pruef = [{id: 'secA', market: m, room: '2001', eligible: true, at: now - 2 * min}]
    const sicht = (viewer, {decisions = [], hidden = new Set()} = {}) => {
      const liste = M.buildCandidates(eingabe([raum('2001')], pruef, {viewer, decisions, hidden}))
      const q = (view) => M.queryProfiles(liste, {market: m, view, order: 'diamonds', offset: 0, limit: 24, search: ''}).items.map((p) => p.id)
      return {live: q('live'), mine: q('mine'), hidden: q('hidden'), off: q('off')}
    }
    // Ausgangslage: beide sehen das Profil
    assert.deepEqual(sicht('A').live, ['secA']); assert.deepEqual(sicht('B').live, ['secA'])
    // Gruen durch A: A hat es in "Meine Auswahl", B sieht es nicht mehr als frei
    const gruen = [{state: 'green', version: 1, by: 'A', id: 'secA', market: m}]
    assert.deepEqual(sicht('A', {decisions: gruen}).mine, ['secA'])
    assert.deepEqual(sicht('B', {decisions: gruen}).mine, [])
    assert.deepEqual(sicht('B', {decisions: gruen}).live, [])
    assert.equal(M.planDecision('secA', gruen[0], 'mine', 1, {viewer: 'B'}).reason, 'taken')
    // Rueckgabe durch A: wieder frei fuer beide
    const zurueck = [{state: 'withdrawn', version: 2, by: 'A', id: 'secA', market: m}]
    assert.deepEqual(sicht('B', {decisions: zurueck}).live, ['secA'])
    // Rot nur fuer B: B sieht es unter "Ausgeblendet", A weiter in der Liste
    const rotB = new Set(['secA'])
    assert.deepEqual(sicht('B', {hidden: rotB}).live, [])
    assert.deepEqual(sicht('B', {hidden: rotB}).hidden, ['secA'])
    assert.deepEqual(sicht('A').live, ['secA'])
    assert.equal(M.planDecision('secA', null, 'active', 0, {viewer: 'B', hidden: true}).action, 'unhide')
    // Ruecknahme (Einblenden): B sieht es wieder
    assert.deepEqual(sicht('B').live, ['secA'])
    // Deaktiviert (global): fuer beide nur unter "Deaktiviert"
    const aus = [{state: 'red', version: 3, by: 'A', id: 'secA', market: m}]
    for (const v of ['A', 'B']) {
      assert.deepEqual(sicht(v, {decisions: aus}).live, [], v)
      assert.deepEqual(sicht(v, {decisions: aus}).off, ['secA'], v)
    }
  })
}

test('Pruefdienst-Uebertragung: reason der Pruefzeile wird gelesen', () => {
  const src = readFileSync(new URL('../lib/live/data.ts', import.meta.url), 'utf8')
  assert.match(src, /select\("id,market,creator_id,room_id,result,checked_at,source,reason,handle"/)
  // Marke nur aus der Quelle des Pruefdiensts (Pruefer P2-2)
  assert.match(src, /const invite = c\.result === "eligible" && c\.source === PRUEFDIENST_QUELLE \? inviteAusReason\(c\.reason\) : null;/)
  assert.match(src, /export const PRUEFDIENST_QUELLE = "backstage_pruefdienst";/)
})
