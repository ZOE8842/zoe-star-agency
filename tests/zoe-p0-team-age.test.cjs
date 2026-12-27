const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {stripTypeScriptTypes:strip}=require('node:module')
const src=readFileSync('lib/zoe-ui/server.ts','utf8')
const view=readFileSync('lib/live/view.ts','utf8')
const board=readFileSync('lib/live/selection.ts','utf8')
function num(s,name){
 const code=s.match(new RegExp('export const '+name+' = ([0-9_ *+-]+);'))[1]
 return Function('return '+code)()
}
const ttl=num(view,'TEAM_LIVE_STALE_MS'), room=num(board,'BOARD_ROOM_TTL_MS')
const model=readFileSync('lib/zoe-ui/model.ts','utf8')
const liveHandleOk=Function(strip(model.slice(model.indexOf('export function liveHandleOk('),
 model.indexOf('export function hasStableId(')).replace('export ',''))+';return liveHandleOk')()
const teamNow=Function('BOARD_ROOM_TTL_MS','TEAM_LIVE_STALE_MS','normalizeLiveHandle','formatLocal','TZ','liveHandleOk',
 strip(src.slice(src.indexOf('function teamNow('),src.indexOf('const RECRUITING =')))+';return teamNow'
)(room,ttl,s=>s,()=>'', 'Europe/Berlin',liveHandleOk)
const now=Date.parse('2026-12-20T05:30:00+01:00')
for(const count of [2,0])for(const age of [359998,359999,420000,600000,899999,900000,900001]){
 test('team size '+count+' at '+age+' ms',()=>{
  const base={own:[],summary:{asOf:'04:59'},liveCount:7,stale:false}
  const liveNow=Array.from({length:count},(_,i)=>({handle:'probe_'+i,diamonds:10,roomId:'772111530902903478'+i}))
  const snapshot={kind:'ok',rows:[{scraped_at:'2026-12-20T04:59:00+01:00'}]}
  const m=count?'DE':'FR'
  const state=teamNow(base,snapshot,[{market:m,liveCount:count,liveNow,scrapedAt:now-age}],m,now)
  assert.equal(state.stale,age>ttl)
  assert.equal(state.liveCount,age>ttl?null:count)
  assert.equal(state.own.filter(p=>p.listed).length,age>ttl?0:count)
  if(age<=ttl&&count)assert.equal(state.own[0].roomId,liveNow[0].roomId)
 })
}
