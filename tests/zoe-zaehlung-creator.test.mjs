// Zaehlung je Creator-ID und Markt (Entscheidung Codex NACHWEIS-1635 / Oberchat, 23.12.2026, Pruefer A P3-5 zu 245be2d):
// Die Kartenquelle bleibt je Raum (aktueller Raum mit Label neu/backstage zeigt "neu"), die Master-Abdeckung in
// coverageFor/funnelFor zaehlt aber je belegter stabiler Creator-ID und Markt einmal, sobald ein Raum dieses Creators
// im selben Markt selbst als Master belegt ist. Kein Uebertragen des Masterstatus auf den neuen Raum (Karte bleibt neu).
// Aufruf: node --test tests/zoe-zaehlung-creator.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

const js = stripTypeScriptTypes(readFileSync(new URL('../lib/zoe-ui/model.ts', import.meta.url), 'utf8'))
const M = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'))

const NOW = Date.parse('2026-12-23T15:00:00Z')
const room = (id, nr, over = {}) => ({
  id, market: 'DE', room: String(nr), handle: 'h_' + id, status: 'live',
  at: NOW - 60_000, start: NOW - 3_600_000, startKnown: true,
  inMaster: true, isTeam: false, diamonds: null, viewersNow: null, viewersTotal: null, likes: null, ...over,
})
const input = (rooms, extra = {}) => ({
  now: NOW, rooms, checks: [], freeIds: {DE: new Set(), FR: new Set()}, decisions: [],
  watch: new Map(), own: [], ownStale: {DE: true, FR: true},
  roomTTL: 7 * 60_000, checkTTL: 5 * 60_000, viewer: 'u-a', hidden: new Set(), ...extra,
})
const master = {total: 10, at: NOW - 600_000}

// Master-Creator: aelterer Raum belegt Master, der aktuelle (juengere) Raum traegt das Label neu
const wechsel = () => [
  room('secA', 1001, {at: NOW - 3_000_000}),
  room('secA', 2001, {inMaster: false, neu: true, at: NOW - 60_000}),
]

test('Master-Creator mit neuem Raum (Label neu) zaehlt einmal in seenToday und funnel.master, Karte bleibt neu', () => {
  const inp = input(wechsel())
  assert.equal(M.coverageFor(inp, 'DE', master).seenToday, 1)
  const all = M.buildCandidates(inp)
  const f = M.funnelFor(inp, all, 'DE')
  assert.deepEqual([f.ids, f.master, f.notMaster], [1, 1, 0])
  const karte = all.find((p) => p.id === 'secA' && p.market === 'DE')
  assert.ok(karte, 'Karte vorhanden')
  assert.equal(karte.quelle, 'neu')                      // Kartenquelle je Raum bleibt
})

test('frische Pruefung des aktuellen (neuen) Raums zaehlt als frisch geprueft, alte Raumpruefung nicht', () => {
  const rooms = wechsel()
  const neu = input(rooms, {checks: [{id: 'secA', market: 'DE', room: '2001', at: NOW - 30_000, eligible: true}]})
  assert.equal(M.coverageFor(neu, 'DE', master).checkedFresh, 1)
  const alt = input(rooms, {checks: [{id: 'secA', market: 'DE', room: '1001', at: NOW - 30_000, eligible: true}]})
  assert.equal(M.coverageFor(alt, 'DE', master).checkedFresh, 0)
})

test('zwei Master-Raeume desselben Creators zaehlen einmal', () => {
  const inp = input([room('secB', 1002, {at: NOW - 3_000_000}), room('secB', 1003)])
  assert.equal(M.coverageFor(inp, 'DE', master).seenToday, 1)
  assert.equal(M.funnelFor(inp, M.buildCandidates(inp), 'DE').master, 1)
})

test('Masterbeleg im anderen Markt macht den Creator hier nicht zum Master', () => {
  const inp = input([room('secC', 1004, {market: 'FR', at: NOW - 3_000_000}), room('secC', 2004, {inMaster: false, neu: true})])
  assert.equal(M.coverageFor(inp, 'DE', master).seenToday, 0)
  const f = M.funnelFor(inp, M.buildCandidates(inp), 'DE')
  assert.deepEqual([f.master, f.notMaster], [0, 1])
})

test('ohne Masterbeleg in irgendeinem Raum bleibt der Creator nicht Master; ohne stabile ID nie gezaehlt', () => {
  const inp = input([room('secD', 1005, {inMaster: false, neu: true}), room(null, 1006), room('', 1007)])
  assert.equal(M.coverageFor(inp, 'DE', master).seenToday, 0)
  const f = M.funnelFor(inp, M.buildCandidates(inp), 'DE')
  assert.deepEqual([f.ids, f.master, f.notMaster], [1, 0, 1])
})

test('Team-Creator bleibt ausgeschlossen, auch mit Masterbeleg', () => {
  const inp = input([room('secE', 1008, {at: NOW - 3_000_000, isTeam: true}), room('secE', 2008, {inMaster: false, neu: true})])
  assert.equal(M.coverageFor(inp, 'DE', master).seenToday, 0)
  const f = M.funnelFor(inp, M.buildCandidates(inp), 'DE')
  assert.deepEqual([f.team, f.master], [1, 0])
})

test('Masterbeleg nur vom Vortag zaehlt heute nicht (Tagesgrenze Berlin)', () => {
  const gestern = Date.parse('2026-12-22T20:00:00Z')
  const inp = input([room('secF', 1009, {at: gestern, start: gestern - 3_600_000}), room('secF', 2009, {inMaster: false, neu: true})])
  assert.equal(M.coverageFor(inp, 'DE', master).seenToday, 0)
  assert.equal(M.funnelFor(inp, M.buildCandidates(inp), 'DE').master, 0)
})

// ---- Nachtrag (Codex P2-1/P2-2, Pruefer A P3-2/P3-3 zu 35f5156) ----
test('visibleBySource folgt der Kartenquelle: freie Karte "neu" eines Master-Creators zaehlt als neu, nicht Masterliste', () => {
  const inp = input(wechsel(), {
    checks: [{id: 'secA', market: 'DE', room: '2001', at: NOW - 30_000, eligible: true}],
    freeIds: {DE: new Set(['secA']), FR: new Set()},
  })
  const all = M.buildCandidates(inp)
  const karte = all.find((p) => p.id === 'secA' && p.market === 'DE')
  assert.equal(karte.quelle, 'neu')
  const f = M.funnelFor(inp, all, 'DE')
  assert.equal(f.visible, 1, JSON.stringify(f.visibleBySource))
  assert.deepEqual([f.visibleBySource.master, f.visibleBySource.neu], [0, 1])
  assert.equal(f.master, 1)                                // Abdeckung zaehlt den Creator weiter als Master
})

test('juengster Raum mit Zukunftszeit: coverageFor und funnelFor zaehlen den Creator beide nicht als Master', () => {
  const inp = input([room('secG', 1010, {at: NOW - 3_000_000}), room('secG', 2010, {inMaster: false, neu: true, at: NOW + 60_000})])
  assert.equal(M.coverageFor(inp, 'DE', master).seenToday, 0)
  const f = M.funnelFor(inp, M.buildCandidates(inp), 'DE')
  assert.equal(f.master, 0)
})

test('Masterraum nur mit Zukunftszeit ist kein Beleg (masterIdsToday)', () => {
  const inp = input([room('secH', 1011, {at: NOW + 60_000}), room('secH', 2011, {inMaster: false, neu: true, at: NOW - 60_000})])
  assert.equal(M.coverageFor(inp, 'DE', master).seenToday, 0)
  assert.equal(M.funnelFor(inp, M.buildCandidates(inp), 'DE').master, 0)
})

// ---- Nachtrag 2 (Pruefer B P2/P3, Pruefer A P3 zu 9abc56c) ----
test('Zaehlerfolge erklaert Master-Creator mit Karte neu (masterAlsNeu), Rechnung geht auf', () => {
  const inp = input(wechsel(), {
    checks: [{id: 'secA', market: 'DE', room: '2001', at: NOW - 30_000, eligible: true}],
    freeIds: {DE: new Set(['secA']), FR: new Set()},
  })
  const f = M.funnelFor(inp, M.buildCandidates(inp), 'DE')
  assert.equal(f.masterAlsNeu, 1)
  const angezeigt = f.freeFresh - f.reserved - f.globalOff - f.hiddenMine
  assert.equal(angezeigt, f.visibleBySource.master + f.masterAlsNeu)
  assert.match(M.funnelText(f), /0 aus der Masterliste angezeigt \(dazu 1 Master-Creator mit Karte neu\/Backstage, aktueller Raum neu\)\./)
})

test('ohne Raumwechsel kein Zusatz in der Zaehlerfolge', () => {
  const inp = input([room('secB', 1002)], {
    checks: [{id: 'secB', market: 'DE', room: '1002', at: NOW - 30_000, eligible: true}],
    freeIds: {DE: new Set(['secB']), FR: new Set()},
  })
  const f = M.funnelFor(inp, M.buildCandidates(inp), 'DE')
  assert.equal(f.masterAlsNeu, 0)
  assert.doesNotMatch(M.funnelText(f), /Master-Creator mit Karte/)
})

test('Raumzeit nicht endlich (Infinity/NaN) zaehlt in funnelFor wie in coverageFor nicht', () => {
  for (const bad of [Infinity, NaN]) {
    const inp = input([room('secI', 1012, {at: NOW - 600_000}), room('secI', 2012, {inMaster: false, neu: true, at: bad})])
    const c = M.coverageFor(inp, 'DE', master).seenToday
    const f = M.funnelFor(inp, M.buildCandidates(inp), 'DE').master
    assert.equal(f, c, String(bad))
    assert.equal(c, 1, String(bad))
  }
})

test('masterAlsNeu zaehlt nur tatsaechlich sichtbare Karten (Codex P2 zu d9617f5: ungueltiger Handle -> nicht sichtbar)', () => {
  const rooms = [room('secJ', 1013, {at: NOW - 3_000_000, handle: 'Ungueltig!!'}), room('secJ', 2013, {inMaster: false, neu: true, handle: 'Ungueltig!!'})]
  const inp = input(rooms, {
    checks: [{id: 'secJ', market: 'DE', room: '2013', at: NOW - 30_000, eligible: true}],
    freeIds: {DE: new Set(['secJ']), FR: new Set()},
  })
  const all = M.buildCandidates(inp)
  const karte = all.find((p) => p.id === 'secJ')
  assert.notEqual(karte?.eligible, 'free', 'Karte nicht frei sichtbar')
  const f = M.funnelFor(inp, all, 'DE')
  assert.equal(f.visible, 0)
  assert.equal(f.masterAlsNeu, 0)
  assert.doesNotMatch(M.funnelText(f), /Master-Creator mit Karte/)
})

// ---- Vortags-Masterbeleg (Oberchat 23.12., Vorbestand-P2): masterIdsToday liest nur den rohen Raumbeleg ----
// candRooms (server.ts) vererbt inMaster von jedem Masterraum des Creators im Datenfenster, auch vom Vortag.
// Fuer "heute Master" zaehlt nur ein heutiger Raum, der selbst als Master belegt ist (row.in_master).
test('Vortags-Masterbeleg: heutiger Raum mit nur vererbtem inMaster zaehlt nicht als heute Master', () => {
  const gestern = NOW - 24 * 3_600_000
  const inp = input([
    room('secV', 900, {at: gestern, start: gestern - 3_600_000}),                 // Vortag: roher Masterbeleg
    room('secV', 2020, {inMaster: true, inMasterRaw: false, at: NOW - 60_000}),   // heute: nur vererbt
  ])
  assert.equal(M.coverageFor(inp, 'DE', master).seenToday, 0)
  assert.equal(M.funnelFor(inp, M.buildCandidates(inp), 'DE').master, 0)
  // Karte/Quelle bleibt wie bisher (vererbtes inMaster), Bestaetigen pruefte schon den rohen Beleg
  const karte = M.buildCandidates(inp).find((p) => p.id === 'secV' && p.market === 'DE')
  assert.equal(karte?.quelle, 'master')
})

test('Vortags-Masterbeleg: heutiger Raum mit rohem Beleg zaehlt weiter; ohne Feld gilt inMaster (Altdaten/Tests)', () => {
  const a = input([room('secW', 2021, {inMaster: true, inMasterRaw: true, at: NOW - 60_000})])
  assert.equal(M.coverageFor(a, 'DE', master).seenToday, 1)
  assert.equal(M.funnelFor(a, M.buildCandidates(a), 'DE').master, 1)
  const b = input([room('secX', 2022, {at: NOW - 60_000})])
  assert.equal(M.coverageFor(b, 'DE', master).seenToday, 1)
  const SRV = readFileSync(new URL('../lib/zoe-ui/server.ts', import.meta.url), 'utf8')
  assert.match(SRV, /inMasterRaw: r\.row\.in_master === true,/)
})

test('Folgecommit d8d27ce (Pruefer A/B P2): Vortags-Master mit frei geprueftem heutigem Raum - Zaehlerfolge geht auf', () => {
  const jetzt = Date.parse('2026-12-23T00:30:00Z')                    // 01:30 Berlin, Vortagsraum noch im Fenster
  const inp = input([
    room('secV', 900, {at: Date.parse('2026-12-22T22:00:00Z'), start: Date.parse('2026-12-22T21:00:00Z')}),
    room('secV', 901, {inMaster: true, inMasterRaw: false, at: jetzt - 60_000, start: jetzt - 600_000}),
  ], {now: jetzt, checks: [{id: 'secV', market: 'DE', room: '901', at: jetzt - 30_000, eligible: true}],
     freeIds: {DE: new Set(['secV']), FR: new Set()}})
  const f = M.funnelFor(inp, M.buildCandidates(inp), 'DE')
  assert.equal(f.master, 0)
  assert.ok(f.visibleBySource.master <= f.master, JSON.stringify(f.visibleBySource))
  const angezeigt = f.freeFresh - f.reserved - f.globalOff - f.hiddenMine
  assert.equal(angezeigt, f.visibleBySource.master + f.masterAlsNeu)
})

test('Folgecommit 7ad94dd (Codex P2 Vorbestand freshFree): frisch frei geprueft, aber nicht angezeigt (Handle/Quelle) - Rechnung geht auf', () => {
  const pruef = (id, nr) => ({id, market: 'DE', room: String(nr), at: NOW - 30_000, eligible: true})
  for (const fall of ['feed', 'handle']) {
    const inp = input([room('secN', 3001, fall === 'handle' ? {handle: 'x'} : {})], {
      checks: [pruef('secN', 3001)],
      freeIds: {DE: new Set(fall === 'feed' ? [] : ['secN']), FR: new Set()},   // Feed gestoert: freeIds leer
    })
    const f = M.funnelFor(inp, M.buildCandidates(inp), 'DE')
    assert.equal(f.freeFresh, 1, fall)
    const angezeigt = f.freeFresh - f.reserved - f.globalOff - f.hiddenMine
    assert.equal(angezeigt, f.visibleBySource.master + f.masterAlsNeu + f.nichtAngezeigt, fall)
    assert.equal(f.nichtAngezeigt, 1, fall)
    assert.match(M.funnelText(f), /dazu 1 frisch frei geprüft, aber nicht angezeigt/, fall)
  }
})
