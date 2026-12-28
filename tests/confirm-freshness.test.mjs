import {test} from 'node:test'
import assert from 'node:assert/strict'
import {stripTypeScriptTypes} from 'node:module'
import {readFileSync} from 'node:fs'
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')
const S=await import('data:text/javascript;base64,'+Buffer.from(stripTypeScriptTypes(read('lib/live/selection.ts'))).toString('base64'))
const src=read('app/portal/admin/zoe/actions.ts')
const fragment=src.slice(src.indexOf('    if (!zoeTakeHandleOk(room.row.handle))'),src.indexOf('  const { data: res, error } = await supabase.rpc("live_decide"'))
assert.ok(fragment.includes('validateZoeBoardTake('))
const check=Function('S','ctx','supabase','room','now','market',`return (async()=>{
 const {validateZoeBoardTake,zoeTakeHandleOk,CHECK_TTL_MS,BOARD_SEEN_TTL_MS,TakeError}=S
 const selectInput=()=>ctx,data={},id=room.id,roomId=room.room,hhmm=()=>'',DECIDE_MESSAGES={bad_request:'bad'}
 ${fragment.slice(0,fragment.lastIndexOf('}'))}
 return 'validated'
})()`)
for(const market of ['DE','FR'])test('B1 '+market+' validate before renewing slow check',async()=>{
 const now=Date.now(),min=60000
 for(const [req,live,proof,eligible,expected] of [[6,1,1,true,'validated'],[6,4,1,true,'validated'],[6,1,4,true,'validated'],[6,1,1,false,'denied'],
   [1,2,2,true,'validated'],[1,0,0,true,'validated'],[null,1,1,true,'validated'],
   [0,896/60,319/60,true,'validated'],[0,15,25,true,'validated'],[0,15.01,1,true,'denied'],
   [6,1,25.01,true,'renew'],[1,1,26,true,'wait']]){
   const room={market,id:'creator',room:'123',live:true,start:now-40*min,at:now-live*min,row:{in_master:true,handle:'demo_a',check_requested_at:req===null?null:new Date(now-req*min).toISOString()}}
   const ctx={market,now,rooms:[room],checks:[{market,id:room.id,room:room.room,at:now-proof*min,eligible}],master:new Set([room.id]),roster:new Map(),decided:new Set(),blocked:new Set()}
   let writes=0
   const res=await check(S,ctx,{rpc:async name=>{assert.equal(name,'live_request_check');writes++;return {data:new Date(now).toISOString()}}},room,now,market)
   assert.equal(writes,expected==='renew'?1:0)
   if(expected==='denied'){assert.equal(res.ok,false);assert.equal(res.retry,undefined)}
   else assert.equal(res.retry??res,expected==='validated'?'validated':'pruefung')
   const dotted={...room,row:{...room.row,handle:'@.demo_a'}}
   let requests=0
   const result=await check(S,{...ctx,rooms:[dotted]},{rpc:async name=>{assert.equal(name,'live_request_check');requests++;return {data:new Date(now).toISOString()}}},dotted,now,market)
   assert.equal(requests,writes)
   assert.deepEqual(result.retry??result,res.retry??res)
   const invalid={...room,row:{...room.row,handle:'demo_a.'}}
   const denied=await check(S,{...ctx,rooms:[invalid]},{rpc:()=>assert.fail('kein Prüfauftrag')},invalid,now,market)
   assert.equal(denied.ok,false)
   assert.match(denied.message,/Profilname/)
 }
})

test('Kein falsches Wartesignal bei vollem Block, voller Stunde oder fehlendem Auftrag',async()=>{
 const now=Date.now(),market='FR'
 const room={market,id:'creator',room:'123',live:true,start:now-600000,at:now,row:{in_master:true,handle:'demo_a',check_requested_at:null}}
 for(const [response,expected] of [[{data:null},/nicht angefordert/],[{data:'kein Datum'},/nicht angefordert/],
   [{error:{message:'check_block_full'}},/Prüfblock/],[{error:{message:'check_hour_full'}},/Stunde/]]){
   const result=await check(S,{market,now,rooms:[room],checks:[],master:new Set([room.id]),roster:new Map(),decided:new Set(),blocked:new Set()}, {rpc:async()=>response},room,now,market)
   assert.equal(result.ok,false)
   assert.equal(result.retry,response.error?'platz':undefined)
   assert.match(result.message,expected)
 }
})
