// P1-1 Messwerte je Feld: live_rooms hat EIN measured_at fuer alle Felder, live_ingest uebernimmt alte
// Werte per coalesce. Die Anzeige liest je Feld den juengsten Nicht-null-Wert derselben Sitzung aus
// live_room_metrics mit dessen eigener Messzeit. Nur synthetische Daten, kein Netz, keine Datenbank.
// Aufruf: node --test tests/feld-messwerte.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync, existsSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import vm from 'node:vm'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const settle = () => new Promise((r) => setImmediate(r))
const load = async (p) => import('data:text/javascript;base64,' +
  Buffer.from(stripTypeScriptTypes(read(p)).replace(/^import .*$/gm, '')).toString('base64'))
const FILE = 'lib/zoe-ui/field-metrics.ts'
const F = existsSync(new URL('../' + FILE, import.meta.url)) ? await load(FILE) : {}
const need = (n) => { if (typeof F[n] !== 'function') throw new Error(n + ' fehlt'); return F[n] }

const now = Date.parse('2026-12-23T20:10:00Z')          // 21:10 Berlin
const start = Date.parse('2026-12-23T19:00:00Z')
const iso = (ms) => new Date(ms).toISOString()
const m = (min, extra = {}) => ({market: 'FR', room_id: '77001', source: 'scout_feed', measured_at: iso(now - min * 60_000),
  viewers_now: null, viewers_total: null, diamonds_session: null, ...extra})

// ── reine Auswahl je Feld ────────────────────────────────────────────────
test('pickFields: juengster Nicht-null-Wert je Feld mit eigener Messzeit, aelter gekennzeichnet', () => {
  const pick = need('pickFields')
  const rows = [
    m(2),                                                       // juengste Zeile: alles null (Produktionsbefund)
    m(6, {viewers_now: 4}),
    m(9, {viewers_now: 7, viewers_total: 120}),
    m(12, {diamonds_session: 0}),                               // echte 0
  ]
  const f = pick(rows, {market: 'FR', room: '77001', start, now})
  assert.deepEqual(f.eyes, {value: 4, at: now - 6 * 60_000, older: true})
  assert.deepEqual(f.views, {value: 120, at: now - 9 * 60_000, older: true})
  assert.deepEqual(f.diamonds, {value: 0, at: now - 12 * 60_000, older: true})
  // juengste Zeile hat den Wert: nicht aelter
  const g = pick([m(1, {viewers_now: 0}), m(5, {viewers_now: 9})], {market: 'FR', room: '77001', start, now})
  assert.deepEqual(g.eyes, {value: 0, at: now - 60_000, older: false})
  assert.equal(g.views, null)                                   // kein Messwert -> null ("–")
})

test('pickFields: andere Sitzung, anderer Raum/Markt, Zukunft, room_ws-Diamanten und Testzeilen zaehlen nicht', () => {
  const pick = need('pickFields')
  const rows = [
    m(-1, {viewers_now: 99}),                                   // Zukunft
    m(3, {room_id: '77002', viewers_now: 98}),                  // anderer Raum
    m(3, {market: 'DE', viewers_now: 97}),                      // anderer Markt
    m(3, {source: 'test', viewers_now: 96}),                    // Testquelle
    m(4, {source: 'room_ws', diamonds_session: 5000, viewers_total: 50}),
    m(90, {viewers_now: 95, diamonds_session: 10}),             // vor Sitzungsbeginn (start = now - 70 min)
  ]
  const f = pick(rows, {market: 'FR', room: '77001', start, now})
  assert.equal(f.eyes, null)
  assert.equal(f.diamonds, null)                                // room_ws-Diamanten ignoriert (wie candRooms)
  assert.deepEqual(f.views, {value: 50, at: now - 4 * 60_000, older: false})
  // ungueltiger Zeitstempel ignoriert
  assert.equal(pick([m(1, {measured_at: 'kaputt', viewers_now: 3})], {market: 'FR', room: '77001', start, now}).eyes, null)
})

// ── Anwenden auf die ausgelieferte Seite ─────────────────────────────────
const scout = (extra = {}) => ({id: 'sec1', market: 'FR', own: false, live: true, handle: 's', takeRoom: '77001', session: start,
  diamonds: 300, diamondsCalc: true, eyes: 1, views: 50, stand: {diamonds: {at: now - 60_000, src: 'room'}, eyes: {at: now - 60_000, src: 'room'}, views: {at: now - 60_000, src: 'room'}}, ...extra})
const own = (extra = {}) => ({id: 'bs:FR:o', market: 'FR', own: true, live: true, handle: 'o', backstageRoomId: '77001', session: start,
  diamonds: 1234, eyes: 3, views: 80, notes: {}, stand: {diamonds: {at: now - 60_000, src: 'team'}, eyes: {at: now - 60_000, src: 'room'}, views: {at: now - 120_000, src: 'team'}}, ...extra})

test('applyFieldMetrics: Raumwerte durch Feldwerte ersetzt, Team-Werte unveraendert, ohne Messwert "–"', () => {
  const apply = need('applyFieldMetrics')
  const rows = [m(2), m(6, {viewers_now: 4}), m(9, {viewers_total: 120, diamonds_session: 250})]
  const s = scout(), o = own()
  apply([s, o], rows, now)
  // Scout: alle drei Felder aus der Raumzeile -> je Feld neu
  assert.deepEqual([s.eyes, s.views, s.diamonds], [4, 120, 250])
  assert.deepEqual(s.stand.eyes, {at: now - 6 * 60_000, src: 'room', older: true})
  assert.deepEqual(s.stand.diamonds, {at: now - 9 * 60_000, src: 'room', older: true})
  // Eigene: nur der Raumwert (eyes); Team-Diamanten und Team-Gesamt bleiben
  assert.equal(o.eyes, 4)
  assert.deepEqual(o.stand.eyes, {at: now - 6 * 60_000, src: 'room', older: true})
  assert.deepEqual([o.diamonds, o.views], [1234, 80])
  assert.deepEqual(o.stand.views, {at: now - 120_000, src: 'team'})
  // kein Messwert in der Sitzung: "–" ohne Messzeit, Grund fuer eigene Creator
  const s2 = scout(), o2 = own()
  apply([s2, o2], [m(2)], now)
  assert.deepEqual([s2.eyes, s2.views, s2.diamonds], [null, null, null])
  assert.equal(s2.stand.eyes, undefined)
  assert.equal(s2.diamondsCalc, undefined)
  assert.equal(o2.eyes, null)
  assert.equal(o2.stand.eyes, undefined)
  assert.match(o2.notes.eyes, /kein Messwert/)
})

test('applyFieldMetrics: fehlender Raumwert wird aus der Sitzung ergaenzt; ohne Raum/Sitzung oder nicht LIVE nichts', () => {
  const apply = need('applyFieldMetrics')
  const rows = [m(3, {viewers_now: 0, diamonds_session: 70})]
  const o = own({eyes: null, diamonds: null, stand: {}, notes: {eyes: 'Raum ohne Zuschauerzahl', diamonds: 'Backstage und Raum ohne Diamantenwert'}})
  apply([o], rows, now)
  assert.equal(o.eyes, 0)                                       // echte 0
  assert.equal(o.notes.eyes, undefined)
  assert.deepEqual(o.stand.eyes, {at: now - 3 * 60_000, src: 'room', older: false})
  assert.equal(o.diamonds, 70)
  assert.equal(o.diamondsCalc, true)
  assert.match(o.notes.diamonds, /berechnet/)
  const off = scout({live: false, eyes: null, stand: {}}), noRoom = own({backstageRoomId: undefined, eyes: null, stand: {}}), noSess = scout({session: undefined})
  apply([off, noRoom, noSess], rows, now)
  assert.equal(off.eyes, null)
  assert.equal(noRoom.eyes, null)
  assert.equal(noSess.eyes, 1)                                  // unveraendert wie heute
})

// ── gebuendelte Abfrage ─────────────────────────────────────────────────
function stubSb(result) {
  const calls = []
  const sb = {from(table) {
    const c = {table, ops: []}
    calls.push(c)
    const chain = new Proxy({}, {get(_, k) {
      if (k === 'then') return (res, rej) => Promise.resolve(typeof result === 'function' ? result(c) : result).then(res, rej)
      return (...a) => { c.ops.push([k, ...a]); return chain }
    }})
    return chain
  }}
  return {sb, calls}
}

test('loadFieldMetrics: genau EINE Abfrage fuer alle Raeume der Seite, Sitzungsfenster, Fehler wirft', async () => {
  const loadF = need('loadFieldMetrics')
  const {sb, calls} = stubSb({data: [m(2, {viewers_now: 5})], error: null})
  const items = [scout(), own(), scout({id: 'sec2', takeRoom: '77003', session: start - 3600_000}), scout({id: 'x', live: false}), own({id: 'y', backstageRoomId: undefined})]
  const rows = await loadF(sb, 'FR', items, now)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].table, 'live_room_metrics')
  const ops = Object.fromEntries(calls[0].ops.map(([k, ...a]) => [k, a]))
  assert.match(ops.select[0], /market,room_id,source,measured_at,viewers_now,viewers_total,diamonds_session/)
  assert.deepEqual(ops.eq, ['market', 'FR'])
  assert.deepEqual(ops.in, ['room_id', ['77001', '77003']])
  assert.deepEqual(ops.gte, ['measured_at', iso(start - 3600_000)])
  assert.deepEqual(ops.lte, ['measured_at', iso(now)])
  assert.equal(rows.length, 1)
  // keine Raeume: keine Abfrage
  const none = stubSb({data: [], error: null})
  assert.deepEqual(await loadF(none.sb, 'FR', [scout({live: false})], now), [])
  assert.equal(none.calls.length, 0)
  // Fehler: Ablehnung (Promise.allSettled -> Teilfehler)
  const bad = stubSb({data: null, error: {message: 'x'}})
  await assert.rejects(loadF(bad.sb, 'FR', [scout()], now))
})

test('zoeQueryData: Feldwerte gebuendelt nach der Seitenteilung, Fehler = Teilfehler "Messwerte je Feld", Werte wie heute', () => {
  const s = read('lib/zoe-ui/server.ts')
  const body = s.slice(s.indexOf('export async function zoeQueryData('))
  assert.match(body, /Promise\.allSettled\(\[\s*pageRooms\(sb, req\.market, page\.items, now\),[\s\S]*?loadFieldMetrics\(sb, req\.market, page\.items, now\)/)
  // Folge-Update (Pruefer B P2): Block mit Neusortierung fuer today/push, Fehlerzweig unveraendert
  assert.match(body, /if \(fieldsResult\.status === "fulfilled"\) \{\s*applyFieldMetrics\(page\.items, fieldsResult\.value, now, fieldWindowStart\(page\.items, now\) \?\? now\);\s*resortAfterFields\(page\.items, req\);\s*\} else \{ dropTeamAlt\(page\.items\); extrasMissing\.push\("Messwerte je Feld"\); \}/)
  assert.ok(body.indexOf('const page = queryProfiles(all, req);') < body.indexOf('loadFieldMetrics('))
})

// ── Anzeige ──────────────────────────────────────────────────────────────
test('Profil: aelterer Wert mit eigener Messzeit gekennzeichnet', async () => {
  const nodes = {}, handlers = {}, storage = new Map()
  const lookup = (key) => nodes[key] ??= {after() {}, dataset: {}, innerHTML: '', hidden: true, addEventListener() {}, querySelectorAll() { return [] }, querySelector() { return null }, classList: {toggle() {}, remove() {}, add() {}}}
  nodes.dialog = {open: false, innerHTML: '', dataset: {}, addEventListener() {}, showModal() { this.open = true }, close() { this.open = false }, querySelector() { return null }}
  const root = {querySelector: lookup, querySelectorAll: () => [], addEventListener: (k, fn) => handlers[k] = fn}
  const store = {getItem: (k) => storage.get(k), setItem: (k, v) => storage.set(k, v)}
  const window = {sessionStorage: store, localStorage: store, location: {assign() {}}, scrollTo() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() {}}
  // Komplettcheck 97 S7: feste "jetzt"-Zeit wie die Testdaten (sonst Datum vor der Uhrzeit)
  class FesteZeit extends Date { constructor(...a) { super(...(a.length ? a : [now])) } static now() { return now } }
  const ctx = vm.createContext({window, AbortController, Event, Date: FesteZeit, setInterval() {}, clearInterval() {}, setTimeout() { return 0 }, clearTimeout() {}})
  vm.runInContext(read('public/zoe-ui/zoe.js'), ctx)
  const item = {id: 'bs:DE:a', handle: 'a', market: 'DE', own: true, live: true, status: 'active', eligible: 'own', diamonds: 5, eyes: 4, minutes: 50, views: 9,
    history: [], notes: {}, stand: {eyes: {at: Date.parse('2026-12-23T20:02:00Z'), src: 'room', older: true}, views: {at: Date.parse('2026-12-23T20:04:00Z'), src: 'room', older: false}}}
  const query = async () => ({total: 1, items: [item], counts: {own: 1, live: 0, mine: 0, watch: 0}, summary: {asOf: 'Test'}})
  window.ZoeUI.mount({shadowRoot: root}, {query, decide: async () => ({})}, {start: 'own', market: 'DE'})
  for (let i = 0; i < 4; i++) await settle()
  const button = {dataset: {a: 'profile'}, closest: (s) => s === '[data-id]' ? {dataset: {id: 'bs:DE:a'}} : null, setAttribute() {}}
  handlers.click({target: {closest: () => button}})
  for (let i = 0; i < 4; i++) await settle()
  const html = nodes.dialog.innerHTML
  assert.match(html, /<small>Zuschauer<\/small><strong>4<\/strong><small class="stand">aus Raummeldung, älterer Wert, Stand 21:02<\/small>/)
  assert.match(html, /<small>Zuschauer gesamt<\/small><strong>9<\/strong><small class="stand">aus Raummeldung, Stand 21:04<\/small>/)
})

test('Cache-Kennung scout-profilstand-r2-2912', () => {
  assert.match(read('components/zoe-ui/ZoeOverlay.tsx'), /src="\/zoe-ui\/zoe\.js\?v=scout-profilstand-r2-2912"/)
})

test('Zeilenlimit unter der PostgREST-Grenze (1000): volle 1000 Zeilen gelten als abgeschnitten (Teilfehler)', () => {
  const SRC = readFileSync(new URL('../lib/zoe-ui/field-metrics.ts', import.meta.url), 'utf8')
  const n = Number(SRC.match(/export const FIELD_METRICS_LIMIT = (\d+);/)[1])
  assert.ok(n + 1 <= 1000, 'limit(n+1) darf die Server-Grenze von 1000 Zeilen nicht ueberschreiten')
})

// ── Folgeauftrag: Team-Wert, langes Fenster, Zeitlimit ──────────────────
const M = await load('lib/zoe-ui/model.ts')
const ROOM = '7700000000000000001'
const teamOwn = (rows) => {
  // Team 40 von 21:06, live_rooms 50 mit (coalesce-)Stand 21:08
  const t = now - 4 * 60_000, r = now - 2 * 60_000, s = now - 60 * 60_000
  const room = {id: null, market: 'DE', room: ROOM, handle: 'a', status: 'live', at: now, start: s, startKnown: true, inMaster: false, isTeam: true,
    diamonds: null, viewersNow: 50, viewersTotal: null, likes: null, measuredAt: r}
  const o = {handle: 'a', market: 'DE', listed: true, diamonds: 100, roomId: ROOM, teamMeasuredAt: t, teamMetrics: {start: null, eyes: 40, views: 500, duration: null}}
  const p = {id: 'bs:DE:a', handle: 'a', market: 'DE', own: true, live: true, session: s, ...M.ownMetrics(o, true, room, now)}
  assert.equal(p.eyes, 50)                                      // Ausgangslage: Raumwert gewaehlt
  need('applyFieldMetrics')([p], rows.map((x) => ({...x, market: 'DE', room_id: ROOM})), now)
  return {p, t}
}

test('Team-Wert neuer als Feldwert: Team-Wert mit Team-Zeit, auch ohne Feldwert; interne Hilfe nicht ausgeliefert', () => {
  const a = teamOwn([m(2), m(30, {viewers_now: 7})])
  assert.equal(a.p.eyes, 40)
  assert.deepEqual(a.p.stand.eyes, {at: a.t, src: 'team'})
  assert.equal(a.p.notes.eyes, undefined)
  assert.equal(a.p.teamAlt, undefined)
  const b = teamOwn([m(2)])
  assert.equal(b.p.eyes, 40)
  assert.deepEqual(b.p.stand.eyes, {at: b.t, src: 'team'})
  // Feldwert juenger als der Team-Stand: Feldwert gilt
  const c = teamOwn([m(1, {viewers_now: 9})])
  assert.equal(c.p.eyes, 9)
  assert.deepEqual(c.p.stand.eyes, {at: now - 60_000, src: 'room', older: false})
})

test('Fenster: ab Sitzungsbeginn bis hoechstens 24 h; lange Sitzung ohne Feldwert im Fenster bleibt wie bisher', async () => {
  const loadF = need('loadFieldMetrics'), apply = need('applyFieldMetrics'), win = need('fieldWindowStart')
  const s8 = now - 8 * 3600_000
  const {sb, calls} = stubSb({data: [], error: null})
  await loadF(sb, 'FR', [scout({session: s8})], now)
  const ops = Object.fromEntries(calls[0].ops.map(([k, ...a]) => [k, a]))
  assert.deepEqual(ops.gte, ['measured_at', iso(s8)])           // 8 h Sitzung voll gelesen
  assert.equal(win([scout({session: s8})], now), s8)
  // Sitzung 8 h, letzter Wert vor 7 h: wird angezeigt
  const p = scout({session: s8})
  apply([p], [m(7 * 60, {viewers_now: 11})], now, s8)
  assert.equal(p.eyes, 11)
  // Sitzung laenger als 24 h: Fenster 24 h, fehlender Feldwert -> bisheriger Wert bleibt (kein "–")
  const s30 = now - 30 * 3600_000
  assert.equal(win([scout({session: s30})], now), now - 24 * 3600_000)
  const q = scout({session: s30}), o = own({session: s30})
  apply([q, o], [m(2)], now, now - 24 * 3600_000)
  assert.deepEqual([q.eyes, q.views, q.diamonds], [1, 50, 300])
  assert.equal(o.eyes, 3)
  assert.equal(o.notes.eyes, undefined)
})

test('Zeitlimit: Abfrage mit abortSignal; Zeitueberschreitung wird abgelehnt (Teilfehler)', async () => {
  const loadF = need('loadFieldMetrics')
  const {sb, calls} = stubSb({data: null, error: {message: 'AbortError: The operation was aborted.'}})
  await assert.rejects(loadF(sb, 'FR', [scout()], now))
  assert.ok(calls[0].ops.some(([k, a]) => k === 'abortSignal' && a && typeof a.aborted === 'boolean'))
  // Server: Grenze im Aufruf und Teilfehler unveraendert
  assert.match(read('lib/zoe-ui/field-metrics.ts'), /abortSignal\(AbortSignal\.timeout\(FIELD_METRICS_TIMEOUT_MS\)\)/)
  assert.match(read('lib/zoe-ui/server.ts'), /applyFieldMetrics\(page\.items, fieldsResult\.value, now, fieldWindowStart\(page\.items, now\) \?\? now\)/)
})

test('Gleiche Messzeit aus zwei Quellen: stabile Reihenfolge und echte Null', async () => {
  const values = [ {...m(1,{viewers_now:15,viewers_total:50}),id:1},
                   {...m(1,{source:'room_ws',viewers_now:0}),id:2} ]
  const results=[]
  for(const rows of [values, [...values].reverse()]){
    const {sb}=stubSb(c=>{
      const order=c.ops.filter(o=>o[0]==='order')
      const data=[...rows].sort((a,b)=>{
        for(const [,key,opt] of order){
          if(a[key]!==b[key])return (a[key]<b[key]?-1:1)*(opt.ascending?1:-1)
        }
        return 0
      })
      return {data,error:null}
    })
    const picked=F.pickFields(await F.loadFieldMetrics(sb,'FR',[scout()],now),{market:'FR',room:'77001',start,now})
    results.push([picked.eyes.value,picked.views.value])
  }
  assert.deepEqual(results,[[0,50],[0,50]])
})
