import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync as read} from 'node:fs'
import {stripTypeScriptTypes as strip} from 'node:module'
const load=async path=>import('data:text/javascript;base64,'+Buffer.from(strip(read(path,'utf8'))).toString('base64'))
const {scoutGap,coverageFor,liveHandleOk}=await load('lib/zoe-ui/model.ts')
const {parseCardNumber}=await load('lib/backstage/overview-parse.ts')
const {select,BOARD_ROOM_TTL_MS,CHECK_TTL_MS}=await load('lib/live/selection.ts')
const ui=read('vendor/zoe-ui/src/ui.js','utf8')
const label=Function(ui.slice(ui.indexOf('function dayLabel('),ui.indexOf('function dayBoard('))+';return dayLabel')()
const now=Date.parse('2026-12-20T11:35:00+01:00')
const data={valid:true,measuredAt:'2026-12-20T10:59:00+01:00'}
test('DE Zeitstempel der Tageskarte bleibt trotz Reload sichtbar',()=>{
 assert.equal(label(data,now),'Stand vor 36 Min.')
 assert.equal(label(data,now+60000),'Stand vor 37 Min.')
 assert.equal(parseCardNumber('102,65K').step,10)
 assert.equal(parseCardNumber('102653').step,1)
})
test('FR Zeitstempel und echte Null',()=>{
 assert.equal(label({...data,measuredAt:'2026-12-20T10:55:00+01:00'},now),'Stand vor 40 Min.')
 assert.equal(parseCardNumber('0').value,0)
})
test('keine falsche Frische bei falscher Messzeit',()=>{
 for(const bad of [{valid:false}, {measuredAt:null},{measuredAt:new Date(now+1).toISOString()}])
   assert.equal(label({...data,...bad},now),'Messzeit prüfen')
})
for (const [market,total,n] of [['DE',24069,213],['FR',5753,11]]) {
 const rooms=Array.from({length:n},(_,i)=>({id:'stable_id_'+i,room:String(8000+i),handle:'test'+i,market,at:now-480000,start:now-600000,live:true,inMaster:true,isTeam:false}))
 const input={now,market,rooms,master:new Set(rooms.map(r=>r.id)),blocked:new Set(),roster:new Map(),decided:new Set(),checks:[],roomTTL:BOARD_ROOM_TTL_MS,checkTTL:CHECK_TTL_MS}
 const cov=coverageFor(input,market,{total,at:now})
 test(market+' alte Räume und fehlende Prüfungen sind keine bestätigte Null',()=>{
   assert.equal(cov.seenToday,n)
   assert.equal(cov.checked2h,0)
   assert.equal(select(input).scout.length,0)
   assert.match(scoutGap(0,cov,0),/Keine Prüfung/)
 })
 test(market+' frischer Raum ohne Prüfung, falsche Prüfung, dann korrekte Freigabe',()=>{
   const fresh={...rooms[0],at:now-5000}
   const trial={...input,rooms:[fresh]}
   const pending=select(trial).pending.length
   assert.equal(pending,1)
   assert.match(scoutGap(0,cov,pending),/Freigabe/)
   const check={market,id:fresh.id,room:fresh.room,at:now-1000,eligible:true}
   for (const bad of [{market:market==='FR'?'DE':'FR'},{at:now-CHECK_TTL_MS-1},{room:'other'},{eligible:false}])
     assert.equal(select({...trial,checks:[{...check,...bad}]}).scout.length,0)
   const hit=select({...trial,checks:[check]}).scout.length
   assert.equal(hit,1)
   assert.equal(scoutGap(hit,cov,0),null)
 })
}
test('Teilabdeckung, fehlender Nenner und vollständige Stichprobe',()=>{
 const full={seenToday:10,masterTotal:10,checked2h:10,checkedFresh:10}
 assert.equal(scoutGap(0,full,0),null)
 assert.match(scoutGap(0,{...full,checkedFresh:9},0),/teilweise/)
 assert.match(scoutGap(0,undefined,0),/unbekannt/)
})
const {readPages}=await load('lib/live/paged.ts')
const {parseOverviewDocument}=await load('lib/backstage/overview-parse.ts')
const point={region:'DE',value:102653,scraped_at_utc:'2026-12-20T09:59:00.000Z',logical_today_start_utc:'2026-12-20T00:00:00.000Z'}
function card(diamonds_today, current='102,65K'){
 return parseOverviewDocument({scraped_at:'2026-12-20T10:59:00',day_anchor:{logical_today_start:'2026-12-20T01:00:00'},
    metrics:{diamonds:{current}},diamonds_today},'DE','Europe/Berlin').metrics.diamonds.current
}
test('exact value wins only for same market, time, day and compatible rounding',()=>{
 assert.equal(card(point).raw,'102653')
 assert.equal(card({...point,value:0},'0').value,0)
 assert.equal(card({...point,value:0},null).value,0)
 for(const wrong of [{region:'FR'},{scraped_at_utc:'2026-12-20T09:58:00.000Z'},{logical_today_start_utc:'2026-12-19T00:00:00.000Z'},{value:102678},{value:0},{value:102651.3},{value:'102653'},{value:null}]){
  assert.equal(card({...point,...wrong}).raw,'102,65K')
 }
 assert.equal(card(undefined).raw,'102,65K')
})
test('50,000 records survive page caps and the last record can qualify',async()=>{
 const rows=Array.from({length:50000},(_,i)=>({market:'DE',room_id:String(i+1)}))
 const res=await readPages(async(lo,hi)=>({count:rows.length,data:rows.slice(lo,Math.min(lo+700,hi+1)),error:null}),['market','room_id'])
 assert.equal(res.error,null)
 assert.equal(res.data.length,50000)
 const rooms=res.data.map(r=>({market:r.market,room:r.room_id,id:'p'+r.room_id,start:now-60000,live:true,at:now-1000}))
 const match=rooms.at(-1)
 const scout=select({market:'DE',rooms,now,master:new Set(rooms.map(r=>r.id)),roster:new Map(),blocked:new Set(),decided:new Set(),checks:[{id:match.id,room:match.room,market:'DE',eligible:true,at:now}]}).scout
 assert.equal(scout.length,1)
 assert.equal(scout[0].room,'50000')
})
test('page gaps, duplicate keys and changing totals are not confirmed empties',async()=>{
 for(const bad of [{data:[],count:2},{data:[{id:'one'}],count:2},{data:[{id:'two'}],count:3}]){
  const res=await readPages(async lo=>lo?{...bad,error:null}:{data:[{id:'one'}],count:2,error:null},['id'])
  assert.equal(res.error.code,'incomplete_read')
  assert.equal(res.data,null)
 }
})
const raw=read('lib/zoe-ui/server.ts','utf8')
const teamNow=Function('normalizeLiveHandle','formatLocal','TZ','TEAM_LIVE_STALE_MS','liveHandleOk',
 strip(raw.slice(raw.indexOf('function teamNow('),raw.indexOf('const RECRUITING')))+';return teamNow'
)(x=>x,x=>x,'Europe/Berlin',900000,liveHandleOk)
test('new diamond snapshot alone cannot supersede a fresh team list',()=>{
 const base={own:[],summary:{asOf:'11:35'},liveCount:null}
 const snap={scraped_at:new Date(now).toISOString(),logical_today_start:point.logical_today_start_utc,live_count:null,live_now:[],live_status:'unknown'}
 const run=(change,age)=>teamNow(base,{kind:'ok',rows:[{...snap,...change}]},[{market:'DE',scrapedAt:now-age,liveCount:1,liveNow:[{handle:'testperson',diamonds:45,roomId:'9901'}]}],'DE',now)
 assert.equal(run({},60000).liveCount,1)
 assert.equal(run({},900001).liveCount,null)
 assert.equal(run({live_status:'confirmed_empty',live_count:0},60000),base)
 assert.equal(run({logical_today_start:new Date(now-30000).toISOString()},60000),base)
})
