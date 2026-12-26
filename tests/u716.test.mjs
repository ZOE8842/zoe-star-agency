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

test('Dashboard: REGEL-0646 Tageswerte 12/25 Minuten, 90 Minuten für stündliche Kacheln', () => {
  const ui = read('vendor/zoe-ui/src/ui.js')
  // REGEL-0646 (Bauleitung 25.12.): über 12 Min. Alter nennen, über 25 Min. veraltet; Verhalten in zoe-wege-161
  assert.match(ui, /const DAY_AGE_MS=12\*60000,DAY_OLD_MS=25\*60000,DAY_FUTURE_MS=2\*60000,REFRESHING=!!\(result&&result\.refreshing\);/)
  assert.match(ui, /'<em class="kind k-old">veraltet<\/em>'\+upd/)
  assert.match(ui, /' · <b>veraltet, letzter verlässlicher Stand<\/b>'\+\(REFRESHING\?' · wird aktualisiert …':''\)/)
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
  // REGEL-0646: Kennzahlen erst über 25 Min. als veraltet (vorher 12)
  for(const k of [null,11,12,13,25,26]){
    for (const age of [13,60,89,90,91]){
      const html=render(age,k)
      assert.match(html,age>90?/OLD_OV/:/FRESH_OV/)
      assert.equal(html.includes('u7-kpis old'),k===26)
    }
    assert.match(render(2,k,true),/OLD_OV/)
  }
})

test('REGEL-0646: Tageswert und Kennzahlen an den Grenzen 12 und 25 Minuten, fehlend, unplausibel, gestört', () => {
  const ui=read('public/zoe-ui/zoe.js')
  const make=result=>new Function('result','Date',`
    const pick=(m,k)=>m.find(x=>x.key===k), bhm=()=>'HH:MM', dayLabel=()=>'', stone=()=>'', esc=String,
      mval=()=>'', mtile=()=>'<span/>', uval=String, vsYesterday=()=>'', srcLine=d=>d.stale?'OLD_OV':'FRESH_OV';
    ${ui.slice(ui.indexOf('const OV_KEYS='),ui.indexOf('function monthBoard('))}
    return dayBoard;
  `)(result, {parse:Date.parse,now:()=>now})
  const S=1000, M=60*S
  const dia={key:'diamonds',value:5,state:'exact'}
  const render=({dAge=1*M,iAge=1*M,refreshing=false,diamonds=dia,diamondsAt,indicators}={})=>make({refreshing})(
    {market:'DE',day:{metrics:diamonds?[diamonds]:[],measuredAt:new Date(now-5*M).toISOString(),
      diamondsAt:diamondsAt!==undefined?diamondsAt:(dAge==null?null:new Date(now-dAge).toISOString())}},
    {indicators:indicators||{state:'ok',items:[{key:'x',label:'Aktiv',value:1}],at:iAge==null?NaN:now-iAge}})
  const hero=h=>h.slice(0,h.indexOf('</div>'))
  const kpi=h=>h.slice(h.indexOf('u7-kpis'))
  // genau 12 Min.: normale Anzeige, kein Alter, nicht veraltet
  for(const h of [render({dAge:12*M,iAge:12*M})]){
    assert.doesNotMatch(hero(h),/k-age|k-old/); assert.doesNotMatch(kpi(h),/vor \d+ Min\.|veraltet/)
  }
  // knapp über 12 Min.: Alter deutlich, nicht veraltet
  for(const h of [render({dAge:12*M+S,iAge:12*M+S})]){
    assert.match(hero(h),/<em class="kind k-age">vor 12 Min\.<\/em>/); assert.doesNotMatch(hero(h),/veraltet/)
    assert.match(kpi(h),/ · <b>vor 12 Min\.<\/b>/); assert.ok(!h.includes('u7-kpis old'))
  }
  // genau 25 Min.: noch Alter, nicht veraltet
  for(const h of [render({dAge:25*M,iAge:25*M})]){
    assert.match(hero(h),/vor 25 Min\./); assert.doesNotMatch(h,/veraltet/); assert.ok(!h.includes('u7-kpis old'))
  }
  // knapp über 25 Min.: veraltet
  for(const h of [render({dAge:25*M+S,iAge:25*M+S})]){
    assert.match(hero(h),/k-old">veraltet/); assert.doesNotMatch(hero(h),/k-age/)
    assert.match(kpi(h),/veraltet, letzter verlässlicher Stand/); assert.ok(h.includes('u7-kpis old'))
  }
  // laufende Aktualisierung verdeckt "veraltet" nicht mehr, ergänzt nur den Hinweis
  for(const h of [render({dAge:30*M,iAge:30*M,refreshing:true})]){
    assert.match(hero(h),/k-old">veraltet<\/em><em class="kind">wird aktualisiert …/)
    assert.match(kpi(h),/veraltet, letzter verlässlicher Stand<\/b> · wird aktualisiert …/)
  }
  // unplausibel: Messzeit mehr als 2 Min. in der Zukunft, auch während einer Aktualisierung
  for(const refreshing of [false,true]){
    const h=render({dAge:-3*M,iAge:-3*M,refreshing})
    assert.match(hero(h),/Messzeit unplausibel/); assert.match(kpi(h),/Messzeit unplausibel/); assert.ok(h.includes('u7-kpis old'))
  }
  // bis 2 Min. Uhrabweichung gilt nicht als unplausibel
  assert.doesNotMatch(render({dAge:-2*M,iAge:-2*M}),/unplausibel/)
  // fehlend: Tageswert fehlt, Messzeit fehlt (auch mit laufender Aktualisierung)
  for(const refreshing of [false,true]){
    assert.match(hero(render({diamonds:null,refreshing})),/Tageswert fehlt/)
    const h=make({refreshing})({market:'DE',day:{metrics:[dia],measuredAt:null,diamondsAt:null}},{indicators:{state:'ok',items:[{key:'x',label:'Aktiv',value:1}],at:NaN}})
    assert.match(hero(h),/Messzeit fehlt/); assert.match(kpi(h),/Messzeit fehlt/)
  }
  // Codex-P2: ungültiger Zeitstempel und Zeit nur aus der Notiz bleiben markiert, auch bei laufender Aktualisierung
  for(const refreshing of [false,true]){
    assert.match(hero(render({diamondsAt:'kaputt',refreshing})),/Messzeit fehlt/)
    const n=make({refreshing})({market:'DE',day:{metrics:[{...dia,note:'Stand 12:00 · exakt'}],measuredAt:null,diamondsAt:null}},null)
    assert.match(hero(n),/Stand 12:00<\/em><em class="kind k-old">Alter unbekannt/)
    // auch wenn eine frische Overview-Zeit vorliegt, gilt die Notiz-Uhrzeit nicht als frisch
    const f=make({refreshing})({market:'DE',day:{metrics:[{...dia,note:'Stand 12:00 · exakt'}],measuredAt:new Date(now-60000).toISOString(),diamondsAt:null}},null)
    assert.match(hero(f),/Alter unbekannt/)
  }
  // gestört gemeldet: Kennzahlen nicht lesbar bzw. nicht verbunden bleiben sichtbar, auch bei laufender Aktualisierung
  for(const [state,txt] of [['failed','nicht lesbar'],['not_connected','nicht verbunden'],['none','noch kein Stand']]){
    const h=render({refreshing:true,indicators:{state,items:[],at:null,reason:'Grund'}})
    assert.match(h,new RegExp('Tageskennzahlen: '+txt+' · Grund'))
  }
})

test('REGEL-0646: Markierungen der Diamanten-Kachel brechen um und werden nicht abgeschnitten', () => {
  const css = read('vendor/zoe-ui/src/dashboard-u7.css')
  assert.match(css, /\.u7-hero\{position:relative;overflow:hidden;/)
  assert.match(css, /\.hero\.u7-hero>span:first-child\{display:flex;flex-wrap:wrap;/)
  assert.match(css, /\.kind\.k-age,\.hero \.kind\.k-age\{background:#b45309;color:#fff\}/)
})

test('B4 (AUFTEILUNG-2212): jede Tageskennzahl nennt Quelle und Messzeit am Wert', () => {
  const ui = read('vendor/zoe-ui/src/ui.js')
  assert.match(ui, /<small class="why src">Backstage · Stand&nbsp;\$\{Number\.isFinite\(iT\)\?esc\(bhm\(iT\)\):'unbekannt'\}<\/small><\/div>`\)\.join\(''\);/)
})

test('B3/B4 (AUFTEILUNG-2212): Kennzahlen-Raster gleichmäßig und Trefferflächen 44 px', () => {
  const css = read('vendor/zoe-ui/src/dashboard-u7.css')
  assert.match(css, /\.u7-kpis\{grid-template-columns:repeat\(auto-fit,minmax\(112px,1fr\)\)\}/)
  assert.match(css, /\.u7-kpis>\.tile:last-child:nth-child\(odd\)[^{]*\{grid-column:1\/-1\}/)
  assert.match(css, /\.switch \[data-a="day"\],\.switch \[data-a="month"\],\.switch \[data-a="grid"\],\.switch \[data-a="list"\]\{min-height:44px;min-width:44px\}/)
})

test('POSTFACHDESIGN-2224: Sammelzeile nur bei Warnung oder Quellenunterschied, Jetzt LIVE als Zeile mit eigener Messzeit', () => {
  const ui=read('vendor/zoe-ui/src/ui.js') // Codex-P2: Quelle, nicht das Bundle
  const board=new Function('result','Date',`
    const pick=(m,k)=>m.find(x=>x.key===k), bhm=t=>Number.isFinite(t)?'T'+Math.round((Date.now()-t)/60000):'–', dayLabel=()=>'', stone=()=>'', esc=String,
      mval=m=>String(m.value), mtile=()=>'<span/>', uval=String, vsYesterday=()=>'', srcLine=d=>d.stale?'OLD_OV':'FRESH_OV',
      mtag=()=>'<em class="kind k-ist">Ist</em>', ic=()=>'';
    ${ui.slice(ui.indexOf('const OV_KEYS='),ui.indexOf('function monthBoard('))}
    return dayBoard;
  `)({}, {parse:Date.parse,now:()=>now})
  const M=60000, iso=min=>new Date(now-min*M).toISOString()
  const ind=age=>({indicators:{state:'ok',items:[{key:'x',label:'Aktiv',value:1,same:1}],at:now-age*M}})
  const day=(extra={},ovMin=5,diaMin=1)=>({market:'DE',day:{measuredAt:iso(ovMin),diamondsAt:iso(diaMin),stale:false,
    metrics:[{key:'diamonds',value:5,state:'exact'},{key:'liveNow',label:'Jetzt LIVE',value:3,state:'exact',kind:'ist',source:'S',period:'P',...extra}]}})
  // Normalfall: keine Sammelzeile, Messzeit am Wert
  const n=board(day({},5,1),ind(1))
  assert.doesNotMatch(n,/Vergleich = Wert von gestern/)
  assert.match(n,/<small class="why src">Backstage · Stand&nbsp;T1<\/small>/)
  // Warnung (über 12 Min.): Sammelzeile mit Alter
  assert.match(board(day({},5,13),ind(13)),/class="srcline[^"]*">Stand [^<]*<b>vor 13 Min\.<\/b>[^]*Vergleich = Wert von gestern laut Backstage/)
  // Quellenunterschied: Kennzahlen älter als der Tageswert
  assert.match(board(day({},5,1),ind(6)),/Kennzahlen Stand T6[^]*Vergleich = Wert von gestern/)
  // Jetzt LIVE: eine Zeile mit eigener Messzeit (Übersicht bzw. Team-Liste), keine Einzelkachel
  assert.match(n,/<button type="button" data-a="go-own" class="u7-liverow open-team"[^>]*><small>Jetzt LIVE<\/small><strong>3<\/strong>[^]*<small class="why">Stand T5<\/small>/)
  assert.match(board(day({teamMeasuredAt:now-2*M,note:'vollständige Team-Liste, Stand 12:04'}),ind(1)),/u7-liverow[^]*<small class="why">vollständige Team-Liste, Stand 12:04<\/small>/)
  // veraltet ab 15 Min. bleibt sichtbar
  const alt=board(day({},20,1),ind(1))
  assert.match(alt,/u7-liverow[^]*k-old">veraltet[^]*Stand T20 · älter als 15 Min\./)
})

test('POSTFACHDESIGN-2224: Tastaturfokus mobil wird über die feste Fußleiste gescrollt', () => {
  const ui = read('vendor/zoe-ui/src/ui.js')
  assert.match(ui, /listen\('focusin',e=>\{const t=e\.target,bar=\$\('nav'\);/)
  assert.match(ui, /if\(top>0&&top<innerHeight&&r\.bottom>top&&window\.scrollBy\)window\.scrollBy\(0,r\.bottom-top\+8\)/)
})

test('Codex-P2 (B3/B4): Raster nach Anzahl, Jetzt LIVE als Zeile auch ohne Tageskennzahlen', () => {
  const css = read('vendor/zoe-ui/src/dashboard-u7.css')
  assert.match(css, /@media\(min-width:741px\)\{\.u7-kpis:has/)
  assert.ok(css.includes('.u7-kpis:has(>.tile:nth-child(5):last-child){grid-template-columns:repeat(5,minmax(0,1fr))}'))
  const ui=read('vendor/zoe-ui/src/ui.js')
  const board=new Function('result','Date',`
    const pick=(m,k)=>m.find(x=>x.key===k), bhm=()=>'HH', dayLabel=()=>'', stone=()=>'', esc=String,
      mval=m=>String(m.value), mtile=m=>'<i>'+m.key+'</i>', uval=String, vsYesterday=()=>'', srcLine=()=>'SRC', mtag=()=>'', ic=()=>'';
    ${ui.slice(ui.indexOf('const OV_KEYS='),ui.indexOf('function monthBoard('))}
    return dayBoard;
  `)({}, {parse:Date.parse,now:()=>now})
  const d={market:'DE',day:{measuredAt:new Date(now-60000).toISOString(),stale:false,metrics:[{key:'diamonds',value:5,state:'exact'},{key:'total',value:9,state:'exact'},{key:'liveNow',label:'Jetzt LIVE',value:3,state:'exact',source:'S',period:'P'}]}}
  for (const h of [{indicators:{state:'failed',items:[],at:null,reason:'x'}}, null]) {
    const html=board(d,h)
    assert.match(html,/u7-liverow[^]*Stand HH/)
    assert.doesNotMatch(html,/<i>liveNow<\/i>/,'keine Einzelkachel')
    assert.match(html,/<i>total<\/i>/,'übrige Kacheln bleiben')
  }
})

test('TEAMCHECK B5/R3: verschiedene Messzeiten je Quelle bleiben getrennt sichtbar', () => {
  const ui=read('vendor/zoe-ui/src/ui.js')
  const board=new Function('result','Date',`
    const pick=(m,k)=>m.find(x=>x.key===k), bhm=t=>Number.isFinite(t)?'T'+Math.round((Date.now()-t)/60000):'–', dayLabel=()=>'', stone=()=>'', esc=String,
      mval=m=>String(m.value), mtile=()=>'', uval=String, vsYesterday=()=>'', srcLine=()=>'', mtag=()=>'', ic=()=>'';
    ${ui.slice(ui.indexOf('const OV_KEYS='),ui.indexOf('function monthBoard('))}
    return dayBoard;
  `)({}, {parse:Date.parse,now:()=>now})
  const M=60000, iso=m=>new Date(now-m*M).toISOString()
  // Diamanten vor 1 Min., Kennzahlen vor 6 Min., Übersicht (Jetzt LIVE) vor 9 Min.
  const html=board({market:'DE',day:{measuredAt:iso(9),diamondsAt:iso(1),stale:false,metrics:[{key:'diamonds',value:5,state:'exact'},{key:'liveNow',label:'Jetzt LIVE',value:3,state:'exact',source:'S',period:'P'}]}},
    {indicators:{state:'ok',items:[{key:'x',label:'Aktiv',value:1,same:1}],at:now-6*M}})
  assert.match(html,/Stand T1<\/em>/,'Diamanten: eigene Zeit')
  assert.match(html,/<small class="why src">Backstage · Stand&nbsp;T6<\/small>/,'Kennzahlen: eigene Zeit')
  assert.match(html,/u7-liverow[^]*Stand T9/,'Jetzt LIVE: eigene Zeit')
  assert.match(html,/Kennzahlen Stand T6/,'Quellenunterschied in der Warnzeile genannt')
  // fehlende Zeit der Kennzahlen: "unbekannt"
  assert.match(board({market:'DE',day:{measuredAt:iso(9),diamondsAt:iso(1),stale:false,metrics:[{key:'diamonds',value:5,state:'exact'}]}},
    {indicators:{state:'ok',items:[{key:'x',label:'Aktiv',value:1,same:1}],at:NaN}}),/Backstage · Stand&nbsp;unbekannt/)
})

test('Handy-Fotos 26.12.: Hinweis bei gültig > gesamt (Werte unverändert)', () => {
  const ui=read('vendor/zoe-ui/src/ui.js')
  const board=new Function('result','Date',`
    const pick=(m,k)=>m.find(x=>x.key===k), bhm=()=>'HH', dayLabel=()=>'', stone=()=>'', esc=String,
      mval=m=>String(m.value), mtile=()=>'', uval=String, vsYesterday=()=>'', srcLine=()=>'', mtag=()=>'', ic=()=>'';
    ${ui.slice(ui.indexOf('const OV_KEYS='),ui.indexOf('function monthBoard('))}
    return dayBoard;
  `)({}, {parse:Date.parse,now:()=>now})
  const day={market:'DE',day:{measuredAt:new Date(now-60000).toISOString(),diamondsAt:new Date(now-60000).toISOString(),stale:false,metrics:[{key:'diamonds',value:5,state:'exact'}]}}
  const it=(lc,vc,lr,vr)=>({indicators:{state:'ok',at:now-60000,items:[
    {key:'agency_live_ucnt_f0d0htn',label:'LIVE heute',value:lc,unit:'count'},{key:'agency_valid_live_ucnt_f0d0htn',label:'gültig LIVE heute',value:vc,unit:'count'},
    {key:'agency_live_rate_f0d0htn',label:'LIVE-Quote heute',value:lr,unit:'percent'},{key:'agency_valid_live_rate_f0d0htn',label:'gültige LIVE-Quote heute',value:vr,unit:'percent'}]}})
  const widersprich=board(day,it(4,5,4.71,5.88))
  assert.equal((widersprich.match(/Backstage zählt gültige LIVEs getrennt/g)||[]).length,4)
  assert.match(widersprich,/<strong>4<\/strong>[^]*<strong>5<\/strong>/,'Werte unverändert')
  assert.doesNotMatch(board(day,it(43,38,51.19,45.24)),/getrennt/)
})
