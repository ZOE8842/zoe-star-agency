// Hotfix 7.1.6 · P2 (ChatGPT, Offene Probleme 22.12.): Nach "Aktualisierung fehlgeschlagen" erholt sich die
// Liste beim naechsten regulaeren Abruf ohne Neuladen, der Hinweis verschwindet. Dazu P1-1/P1-2 (Texte).
// Aufruf: node --test tests/erholung-u716.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import vm from 'node:vm'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')
const settle = () => new Promise((r) => setImmediate(r))

async function mount(queryImpl, start='live', market='DE') {
  const nodes = {}, handlers = {}, storage = new Map()
  const lookup = (key) => nodes[key] ??= {after() {}, dataset: {}, innerHTML: '', hidden: true, addEventListener() {}, querySelectorAll() { return [] }, querySelector() { return null }, classList: {toggle() {}, remove() {}, add() {}}}
  nodes.dialog = {open: false, innerHTML: '', dataset: {}, addEventListener() {}, showModal() { this.open = true }, close() { this.open = false }, querySelector() { return null }}
  const root = {querySelector: lookup, addEventListener: (k, fn) => handlers[k] = fn}
  const store = {getItem: (k) => storage.get(k), setItem: (k, v) => storage.set(k, v)}
  const events = {}
  const window = {sessionStorage: store, localStorage: store, location: {assign() {}}, scrollTo() {}, addEventListener(k, fn) { events[k] = fn }, removeEventListener() {}, dispatchEvent() {}}
  const ctx = vm.createContext({window, AbortController, Event, setInterval() {}, clearInterval() {}, setTimeout() { return 0 }, clearTimeout() {}})
  vm.runInContext(read('public/zoe-ui/zoe.js'), ctx)
  let invalidate = () => {}
  let n = 0
  const query = async () => queryImpl(++n)
  window.ZoeUI.mount({shadowRoot: root}, {query, decide() {}, subscribe(fn) { invalidate = fn; return () => {} }}, {start, market})
  for (let i = 0; i < 4; i++) await settle()
  const tick = async () => { invalidate(); for (let i = 0; i < 6; i++) await settle() }
  return {tick, storageEvent: key => events.storage({key}), stale: () => lookup('#stale').innerHTML, body: () => Object.values(nodes).map((x) => x?.innerHTML ?? '').join(' '), calls: () => n}
}

const item = (handle) => ({id: 'sec-' + handle, market: 'DE', handle, live: true, eligible: 'free', status: 'active', version: 1, own: false})
const ok = (handles) => ({total: handles.length, items: handles.map(item), counts: {own: 0, live: handles.length, mine: 0, watch: 0}, summary: {asOf: 'Test'}})

test('P2: fehlgeschlagener Hintergrund-Abruf, danach regulaerer Abruf -> Liste neu, Hinweis weg', async () => {
  const ui = await mount((n) => {
    if (n === 1) return ok(['anna'])
    if (n === 2) throw Object.assign(new Error('x'), {zoe: 'Netz'})
    return ok(['anna', 'bert'])
  })
  assert.match(ui.body(), /@anna/)
  await ui.tick()                                   // 2. Abruf scheitert
  assert.match(ui.stale(), /Aktualisierung fehlgeschlagen/)
  // Sicherheitsregel: bei fehlgeschlagenem Abruf keine "freien" Karten aus altem Stand
  assert.doesNotMatch(ui.body(), /@bert/)
  await ui.tick()                                   // 3. Abruf (regulaerer Takt) gelingt
  assert.equal(ui.stale(), '')
  assert.match(ui.body(), /@bert/)                   // neuer Stand ohne Neuladen
  assert.equal(ui.calls(), 3)                        // keine zusaetzlichen Abrufe
})

test('P1-1: Kopf sagt "für dich noch ungeprüft", Diagnose nennt den Bezug', () => {
  const ui = read('vendor/zoe-ui/src/ui.js')
  assert.doesNotMatch(ui, /' in Prüfung'/)
  assert.match(ui, /' für dich noch ungeprüft'/)
  assert.match(read('lib/zoe-ui/server.ts'), /in der Auswahl ohne frische Prüfung \(alle Nutzer, Abholung nicht belegt\)/)
})

test('P1-2: mit frischen Ergebnissen genaue Meldung und letzte Prüfzeit statt "Freigabeprüfung fehlt"', async () => {
  const js = stripTypeScriptTypes(read('lib/zoe-ui/model.ts')).replace(/^import .*$/gm, '')
  const M = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'))
  const cov = {masterTotal: 10, masterAt: 1, seenToday: 10, checkedFresh: 9, checked2h: 9, lastCheckAt: Date.parse('2026-12-22T22:05:00Z')}
  assert.equal(M.scoutGap(0, cov, 10), 'Noch kein freies LIVE bestätigt. Weitere Prüfungen offen · letzte Prüfung 23:05')
  assert.equal(M.scoutGap(0, {...cov, checkedFresh: 0, checked2h: 0}, 10), 'Aktuelle Freigabeprüfung fehlt')
  assert.equal(M.scoutGap(3, cov, 10), null)
})

for(const market of ['DE','FR']) test(market+' Scout ohne leeren Wechsel, eigene Creator mit beiden Ansichten',async()=>{
 const live=await mount(()=>ok(['testonly']),'live',market)
 assert.match(live.body(),/data-a="watch"/)
 assert.doesNotMatch(live.body(),/data-a="(grid|list)"/)
 const own=await mount(()=>ok([]),'own',market)
 assert.match(own.body(),/data-a="grid"/)
 assert.match(own.body(),/data-a="list"/)
})

test('Langsamer Erstabruf bleibt sichtbar, gebündelte Folgeabfrage bringt den neuen Stand', async () => {
  let first, second
  const ui = await mount(n => new Promise(resolve => {
    if (n === 1) first = resolve
    else second = resolve
  }))
  ui.storageEvent('zoe.refresh.auto.v1.FR.jetzt_live')
  assert.equal(ui.calls(), 1, 'fremder Startzeitpunkt ist keine Datenänderung')
  await ui.tick()
  await ui.tick()
  assert.equal(ui.calls(), 1, 'noch keine Parallelabfrage')
  first(ok(['anna']))
  await settle()
  assert.match(ui.body(), /@anna/)
  assert.equal(ui.calls(), 2)
  second(ok(['bert']))
  await settle()
  assert.match(ui.body(), /@bert/)
  assert.equal(ui.calls(), 2)
})
