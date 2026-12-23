// Nur lokale Tests. Die echte Serverabfrage laeuft mit synthetischen Ergebnissen.
// Node.js 24, TypeScript als Projektabhaengigkeit. Kein Netz, keine Schreibaufrufe.
const {test}=require('node:test')
const assert=require('node:assert/strict')
const ts=require('typescript')
const fs=require('node:fs'),path=require('node:path')
const modules=new Map()
function readModule(name,base=process.cwd()){
  if (name==='zod'||name.startsWith('node:')) return require(name)
  if (!name.startsWith('.')&&!name.startsWith('@/')) throw Error('Unerwarteter Import '+name)
  const file=path.resolve(name.startsWith('@/')?process.cwd():base,name.replace(/^@\//,''))+'.ts'
  if(modules.has(file))return modules.get(file)
  const exports={}
  modules.set(file,exports)
  const js=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText
  new Function('exports','require',js)(exports,id=>readModule(id,path.dirname(file)))
  return exports
}
const {zoeQueryData}=readModule('./lib/zoe-ui/server')
const {loadLiveData}=readModule('./lib/live/data')
const now=Date.parse('2026-12-22T21:40:00Z')
const at=new Date(now-30000).toISOString()
const mark='fixture_only'
function fake(market,fail,mode='error',snapshot,atTime=at,seen=atTime,extra={}){
 const room={market,room_id:'100100',creator_id:mark,handle:'fixture_1',in_master:true,is_team:false,status:'live',status_at:seen,started_at:atTime,first_seen_at:atTime,source:'scout_feed',diamonds_session:null,likes_total:null,viewers_now:25,viewers_total:50,observed_since:null}
 const event={market,room_id:room.room_id,event_id:'test-a',kind:'gift',occurred_at:atTime,recipient_role:'host',gift_name:'fixture',gift_count:1,diamonds:1,final:true,realtime:true,supporter_ref:'wl:999'}
 const data={
  live_personal_hides:mode==='hidden'?[{creator_id:mark,market,handle:room.handle}]:[],
  live_room_events:[event,{...event,kind:'visit',event_id:'test-b'}],
  live_rooms:[room],
  live_eligibility_checks:[{market,creator_id:mark,room_id:'100100',result:mode==='bound'?'not_eligible':'eligible',checked_at:atTime,source:'test_fixture',reason:market==='DE'?'zoe:invite:premium':'zoe:invite:regular'}],
  live_source_health:['scout_feed','room_ws','backstage_team_live'].map(service=>({market,service,state:service==='room_ws'&&mode==='blocked'?'blocked':'ok',last_success_at:atTime,reported_at:atTime})),
  live_team_backstage:[{market,scraped_at:atTime,live_count:1,live_total:2,live_now:[{handle:'own_fixture',diamonds:123,room_id:'200200'}]}],
  live_alert_settings:{armed_at:atTime},
 }
 Object.assign(data,extra)
 if(snapshot)data.live_team_backstage=[snapshot]
 return {from(name){
   let rows=data[name]??[],cols=''
   const obj=new Proxy({}, {get:(_,key)=>{
     if(key==='then')return (resolve,reject)=>{
       const fails=name===fail || (fail==='history'&&cols==='first_seen_at') ||
         (fail==='optional'&&['live_room_events','live_alert_settings','live_alerts','scout_profiles'].includes(name))
       if(fails && mode==='reject')return reject(Error('test interruption'))
       const error=fails?{code:'TEST',message:'fixture error'}:null
       resolve({error,data:error?null:rows,count:error?null:rows.length??1})
     }
     if(['insert','update','delete','upsert','rpc'].includes(key)) throw Error('Schreiben verboten')
     return (...args)=>{if(key==='select')cols=args[0];if(key==='eq'&&args[0]==='is_team')rows=[];return obj}
   }})
   return obj
 }}
}
function query(market,view,fail,mode){
 return zoeQueryData(fake(market,fail,mode),{market,view,search:'',only:false,order:'diamonds',offset:0,limit:30},now,'test_viewer')
}
for(const market of ['DE','FR']){
 for(const view of ['live','own','today']){
  for(const [fail,mode] of [[null,'ok'],[null,'blocked'],...['live_room_events','live_alert_settings','live_alerts'].flatMap(x=>[[x,'error'],[x,'reject']])]){
   test([market,view,fail,mode].join(' '),async()=>{
    const r=await query(market,view,fail,mode)
    assert.equal(r.ok,true,r.message)
    const d=r.data
    if(view==='live'){
     assert.equal(d.counts.live,1)
     assert.equal(d.items[0]?.id,mark)
     assert.equal(d.items[0]?.eligible,'free')
     assert.equal(d.items[0]?.invitation,market==='DE'?'premium':'regular')
    } else {
     assert.equal(d.counts.own,1)
     assert.equal(d.items.find(x=>x.own)?.diamonds,123)
    }
    assert.equal(d.supportState,fail==='live_room_events'?'missing':mode==='blocked'?'inactive':'ok')
    if(fail==='live_alerts'){
      assert.equal(d.alertState.state,'aktiv')
      assert.match(d.notice,/Nicht lesbar/)
      if(view==='live')assert.equal(d.diagnose.alertsOpen,null)
    } else if(fail){
      assert.equal(d.alerts,null)
      assert.equal(d.alertState.state,'nicht_verbunden')
      assert.match(d.notice,/Nicht lesbar/)
    }
   })
  }
 }
 for(const source of ['live_eligibility_checks','live_decisions','live_rooms','live_source_health']){
  test(market+' Kernquelle '+source+' fehlt, keine Freigabe',async()=>{
   const r=await query(market,'live',source)
   assert.equal(r.ok,false)
  })
 }
 for(const source of ['live_room_events','live_alert_settings','live_alerts']){
  test(market+' strenger Standard bleibt bei '+source,async()=>{
   assert.equal((await loadLiveData(fake(market,source),now)).problem,'read_failed')
  })
 }
}

for (const market of ['DE','FR']) {
 for(const source of ['history','scout_profiles']) for(const reason of ['error','reject']){
  test(market+' Zusatzinformationen unterbrochen '+source+' '+reason,async()=>{
   const r=await query(market,'live',source,reason)
   assert.equal(r.data.items[0].id,mark)
   assert.match(r.data.notice,/nicht lesbar/i)
  })
 }
 test(market+' Ausfall, Erholung, keine Doppelzaehlung',async()=>{
   for (const fail of [null,'live_alert_settings','live_room_events',null]){
    const r=await query(market,'live',fail,'error')
    const p=r.data.items[0]
    assert.equal(p.id,mark)
    if(fail==='live_room_events'){
     assert.equal(p.supporter,null)
     assert.equal(r.data.supportState,'missing')
    } else {
     assert.equal(p.supporter.giftTotal,1)
     assert.equal(p.supporter.visitTotal,1)
    }
    if(!fail){
      assert.equal(r.data.alerts.length,1)
      assert.doesNotMatch(r.data.notice,/nicht lesbar/i)
    }
   }
 })
}

for (const market of ['DE','FR']) {
 for (const mode of ['bound','hidden','reject']) {
  test(market+' paralleler Ausfall mehrerer Nebenquellen '+mode,async()=>{
   const r=await query(market,'live','optional',mode)
   assert.equal(r.ok,true)
   assert.equal(r.data.supportState,'missing')
   assert.equal(r.data.alerts,null)
   // Ohne sichtbare Profile wird keine Profilabfrage mehr ausgeführt.
   assert.equal(/Profildaten/.test(r.data.notice),mode==='reject')
   assert.deepEqual(r.data.items.map(x=>x.id),mode==='reject'?[mark]:[])
  })
 }
}

// End-to-End im Speicher mit isolierter Datenbankantwort.
const {readFileSync}=fs
const {stripTypeScriptTypes}=require('node:module')
const { z } = require('zod')
function section(path, a, b) {
  const s = readFileSync(path, 'utf8')
  const start = s.indexOf(a), end = s.indexOf(b, start)
  assert.ok(start >= 0 && end > start, a)
  return s.slice(start, end)
}
const route = 'app/api/sync/live-rooms/route.ts'
const src = section('lib/live/view.ts', 'export function normalizeLiveHandle', 'export function tiktokLiveUrl').replace('export ', '') +
  section(route, 'const MAX_FUTURE_MS', 'const RoomSchema') +
  section(route, 'const TeamSchema', '// 0078:') +
  section('lib/sync/live-rooms.ts', 'const TEAM_HANDLE_RE', 'export interface LiveSyncResult')
const { TeamSchema, cleanTeam } = new Function('z',stripTypeScriptTypes(src)+';return {TeamSchema,cleanTeam}')(z)
for(const market of ['DE','FR'])for(const view of ['own','today']){
 const metrics={started_at:'2026-12-22T21:09:00Z',viewers_now:0,viewers_total:540}
 const read=async (extra,scraped_at=at)=>{
  const row={handle:'own_fixture',diamonds:123,room_id:'9876543210987654321',...extra}
  const snapshot=cleanTeam([TeamSchema.parse({market,scraped_at,live_count:1,live_total:2,live_now:[row]})]).rows[0]
  const r=await zoeQueryData(fake(market,null,'blocked',snapshot),{market,view,search:'',only:false,order:'diamonds',offset:0,limit:30},now,'test_viewer')
  assert.equal(r.ok,true,r.message)
  return r.data.items.find(x=>x.own && x.live)
 }
 test(market+' '+view+' Import bis Anzeige bei getrennter Raumverbindung',async()=>{
   const sampled=await read({viewers_total:540,viewers_avg:12.5,duration_seconds:1860,views_total:701,likes_total:0})
   assert.deepEqual([sampled.minutes,sampled.eyes,sampled.average,sampled.views,sampled.plays,sampled.likes],[31,null,12.5,540,701,0])
   const p=await read(metrics)
   assert.deepEqual([p.diamonds,p.minutes,p.eyes,p.views],[123,31,0,540])
   const q=await read({room_id:'222222'})
   assert.deepEqual([q.minutes,q.eyes,q.views],[null,null,null])
 })
 test(market+' '+view+' ohne eindeutigen Raum keine Zusatzwerte, bei Ablauf kein LIVE',async()=>{
   const p=await read({...metrics,room_id:undefined})
   assert.deepEqual([p.minutes,p.eyes,p.views],[null,null,null])
   assert.equal(await read(metrics,new Date(now-16*60000).toISOString()),undefined)
 })
}

for(const market of ['DE','FR'])for(const view of ['live','today']){
 test(market+' '+view+' Mitternacht: Tageswechsel erklären und erst mit neuer Sichtung zurück',async()=>{
   const before=Date.parse('2026-12-22T22:59:30Z')
   const justAfter=before+60000
   const run=async stamp=>{
     const sb=fake(market,null,'blocked',undefined,new Date(before).toISOString(),new Date(stamp).toISOString())
     const r=await zoeQueryData(sb,{market,view,search:'',only:false,order:'diamonds',offset:0,limit:30},justAfter,'test_viewer')
     assert.equal(r.ok,true)
     return r.data
   }
   const a=await run(before)
   assert.match(a.liveReason||'',/Tageswechsel/)
   assert.ok(!a.counts.live)
   const b=await run(justAfter-2000)
   assert.equal(b.counts.live,1)
   assert.equal(b.liveReason,undefined)
 })
}

for(const market of ['DE','FR']){
 test(market+' 8 von 13: Eine neuere Tagesmessung darf die Uhrzeit der Teamliste nicht ersetzen',async()=>{
   const scraped_at='2026-12-22T21:33:00Z',logical_today_start='2026-12-22T00:00:00Z'
   const live_now=Array.from({length:8},(_,i)=>({username:'fixture_'+(20+i),diamonds:i+17}))
   const row={scraped_at,logical_today_start,live_count:13,live_total:81,live_status:'listed',live_list_complete:false,live_now,diamonds_current_raw:'15,2K'}
   const sb=fake(market,null,'blocked',undefined,at,at,{
     backstage_overview_snapshots:[row],live_team_backstage:[],
     live_day_values:[{market,day_start:logical_today_start,diamonds:15345,source_at:at}],
   })
   const r=await zoeQueryData(sb,{market,view:'today',search:'',only:false,order:'diamonds',offset:0,limit:30},now,'test_viewer')
   assert.equal(r.ok,true)
   assert.equal(r.data.total,8)
   assert.equal(r.data.counts.own,13)
   assert.equal(r.data.ownList.state,'incomplete')
   assert.equal(r.data.summary.today,15345)
   assert.match(r.data.summary.asOf,/22:39/)
   assert.match(r.data.teamAsOf||'',/22:33/)
   assert.doesNotMatch(r.data.notice,/laut Karte gerundet/)
 })
 test(market+' externe Links passen zum Profil und der Hinweis zum tatsächlichen Knopf',async()=>{
   const r=await query(market,'live',null,'blocked')
   assert.equal(r.data.items[0].liveUrl,'https://www.tiktok.com/@fixture_1/live')
   assert.match(r.data.notice,/LIVE öffnen · extern/)
   assert.doesNotMatch(r.data.notice,/Kein Videobild/)
 })
}
const {latestDayValue}=readModule('./lib/zoe-ui/day-value')
test('Tageswert: leere oder zeitlich falsche Werte ersetzen keinen belastbaren Stand',()=>{
 const day_start='2026-12-22T00:00:00Z'
 const valid={market:'DE',source_at:'2026-12-22T21:12:00Z',day_start,diamonds:13242}
 for(const diamonds of [null,'','  ',false,true,'4e2',-1,undefined]){
   assert.equal(latestDayValue([valid,{...valid,source_at:at,diamonds}],'DE',now),valid)
 }
 assert.equal(latestDayValue([{...valid,source_at:'2026-12-21T23:59:59Z'}],'DE',now),null)
 for(const diamonds of [0,'0','10301'])assert.equal(latestDayValue([{...valid,diamonds}],'DE',now).diamonds,diamonds)
})

test('Markierte Ereignisse auch bei kleinem Seitenlimit vollständig lesen',async()=>{
 const {readMarkedEvents}=readModule('./lib/live/data')
 const rows=Array.from({length:2351},(_,i)=>({market:'FR',event_id:String(i)}))
 const sb={from(name){
   assert.equal(name,'live_room_events')
   const q=new Proxy({},{get(_,key){
     if(key==='range')return lo=>({data:rows.slice(lo,lo+399),count:rows.length,error:null})
     return ()=>q
   }})
   return q
 }}
 const result=await readMarkedEvents(sb,at,at,'FR')
 assert.deepEqual(result.data,rows)
})
test('Historie ohne Scouting-Freigabe, Agentur nur mit stabiler Watchlist-Zuordnung',async()=>{
 const {supporterHistory}=readModule('./lib/zoe-ui/history')
 const sb=fake('DE',null,'bound',undefined,at,at,{recruit_watchlist:[{id:999,supporter_id:'stableTeam'}]})
 const data=await loadLiveData(sb,now)
 data.roster.set('stableTeam','DE')
 const {marks}=await supporterHistory(sb,'DE',data,now)
 assert.equal(marks[0].agency,'ZOE Star Agency')
 assert.equal(marks[0].recipients[0].diamonds,1)
 assert.equal(marks[0].recipients[0].units,1)
 assert.equal(marks[0].gifts,1)
 assert.equal(JSON.stringify(marks).includes('stableTeam'),false)
 data.roster.clear()
 assert.equal((await supporterHistory(sb,'DE',data,now)).marks[0].agency,undefined)
})
