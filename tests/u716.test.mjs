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

test('Alarm-Pfad: schreibt keine eigenen Pruefauftraege (ein Weg mit einem Budget)', () => {
  const alerts = sync.slice(sync.indexOf('async function computeAlerts('), sync.indexOf('// FR (Update 3'))
  assert.doesNotMatch(alerts, /check_requested_at/)
  assert.doesNotMatch(alerts, /\.update\(/)
  assert.doesNotMatch(sync, /alarmBudgetLeft/)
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

test('Dashboard: 12 Minuten für Tageswert und Kennzahlen, 90 Minuten für stündliche Kacheln', () => {
  const ui = read('vendor/zoe-ui/src/ui.js')
  // 7.1.9 (A3): Schwelle 12 Min., bei laufendem Auftrag "wird aktualisiert"
  assert.match(ui, /const DAY_OLD_MS=12\*60000,REFRESHING=!!\(result&&result\.refreshing\),/)
  assert.match(ui, /diaOld\?\(REFRESHING\?'<em class="kind">wird aktualisiert …<\/em>':'<em class="kind k-old">veraltet<\/em>'\):''/)
  assert.match(ui, /iOld\?\(REFRESHING\?' · wird aktualisiert …':' · <b>veraltet, letzter verlässlicher Stand<\/b>'\):''/)
  assert.equal((ui.match(/stale:overviewStale/g) ?? []).length, 2)
  const b = read('public/zoe-ui/zoe.js')
  assert.ok(b.includes('k-old') && b.includes('NO_MASTER'))
})

test('Codex-P1: Alarm-Nachpruefung ueber denselben Planer (ohne 10-Min.-Sperre, im Budget, nur beantwortet)', async () => {
  const S = await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(read('lib/live/selection.ts'))).toString('base64'))
  const base = {id: 'a', market: 'DE', room: '1', handle: 'a', at: now - 1 * min, requestedAt: now - 11 * min, checkedAt: now - 2 * min}
  assert.equal(S.anforderbar(base, now), null)                               // ohne Alarm: 10-Min.-Sperre
  assert.equal(S.anforderbar({...base, alarm: true}, now), 'alarm')          // Alarm: Nachpruefung
  assert.equal(S.anforderbar({...base, alarm: true, requestedAt: now - 9 * min, checkedAt: now - 2 * min}, now), null) // im 10-Min.-Block: nie (Blockzaehler)
  assert.equal(S.anforderbar({...base, alarm: true, checkedAt: null}, now), null)            // unbeantwortet: nie
  assert.equal(S.planCheckRequests([{...base, alarm: true}], S.CHECK_HOUR_CAP, {now}).length, 0) // Budget gilt
  assert.match(sync, /const pool = \[\.\.\.res\.pending, \.\.\.res\.scout\]\.filter\(\(s\) => needs\.has\(alarmKey\(s\)\) \|\| \(feedOk && res\.pending\.includes\(s\)\)\);/)
  assert.match(sync, /const autoRequested = await autoRequestChecks\(sb, now, alerts\.needs\);/)
})

test('Stündliche Tageskarte bleibt bis 90 Minuten aktuell, Kennzahlen bis 12 Minuten', () => {
  const ui=read('public/zoe-ui/zoe.js')
  const board=new Function('result','Date',`
    const pick=(m,k)=>m.find(x=>x.key===k), bhm=String, dayLabel=()=>'', stone=()=>'', esc=String,
      mval=()=>'', mtile=()=>'<span/>', uval=String, vsYesterday=()=>'', srcLine=d=>d.stale?'OLD_OV':'FRESH_OV';
    ${ui.slice(ui.indexOf('const OV_KEYS='),ui.indexOf('function monthBoard('))}
    return dayBoard;
  `)({}, {parse:Date.parse,now:()=>now})
  const at=min=>new Date(now-min*60000).toISOString()
  const render=(age,indicatorAge,stale=false)=>board({market:'DE',day:{metrics:[{key:'total',value:1}],measuredAt:at(age),diamondsAt:at(1),stale}},
    indicatorAge==null?null:{indicators:{state:'ok',items:[{label:'Aktiv',value:1}],at:now-indicatorAge*60000}})
  for(const k of [null,11,12,13]){
    for (const age of [13,60,89,90,91]){
      const html=render(age,k)
      assert.match(html,age>90?/OLD_OV/:/FRESH_OV/)
      assert.equal(html.includes('u7-kpis old'),k===13)
    }
    assert.match(render(2,k,true),/OLD_OV/)
  }
})
