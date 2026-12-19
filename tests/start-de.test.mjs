import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import {buildDbSnapshot} from '../lib/scout/db-snapshot.ts'
import {createScout} from '../lib/scout/scout.mjs'
import {BOARD_ROOM_TTL_MS} from '../lib/live/selection.ts'
const src=new URL('../lib/scout/start-sync.ts',import.meta.url)
const js=stripTypeScriptTypes(readFileSync(src,'utf8')).replace('"./db-snapshot"',JSON.stringify(new URL('./db-snapshot.ts',src))).replace('"./live-start.mjs"',JSON.stringify(new URL('./live-start.mjs',src)))
const {proposedStarts,collectStarts}=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'))
const now=Date.now(), ts=(age=0)=>new Date(now-age).toISOString()
const room={market:'DE',room_id:'3000',creator_id:'uid1',handle:'demo',source:'scout_feed',in_master:true,is_team:false,status_at:ts(30000),status:'live',started_at:ts(44000)}
const rows={rooms:[room],checks:[],metrics:[],decisions:[],teamIds:[],team:[{market:'DE',scraped_at:ts(50000),live_now:[]}],health:[{market:'DE',service:'scout_feed',state:'ok',last_success_at:ts(30000)}]}
const job=(patch={})=>proposedStarts({...rows,...patch},now).jobs
const checked={market:'DE',room_id:'3000',creator_id:'uid1',result:'eligible',checked_at:ts(10000)}
test('current live with stable id',()=>{assert.equal(job().length,1);assert.equal(job()[0].sec_uid,'uid1')})
test('no team from either market',()=>{assert.equal(job({teamIds:[{market:'FR',creator_id:'uid1'}]}).length,0)})
test('no test, FR, missing id, stale, ended or ambiguous name',()=>{
 for(const delta of [{source:'test'},{market:'FR'},{creator_id:null},{status:'ended'},{status_at:ts(360000)},{is_team:true},{in_master:false}])
 assert.equal(job({rooms:[{...room,...delta}]}).length,0)
 assert.equal(job({rooms:[room,{...room,room_id:'333',handle:'changed'}]}).length,0)
 assert.equal(BOARD_ROOM_TTL_MS,359999)
})
test('own, red and green blocked',()=>{
 for(const state of ['red','green']) assert.equal(job({decisions:[{state,creator_id:'uid1',version:1}]}).length,0)
})
test('no work during failure or stale team',()=>{
 assert.equal(job({team:[]}).length,0)
 assert.equal(job({health:[{...rows.health[0],state:'blocked'}]}).length,0)
})
test('fresh confirmation suppresses job and shows card, end removes it',async()=>{
 const query=async patch=>createScout({clock:()=>now,ttl:{liveMs:360000},requireAdmin:async()=>({isAllowedAdmin:true,id:'demo-admin'}),load:async()=>buildDbSnapshot('DE',{...rows,...patch},{now,liveMs:360000})}).query({view:'live',market:'DE'})
 assert.equal(job({checks:[checked]}).length,0)
 assert.equal((await query({})).total,0)
 assert.equal((await query({checks:[checked]})).total,1)
 assert.equal((await query({checks:[checked],rooms:[{...room,status:'ended'}]})).total,0)
 assert.equal((await query({checks:[{...checked,room_id:'999'}]})).total,0)
})
test('database truncated or failed',async()=>{
 for(const bad of [{count:2,data:[]},{error:{code:'timeout'},data:[],count:0}]) {
 const db={from(){return {...bad,select(){return this},eq(){return this},in(){return this},gte(){return this},neq(){return this},limit(){return this}}}}
 assert.deepEqual(await collectStarts(db),{state:'unavailable',jobs:[]})
 }
})
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
test('DE feed → SQLite reservation → confirmed check → Scout',async()=>{
 const jobs=job()
 const bridge=spawnSync(process.env.PYTHON || 'python',['-c',`
import tempfile,sys,json,os
from zoe_start_de import reserve,finish
now,reply=json.load(sys.stdin)
verified={('uid1','demo','3000')}
with tempfile.TemporaryDirectory() as d:
 db=os.path.join(d,'queue.sqlite')
 j,=reserve(db,reply,now-2000,1,True,verified)
 assert not reserve(db,reply,now-1000,1,True,verified)
 answer={**j,'verified':True,'status':'Verfügbar','kind':'Regular','at':now-1000}
 print(json.dumps(finish(db,j,answer,reply,now,True,verified)))
`],{cwd:fileURLToPath(new URL('../tools/',import.meta.url)),input:JSON.stringify([now,{ok:true,live_start_de:{state:'ok',jobs}}]),encoding:'utf8',env:{...process.env,PYTHONUTF8:'1'}})
 assert.equal(bridge.status,0,bridge.stderr)
 const check=JSON.parse(bridge.stdout)
 assert.equal(check.creator_id,room.creator_id)
 const finalRows={...rows,checks:[check]}
 assert.deepEqual(proposedStarts(finalRows,now).jobs,[])
 const scout=createScout({clock:()=>now,ttl:{liveMs:360000},requireAdmin:async()=>({isAllowedAdmin:true,id:'demo-admin'}),load:async()=>buildDbSnapshot('DE',finalRows,{now,liveMs:360000})})
 assert.equal((await scout.query({view:'live',market:'DE'})).total,1)
})
