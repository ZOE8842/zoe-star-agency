// ANZEIGE-0632 (Bauleitung 25.12.2026): "geprueft frei" nur fuer Masterlisten-Raeume oder Label "neu".
// Reine Backstage-Vorschlaege zaehlen in der Anzeige nicht, die Pruefplanung prueft sie weiter.
// "neu" ausserhalb der Masterliste bleibt sichtbar, aber ohne Bestaetigungsweg (bestaetigung = "nicht_freigeschaltet").
// Aufruf: node --test tests/anzeige-0632.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import vm from 'node:vm'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')
const load = async (p) => import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(read(p))).toString('base64'))
const S = await load('lib/live/selection.ts')
const M = await load('lib/zoe-ui/model.ts')

const now = Date.parse('2026-12-25T10:00:00Z')
// Raum wie LiveRoom aus lib/live/data.ts: Kennungen stehen in row
const raum = (id, room, labels, inMaster = false) => ({id, market: 'DE', room, live: true, at: now - 30_000, start: now - 600_000,
  diamonds: 10, row: {creator_id: id, in_master: inMaster, labels, market: 'DE', handle: 'h_' + id, check_requested_at: null}})
const pos = (id, room) => ({id, market: 'DE', room, eligible: true, at: now - 20_000})
const rooms = [
  raum('m1', '101', [], true),                // Masterliste
  raum('b1', '102', ['backstage']),           // reiner Backstage-Vorschlag
  raum('n1', '103', ['neu']),                 // neu aus dem Feed
  raum('nb', '104', ['neu', 'backstage']),    // neu + backstage: gilt als neu
  raum('b2', '105', ['backstage']),           // Backstage ohne Pruefung
  raum('n2', '106', ['neu']),                 // neu ohne Pruefung
  raum('x1', '107', []),                      // weder Master noch Label
]
const checks = ['m1', 'b1', 'n1', 'nb'].map((id) => pos(id, rooms.find((r) => r.id === id).room))
const eingabe = (extra = {}) => ({market: 'DE', rooms, checks, master: new Set(['m1']), roster: new Map(),
  decided: new Set(), blocked: new Set(), now, roomTTL: S.BOARD_ROOM_TTL_MS, checkTTL: S.CHECK_TTL_MS, ...extra})
const ids = (l) => l.map((s) => s.id).sort()

test('Anzeige: Backstage-only mit positivem Befund nicht frei und nicht offen, neu+backstage zaehlt als neu', () => {
  const r = S.select(eingabe({nurFreiKandidaten: true}))
  assert.deepEqual(ids(r.scout), ['m1', 'n1', 'nb'])
  assert.deepEqual(ids(r.pending), ['n2'])
  assert.equal(S.istFreiKandidat({labels: ['backstage']}, new Set()), false)
  assert.equal(S.istFreiKandidat({row: {labels: ['neu', 'backstage']}}, new Set()), true)
  assert.equal(S.istFreiKandidat({id: 'm1', labels: []}, new Set(['m1'])), true)
})

test('Pruefplanung unveraendert (Vorher/Nachher fuer gemischte Eingaben)', () => {
  // Vorher-Stand, mit 611825e (prep/folgeupdate-2512) ermittelt: select() ohne Option wie bisher
  const r = S.select(eingabe())
  assert.deepEqual(ids(r.scout), ['b1', 'm1', 'n1', 'nb'])
  assert.deepEqual(ids(r.pending), ['b2', 'n2'])
  // istNeu (Pruefplanung) bleibt "neu" ODER "backstage"
  assert.equal(S.istNeu({labels: ['backstage']}), true)
  assert.equal(S.istNeu({row: {labels: ['neu']}}), true)
  // gleicher Plan wie in lib/sync/live-rooms.ts (pending + scout, Filter in_master || istNeu)
  const pool = [...r.pending, ...r.scout].filter((s) => s.row.creator_id && (s.row.in_master === true || S.istNeu(s)))
  const plan = S.planCheckRequests(pool.map((s) => ({id: s.id, market: s.market, room: s.room, handle: s.row.handle, at: s.at,
    neu: s.row.in_master !== true, requestedAt: null})), 0)
  assert.deepEqual(plan.map((c) => c.id), ['m1', 'b1', 'b2', 'n1', 'n2', 'nb'])
  // die Planung ruft select() weiterhin OHNE die Anzeige-Option auf
  const sync = read('lib/sync/live-rooms.ts')
  assert.match(sync, /const res = select\(input\);/)
  assert.doesNotMatch(sync, /nurFreiKandidaten/)
  assert.match(sync, /s\.row\.in_master === true \|\| istNeu\(s\)/)
})

test('Anzeige-Aufrufer nutzen die Frei-Sicht', () => {
  const server = read('lib/zoe-ui/server.ts')
  assert.match(server, /select\(\{ \.\.\.selectInput\(data, m, now, "board"\), nurFreiKandidaten: true \}\)/)
  assert.match(server, /select\(\{ \.\.\.selectInput\(data, req\.market, now\), nurFreiKandidaten: true \}\)\.scout/)
  const data = read('lib/live/data.ts')
  assert.doesNotMatch(data.replace(/\/\/.*$/gm, ''), /[^.]select\(selectInput\(/)
})

test('Raumkennung: neu, backstage und neu+backstage', () => {
  assert.deepEqual(M.raumKennung({in_master: false, labels: ['backstage']}), {neu: false, backstage: true})
  assert.deepEqual(M.raumKennung({in_master: false, labels: ['neu', 'backstage']}), {neu: true, backstage: false})
  assert.deepEqual(M.raumKennung({in_master: false, labels: ['neu']}), {neu: true, backstage: false})
  assert.deepEqual(M.raumKennung({in_master: true, labels: ['neu', 'backstage']}), {neu: false, backstage: false})
  assert.deepEqual(M.raumKennung({in_master: false, labels: null}), {neu: false, backstage: false})
})

// Kandidaten wie lib/zoe-ui/server.ts: freeIds aus der Frei-Sicht
const cand = (id, room, extra) => ({id, market: 'DE', room, handle: 'h_' + id, status: 'live', at: now - 30_000, start: now - 600_000,
  startKnown: true, isTeam: false, diamonds: 10, viewersNow: 1, viewersTotal: 2, likes: 0, measuredAt: null, ...extra})
function profile() {
  const shown = S.select(eingabe({nurFreiKandidaten: true}))
  const candRooms = rooms.map((r) => cand(r.id, r.room, {inMaster: r.row.in_master, roomInMaster: r.row.in_master, ...M.raumKennung(r.row)}))
  const list = M.buildCandidates({now, rooms: candRooms, checks, freeIds: {DE: new Set(shown.scout.map((s) => s.id)), FR: new Set()},
    decisions: [], watch: new Map(), own: [], ownStale: {DE: false, FR: false}, roomTTL: S.BOARD_SEEN_TTL_MS, checkTTL: S.BOARD_CHECK_TTL_MS})
  return list
}

test('Summen und Filter: Backstage-only nicht frei, nicht in Pruefung; neu frei aber nicht bestaetigbar', () => {
  const list = profile()
  const by = Object.fromEntries(list.map((p) => [p.id, p]))
  assert.equal(by.b1, undefined)
  assert.equal(by.b2, undefined)
  assert.deepEqual(list.filter(M.istFreiLive).map((p) => p.id).sort(), ['m1', 'n1', 'nb'])
  const c = M.countsFor(list, 'DE')
  assert.equal(c.live, 3)
  assert.equal(c.pruefung, 1) // nur n2
  assert.equal(by.nb.quelle, 'neu')
  assert.equal(by.n1.bestaetigung, 'nicht_freigeschaltet')
  assert.equal(by.nb.bestaetigung, 'nicht_freigeschaltet')
  assert.equal(by.m1.bestaetigung, undefined) // Masterlisten-Raum unveraendert bestaetigbar
  assert.equal(by.m1.eligible, 'free')
})

test('Raum ausserhalb der Masterliste (Creator sonst Master) ist nicht bestaetigbar', () => {
  const [p] = M.buildCandidates({now, rooms: [cand('m9', '201', {inMaster: true, roomInMaster: false, neu: false, backstage: false})],
    checks: [pos('m9', '201')], freeIds: {DE: new Set(['m9']), FR: new Set()}, decisions: [], watch: new Map(), own: [],
    ownStale: {DE: false, FR: false}, roomTTL: S.BOARD_SEEN_TTL_MS, checkTTL: S.BOARD_CHECK_TTL_MS})
  assert.equal(p.bestaetigung, 'nicht_freigeschaltet')
})

// Oberflaeche (Bundle aus vendor/zoe-ui/src): Hinweis am Profil, kein Bestaetigungsknopf, keine Aktion
async function mount(item) {
  const nodes = {}, handlers = {}, storage = new Map()
  const lookup = (key) => nodes[key] ??= {after() {}, dataset: {}, innerHTML: '', hidden: true, addEventListener() {}, querySelectorAll() { return [] }, querySelector() { return null }, classList: {toggle() {}, remove() {}, add() {}}}
  nodes.dialog = {open: false, innerHTML: '', dataset: {}, addEventListener() {}, showModal() { this.open = true }, close() { this.open = false }, querySelector() { return null }}
  const root = {querySelector: lookup, addEventListener: (k, fn) => handlers[k] = fn}
  const store = {getItem: (k) => storage.get(k), setItem: (k, v) => storage.set(k, v)}
  const window = {sessionStorage: store, localStorage: store, location: {assign() {}}, scrollTo() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() {}}
  const ctx = vm.createContext({window, AbortController, Event, setInterval() {}, clearInterval() {}, setTimeout() { return 1 }, clearTimeout() {}})
  vm.runInContext(read('public/zoe-ui/zoe.js'), ctx)
  const calls = []
  const query = async () => ({total: 1, items: [item], counts: {own: 0, live: 1, mine: 0, watch: 0}, summary: {asOf: 'Test'}})
  window.ZoeUI.mount({shadowRoot: root}, {query, decide: async (a) => { calls.push(a); return {version: 1} }}, {start: 'live', market: 'DE'})
  const settle = () => new Promise((r) => setImmediate(r))
  for (let i = 0; i < 4; i++) await settle()
  const click = async (a) => {
    const button = {dataset: {a}, closest: (s) => s === '[data-id]' ? {dataset: {id: item.id}} : null, setAttribute() {}}
    handlers.click({target: {closest: () => button}})
    for (let i = 0; i < 6; i++) await settle()
  }
  const html = () => Object.values(nodes).map((n) => n.innerHTML).join('\n')
  return {click, calls, html, dialog: () => nodes.dialog.innerHTML}
}
const item = (extra) => ({id: 'sec1', market: 'DE', handle: 'anna', live: true, eligible: 'free', status: 'active', version: 0, own: false,
  takeRoom: '123456789', session: now, quelle: 'neu', ...extra})

test('UI: "neu" ohne Master zeigt Hinweis, keinen Bestaetigen-Knopf, keine Bestaetigungsaktion', async () => {
  const ui = await mount(item({bestaetigung: 'nicht_freigeschaltet'}))
  await ui.click('profile')
  const d = ui.dialog()
  assert.match(d, /Bestätigung noch nicht freigeschaltet/)
  assert.doesNotMatch(d, /data-a="mine"/)
  assert.doesNotMatch(d, /<span>Bestätigen<\/span>/)
  await ui.click('mine') // auch ein erzwungener Klick loest nichts aus
  assert.equal(ui.calls.length, 0)
})

test('UI: Masterlisten-Profil unveraendert mit Bestaetigen-Knopf', async () => {
  const ui = await mount(item({quelle: 'master'}))
  await ui.click('profile')
  assert.match(ui.dialog(), /data-a="mine"/)
  assert.doesNotMatch(ui.dialog(), /Bestätigung noch nicht freigeschaltet/)
  await ui.click('mine')
  assert.equal(ui.calls.length, 1)
})

test('Scout 1.1: kein "Zu mir" bei nicht freigeschalteter Bestaetigung', () => {
  const src = read('vendor/scout-1.1/src/ui.js')
  assert.match(src, /bestaetigung==='nicht_freigeschaltet'/)
  assert.match(read('public/zoe-ui/scout-1.1.js'), /Bestätigung noch nicht freigeschaltet/)
})
