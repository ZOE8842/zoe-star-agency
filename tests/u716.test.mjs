// Hotfix 7.1.6 (Integration 00) · Befund ChatGPT P0-1133/R2: raumgenaue Erledigung in openChecks,
// Alarm nur als Erstauftrag, C1 (keine Masterliste), alte Tageswerte als veraltet.
// Die Planer-Erneuerung (03+21) prueft tests/planer-u716.test.mjs. Aufruf: node --test tests/u716.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const sync = read('lib/sync/live-rooms.ts')
const head = sync.slice(sync.indexOf('export const PENDING_WINDOW_MS'), sync.indexOf('async function autoRequestChecks('))
const body = sync.slice(sync.indexOf('type OpenCheck ='), sync.indexOf('export async function syncLiveRooms'))
const js = stripTypeScriptTypes('const CHECK_TTL_MS = 5 * 60_000; const FR_BLOCK_GAP_MS = 10 * 60_000;\n' + head + body)
const M = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'))

const now = 1_800_000_000_000, min = 60_000
const time = (m) => new Date(now - m * min).toISOString()

// Abbild der Tabellenabfragen (aus dem ChatGPT-Regressionstest uebernommen)
function db(rooms, checks, fail) {
  return {from(table) {
    let rows = table === 'live_rooms' ? rooms : checks, cols
    return {
      select(c) { cols = c.split(','); return this },
      gte(k, v) { rows = rows.filter((r) => r[k] >= v); return this },
      in(k, v) { rows = rows.filter((r) => v.includes(r[k])); return this },
      order(k) { rows = [...rows].sort((a, b) => b[k].localeCompare(a[k])); return this },
      limit(n) {
        return Promise.resolve(fail && table === 'live_eligibility_checks' ? {data: null, error: true}
          : {data: rows.slice(0, n).map((r) => Object.fromEntries(cols.map((k) => [k, r[k]]))), error: null})
      },
    }
  }}
}

test('openChecks: Ergebnis fuer Raum A erledigt keinen Auftrag fuer Raum B (12 Faelle aus dem Befund)', async () => {
  const row = {market: 'DE', room_id: 'B', handle: 'demo', creator_id: 'tester', check_requested_at: time(7), status: 'live'}
  const done = {market: 'DE', room_id: 'B', creator_id: 'tester', checked_at: time(3)}
  const cases = [
    ['other room', [{...done, room_id: 'A'}], 1], ['matching room', [done], 0], ['other market', [{...done, market: 'FR'}], 1],
    ['older result', [{...done, checked_at: time(9)}], 1], ['both rooms', [done, {...done, room_id: 'A'}], 0],
    ['no room id', [{...done, room_id: null}], 0], ['none', [], 1], ['expired', [], 0, [{...row, check_requested_at: time(16)}]],
    ['read failure after 7 min', [], 0, [row], true], ['matching time', [{...done, checked_at: row.check_requested_at}], 0],
    ['FR other room', [{...done, market: 'FR', room_id: 'A'}], 1, [{...row, market: 'FR'}]],
    ['limits', [], 100, ['DE', 'FR'].flatMap((market) => Array.from({length: 60}, (_, i) => ({...row, market, creator_id: 'sim' + i, room_id: String(i)})))],
  ]
  for (const [name, checks, want, rows = [row], fail = false] of cases) {
    assert.equal((await M.openChecks(db(rows, checks, fail), now)).length, want, name)
  }
})

test('Alarm-Pfad: nur Erstauftrag, im Stundenbudget, atomar; ueberschreibt nie einen Auftrag', () => {
  assert.match(sync, /if \(reqAt === null\) \{\s*if \(!\(await alarmBudgetLeft\(sb, s\.market, now\)\)\) continue;/)
  assert.doesNotMatch(sync, /now - reqAt > CHECK_TTL_MS/)
  assert.match(sync, /\.eq\("room_id", s\.room\)\s*\.is\("check_requested_at", null\)/)
})

test('C1: keine Masterliste in Menue, Seitenleiste, Tabs; Einstieg und Server leiten auf LIVE-Scouting', () => {
  const ui = read('vendor/zoe-ui/src/ui.js')
  assert.doesNotMatch(ui, /nav\('master'/)
  assert.doesNotMatch(ui, /line\('go-master'/)
  assert.doesNotMatch(ui, /btn\('go-master'/)
  assert.match(ui, /const NO_MASTER=v=>v==='master'\?'live':v;/)
  assert.match(ui, /function go\(v,watch=false,write=true\)\{\n v=NO_MASTER\(v\);/)
  assert.match(read('app/portal/admin/zoe/actions.ts'), /parsed\.data\.view === "master" \? \{ \.\.\.parsed\.data, view: "live" \}/)
})

test('Dashboard: Tageswert, Kennzahlen und Overview-Kacheln aelter als 20 Min. klar als veraltet', () => {
  const ui = read('vendor/zoe-ui/src/ui.js')
  assert.match(ui, /diaOld\?'<em class="kind k-old">veraltet<\/em>':''/)
  assert.match(ui, /iOld\?' · <b>veraltet, letzter verlässlicher Stand<\/b>':''/)
  assert.equal((ui.match(/stale:d\.stale\|\|Number\.isFinite\(tAt\(d\.measuredAt\)\)&&Date\.now\(\)-tAt\(d\.measuredAt\)>DAY_OLD_MS/g) ?? []).length, 2)
  const b = read('public/zoe-ui/zoe.js')
  assert.ok(b.includes('k-old') && b.includes('NO_MASTER'))
})
