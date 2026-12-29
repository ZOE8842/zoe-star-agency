// Karten-Korrektur (P2-1, P2-2, P1-2, P2-3): gerundete Backstage-Diamanten, "berechnet"/"Teilwert",
// Messzeit je Wert (Team-Stand oder Raummeldung), Profil zeigt fehlende Werte als "–" mit Grund.
// Nur synthetische Daten, kein Netz, keine Datenbank. Aufruf: node --test tests/karten-korrektur.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import vm from 'node:vm'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const settle = () => new Promise((r) => setImmediate(r))
const load = async (p) => import('data:text/javascript;base64,' +
  Buffer.from(stripTypeScriptTypes(read(p)).replace(/^import .*$/gm, '')).toString('base64'))
const M = await load('lib/zoe-ui/model.ts')

// liveList aus server.ts herausschneiden (wie tests/team-now.test.cjs), Importe als Platzhalter
const server = read('lib/zoe-ui/server.ts')
const listSrc = stripTypeScriptTypes(server.slice(server.indexOf('type OverviewLive'), server.indexOf('function lite(')))
const session = (e) => e.room_id ? {room_id: e.room_id, started_at: null, viewers_now: e.viewers_now ?? null, viewers_total: null} : {}
const {liveList} = new Function('normalizeLiveHandle', 'overviewSession', listSrc + '\nreturn {liveList}')((h) => String(h).toLowerCase(), session)

// Hilfsfunktionen der Oberflaeche (meine-creator.js) im selben Gueltigkeitsbereich wie im Bundle
const helpers = `
const fmt=n=>n==null?'–':Number(n).toLocaleString('de-DE');
const esc=x=>String(x??'').replace(/[<>"'&]/g,k=>({'<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;','&':'&amp;'}[k]));
const ic=()=>'';const btn=(a,h,c='')=>'<button data-a="'+a+'" class="'+c+'">'+h+'</button>';
const time=n=>n==null?'–':n<60?n+' min':Math.floor(n/60)+'h '+String(n%60).padStart(2,'0')+'m';
const stone=()=>'';`
// Komplettcheck 97 S7: der geprüfte Code bekommt dieselbe feste "jetzt"-Zeit wie die Testdaten
const FEST = Date.parse('2026-12-23T20:10:00Z')
class FesteZeit extends Date { constructor(...a) { super(...(a.length ? a : [FEST])) } static now() { return FEST } }
const UI = new Function('Date', helpers + read('vendor/zoe-ui/src/live-links.js') + read('vendor/zoe-ui/src/meine-creator.js') +
  // fehlende Helfer erst im Test melden (rote Einzeltests statt Ladefehler)
  '\nconst f=(n)=>{try{return eval(n)}catch{return ()=>{throw new Error(n+" fehlt")}}};' +
  '\nreturn {diaVal: f("diaVal"), diaMark: f("diaMark"), standText: f("standText"), ownRow};')(FesteZeit)

const now = Date.parse('2026-12-23T20:10:00Z')          // 21:10 Berlin
const at = Date.parse('2026-12-23T20:04:00Z')           // 21:04 Berlin (Team-Stand)
const roomAt = Date.parse('2026-12-23T20:02:00Z')       // 21:02 Berlin (Raummeldung)
const ROOM = '7700000000000000001'
const room = (extra = {}) => ({id: null, market: 'DE', room: ROOM, handle: 'a', status: 'live', at: now - 30_000, start: now - 50 * 60_000,
  startKnown: true, inMaster: false, isTeam: true, diamonds: 300, viewersNow: 12, viewersTotal: 99, likes: null, measuredAt: roomAt, ...extra})

// ── P2-1 gerundete Backstage-Diamanten ───────────────────────────────────
test('P2-1 liveList: K/M-Angabe in diamonds_raw markiert den Wert als gerundet, exakte Werte und echte 0 nicht', () => {
  const out = liveList([
    {username: 'a', diamonds: 1200, diamonds_raw: '1.2K', diamonds_status: 'ok'},
    {username: 'b', diamonds: 1200, diamonds_raw: '1,200', diamonds_status: 'ok'},
    {username: 'c', diamonds: 3000000, diamonds_raw: '3m', diamonds_status: 'ok'},
    {username: 'd', diamonds: 0, diamonds_raw: '0', diamonds_status: 'ok'},
    {username: 'e', diamonds: null, diamonds_raw: null, diamonds_status: 'missing'},
    {username: 'f', diamonds: 1500, diamonds_raw: '1.5 k', diamonds_status: 'ok'},
  ], at)
  const by = Object.fromEntries(out.map((e) => [e.handle, e]))
  assert.equal(by.a.diamondsRounded, true)
  assert.equal(by.c.diamondsRounded, true)
  assert.equal(by.f.diamondsRounded, true)
  assert.equal(by.b.diamondsRounded, undefined)
  assert.equal(by.d.diamondsRounded, undefined)
  assert.equal(by.d.diamonds, 0)                       // echte 0 bleibt 0
  assert.equal(by.e.diamonds, null)
  assert.equal(by.e.diamondsRounded, undefined)
  assert.equal(by.a.diamondsAt, at)                    // Messzeit der Uebersicht
  // doppelte Raum-ID: Raumfelder fallen weg, Rundung und Messzeit bleiben
  const dup = liveList([{username: 'x', diamonds: 2000, diamonds_raw: '2K', room_id: ROOM}, {username: 'y', diamonds: 1, diamonds_raw: '1', room_id: ROOM}], at)
  assert.equal(dup[0].diamondsRounded, true)
  assert.equal(dup[0].diamondsAt, at)
  assert.equal(dup[0].roomId, undefined)
})

test('P2-1 ownMetrics/buildCandidates: diamondsRounded gelangt ins Profil', () => {
  const own = {market: 'DE', handle: 'a', listed: true, diamonds: 1200, diamondsRounded: true, diamondsAt: at}
  const m = M.ownMetrics(own, true, undefined, now)
  assert.equal(m.diamonds, 1200)
  assert.equal(m.diamondsRounded, true)
  assert.deepEqual(m.stand.diamonds, {at, src: 'team'})
  const all = M.buildCandidates({now, rooms: [], checks: [], freeIds: {DE: new Set(), FR: new Set()}, decisions: [], watch: new Map(),
    own: [own], ownStale: {DE: false, FR: false}, roomTTL: 7 * 60_000, checkTTL: 5 * 60_000})
  assert.equal(all[0].diamondsRounded, true)
  // nicht LIVE: kein Wert, also auch keine Rundung
  assert.equal(M.ownMetrics(own, false, undefined, now).diamondsRounded, undefined)
})

// ── P2-2 berechnet / Teilwert ────────────────────────────────────────────
test('P2-2 eigene Creator: Raumwert berechnet und Teilwert, Messzeit aus der Raummeldung', () => {
  const m = M.ownMetrics({market: 'DE', handle: 'a', listed: true, diamonds: null, roomId: ROOM}, true, room({diamondsPartial: true}), now)
  assert.equal(m.diamonds, 300)
  assert.equal(m.diamondsCalc, true)
  assert.equal(m.diamondsPartial, true)
  assert.deepEqual(m.stand.diamonds, {at: roomAt, src: 'room'})
  const full = M.ownMetrics({market: 'DE', handle: 'a', listed: true, diamonds: null, roomId: ROOM}, true, room(), now)
  assert.equal(full.diamondsPartial, undefined)
})

test('P2-2 Scouts: diamondsPartial und berechnet gelangen ins Profil, echte 0 bleibt', () => {
  const base = {now, checks: [], freeIds: {DE: new Set(), FR: new Set()}, decisions: [], watch: new Map(), own: [],
    ownStale: {DE: false, FR: false}, roomTTL: 7 * 60_000, checkTTL: 5 * 60_000}
  const scout = (extra) => M.buildCandidates({...base, rooms: [room({id: 'sec1', isTeam: false, inMaster: true, ...extra})]})[0]
  const p = scout({diamondsPartial: true})
  assert.equal(p.diamonds, 300)
  assert.equal(p.diamondsCalc, true)
  assert.equal(p.diamondsPartial, true)
  assert.deepEqual(p.stand.diamonds, {at: roomAt, src: 'room'})
  assert.deepEqual(p.stand.eyes, {at: roomAt, src: 'room'})
  const z = scout({diamonds: 0})
  assert.equal(z.diamonds, 0)
  assert.equal(z.diamondsCalc, true)
  const n = scout({diamonds: null})
  assert.equal(n.diamonds, null)
  assert.equal(n.diamondsCalc, undefined)
  assert.equal(n.stand.diamonds, undefined)
})

// ── P1-2 Messzeit je Wert ────────────────────────────────────────────────
test('P1-2 Dauer: Messzeit des Team-Stands bei gemessener Dauer, sonst "aus Startzeit berechnet"', () => {
  const team = {market: 'DE', handle: 'a', listed: true, diamonds: 5, roomId: ROOM, teamMeasuredAt: at, teamMetrics: {start: null, eyes: 1, views: 2, duration: 50 * 60}}
  const a = M.ownMetrics(team, true, undefined, now)
  assert.equal(a.minutes, 50)
  assert.deepEqual(a.stand.minutes, {at, src: 'team'})
  // Dauer aus aelterem Team-Stand: eigene Messzeit (teamDurationAt)
  const older = M.ownMetrics({...team, teamDurationAt: at - 60_000}, true, undefined, now)
  assert.deepEqual(older.stand.minutes, {at: at - 60_000, src: 'team'})
  // aus Startzeit berechnet (Raum)
  const b = M.ownMetrics({market: 'DE', handle: 'a', listed: true, diamonds: 5, roomId: ROOM}, true, room(), now)
  assert.equal(b.minutes, 50)
  assert.deepEqual(b.stand.minutes, {at: null, src: 'start'})
  // keine Dauer: keine Messzeit
  const c = M.ownMetrics({market: 'DE', handle: 'a', listed: true, diamonds: 5}, true, undefined, now)
  assert.equal(c.stand.minutes, undefined)
  // Scouts: Dauer immer aus der Startzeit
  const sc = M.buildCandidates({now, checks: [], freeIds: {DE: new Set(), FR: new Set()}, decisions: [], watch: new Map(), own: [],
    ownStale: {DE: false, FR: false}, roomTTL: 7 * 60_000, checkTTL: 5 * 60_000, rooms: [room({id: 'sec1', isTeam: false, inMaster: true})]})[0]
  assert.deepEqual(sc.stand.minutes, {at: null, src: 'start'})
  assert.equal(UI.standText({stand: {minutes: {at: null, src: 'start'}}}, 'minutes'), 'aus Startzeit berechnet')
})

test('P1-2 Zuschauer/Gesamt: Team-Stand oder Raummeldung mit eigener Messzeit, 0 ist ein Messwert', () => {
  const own = (eyes, views, teamAt = at) => ({market: 'DE', handle: 'a', listed: true, diamonds: 5, diamondsAt: teamAt, roomId: ROOM,
    teamMeasuredAt: teamAt, teamMetrics: {start: null, eyes, views}})
  // Team neuer als Raum, Team-Wert 0 gilt
  const a = M.ownMetrics(own(0, 40), true, room(), now)
  assert.equal(a.eyes, 0)
  assert.deepEqual(a.stand.eyes, {at, src: 'team'})
  assert.deepEqual(a.stand.views, {at, src: 'team'})
  // Team neuer, aber ohne Zuschauerwert: Raumwert ersetzt ihn, gekennzeichnet
  const b = M.ownMetrics(own(null, 40), true, room(), now)
  assert.equal(b.eyes, 12)
  assert.deepEqual(b.stand.eyes, {at: roomAt, src: 'room'})
  // Raum neuer als Team: Raumwert gewinnt
  const c = M.ownMetrics(own(7, 8, roomAt - 60_000), true, room(), now)
  assert.deepEqual([c.eyes, c.stand.eyes.src], [12, 'room'])
  // Raum ohne Messzeit: Quelle bleibt sichtbar, Zeit unbekannt
  const d = M.ownMetrics(own(null, null), true, room({measuredAt: null}), now)
  assert.deepEqual(d.stand.eyes, {at: null, src: 'room'})
  // kein Wert: keine Messzeit
  const e = M.ownMetrics(own(null, null), true, undefined, now)
  assert.equal(e.stand.eyes, undefined)
  assert.equal(e.stand.views, undefined)
})

test('P1-2 standText: Berliner Zeit HH:MM, Raummeldung benannt', () => {
  assert.equal(UI.standText({stand: {eyes: {at, src: 'team'}}}, 'eyes'), 'Stand 21:04')
  assert.equal(UI.standText({stand: {eyes: {at: roomAt, src: 'room'}}}, 'eyes'), 'aus Raummeldung, Stand 21:02')
  assert.equal(UI.standText({stand: {eyes: {at: null, src: 'room'}}}, 'eyes'), 'aus Raummeldung, Stand unbekannt')
  assert.equal(UI.standText({}, 'eyes'), '')
})

// ── Anzeige-Helfer ───────────────────────────────────────────────────────
test('Anzeige: "ca." bei gerundet, nie die nackte Zahl; Kennzeichnung berechnet/Teilwert; 0 und – ehrlich', () => {
  assert.equal(UI.diaVal({diamonds: 1200, diamondsRounded: true}), 'ca. 1.200')
  // Karte/Zeile: Wert ohne Vorsatz, "gerundet" steht als eigene Zeile darunter (diaMark)
  assert.equal(UI.diaVal({diamonds: 1200, diamondsRounded: true}, true), '1.200')
  assert.equal(UI.diaVal({diamonds: 1200}, true), '1.200')
  assert.equal(UI.diaVal({diamonds: 1200}), '1.200')
  assert.equal(UI.diaVal({diamonds: 0}), '0')
  assert.equal(UI.diaVal({diamonds: null, diamondsRounded: true}), '–')
  assert.equal(UI.diaMark({diamonds: 1200, diamondsRounded: true}), '<small class="dnote">gerundet</small>')
  assert.equal(UI.diaMark({diamonds: null, diamondsRounded: true}), '')
  // Kennzeichnung ist kein <em> (sonst greift die Trennstrich-Regel .facts em)
  assert.match(UI.diaMark({diamonds: 300, diamondsCalc: true}), /^<small class="dnote">berechnet<\/small>$/)
  assert.match(UI.diaMark({diamonds: 300, diamondsCalc: true}), /berechnet/)
  assert.doesNotMatch(UI.diaMark({diamonds: 300, diamondsCalc: true}), /Teilwert/)
  assert.match(UI.diaMark({diamonds: 300, diamondsCalc: true, diamondsPartial: true}), /Teilwert/)
  assert.equal(UI.diaMark({diamonds: 300}), '')
  assert.equal(UI.diaMark({diamonds: null, diamondsCalc: true}), '')
  const r = UI.ownRow({id: 'bs:DE:a', handle: 'a', live: true, diamonds: 1200, diamondsRounded: true, notes: {}}, '', '')
  assert.match(r, /ca\. 1\.200/)
  assert.doesNotMatch(r, />gerundet</)
})

test('Layout: Kennzeichnung ohne Trennstrich-Regel und ohne nowrap, verbreitert .stat nicht', () => {
  const css = read('vendor/zoe-ui/src/meine-creator.css')
  assert.doesNotMatch(css, /\.dmark/)
  const rule = css.match(/\.dnote\{[^}]*\}/)?.[0] ?? ''
  assert.doesNotMatch(rule, /nowrap/)
  // in .stat: Raster, Kennzeichnung nur so breit wie ihr laengstes Wort (kein Flex-Zuwachs)
  assert.match(css, /\.stat\.marked\{display:grid;/)
  assert.match(css, /\.stat\.marked \.dnote\{[^}]*width:min-content/)
  assert.doesNotMatch(read('public/zoe-ui/zoe.js'), /class=\\?"dmark/)
})

// ── Bundle: Kachel, Zeile, Profil ────────────────────────────────────────
async function mountOwn(items) {
  const nodes = {}, handlers = {}, storage = new Map()
  const lookup = (key) => nodes[key] ??= {after() {}, dataset: {}, innerHTML: '', hidden: true, addEventListener() {}, querySelectorAll() { return [] }, querySelector() { return null }, classList: {toggle() {}, remove() {}, add() {}}}
  nodes.dialog = {open: false, innerHTML: '', dataset: {}, addEventListener() {}, showModal() { this.open = true }, close() { this.open = false }, querySelector() { return null }}
  const root = {querySelector: lookup, querySelectorAll: () => [], addEventListener: (k, fn) => handlers[k] = fn}
  const store = {getItem: (k) => storage.get(k), setItem: (k, v) => storage.set(k, v)}
  const window = {sessionStorage: store, localStorage: store, location: {assign() {}}, scrollTo() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() {}}
  const ctx = vm.createContext({window, AbortController, Event, Date: FesteZeit, setInterval() {}, clearInterval() {}, setTimeout() { return 0 }, clearTimeout() {}})
  vm.runInContext(read('public/zoe-ui/zoe.js'), ctx)
  const query = async () => ({total: items.length, items, counts: {own: items.length, live: 0, mine: 0, watch: 0}, summary: {asOf: 'Test'}})
  window.ZoeUI.mount({shadowRoot: root}, {query, decide: async () => ({})}, {start: 'own', market: 'DE'})
  for (let i = 0; i < 4; i++) await settle()
  const open = async (id) => {
    const button = {dataset: {a: 'profile'}, closest: (s) => s === '[data-id]' ? {dataset: {id}} : null, setAttribute() {}}
    handlers.click({target: {closest: () => button}})
    for (let i = 0; i < 4; i++) await settle()
    return nodes.dialog.innerHTML
  }
  const press = async (a) => {
    const button = {dataset: {a}, closest: () => null, setAttribute() {}}
    handlers.click({target: {closest: () => button}})
    for (let i = 0; i < 4; i++) await settle()
  }
  return {results: () => lookup('#results').innerHTML, open, press}
}

const ownItem = (extra) => ({id: 'bs:DE:a', handle: 'a', market: 'DE', own: true, live: true, status: 'active', eligible: 'own',
  diamonds: 1200, eyes: 12, minutes: 50, views: 99, likes: null, plays: null, average: null, history: [], notes: {}, ...extra})

test('Bundle: Karte und Zeile kennzeichnen gerundet/berechnet in eigener Zeile unter dem Wert', async () => {
  const ui = await mountOwn([ownItem({diamondsRounded: true, stand: {diamonds: {at, src: 'team'}}}),
    ownItem({id: 'bs:DE:b', handle: 'b', diamonds: 300, diamondsCalc: true, diamondsPartial: true})])
  const html = ui.results()
  assert.match(html, /<div class="facts" title="Stand 21:04">.*?<\/svg>1\.200<em><\/em>.*?<\/div><small class="dnote">gerundet<\/small>/)
  // berechnet: nicht in .facts, sondern eigene Zeile darunter
  assert.match(html, /<\/svg>300<em><\/em>.*?<\/div><small class="dnote">berechnet · Teilwert<\/small>/)
  // Listenansicht (gleiche Zeile wie Dashboard "Jetzt LIVE")
  await ui.press('list')
  const rows = ui.results()
  assert.match(rows, /class="row"/)
  assert.match(rows, /<span class="stat marked" title="Stand 21:04">.*?1\.200<small class="dnote">gerundet<\/small><\/span>/)
  assert.match(rows, /<span class="stat marked" title="">.*?300<small class="dnote">berechnet · Teilwert<\/small><\/span>/)
})

test('Bundle: Profil mit Messzeit je Wert, Raummeldung benannt, gerundet/berechnet/Teilwert', async () => {
  const ui = await mountOwn([ownItem({diamondsRounded: true, stand: {diamonds: {at, src: 'team'}, eyes: {at: roomAt, src: 'room'}, views: {at, src: 'team'}}})])
  const html = await ui.open('bs:DE:a')
  assert.match(html, /<strong title="gerundet">ca\. 1\.200<\/strong><small class="stand">Stand 21:04<\/small>/)
  assert.doesNotMatch(html, />gerundet/)                  // P6: nur einmal (ca. + Tooltip)
  assert.match(html, /aus Raummeldung, Stand 21:02/)
  const calc = await mountOwn([ownItem({diamonds: 300, diamondsCalc: true, diamondsPartial: true})])
  const c = await calc.open('bs:DE:a')
  // P5: Kennzeichnung nur in der Unterzeile, Ueberschrift bleibt "Diamanten"
  assert.match(c, /<small>Diamanten<\/small><strong>300<\/strong><small class="stand">berechnet · Teilwert<\/small>/)
  assert.doesNotMatch(c, /Diamanten \(berechnet\)/)
  // P1-2: Dauer mit Messzeit bzw. Herkunft
  const dur = await mountOwn([ownItem({measuredDuration: true, stand: {minutes: {at, src: 'team'}}})])
  assert.match(await dur.open('bs:DE:a'), /<small>Dauer bei Messung<\/small><strong>50 min<\/strong><small class="stand">Stand 21:04<\/small>/)
  const st = await mountOwn([ownItem({stand: {minutes: {at: null, src: 'start'}}})])
  assert.match(await st.open('bs:DE:a'), /<small>Dauer<\/small><strong>50 min<\/strong><small class="stand">aus Startzeit berechnet<\/small>/)
  // Scout: Ueberschrift ebenfalls nur "Diamanten"
  const sc = await mountOwn([ownItem({own: false, eligible: 'free', id: 'sec1', diamonds: 300, diamondsCalc: true})])
  const sh = await sc.open('sec1')
  assert.match(sh, /<small>Diamanten<\/small><strong>300<\/strong><small class="stand">berechnet<\/small>/)
})

test('P2-3 eigene Creator ohne aktuelle Zuschauer: "–" mit Grund aus notes, sonst "aktuell nicht gemessen"', async () => {
  const a = await mountOwn([ownItem({eyes: null, notes: {eyes: 'Raum ohne Zuschauerzahl'}})])
  assert.match(await a.open('bs:DE:a'), /<small>Zuschauer<\/small><strong>–<\/strong><small class="stand">Raum ohne Zuschauerzahl<\/small>/)
  const b = await mountOwn([ownItem({eyes: null})])
  assert.match(await b.open('bs:DE:a'), /<small>Zuschauer<\/small><strong>–<\/strong><small class="stand">aktuell nicht gemessen<\/small>/)
})

test('P7 LIVE-Stand unklar: Felder nur "–", Hinweis einmal', async () => {
  const why = 'LIVE-Stand unklar (Backstage veraltet oder nicht lesbar)'
  const ui = await mountOwn([ownItem({live: null, diamonds: null, eyes: null, minutes: null, views: null,
    notes: {diamonds: why, minutes: why, eyes: why, views: why}})])
  const html = await ui.open('bs:DE:a')
  assert.equal(html.split(why).length - 1, 1)
  for (const label of ['Diamanten', 'Dauer', 'Zuschauer', 'Zuschauer gesamt']) assert.ok(html.includes('<small>' + label + '</small><strong>–</strong></div>'), label)
})

test('P2-3 Profil: Zuschauer, Gesamt, Diamanten, Dauer immer sichtbar; fehlend "–" mit Grund; 0 bleibt 0; Grund escaped', async () => {
  const ui = await mountOwn([ownItem({diamonds: null, eyes: 0, minutes: null, views: null,
    notes: {diamonds: 'Backstage <b>ohne</b> Wert', minutes: 'Startzeit unbekannt', views: 'Gesamtzuschauer nicht gemeldet'}})])
  const html = await ui.open('bs:DE:a')
  for (const label of ['Diamanten', 'Dauer', 'Zuschauer', 'Zuschauer gesamt']) assert.ok(html.includes('<small>' + label), label)
  assert.match(html, /<small>Zuschauer<\/small><strong>0<\/strong>/)      // echte 0
  assert.match(html, /Backstage &lt;b&gt;ohne&lt;\/b&gt; Wert/)           // Grund escaped
  assert.doesNotMatch(html, /<b>ohne<\/b>/)
  assert.match(html, /Startzeit unbekannt/)
  assert.match(html, /Gesamtzuschauer nicht gemeldet/)
  // ohne Grund vom Server: kurzer Standardgrund
  const bare = await mountOwn([ownItem({diamonds: null, eyes: 3, minutes: null, views: null, notes: {}})])
  const b = await bare.open('bs:DE:a')
  assert.match(b, /<small>Dauer<\/small><strong>–<\/strong><small class="stand">nicht gemessen<\/small>/)
  // nicht LIVE: Felder bleiben, Grund "nicht LIVE"
  const off = await mountOwn([ownItem({live: false, diamonds: null, eyes: null, minutes: null, views: null})])
  const o = await off.open('bs:DE:a')
  assert.match(o, /<small>Zuschauer gesamt<\/small><strong>–<\/strong><small class="stand">nicht LIVE<\/small>/)
})

test('Cache-Kennung scout-profilstand-r2-2912 in ZoeOverlay', () => {
  assert.match(read('components/zoe-ui/ZoeOverlay.tsx'), /src="\/zoe-ui\/zoe\.js\?v=scout-profilstand-r2-2912"/)
})

test('Folgecommit b0c0a43 (Codex P2): geschaetzte Gesamtzuschauer tragen die Messzeit des Team-Stands', () => {
  const own = {market: 'DE', handle: 'a', listed: true, diamonds: 5, roomId: ROOM, teamMeasuredAt: at,
    teamMetrics: {start: null, eyes: 3, views: null, totalEst: 1200}}
  const m = M.ownMetrics(own, true, undefined, now)
  assert.equal(m.views, null)
  assert.equal(m.viewsEst, 1200)
  assert.deepEqual(m.stand.views, {at, src: 'team'})
  // ohne Schaetzung und ohne Messwert: kein Stand
  const n = M.ownMetrics({...own, teamMetrics: {start: null, eyes: 3, views: null}}, true, undefined, now)
  assert.equal(n.stand.views, undefined)
})

test('Folgecommit f7fce46 (Pruefer A/B P2): Schaetzung aus aelterem Team-Stand traegt dessen Messzeit (teamEstAt)', () => {
  const alt = at - 14 * 60_000
  const own = {market: 'DE', handle: 'a', listed: true, diamonds: 5, roomId: ROOM, teamMeasuredAt: at, teamEstAt: alt,
    teamMetrics: {start: null, eyes: 3, views: null, totalEst: 800}}
  assert.deepEqual(M.ownMetrics(own, true, undefined, now).stand.views, {at: alt, src: 'team'})
  // mergeTeamFields setzt teamEstAt, wenn die Schaetzung aus dem aelteren Team-Stand ergaenzt wird
  const SRV = readFileSync(new URL('../lib/zoe-ui/server.ts', import.meta.url), 'utf8')
  assert.match(SRV, /const estFromTeam = older && b\?\.totalEst != null && a!\.totalEst == null;/)
  assert.match(SRV, /\.\.\.\(estFromTeam \? \{ teamEstAt: at \} : \{\}\)/)
})

test('Profil im Bundle zeigt Aufrufe und blendet Likes auch mit Messwert aus', async () => {
  const item=ownItem({likes:56789,plays:42})
  const ui=await mountOwn([item])
  const html=await ui.open(item.id)
  assert.match(html,/Aufrufe/)
  assert.doesNotMatch(html,/Likes|56\.789/)
})
