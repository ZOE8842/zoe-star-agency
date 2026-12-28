// C2/C6 · drei Quellen am selben Raum. Freie Anzeige und Bestätigung verlangen jeweils frische Nachweise.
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

test('C2/C6: Ablehnung nennt Team und alle drei möglichen Quellen des Raums', () => {
  const text = M.DECIDE_MESSAGES.not_candidate
  for (const quelle of ['Masterliste', 'Feed', 'Backstage']) assert.ok(text.includes(quelle))
  assert.match(text, /Team/)
  assert.doesNotMatch(text, /nicht in der Masterliste/i)
})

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

test('Anzeige: Backstage mit positivem Befund frei, ohne Befund offen; neu+backstage zaehlt als neu', () => {
  const r = S.select(eingabe({nurFreiKandidaten: true}), 'zoe')
  assert.deepEqual(ids(r.scout), ['b1', 'm1', 'n1', 'nb'])
  assert.deepEqual(ids(r.pending), ['b2', 'n2'])
  assert.deepEqual(ids(r.keinKandidat), [])
  assert.equal(S.istFreiKandidat({labels: ['backstage']}, 'zoe'), true)
  assert.equal(S.istFreiKandidat({labels: ['backstage']}), false)
  assert.deepEqual(ids(S.select(eingabe({nurFreiKandidaten: true})).scout), ['m1','n1','nb'])
  assert.equal(S.istFreiKandidat({row: {labels: ['neu', 'backstage']}}), true)
  assert.equal(S.istFreiKandidat({id: 'm1', row: {in_master: true, labels: []}}), true)
  // Codex P2-1: Masterkennung der AKTUELLEN Raumzeile, nicht der Creator-Menge
  assert.equal(S.istFreiKandidat({id: 'm1', row: {in_master: false, labels: []}}), false)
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
  assert.match(server, /select\(\{ \.\.\.selectInput\(data, m, now, "board"\), nurFreiKandidaten: true \}, "zoe"\)/)
  assert.match(server, /select\(\{ \.\.\.selectInput\(data, req\.market, now\), nurFreiKandidaten: true \}, "zoe"\)\.scout/)
  const data = read('lib/live/data.ts')
  assert.doesNotMatch(data.replace(/\/\/.*$/gm, ''), /[^.]select\(selectInput\(/)
})

test('Raumkennung: neu, backstage und neu+backstage', () => {
  // Codex P3: Kandidatenkennung (neu) bleibt fuer Backstage-Vorschlaege erhalten, Quelle "backstage"
  assert.deepEqual(M.raumKennung({in_master: false, labels: ['backstage']}), {neu: true, backstage: true})
  assert.deepEqual(M.raumKennung({in_master: false, labels: ['neu', 'backstage']}), {neu: true, backstage: false})
  assert.deepEqual(M.raumKennung({in_master: false, labels: ['neu']}), {neu: true, backstage: false})
  assert.deepEqual(M.raumKennung({in_master: true, labels: ['neu', 'backstage']}), {neu: false, backstage: false})
  assert.deepEqual(M.raumKennung({in_master: false, labels: null}), {neu: false, backstage: false})
})

// Kandidaten wie lib/zoe-ui/server.ts: freeIds aus der Frei-Sicht
const cand = (id, room, extra) => ({id, market: 'DE', room, handle: 'h_' + id, status: 'live', at: now - 30_000, start: now - 600_000,
  startKnown: true, isTeam: false, diamonds: 10, viewersNow: 1, viewersTotal: 2, likes: 0, measuredAt: null, ...extra})
function profile() {
  const shown = S.select(eingabe({nurFreiKandidaten: true}), 'zoe')
  const candRooms = rooms.map((r) => cand(r.id, r.room, {inMaster: r.row.in_master, roomInMaster: r.row.in_master, ...M.raumKennung(r.row)}))
  const list = M.buildCandidates({now, rooms: candRooms, checks, freeIds: {DE: new Set(shown.scout.map((s) => s.id)), FR: new Set()},
    decisions: [], watch: new Map(), own: [], ownStale: {DE: false, FR: false}, roomTTL: S.BOARD_SEEN_TTL_MS, checkTTL: S.BOARD_CHECK_TTL_MS})
  return list
}

test('Summen und Filter: alle positiv geprüften Quellen sichtbar und bestätigbar', () => {
  const list = profile()
  const by = Object.fromEntries(list.map((p) => [p.id, p]))
  assert.equal(by.b1.eligible, 'free')
  assert.equal(by.b1.pruefung, undefined)
  assert.equal(by.b1.quelle, 'backstage')
  assert.equal(by.b2.eligible, 'unknown')
  assert.deepEqual(list.filter(M.istFreiLive).map((p) => p.id).sort(), ['b1', 'm1', 'n1', 'nb'])
  const c = M.countsFor(list, 'DE')
  assert.equal(c.live, 4)
  assert.equal(c.pruefung, 2) // n2, b2
  assert.equal(by.nb.quelle, 'neu')
  assert.equal(by.n1.bestaetigung, undefined)
  assert.equal(by.nb.bestaetigung, undefined)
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

test('ZOE-Profil erläutert veraltete oder negative Belege direkt bei der Entscheidung', async () => {
  for(const [extra,hint] of [[{seenAt:Date.now()-901000},/LIVE-Sichtung nicht mehr aktuell/],
    [{checkedAt:Date.now()-1501000},/Die Prüfung ist nicht mehr aktuell/],
    [{eligible:'bound'},/nicht einladbar/],[{live:false},/Kein aktueller LIVE-Status/],
    [{status:'taken'},/Von jemand anderem reserviert/]]){
    const ui=await mount(item(extra))
    await ui.click('profile')
    assert.match(ui.dialog(),hint)
    assert.equal(ui.calls.length,0)
  }
})

test('Positiver Befund ohne Frei-Kandidat bleibt im Profil mit Berliner Uhrzeit erkennbar', async () => {
  for (const extra of [{}, {hidden:true}, {status:'mine'}, {status:'taken'}, {status:'off'},
    {hidden:true,status:'taken'}, {hidden:true,status:'off'}]) {
    const ui=await mount(item({quelle:'backstage', eligible:'unknown',
      pruefung:{status:'positiv',at:Date.UTC(2026,11,28,8,7)}, ...extra}))
    await ui.click('profile')
    const d=ui.dialog()
    assert.match(d, /Positiv geprüft · kein Frei-Kandidat/)
    assert.match(d, /Geprüft um<\/small><strong>09:07 Uhr/)
    assert.doesNotMatch(d, /Prüfung offen|Zusage erst nach Prüfung|positive Prüfung für diesen Raum fehlt|data-a="mine"/)
    if(extra.hidden) {
      assert.match(d, /Wieder einblenden/)
      assert.doesNotMatch(d, /„Bestätigen“ reserviert/)
      if(extra.status==='taken')assert.match(d,/bleibt für jemand anderen reserviert/)
      if(extra.status==='off')assert.match(d,/bleibt global deaktiviert/)
    }
    assert.equal(ui.calls.length,0)
  }
})

test('Ein fehlender Befund bleibt offen und die freie Prüfung behält ihre eigene Uhrzeit', async () => {
  const offen=await mount(item({eligible:'unknown'}))
  await offen.click('profile')
  assert.match(offen.dialog(), /Prüfung offen/)
  assert.doesNotMatch(offen.dialog(), /Positiv geprüft/)
  const frei=await mount(item({checkedAt:Date.UTC(2026,5,28,8,7)}))
  await frei.click('profile')
  assert.match(frei.dialog(), /Geprüft um<\/small><strong>10:07 Uhr/)
  assert.match(frei.dialog(), /data-a="mine"/)
  assert.equal(frei.calls.length+offen.calls.length,0)
})

test('UI: explizite Sperre aus älterer Antwort unterbindet die Aktion', async () => {
  const ui = await mount(item({bestaetigung: 'nicht_freigeschaltet'}))
  await ui.click('profile')
  const d = ui.dialog()
  assert.match(d, /Bestätigung noch nicht freigeschaltet/)
  assert.doesNotMatch(d, /data-a="mine"/)
  assert.doesNotMatch(d, /<span>Bestätigen<\/span>/)
  await ui.click('mine') // auch ein erzwungener Klick loest nichts aus
  assert.equal(ui.calls.length, 0)
})

test('C6: neu und Backstage erhalten im Profil die Bestätigung', async () => {
  for (const p of profile().filter(x=>['b1','n1','nb'].includes(x.id))){
    assert.equal(p.bestaetigung, undefined)
    const ui=await mount(item({quelle:p.quelle,bestaetigung:p.bestaetigung}))
    await ui.click('profile')
    assert.match(ui.dialog(), /data-a="mine"/)
  }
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

test('Codex P2-1: frueherer Masterraum macht Raum ohne Quelle nicht frei; Planung unveraendert', () => {
  const alt = {...raum('c1', '301', [], true), at: now - 3 * 3600_000, start: now - 4 * 3600_000, live: false}
  const neuRaum = raum('c1', '302', [])
  const e = eingabe({rooms: [alt, neuRaum], checks: [pos('c1', '302')], master: new Set(['c1'])})
  const anzeige = S.select({...e, nurFreiKandidaten: true}, 'zoe')
  assert.deepEqual(ids(anzeige.scout), [])
  assert.deepEqual(ids(anzeige.keinKandidat), ['c1'])
  // Vorher (611825e) wie nachher: Planungssicht ohne Option fuehrt den Raum als geprueft frei
  assert.deepEqual(ids(S.select(e).scout), ['c1'])
  // Karte: Quelle nach der Raumzeile, nicht frei, kein Frei-Zaehler
  const [p] = M.buildCandidates({now, rooms: [cand('c1', '302', {inMaster: true, roomInMaster: false, ...M.raumKennung(neuRaum.row)})],
    checks: [pos('c1', '302')], freeIds: {DE: new Set(anzeige.scout.map((s) => s.id)), FR: new Set()}, decisions: [], watch: new Map(),
    own: [], ownStale: {DE: false, FR: false}, roomTTL: S.BOARD_SEEN_TTL_MS, checkTTL: S.BOARD_CHECK_TTL_MS})
  assert.equal(p.eligible, 'unknown')
  assert.equal(p.bestaetigung, 'nicht_freigeschaltet')
  assert.equal(M.countsFor([p], 'DE').live, 0)
  // Server: Anzeige-Auswahl ohne Creator-Menge
  assert.doesNotMatch(read('lib/live/selection.ts'), /istFreiKandidat\(s, master\)/)
})

// Mount mit Zeitgebern (wie tests/bestaetigen-u715.test.mjs), Profil und Entscheidung je Aufruf steuerbar
async function mountT(itemFn, decideImpl) {
  const nodes = {}, handlers = {}, storage = new Map(), timers = []
  const lookup = (key) => nodes[key] ??= {after() {}, dataset: {}, innerHTML: '', hidden: true, addEventListener() {}, querySelectorAll() { return [] }, querySelector() { return null }, classList: {toggle() {}, remove() {}, add() {}}}
  nodes.dialog = {open: false, innerHTML: '', dataset: {}, addEventListener() {}, showModal() { this.open = true }, close() { this.open = false }, querySelector() { return null }}
  const root = {querySelector: lookup, addEventListener: (k, fn) => handlers[k] = fn}
  const store = {getItem: (k) => storage.get(k), setItem: (k, v) => storage.set(k, v)}
  const window = {sessionStorage: store, localStorage: store, location: {assign() {}}, scrollTo() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() {}}
  const ctx = vm.createContext({window, AbortController, Event, setInterval() {}, clearInterval() {},
    setTimeout: (f, ms) => { timers.push({f, ms}); return timers.length }, clearTimeout: (i) => { if (timers[i - 1]) timers[i - 1].f = null }})
  vm.runInContext(read('public/zoe-ui/zoe.js'), ctx)
  const calls = []
  const query = async () => ({total: 1, items: [itemFn()], counts: {own: 0, live: 1, mine: 0, watch: 0}, summary: {asOf: 'Test'}})
  window.ZoeUI.mount({shadowRoot: root}, {query, decide: async (a) => { calls.push(a); return decideImpl(calls.length, a) }}, {start: 'live', market: 'DE'})
  const settle = () => new Promise((r) => setImmediate(r))
  for (let i = 0; i < 4; i++) await settle()
  const click = async (a) => {
    const button = {dataset: {a}, closest: (s) => s === '[data-id]' ? {dataset: {id: 'sec1'}} : null, setAttribute() {}}
    handlers.click({target: {closest: () => button}})
    for (let i = 0; i < 6; i++) await settle()
  }
  const tick = async () => {
    const t = timers.filter((x) => x.f && x.ms === 30000).shift()
    if (!t) return false
    const f = t.f; t.f = null; f()
    for (let i = 0; i < 6; i++) await settle()
    return true
  }
  return {click, tick, calls}
}
const retryErr = () => Object.assign(new Error('Frische Prüfung angefordert.'), {zoe: 'Frische Prüfung angefordert.', retry: 'pruefung'})

test('Codex P2-2: automatische Wiederholung endet, sobald das neu geladene Profil nicht freigeschaltet ist', async () => {
  let gesperrt = false
  const ui = await mountT(() => item({quelle: 'master', version: 3, ...(gesperrt ? {bestaetigung: 'nicht_freigeschaltet'} : {})}),
    (n) => { if (n === 1) throw retryErr(); return {revision: 4, previous: 'active'} })
  await ui.click('mine')
  assert.equal(ui.calls.length, 1)
  gesperrt = true
  await ui.tick()
  assert.equal(ui.calls.length, 1) // kein zweites api.decide(state:"mine")
  assert.equal(await ui.tick(), false) // Wiederholung beendet
})

test('Codex P2-3: Rueckgaengig zu "mine" prueft den aktuellen Profilzustand', async () => {
  let phase = 'mine'
  const ui = await mountT(() => phase === 'mine' ? item({quelle: 'master', status: 'mine', version: 3})
    : item({quelle: 'neu', status: 'active', version: 4, bestaetigung: 'nicht_freigeschaltet'}),
  () => { phase = 'frei'; return {revision: 4, previous: 'mine'} })
  await ui.click('active') // Freigeben
  assert.equal(ui.calls.length, 1)
  await ui.click('undo')
  assert.equal(ui.calls.length, 1) // kein state:"mine" ueber Rueckgaengig
})

test('Codex P2-3: Scout 1.1 Rueckgaengig-Weg ebenfalls gesperrt', () => {
  const src = read('vendor/scout-1.1/src/ui.js')
  assert.match(src, /a==='undo'&&undo\)\{if\(undo\.previous==='mine'&&gesperrt\(undo\)\)return;/)
})

// ── Runde 3 (Codex-Rest zu 37c52cf, STUDIO-0652) ─────────────────────────────

async function mountScout11(itemsFn, decideImpl) {
  const nodes = {}, handlers = {}, storage = new Map()
  const lookup = (key) => nodes[key] ??= {after() {}, dataset: {}, innerHTML: '', hidden: true, style: {setProperty() {}}, addEventListener() {}, querySelectorAll() { return [] }, querySelector() { return null }, classList: {toggle() {}, remove() {}, add() {}}}
  nodes.dialog = {open: false, innerHTML: '', dataset: {}, addEventListener() {}, showModal() { this.open = true }, close() { this.open = false }, querySelector() { return null }}
  const root = {innerHTML: '', querySelector: lookup, addEventListener: (k, fn) => handlers[k] = fn}
  const store = {getItem: (k) => storage.get(k), setItem: (k, v) => storage.set(k, v)}
  const window = {sessionStorage: store, localStorage: store, location: {assign() {}}, scrollTo() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() {}, matchMedia: () => ({matches: false, addEventListener() {}})}
  const ctx = vm.createContext({window, document: {baseURI: 'http://x/'}, AbortController, Event, setInterval() {}, clearInterval() {}, setTimeout() { return 1 }, clearTimeout() {}})
  vm.runInContext(read('public/zoe-ui/scout-1.1.js'), ctx)
  const calls = []
  const query = async () => { const items = itemsFn(); return {total: items.length, items, counts: {own: 0, live: items.length, mine: 0, master: 0, off: 0, watch: 0}, summary: {asOf: 'Test'}} }
  window.ZoeUI.mount({shadowRoot: root}, {query, decide: async (a) => { calls.push(a); return decideImpl(calls.length, a) }}, {start: 'live', market: 'DE'})
  const settle = () => new Promise((r) => setImmediate(r))
  for (let i = 0; i < 4; i++) await settle()
  const click = async (a) => {
    const button = {dataset: {a}, closest: (s) => s === '[data-id]' ? {dataset: {id: 'sec1'}} : null, setAttribute() {}}
    handlers.click({target: {closest: () => button}})
    for (let i = 0; i < 6; i++) await settle()
  }
  return {click, calls}
}

test('Codex-Rest P2: Scout 1.1 Rueckgaengig sendet nichts, wenn das gesperrte Profil aus der Liste verschwunden ist', async () => {
  let weg = false
  const ui = await mountScout11(() => weg ? [] : [item({quelle: 'neu', status: 'mine', version: 3, bestaetigung: 'nicht_freigeschaltet'})],
    () => { weg = true; return {revision: 4, previous: 'mine'} })
  await ui.click('active') // Freigeben
  assert.equal(ui.calls.length, 1)
  await ui.click('undo')
  assert.equal(ui.calls.length, 1) // kein state:"mine"
})

const frischPos = (id, room) => ({id, market: 'DE', room, eligible: true, at: now - 20_000})
function liste(roomsX, checksX, freeIds = new Set()) {
  return M.buildCandidates({now, rooms: roomsX, checks: checksX, freeIds: {DE: freeIds, FR: new Set()}, decisions: [], watch: new Map(),
    own: [], ownStale: {DE: false, FR: false}, roomTTL: S.BOARD_SEEN_TTL_MS, checkTTL: S.BOARD_CHECK_TTL_MS})
}

test('Codex-Rest P3: Backstage-only mit positivem Befund: eigener Pruefstatus, nicht "in Pruefung", nicht frei', () => {
  const rb = raum('b1', '102', ['backstage'])
  const [p] = liste([cand('b1', '102', {inMaster: false, roomInMaster: false, ...M.raumKennung(rb.row)})], [frischPos('b1', '102')])
  assert.notEqual(p.eligible, 'free')
  assert.deepEqual(p.pruefung, {status: 'positiv', at: now - 20_000})
  assert.equal(M.istInPruefung(p), false)
  assert.equal(M.istFreiLive(p), false)
  assert.deepEqual([M.countsFor([p], 'DE').pruefung, M.countsFor([p], 'DE').live], [0, 0])
  // ohne Befund bleibt er "in Pruefung"
  const [q] = liste([cand('b2', '105', {inMaster: false, roomInMaster: false, ...M.raumKennung(rb.row)})], [])
  assert.equal(q.pruefung, undefined)
  assert.equal(M.istInPruefung(q), true)
  const ui = read('vendor/zoe-ui/src/ui.js')
  assert.match(ui, /Positiv geprüft · kein Frei-Kandidat/)
})

test('STUDIO-0652/1: Masterlisten-Sicht ohne Backstage-Vorschlaege, Kennzeichnung "Backstage-Vorschlag"', () => {
  const rb = raum('b1', '102', ['backstage'])
  const list = liste([cand('m1', '101', {inMaster: true, roomInMaster: true, neu: false, backstage: false}),
    cand('b1', '102', {inMaster: false, roomInMaster: false, ...M.raumKennung(rb.row)})], [])
  const by = Object.fromEntries(list.map((p) => [p.id, p]))
  assert.equal(M.inView(by.m1, 'master'), true)
  assert.equal(M.inView(by.b1, 'master'), false)
  assert.equal(M.countsFor(list, 'DE').master, 1)
  const ui = read('vendor/zoe-ui/src/ui.js')
  assert.match(ui, /function quelleText\(p\)\{return p\.quelle==='backstage'\?'Backstage-Vorschlag':/)
})

// STUDIO-0652/2 (Codex zu 9be44e3): gespeicherte Alarme werden nicht mehr nachtraeglich ausgeblendet,
// siehe tests/anzeige-0632-alarme.test.cjs (alter Backstage-Alarm bleibt gezaehlt, neuer entsteht nicht)

test('C6: validateTake verlangt eine der drei Quellen an der aktuellen Raumzeile', () => {
  const row = (inMaster, labels) => ({creator_id: 'a', handle:'demo_a', in_master: inMaster, labels, market: 'DE'})
  const r0 = {id: 'a', market: 'DE', room: '501', live: true, at: now - 10_000, start: now - 600_000}
  const ctx = (r) => ({market: 'DE', rooms: [r], checks: [{id: 'a', market: 'DE', room: '501', eligible: true, at: now - 5_000}],
    master: new Set(['a']), roster: new Map(), decided: new Set(), blocked: new Set(), now, roomTTL: S.TAKE_ROOM_TTL_MS, checkTTL: S.TAKE_CHECK_TTL_MS})
  const req = {id: 'a', market: 'DE', room: '501', start: r0.start}
  assert.equal(S.validateTake(ctx({...r0, row: row(true, [])}), req, now - 20_000, 'zoe').creator, 'a')
  for (const handle of ['.demo', '@.demo', '.a', '.'+'a'.repeat(23)]) {
    const current = {...r0, row:{...row(true,[]),handle}}
    assert.equal(S.validateTake(ctx(current),req,now-20_000,'zoe').creator,'a')
  }
  for (const handle of ['.', '..', '@@.demo', 'demo.', 'x', 'a'.repeat(25), 'a b', 'a/b', null, undefined]) {
    const invalid = {...r0,handle:'valid_but_stale',row:{...row(true,[]),handle}}
    assert.throws(() => S.validateTake(ctx(invalid), req, now - 20_000, 'zoe'), e=>e.reason==='not_candidate')
  }
  const ok = {...r0,row:{...row(false,['backstage']),handle:'@Demo.name_1'}}
  assert.equal(S.validateTake(ctx(ok), req, now - 20_000, 'zoe').creator,'a')
  for (const r of [{...r0, row: row(false, ['neu'])}, {...r0, row: row(false, ['backstage'])}, {...r0, row: row(false, ['neu', 'backstage'])}]) {
    assert.throws(() => S.validateTake(ctx(r), req, now - 20_000), e=>e.reason==='not_candidate')
    assert.equal(S.validateTake(ctx(r), req, now - 20_000, 'zoe').creator, 'a')
    assert.throws(() => S.validateTake(ctx(r), req, now - 1_000, 'zoe'), e => e.reason === 'not_fresh')
  }
  assert.throws(() => S.validateTake(ctx({...r0,row:row(false, [])}),req,now-20_000,'zoe'),e=>e.reason==='not_candidate')
})
