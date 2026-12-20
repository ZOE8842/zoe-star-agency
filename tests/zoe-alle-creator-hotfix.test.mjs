// Hotfix start-1 · "Alle Creator": Bestand aus creator_backstage_meta (neuester Abgleich).
// Aufruf aus dem Projektstamm: node --test tests/zoe-alle-creator-hotfix.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

async function model() {
  const {stripTypeScriptTypes} = await import('node:module')
  const js = stripTypeScriptTypes(read('lib/zoe-ui/model.ts'))
  return import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'))
}
const norm = (h) => (h || '').trim().replace(/^@/, '').toLowerCase() || null
const now = Date.parse('2026-12-20T05:00:00Z')

test('nur der neueste Abgleich (36 h) und laufende Betreuung zählen', async () => {
  const {rosterFromRows} = await model()
  const r = rosterFromRows([
    {tiktok_handle_normalized: 'anna', synced_at: '2026-12-20T00:00:43Z', management_period_end: null},
    {tiktok_handle_normalized: '@Bert', synced_at: '2026-12-20T00:00:40Z', management_period_end: '2027-01-31'},
    {tiktok_handle_normalized: 'anna', synced_at: '2026-12-20T00:00:41Z', management_period_end: null}, // doppelt
    {tiktok_handle_normalized: 'cara', synced_at: '2026-12-08T10:00:00Z', management_period_end: null}, // alter Abgleich
    {tiktok_handle_normalized: 'dora', synced_at: '2026-12-20T00:00:30Z', management_period_end: '2026-12-01'}, // beendet
    {tiktok_handle_normalized: null, synced_at: '2026-12-20T00:00:30Z', management_period_end: null},
  ], now, norm)
  assert.deepEqual(r.handles.sort(), ['anna', 'bert'])
  assert.equal(r.at, '2026-12-20T00:00:43.000Z')
})

test('leere Quelle: kein Bestand (keine erfundene Liste)', async () => {
  const {rosterFromRows} = await model()
  assert.equal(rosterFromRows([], now, norm), null)
  assert.equal(rosterFromRows([{tiktok_handle_normalized: 'x', synced_at: null, management_period_end: null}], now, norm), null)
})

test('Server: Bestand nur für "Alle Creator", je Markt, ergänzt ohne LIVE-Status', () => {
  const s = read('lib/zoe-ui/server.ts')
  assert.match(s, /req\.view === "own" \? loadRoster\(sb, req\.market, now\) : Promise\.resolve\(null\)/)
  // Update 2: FR nicht mehr pauschal ausgeschlossen, Hinweis nur ohne FR-Bestand
  assert.match(s, /market === "FR" \? "Für FR ist kein Creator-Bestand angebunden\."/)
  assert.match(s, /\.map\(\(h\) => \(\{ handle: h, market: req\.market, listed: false, diamonds: null \}\)\)/)
  assert.match(s, /own: ownAll,/)
})

test('Adapter: Bestand erscheint unter Meine Creator → Alle Creator, nie als LIVE', async () => {
  const {buildCandidates, queryProfiles} = await model()
  const own = [
    {handle: 'live1', market: 'DE', listed: true, diamonds: 100},
    {handle: 'bestand1', market: 'DE', listed: false, diamonds: null},
    {handle: 'bestand2', market: 'DE', listed: false, diamonds: null},
  ]
  const all = buildCandidates({now, rooms: [], checks: [], freeIds: {DE: new Set(), FR: new Set()}, decisions: [], viewer: 'u', hidden: new Set(), watch: new Map(), own, ownStale: {DE: false, FR: true}, roomTTL: 360000, checkTTL: 300000})
  const page = queryProfiles(all, {view: 'own', market: 'DE', search: '', only: false, order: 'diamonds', offset: 0, limit: 24})
  assert.equal(page.total, 3)
  const live = page.items.filter((p) => p.live).map((p) => p.handle)
  assert.deepEqual(live, ['live1'])
})

test('Update 2: Bestand je Markt, Zeilen ohne Markt gelten als DE', async () => {
  const {rosterFromRows} = await model()
  const rows = [
    {tiktok_handle_normalized: 'anna', synced_at: '2026-12-20T00:00:43Z', management_period_end: null},
    {tiktok_handle_normalized: 'bert', synced_at: '2026-12-20T00:00:40Z', management_period_end: null, market: 'DE'},
    {tiktok_handle_normalized: 'chloe', synced_at: '2026-12-20T00:01:00Z', management_period_end: null, market: 'FR'},
  ]
  assert.deepEqual(rosterFromRows(rows, now, norm, 'DE').handles.sort(), ['anna', 'bert'])
  assert.deepEqual(rosterFromRows(rows, now, norm, 'FR').handles, ['chloe'])
  assert.equal(rosterFromRows(rows.slice(0, 2), now, norm, 'FR'), null)
  const s = read('lib/zoe-ui/server.ts')
  assert.match(s, /market:raw_snapshot->>market/)
  assert.match(s, /rosterFromRows\(\(data \?\? \[\]\) as RosterRow\[\], now, normalizeLiveHandle, market\)/)
})
