// (b) Freigabe Oberchat 22.12.: neue Feed-Kandidaten ohne Masterliste (Label "neu") werden
// geprueft, nach den Masterlisten-Raeumen und in denselben Grenzen. Ohne Netz und Datenbank.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

const load = async (p) => import('data:text/javascript;base64,' +
  Buffer.from(stripTypeScriptTypes(readFileSync(new URL('../' + p, import.meta.url), 'utf8'))).toString('base64'))
const S = await load('lib/live/selection.ts')

const now = 1_800_000_000_000
const raum = (id, extra = {}) => ({id, market: 'DE', room: '77' + id.length + id.charCodeAt(id.length - 1), live: true,
  at: now - 10_000, start: now - 600_000, ...extra})
const eingabe = (rooms, master) => ({market: 'DE', rooms, checks: [], master: new Set(master), roster: new Map(),
  decided: new Set(), blocked: new Set(), now})

test('neu mit Label kommt in "pending", ohne Label und ohne Masterliste nicht', () => {
  const r = S.select(eingabe([raum('m1'), raum('n1', {labels: ['neu']}), raum('x1')], ['m1']))
  assert.deepEqual(r.pending.map((s) => s.id).sort(), ['m1', 'n1'])
  assert.equal(r.scout.length, 0)                       // ohne Pruefung nie frei
  assert.equal(S.istNeu({labels: ['neu']}), true)
  assert.equal(S.istNeu({row: {labels: ['neu']}}), true)
  assert.equal(S.istNeu({labels: []}), false)
  assert.equal(S.istNeu(null), false)
})

test('Pruefauftraege: Masterliste zuerst, neue danach, gleiche Grenzen', () => {
  const c = (i, neu, at) => ({id: 'sec' + i, market: 'DE', room: String(9000 + i), handle: 'h' + i, at, requestedAt: null, neu})
  // neue Kandidaten sind juenger, kommen aber trotzdem nach der Masterliste
  const plan = S.planCheckRequests([c(1, true, 900), c(2, false, 100), c(3, true, 800), c(4, false, 200)], 0)
  assert.deepEqual(plan.map((x) => x.id), ['sec4', 'sec2', 'sec1', 'sec3'])
  const viele = Array.from({length: 80}, (_, i) => c(i, i % 2 === 0, i))
  assert.equal(S.planCheckRequests(viele, 0).length, 30)          // Block 30
  assert.ok(S.planCheckRequests(viele, 0).every((x) => !x.neu))   // 40 Master-Raeume fuellen den Block
  assert.equal(S.planCheckRequests(viele, 170).length, 10)        // Stundenrest 180 - 170
})

test('Server: Auftraege auch fuer neu, Karte zeigt "neu"', () => {
  const sync = readFileSync(new URL('../lib/sync/live-rooms.ts', import.meta.url), 'utf8')
  assert.match(sync, /\(s\.row\.in_master === true \|\| istNeu\(s\)\)/)
  assert.match(sync, /neu: s\.row\.in_master !== true,/)
  const ui = readFileSync(new URL('../vendor/zoe-ui/src/ui.js', import.meta.url), 'utf8')
  // Update 7: Quelle klein in der Zeile (Master / neu / Backstage)
  // STUDIO-0652: Backstage deutlich als Vorschlag gekennzeichnet
  assert.match(ui, /function quelleText\(p\)\{return p\.quelle==='backstage'\?'Backstage-Vorschlag':p\.quelle==='neu'\?'neu':'Master'\}/)
})
