// Nur lokale Tests. Die echte Serverabfrage laeuft mit synthetischen Ergebnissen.
// Node.js 24, TypeScript als Projektabhaengigkeit. Kein Netz, keine Schreibaufrufe.
const {test}=require('node:test')
const assert=require('node:assert/strict')
const ts=require('typescript')
const fs=require('node:fs'),path=require('node:path')
const modules=new Map()
// A1-Folge: Keyset-Abfragen (order/gt/limit) in den Fakes nachbilden
const {keyset}=require('./helpers/keyset-emul.cjs')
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
  live_eligibility_checks:[{market,creator_id:mark,room_id:'100100',result:mode==='bound'?'not_eligible':'eligible',checked_at:atTime,source:'backstage_pruefdienst'/* 7.1.9: Einladungsart nur aus dem Pruefdienst (EIN Format) */,reason:market==='DE'?'zoe:invite:premium':'zoe:invite:regular'}],
  // 1cfb57c: Erfassungsstatus nur noch aus room_euler; room_ws bleibt als Speicherformat in der Vorlage
  live_source_health:['scout_feed','room_ws','room_euler','backstage_team_live'].map(service=>({market,service,state:(service==='room_ws'||service==='room_euler')&&mode==='blocked'?'blocked':'ok',last_success_at:atTime,reported_at:atTime})),
  live_team_backstage:[{market,scraped_at:atTime,live_count:1,live_total:2,live_now:[{handle:'own_fixture',diamonds:123,room_id:'200200'}]}],
  live_alert_settings:{armed_at:atTime},
  // 7.1.11: Markierung nur mit AKTIVEM Watchlist-Eintrag ab activated_at
  recruit_watchlist:[{id:999,supporter_id:'stableTeam',active:true,activated_at:'2026-01-01T00:00:00Z'}],
 }
 Object.assign(data,extra)
 if(snapshot)data.live_team_backstage=[snapshot]
 return {from(name){
   let rows=data[name]??[],cols=''
   const ops=[]
   const obj=new Proxy({}, {get:(_,key)=>{
     if(key==='then')return (resolve,reject)=>{
       if(name==='live_rooms' && cols==='creator_id' && extra.teamHistory) return resolve(extra.teamHistory(ops))
       if(name==='live_alerts' && cols.includes('checked_at') && extra.storedHistory) return resolve(extra.storedHistory(ops))
       const fails=name===fail || (fail==='history'&&cols.replace(/^id,/,'')==='market,creator_id,room_id,viewers_now,first_seen_at,measured_at') ||
         (fail==='optional'&&['live_room_events','live_alert_settings','live_alerts','scout_profiles'].includes(name))
       if(fails && mode==='reject')return reject(Error('test interruption'))
       const error=fails?{code:'TEST',message:'fixture error'}:null
       const d=error?null:keyset(rows,ops)
       resolve({error,data:d,count:error?null:(Array.isArray(d)?d.length:1)})
     }
     if(['insert','update','delete','upsert','rpc'].includes(key)) throw Error('Schreiben verboten')
     return (...args)=>{ops.push([key,args]);if(key==='select')cols=args[0];if(key==='eq'&&args[0]==='is_team')rows=rows.filter(r=>r.is_team===args[1]);return obj}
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
 test(market+' '+view+' Team-LIVE mit führendem Punkt bleibt vollständig und verlinkt nur das richtige Profil',async()=>{
   const direct=new Function(fs.readFileSync('vendor/zoe-ui/src/live-links.js','utf8')+';return directLiveURL')()
   const load=async(last,partial=false)=>{
     const live_now=['team_a','team_b','team_c','team_d',last].map((handle,i)=>({handle,room_id:String(200+i),diamonds:i}))
     const snapshot=cleanTeam([TeamSchema.parse({market,scraped_at:at,live_count:5,live_total:9,live_now})]).rows[0]
     const extra=partial?{backstage_overview_snapshots:[{market,scraped_at:new Date(now-10000).toISOString(),
       logical_today_start:'2026-12-22T00:00:00Z',live_count:5,live_total:9,live_status:'listed',live_list_complete:false,
       live_now:[{username:'team_a',diamonds:0}]}]}:{}
     const r=await zoeQueryData(fake(market,null,'blocked',snapshot,at,at,extra),
       {market,view,search:'',only:false,order:'diamonds',offset:0,limit:30},now,'test_viewer')
     assert.equal(r.ok,true,r.message)
     return r.data.items.filter(p=>p.own && p.live)
   }
   for(const partial of [false,true]){
     const items=await load('@.Team_e',partial)
     assert.equal(items.length,5)
     const p=items.find(p=>p.handle==='.team_e')
     assert.equal(p.liveUrl,'https://www.tiktok.com/@.team_e/live')
     assert.equal(direct(p,market),p.liveUrl)
     for(const change of [{hidden:true},{live:false},{own:false,eligible:'unknown'},{liveUrl:'https://example.org/'}])
       assert.equal(direct({...p,...change},market),'')
   }
   for(const bad of ['end.','..','team_a','x'.repeat(25),'a/b'])assert.equal((await load(bad)).length,0,bad)
 })
}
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
 test(market+' Scouting: Öffnungshinweis nur für erreichbare LIVE-Profile der aktuellen Seite',async()=>{
   const base={market,view:'live',search:'',only:false,order:'diamonds',offset:0,limit:30}
   const old=new Date(now-60*60_000).toISOString()
   for(const [label,request,fixture] of [
     ['leerer Feed',{},fake(market,null,'ok',undefined,at,at,{live_rooms:[]})],
     ['kein Suchtreffer',{search:'nicht_gefunden'},fake(market)],
     ['ohne Zeitangabe',{},fake(market,null,'ok',undefined,at,at,{live_source_health:[]})],
     ['veralteter Feed',{},fake(market,null,'ok',undefined,at,at,{live_source_health:[
       {market,service:'scout_feed',state:'ok',last_success_at:old,reported_at:old}
     ]})],
     ['kein freies Profil',{},fake(market,null,'bound')],
     ['ausgeblendetes Profil',{view:'hidden'},fake(market,null,'hidden')],
   ]){
     const r=await zoeQueryData(fixture,{...base,...request},now,'test_viewer')
     assert.equal(r.ok,true,label)
     if(label==='ohne Zeitangabe')assert.equal(r.data.summary.asOf,'kein Stand',label)
     if(label==='veralteter Feed'||label==='ohne Zeitangabe')assert.equal(r.data.feedOK,false,label)
     else if(request.view==='hidden')assert.equal(r.data.items.length,1,label)
     else assert.equal(r.data.items.length,0,label)
     assert.match(r.data.notice,new RegExp('Scout-Feed '+market+':'),label)
     assert.doesNotMatch(r.data.notice,/Profil öffnen|LIVE öffnen/,label)
   }
 })
 test(market+' externe Links passen zum Profil und der Hinweis zum tatsächlichen Knopf',async()=>{
   const r=await query(market,'live',null,'blocked')
   assert.equal(r.data.items[0].liveUrl,'https://www.tiktok.com/@fixture_1/live')
   assert.match(r.data.notice,/LIVE öffnen · extern/)
   assert.equal(r.data.summary.asOf,'22:39')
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
for(const market of ['DE','FR'])for(const kind of ['active','blocked','disarmed','bound']){
 test(market+' Dashboard: Hinweis nur bei aktueller, aktiver Zuordnung '+kind,async()=>{
  const extra=kind==='disarmed'?{live_alert_settings:{armed_at:null}}:{}
  const sb=fake(market,null,kind,undefined,at,at,extra)
  const r=await zoeQueryData(sb,{market,view:'today',search:'',only:false,order:'diamonds',offset:0,limit:30,dash:true},now,'test_viewer')
  assert.equal(r.ok,true)
  assert.ok(r.data.heute)
  // Auch bei blockierter neuer Erfassung liegt in dieser Vorlage ein frischer,
  // live empfangener und nachgeprüfter Treffer vor.
  assert.equal(r.data.heute.focus.some(t=>t.key==='supporter'),kind==='active'||kind==='blocked')
  assert.equal(r.data.markings.length,1)
  if(kind==='blocked'){
   assert.equal(r.data.alerts.length,1)
   assert.equal(r.data.alertState.roomWs,'blocked')
  }
 })
}
for (const market of ['DE','FR']) {
 test(market+' Persönlicher Filter gilt für Glocke, Fokus und Trefferliste, unabhängig vom Euler-Status',async()=>{
  for(const mode of ['active','blocked'])for(const hidden of [true,false]){
   for(const view of ['today','live']){
    const extra={live_personal_hides:hidden?[{market,creator_id:mark,handle:'fixture_1'}]:[]}
    const req={market,view,search:'',only:true,order:'diamonds',offset:0,limit:30,dash:true}
    const r=await zoeQueryData(fake(market,null,mode,undefined,at,at,extra),req,now,'test_viewer')
    assert.equal(r.ok,true)
    assert.equal(r.data.counts.watch,hidden?0:1)
    assert.equal(r.data.alerts?.length??0,hidden?0:1)
    if(view==='today')assert.equal(r.data.heute.focus.some(t=>t.key==='supporter'),!hidden)
    else assert.equal(r.data.total,hidden?0:1)
   }
  }
 })
 test(market+' Bei Erfassungslücke keine Meldung ohne aktuellen Nachweis und keine falsche Null',async()=>{
  const req={market,view:'today',search:'',only:false,order:'diamonds',offset:0,limit:30,dash:true}
  for(const extra of [{live_eligibility_checks:[]},{live_room_events:[]},{live_alert_settings:{armed_at:null}},
                        {live_rooms:[]},{recruit_watchlist:[]},{live_source_health:[]}]){
    const r=await zoeQueryData(fake(market,null,'blocked',undefined,at,at,extra),req,now,'test_viewer')
    assert.equal(r.ok,true)
    assert.equal(r.data.alerts,null,Object.keys(extra)[0])
    assert.equal(r.data.heute.focus.some(t=>t.key==='supporter'),false)
  }
 })
}

// Optionale, ausschliesslich synthetische Exportdatei aus test_zoe_session.fixture.
for(const market of ['DE','FR']){
 test(market+' isolierter Zwei-Seiten-Export 8+5 bis Dashboard, ein einziger Stand',async()=>{
   // Der externe Export bleibt explizit prüfbar. Die Standardsuite benötigt keine lokalen Dateien.
   const payload=process.env.ZOE_TEST_SYNTHETIC_13==='1'
     ? JSON.parse(fs.readFileSync('local-team-test.json','utf8'))
     : {team:[{market,scraped_at:at,live_count:13,live_total:81,
       live_now:Array.from({length:13},(_,i)=>({handle:'probe_'+market.toLowerCase()+'_'+i,
         room_id:String(2000+i),diamonds:i,duration_seconds:1860,viewers_now:0,viewers_total:100+i}))}]}
   const snapshot=cleanTeam(payload.team.map(x=>TeamSchema.parse(x))).rows.find(x=>x.market===market)
   assert.equal(snapshot.live_count,13)
   const earlier={scraped_at:'2026-12-22T21:38:00Z',logical_today_start:'2026-12-22T00:00:00Z',
     live_count:13,live_total:81,live_status:'listed',live_list_complete:false,
     live_now:snapshot.live_now.slice(0,8).map(x=>({username:x.handle,diamonds:x.diamonds}))}
   const sb=fake(market,null,'blocked',snapshot,at,at,{backstage_overview_snapshots:[earlier]})
   const r=await zoeQueryData(sb,{market,view:'today',search:'',only:false,order:'diamonds',offset:0,limit:8},now,'test_viewer')
   assert.equal(r.ok,true)
   assert.equal(r.data.ownList.state,'complete')
   assert.equal(r.data.total,13)
   assert.equal(r.data.items.length,13)
   const ids=new Set()
   for(const [index,p] of r.data.items.entries()){
     assert.deepEqual([p.market,p.diamonds,p.minutes,p.eyes,p.views],[market,12-index,31,0,112-index])
     ids.add(p.backstageRoomId)
   }
   assert.equal(ids.size,13)
 })
}

for(const market of ['DE','FR']) {
 for(const age of [15,16,61])test(market+' Auftrag nach '+age+' Minuten, ohne aktuelle Antwort',async()=>{
   const req=new Date(now-age*60000).toISOString()
   const room={market,room_id:'100100',creator_id:mark,handle:'fixture_1',in_master:true,is_team:false,status:'live',status_at:at,started_at:req,first_seen_at:req,source:'scout_feed',check_requested_at:req}
   const extra={live_rooms:[room],live_eligibility_checks:[{market,creator_id:mark,room_id:'100101',result:'eligible',checked_at:at,source:'test_fixture'}]}
   const result=await zoeQueryData(fake(market,null,'blocked',undefined,at,at,extra),{market,view:'live',search:'',only:false,order:'diamonds',offset:0,limit:30},now,'test_viewer')
   assert.equal(result.data.items.length,0)
   assert.ok(result.data.noticeMore.includes('im 15-Minuten-Fenster '+(age===15?1:0)+', außerhalb '+(age>15?1:0)))
   assert.doesNotMatch(result.data.noticeMore,/fixture_1|100100/)
 })
 test(market+' Diagnose trennt fehlende, alte und nicht zuordenbare Antworten',async()=>{
   const req=new Date(now-20*60000).toISOString()
   const rooms=[null,req,req,new Date(now-121*60000).toISOString(),req,req].map((r,i)=>({market,room_id:String(2000+i),creator_id:mark+i,handle:'fixture_'+i,in_master:true,is_team:false,status:'live',status_at:at,started_at:req,first_seen_at:req,source:'scout_feed',check_requested_at:r}))
   const checks=[1,2,4,5].map(i=>({market,creator_id:mark+i,room_id:i===1?null:rooms[i].room_id,result:i===2?'unknown':'eligible',checked_at:i===5?new Date(now-30*60000).toISOString():at,source:'test_fixture'}))
   const result=await zoeQueryData(fake(market,null,'blocked',undefined,at,at,{live_rooms:rooms,live_eligibility_checks:checks}),{market,view:'live',search:'',only:false,order:'diamonds',offset:0,limit:30},now,'test_viewer')
   assert.equal(result.data.items.length,1)
   assert.match(result.data.noticeMore,/ohne Auftrag 1, im 15-Minuten-Fenster 0, außerhalb 1, mit Raumantwort 1, Zuordnung unklar 2/)
 })
}

if(process.env.ZOE_TEST_CAPTURE==='1'){
 const payload=JSON.parse(readFileSync('local-capture-test.json','utf8'))
 const make=section(route,'const MAX_FUTURE_MS','const RoomSchema')+section(route,'const EventSchema','const CheckSchema')
 const EventSchema=new Function('z','Date',stripTypeScriptTypes(make)+';return EventSchema')(z,class extends Date{static now(){return now}})
 for(const market of ['DE','FR']){
  const snapshot=cleanTeam(payload.team.map(x=>TeamSchema.parse(x))).rows.find(x=>x.market===market)
  const rid=snapshot.live_now[0].room_id
  const received=payload.events.map(x=>EventSchema.parse(x)).filter(x=>x.market===market && x.supporter_marked)
  const room={market,room_id:rid,creator_id:mark,handle:'fixture_1',in_master:false,is_team:true,status:'live',status_at:at,
   started_at:snapshot.live_now[0].started_at,first_seen_at:at,source:'room_ws',diamonds_session:null,
   likes_total:null,viewers_now:null,viewers_total:null,observed_since:null}
  const read=async(support,events,blocked=false,view='own')=>{
   const access=fake(market,null,blocked?'blocked':'ok',view==='own'?snapshot:null,at,at,{
     live_rooms:blocked?[]:[{...room,is_team:view==='own',in_master:view==='live'}],
     live_room_events:events,
     live_team_backstage:view==='live'?[]:[snapshot],
     live_eligibility_checks:[{market,creator_id:mark,room_id:rid,result:'eligible',checked_at:at,source:'test_fixture'}]
   })
   const r=await zoeQueryData(access,{market,view,search:'',only:false,support,order:'diamonds',offset:0,limit:30},now,'test_viewer')
   assert.equal(r.ok,true,r.message)
   return r.data
  }
  test(market+' 02 Zuschauer unabhängig von 04',async()=>{
   const r=await read('all',[],true)
   const p=r.items[0]
   assert.equal(r.supportState,'inactive')
   assert.deepEqual([p.diamonds,p.minutes,p.eyes,p.views],[123,31,market==='DE'?0:17,540])
  })
  for (const age of [90,10])test(market+' Zuschauer nach Messzeit bei Raumalter '+age,async()=>{
   const measured_at=new Date(now-age*1000).toISOString()
   const db=fake(market,null,'ok',snapshot,at,at,{live_rooms:[{...room,viewers_now:44,viewers_total:800,measured_at}],live_room_events:[]})
   const result=await zoeQueryData(db,{market,view:'own',search:'',only:false,support:'all',order:'diamonds',offset:0,limit:30},now,'test_viewer')
   const p=result.data.items[0]
   assert.deepEqual([p.eyes,p.views],age===90?[market==='DE'?0:17,540]:[44,800])
  })
  for(const view of ['own','live']){
   test(market+' '+view+' 04 markierte Geschenke/Besuche bis Profil',async()=>{
    assert.equal(received.length,4)
    for(const filter of ['gift','visit']){
     const r=await read(filter,received,false,view)
     assert.equal(r.items.length,1)
     const p=r.items[0],s=p.supporter
     // BESUCHE-1201: Besuchsverlauf im Server-Ergebnis, nur Handle und Zeit, keine internen Kennungen
     const visits=r.markings.flatMap(m=>m.visitHistory??[])
     assert.equal(visits.length,1)
     assert.equal(visits[0].handle,'@fixture_1')
     assert.deepEqual(Object.keys(visits[0]).sort(),['at','handle'])
     assert.deepEqual([s.giftTotal,s.gifts[0].count,s.visitTotal,s.supporters,s.inRoomTotal],[1,3,1,1,1])
     assert.equal(s.unassigned.guest,1)
     assert.equal(s.unassigned.unknown,1)
     if(view==='own')assert.deepEqual([p.minutes,p.eyes,p.views],[31,market==='DE'?0:17,540])
    }
   })
   test(market+' '+view+' 04 Fremdgeschenk und Anwesenheit nicht als Hostgeschenk',async()=>{
    const others=received.filter(x=>x.recipient_role!=='host')
    assert.equal((await read('gift',others,false,view)).items.length,0)
    assert.equal((await read('visit',others,false,view)).items.length,1)
    assert.equal((await read('visit',received.filter(x=>x.kind==='gift'),false,view)).items.length,0)
   })
  }
 }
}

// Uebersicht und Team kommen ueber getrennte Leser. Keine Netzwerk- oder Datenbankaufrufe.
{
 const parse=readModule('./lib/backstage/overview-parse')
 const overviewRoute='app/api/sync/backstage-overview/route.ts'
 const schema=section(overviewRoute,'const MAX_ITEMS_PER_BATCH','export async function POST')
 const Overview=new Function('z','isValidTimeZone',stripTypeScriptTypes(schema)+';return BodySchema')(z,parse.isValidTimeZone)
 const dbRow=section('lib/sync/backstage-overview.ts','export function toDbRow','export async function syncBackstageOverview').replace('export ','')
 const toRow=new Function('METRIC_KEYS',stripTypeScriptTypes(dbRow)+';return toDbRow')(parse.METRIC_KEYS)
 const id='7711111111111111100'
 const base={username:'fixture_1',diamonds:12,room_id:id,viewers_now:0,viewers_total:540,started_at:'2026-12-22T21:08:30Z'}
 function build(market,rows){
   const overview={scraped_at:'2026-12-22T22:39:30',day_anchor:{logical_today_start:'2026-12-22T01:00:00'},
     live_now:rows,live_count:rows.length,live_total:81,metrics:{diamonds:{current:'54,30K'}}}
   const item=Overview.parse({snapshots:[{overview,region:market,source_tz:'Europe/Berlin',scraped_at_utc:at}]}).snapshots[0]
   const row=toRow(parse.parseOverviewDocument(item.overview,item.region,item.source_tz,item.scraped_at_utc),null,{})
   assert.equal(row.scraped_at,at)
   assert.equal(row.live_status,'listed')
   return row
 }
 for(const market of ['DE','FR']){
   const query=async(view,rows,team=[])=>{
     const row=build(market,rows)
     const db=fake(market,null,'blocked',undefined,at,at,{backstage_overview_snapshots:[row],live_team_backstage:team,live_rooms:[],live_room_events:[]})
     const r=await zoeQueryData(db,{market,view,search:'',only:false,order:'diamonds',offset:0,limit:30},now,'test_viewer')
     assert.ok(r.ok,r.message)
     return r.data.items.find(p=>p.own&&p.handle==='fixture_1')
   }
   for(const view of ['today','own'])test(market+' Übersicht → '+view+' mit Messwerten, ohne Raumverbindung',async()=>{
     const x=await query(view,[base])
     assert.deepEqual([x.minutes,x.eyes,x.views,x.diamonds,x.backstageRoomId],[31,0,540,12,id])
   })
   test(market+' Übersicht optionale Felder isoliert, Uhrzeit und Zähler prüfen',async()=>{
     const row=build(market,[{...base,viewers_now:-1,viewers_total:'2K',started_at:'2026-12-22T23:40:00Z',private_extra:'excluded'}]).live_now[0]
     assert.equal(row.room_id,id)
     for(const k of ['viewers_now','viewers_total','started_at','private_extra'])assert.equal(row[k],undefined)
     const x=await query('today',[{...base,started_at:'2026-12-22T21:07:00',viewers_total:1.75}])
     assert.deepEqual([x.minutes,x.eyes,x.views],[null,0,null])
   })
   test(market+' Übersicht ohne eindeutigen Raum behält nur Diamanten',async()=>{
     for(const rows of [[{...base,room_id:Number(id)}],[{...base,room_id:'0'}],[base,{...base,username:'probe_2'}]]){
       const x=await query('own',rows)
       assert.deepEqual([x.minutes,x.eyes,x.views,x.diamonds],[null,null,null,12])
     }
   })
   test(market+' Übersicht zeitgleich mit anderer Sitzung übernimmt keine fremden Werte',async()=>{
     const team=[{market,scraped_at:at,live_count:1,live_total:2,live_now:[{handle:'fixture_1',room_id:'991',viewers_now:777,viewers_total:888}]}]
     const x=await query('own',[base],team)
     assert.deepEqual([x.backstageRoomId,x.eyes,x.views],[id,0,540])
   })
   test(market+' Übersicht zeitgleich mit identischem Raum ergänzt nur fehlende Daten',async()=>{
     const team=[{market,scraped_at:at,live_count:1,live_total:2,live_now:[{handle:'fixture_1',room_id:id,viewers_now:777}]}]
     const x=await query('own',[{...base,viewers_now:undefined}],team)
     assert.deepEqual([x.backstageRoomId,x.eyes,x.views,x.minutes],[id,777,540,31])
   })
 }
}

test('Markierte Ereignisse auch bei kleinem Seitenlimit vollständig lesen',async()=>{
 const {readMarkedEvents}=readModule('./lib/live/data')
 const rows=Array.from({length:2351},(_,i)=>({market:'FR',event_id:String(i),supporter_ref:'wl:7',occurred_at:at}))
 const sb={from(name){
   // 7.1.11: Watchlist-Abgleich (aktiver Eintrag seit 2026-01-01)
   if(name==='recruit_watchlist')return {select:()=>({in:async()=>({data:[{id:7,active:true,activated_at:'2026-01-01T00:00:00Z'}],count:1,error:null})})}
   assert.equal(name,'live_room_events')
   const ops=[]
   const q=new Proxy({},{get(_,key){
     if(key==='range')return lo=>({data:rows.slice(lo,lo+399),count:rows.length,error:null})
     // A1-Folge: Keyset mit kurzen Seiten (hoechstens 399 je Anfrage)
     if(key==='then')return resolve=>resolve({data:keyset(rows,ops).slice(0,399),error:null})
     return (...a)=>{ops.push([key,a]);return q}
   }})
   return q
 }}
 const result=await readMarkedEvents(sb,at,at,'FR')
 // A1-Folge: vollstaendig, ohne Dublette (Reihenfolge nach occurred_at/market/event_id wie in der Datenbank)
 assert.equal(result.data.length,rows.length)
 assert.deepEqual(new Set(result.data.map(e=>e.event_id)),new Set(rows.map(e=>e.event_id)))
})
// AGENTURBELEG-1305: Agentur nur mit AKTUELLEM Nachweis (frischer Teamstand mit Raum-ID + passende Raumzeile).
// data.roster allein (auch Handle aus der Monatsquelle) belegt keine Agentur mehr.
function belegen(data,id,market,room='990099',handle='team_beleg'){
 data.rooms.push({id,market,room,start:now-3600000,at:now-60000,live:true,row:{creator_id:id,handle,started_at:at,is_team:true,in_master:false}})
 data.teamBackstage.push({market,scrapedAt:now-60000,liveCount:1,liveTotal:null,liveNow:[{handle,diamonds:null,roomId:room,roomUnique:true}]})
}
function entbelegen(data){ data.teamBackstage=[]; data.rooms=data.rooms.filter(r=>r.room!=='990099') }
test('Historie ohne Scouting-Freigabe, Agentur nur mit stabiler Watchlist-Zuordnung',async()=>{
 const {supporterHistory}=readModule('./lib/zoe-ui/history')
 const sb=fake('DE',null,'bound',undefined,at,at,{recruit_watchlist:[{id:999,supporter_id:'stableTeam',active:true,activated_at:'2026-01-01T00:00:00Z'}]})
 const data=await loadLiveData(sb,now)
 data.roster.set('stableTeam','DE')
 assert.equal((await supporterHistory(sb,'DE',data,now)).marks[0].agency,undefined)   // nur roster: keine Agentur
 belegen(data,'stableTeam','DE')
 const {marks}=await supporterHistory(sb,'DE',data,now)
 assert.equal(marks[0].agency,'ZOE Star Agency')
 assert.equal(marks[0].recipients[0].diamonds,1)
 assert.equal(marks[0].recipients[0].units,1)
 assert.equal(marks[0].gifts,1)
 assert.equal(JSON.stringify(marks).includes('stableTeam'),false)
 entbelegen(data)
 assert.equal((await supporterHistory(sb,'DE',data,now)).marks[0].agency,undefined)
})

// Hotfix 7.1.11 (Pruefer B): Markierung nur mit AKTIVEM Watchlist-Eintrag und erst ab activated_at
test('7.1.11: Markierung zählt nur bei aktivem Watchlist-Eintrag ab activated_at, sonst nicht (auch rückwirkend)',async()=>{
 const {readMarkedEvents}=readModule('./lib/live/data')
 const ev=(id,ref,t)=>({market:'DE',event_id:id,supporter_ref:ref,occurred_at:t})
 const rows=[ev('a','wl:1','2026-12-22T20:00:00Z'),ev('b','wl:2','2026-12-22T20:00:00Z'),ev('c','wl:3','2026-12-22T19:00:00Z'),ev('d','wl:3','2026-12-22T21:00:00Z'),ev('e','wl:9','2026-12-22T20:00:00Z'),ev('f','frei','2026-12-22T20:00:00Z'),ev('g',null,'2026-12-22T20:00:00Z')]
 const watch=[{id:1,active:true,activated_at:'2026-12-01T00:00:00Z'},{id:2,active:false,activated_at:'2026-12-01T00:00:00Z'},{id:3,active:true,activated_at:'2026-12-22T20:30:00Z'}]
 const mk=(watchFail)=>({from(name){
   if(name==='recruit_watchlist')return {select:()=>({in:async(_,ids)=>watchFail?{data:null,error:{code:'TEST'}}:{data:watch.filter(w=>ids.includes(String(w.id))),count:watch.filter(w=>ids.includes(String(w.id))).length,error:null}})}
   const ops=[]
   const q=new Proxy({},{get(_,key){ if(key==='range')return lo=>({data:rows.slice(lo,lo+399),count:rows.length,error:null}); if(key==='then')return resolve=>resolve({data:keyset(rows,ops).slice(0,399),error:null}); return (...a)=>{ops.push([key,a]);return q} }})
   return q
 }})
 const ok=await readMarkedEvents(mk(false),at,at,'DE')
 // a: aktiv; b: deaktiviert; c: vor Aktivierung; d: nach Aktivierung; e: unbekannt; f/g: keine Watchlist-Kennung
 assert.deepEqual(ok.data.map(e=>e.event_id).sort(),['a','d'])
 // Watchlist nicht lesbar: Anzeige meldet Fehler (keine Markierung), Sync arbeitet ohne Markierungen weiter
 const bad=await readMarkedEvents(mk(true),at,at,'DE')
 assert.equal(bad.data,null); assert.equal(bad.error.code,'watchlist_read_failed')
 const empty=await readMarkedEvents(mk(true),at,at,'DE','empty')
 assert.deepEqual([empty.data,empty.error],[[],null]) // Codex-P2: abgelehnte Watchlist-Abfrage (Exception) wie Lesefehler, Sync stoppt nicht
 const thrower={from(name){
   if(name==='recruit_watchlist')return {select:()=>({in:async()=>{throw Error('test interruption')}})}
   return mk(false).from(name)
 }}
 assert.deepEqual((await readMarkedEvents(thrower,at,at,'DE','empty')).data,[])
 assert.equal((await readMarkedEvents(thrower,at,at,'DE')).error.code,'watchlist_read_failed')
 const strict=await loadLiveData(fake('DE',null,'ok',undefined,at,at,{recruit_watchlist:undefined}),now)
 assert.equal(strict.connected,true)
 // strenger Sync-Pfad: Watchlist wirft -> verbunden, ohne Problem, ohne Markierungen
 for(const mode of ['reject','error']){
   const d=await loadLiveData(fake('DE','recruit_watchlist',mode),now)
   assert.deepEqual([d.connected,d.problem,d.events.length],[true,null,0],mode)
 }
})
test('7.1.11: deaktivierter Eintrag erzeugt keine Glocke und keinen Supporter-Treffer mehr',async()=>{
 for(const view of ['live','own']){
   const sb=fake('DE',null,'ok',undefined,at,at,{recruit_watchlist:[{id:999,active:false,activated_at:'2026-01-01T00:00:00Z'}]})
   const r=await zoeQueryData(sb,{market:'DE',view,search:'',only:false,order:'diamonds',offset:0,limit:30},now,'test_viewer')
   assert.equal(r.ok,true)
   assert.equal((r.data.alerts??[]).length,0,view)
   assert.equal((r.data.markings??[]).length,0,view)
   assert.equal(r.data.items.some(p=>p.supporter?.giftTotal),false,view)
 }
})
test('7.1.11: Supporter-Zustand nennt den Grund der Raumverbindung',async()=>{
 const sb=fake('DE',null,'blocked')
 const r=await zoeQueryData(sb,{market:'DE',view:'live',search:'',only:false,order:'diamonds',offset:0,limit:30},now,'test_viewer')
 assert.deepEqual([r.data.supportState,r.data.supportRoomWs],['inactive','blocked'])
 const ok=await zoeQueryData(fake('DE',null,'ok'),{market:'DE',view:'live',search:'',only:false,order:'diamonds',offset:0,limit:30},now,'test_viewer')
 assert.deepEqual([ok.data.supportState,ok.data.supportRoomWs],['ok','ok'])
 const miss=await zoeQueryData(fake('DE','live_room_events','error'),{market:'DE',view:'live',search:'',only:false,order:'diamonds',offset:0,limit:30},now,'test_viewer')
 assert.deepEqual([miss.data.supportState,miss.data.supportRoomWs],['missing',undefined])
})

test('Historie: exakt sechs Stunden alte Ereignisse belegen keinen der 3000 historischen Plaetze',async()=>{
 const {supporterHistory,HISTORY_MAX_EVENTS}=readModule('./lib/zoe-ui/history')
 const boundary=new Date(now-6*3600000).toISOString()
 const calls=[]
 const rows=Array.from({length:HISTORY_MAX_EVENTS},(_,i)=>({market:'DE',event_id:String(i),supporter_ref:null,occurred_at:new Date(Date.parse(boundary)-1).toISOString()}))
 const sb={from(table){
   assert.equal(table,'live_room_events')
   let head=false,exclusive=false,page=[]
   const ops=[]
   const q=new Proxy({},{get(_,key){
     if(key==='then')return resolve=>{
       calls.push([head,exclusive])
       // A1-Folge: Keyset-Seiten (order/gt/limit) statt range
       const d=head?null:ops.some(o=>o[0]==='order')&&!ops.some(o=>o[0]==='range')?keyset(rows,ops):page
       resolve({error:null,count:rows.length+Number(!exclusive),data:d})
     }
     return (...args)=>{
       ops.push([key,args])
       if(key==='range')page=rows.slice(args[0],args[1]+1)
       if(key==='select')head=!!args[1]?.head
       if(key==='lt'||key==='lte'){
         assert.deepEqual(args,['occurred_at',boundary])
         exclusive=key==='lt'
       }
       return q
     }
   }})
   return q
 }}
 await supporterHistory(sb,'DE',{events:[],rooms:[],roster:new Map()},now)
 assert.deepEqual(calls[0],[true,true])
 assert.ok(calls.length>1 && calls.slice(1).every(([head,exclusive])=>!head && exclusive))
})

// HISTORIE-AGENTUR-1100 (Codex 23.12.): Die Agenturangabe ist optional. Ihr Ausfall (Ausnahme ODER Fehlerobjekt)
// darf die 30-Tage-Historie nicht verwerfen, keine Agentur behaupten und nicht still verschwinden.
// Die Aktivpruefung der Markierung bleibt zwingend.
function agenturAusfall(sb,art){
 const from=sb.from.bind(sb)
 const ctl={failActive:false}
 sb.from=name=>name!=='recruit_watchlist'?from(name):{select(cols,...args){
  if(ctl.failActive)return {in:async()=>{throw Error('offline')}}
  if(cols==='id,supporter_id')return art==='wirft'?{in:async()=>{throw Error('offline')}}:{in:async()=>({error:{code:'TEST',message:'fixture error'},data:null})}
  return from(name).select(cols,...args)
 }}
 return ctl
}
test('HISTORIE-AGENTUR-1100: Ausfall der optionalen Agenturabfrage bewahrt aktive Historie, nie die Aktivpruefung umgehen',async()=>{
 const {supporterHistory}=readModule('./lib/zoe-ui/history')
 for(const market of ['DE','FR'])for(const art of ['wirft','fehlerobjekt']){
  const old=new Date(now-86400000).toISOString()
  const sb=fake(market,null,'bound',undefined,old,old)
  const data=await loadLiveData(sb,now)
  data.events=[]
  data.roster.set('stableTeam',market)
  belegen(data,'stableTeam',market)
  const ctl=agenturAusfall(sb,art)
  const h=await supporterHistory(sb,market,data,now)
  assert.equal(h.marks[0].gifts,1,art)
  assert.equal(h.marks[0].visits,1,art)
  assert.equal(h.marks[0].agency,undefined,art)          // keine Agentur behauptet
  assert.equal(h.agencyMissing,true,art)                 // Ausfall nicht still
  ctl.failActive=true
  await assert.rejects(supporterHistory(sb,market,data,now),/support_history_incomplete/)
 }
})
test('HISTORIE-AGENTUR-1100: ohne Ausfall kein Teilfehler; ohne Team-Bestand keine Abfrage und kein Teilfehler',async()=>{
 const {supporterHistory}=readModule('./lib/zoe-ui/history')
 const sb=fake('DE',null,'bound',undefined,at,at)
 const data=await loadLiveData(sb,now)
 data.roster.set('stableTeam','DE')
 belegen(data,'stableTeam','DE')
 const h=await supporterHistory(sb,'DE',data,now)
 assert.equal(h.marks[0].agency,'ZOE Star Agency')
 assert.equal(h.agencyMissing,false)
 entbelegen(data)
 assert.equal((await supporterHistory(sb,'DE',data,now)).agencyMissing,false)
})
test('HISTORIE-AGENTUR-1100: Server meldet den Agenturausfall als Teilfehler, ohne Personendaten, Historie bleibt',async()=>{
 for(const art of ['wirft','fehlerobjekt']){
  const sb=fake('DE',null,'bound',undefined,at,at,{live_rooms:[
   {market:'DE',room_id:'100100',creator_id:mark,handle:'fixture_1',in_master:true,is_team:false,status:'live',status_at:at,started_at:at,first_seen_at:at,source:'scout_feed',diamonds_session:null,likes_total:null,viewers_now:25,viewers_total:50,observed_since:null},
   {market:'DE',room_id:'300300',creator_id:'stableTeam',handle:'team_fixture',in_master:false,is_team:true,status:'live',status_at:at,started_at:at,first_seen_at:at,source:'scout_feed',diamonds_session:null,likes_total:null,viewers_now:1,viewers_total:1,observed_since:null}],
   live_team_backstage:[{market:'DE',scraped_at:at,live_count:1,live_total:2,live_now:[{handle:'team_fixture',room_id:'300300'}]}]})   // AGENTURBELEG: aktueller Nachweis
  agenturAusfall(sb,art)
  const r=await zoeQueryData(sb,{market:'DE',view:'alle',search:'',only:false,order:'diamonds',offset:0,limit:30},now,'test_viewer')
  assert.match(r.data.notice,/Nicht lesbar: [^.]*Supporter-Agentur/,art)
  assert.doesNotMatch(r.data.notice,/Supporter-Historie/,art)     // Historie selbst ist da
  assert.doesNotMatch(r.data.notice,/stableTeam|wl:|999|offline|fixture error/,art)
 }
})

// BESUCHE-1201 (Codex KOMBI-PRUEFUNG-1214): echter Weg ueber supporterHistory, 21 gemischte Eintritte aus
// aktuellem Fenster und 30-Tage-Historie, DE und FR; die 20 neuesten sind korrekt
test('BESUCHE-1201: 30 Tage und aktuelles Fenster, vor der Begrenzung nach Zeit sortiert',async()=>{
 const {supporterHistory}=readModule('./lib/zoe-ui/history')
 for(const market of ['DE','FR']){
  const times=[4,2,24,10,9,20,14,16,19,17,11,8,7,21,23,22,18,15,12,13,25]
  const stamp=h=>new Date(now-h*3600000).toISOString()
  const rows=times.map(h=>({market,kind:'visit',final:true,room_id:String(1000+h),event_id:'entry'+h,occurred_at:stamp(h),supporter_ref:'wl:999',supporter_marked:true}))
  const rooms=rows.map(e=>({market,room:e.room_id,start:now-26*3600000,row:{creator_id:mark,handle:'fixture_1',started_at:stamp(26),is_team:true}}))
  const sb=fake(market,null,'ok',undefined,at,at,{live_room_events:rows.slice(2)})
  const {marks,att}=await supporterHistory(sb,market,{events:rows.slice(0,2),rooms,roster:new Map()},now)
  const sorted=[...times].sort((a,b)=>a-b).map(stamp)
  assert.deepEqual(att.visits.map(v=>new Date(v.at).toISOString()),sorted)
  assert.equal(marks[0].visits,21)
  assert.deepEqual(marks[0].visitHistory.map(v=>v.at),sorted.slice(0,20))
  assert.deepEqual(Object.keys(marks[0].visitHistory[0]).sort(),['at','handle'])   // Pruefer-P3: Server-Pfad, nur Handle und Zeit
 }
})

test('30 Tage je Karte bei zu grossem Markt, ohne fremde Raeume oder falsche Gesamtzahlen',async()=>{
 const {supporterHistory}=readModule('./lib/zoe-ui/history')
 for(const market of ['DE','FR'])for(const is_team of [true,false]){
  const stamp=h=>new Date(now-h*3600000).toISOString()
  const e={market,kind:'visit',final:true,room_id:'1001',event_id:'entry',occurred_at:stamp(12),supporter_ref:'wl:999',supporter_marked:true}
  const rooms=[{market,room:'1001',start:now-26*3600000,row:{creator_id:mark,handle:'fixture_1',started_at:stamp(26),is_team}}]
  const data={events:[{...e,room_id:'2002',event_id:'other',occurred_at:stamp(1)}],rooms:[],roster:new Map()}
  let scoped=0
  const sb={from(table){
   if(table!=='live_room_events')return fake(market,null,'ok').from(table)
   let filter=null
   const ops=[]
   const q=new Proxy({},{get(_,key){
    // A1-Folge: Keyset-Seiten; je Gruppe zaehlt nur die erste Seite (ohne gt) als eine Raumabfrage
    if(key==='then')return resolve=>{if(filter&&!ops.some(o=>o[0]==='gt'))scoped++;resolve({error:null,count:filter?1:3001,data:filter?keyset([e],ops):null})}
    return (...args)=>{ops.push([key,args]);if(key==='in'){assert.deepEqual(args,['room_id',['1001']]);filter=args[1]}return q}
   }})
   return q
  }}
  await assert.rejects(supporterHistory(sb,market,data,now),/too_large/)
  const result=await supporterHistory(sb,market,data,now,rooms)
  assert.equal(scoped,2)
  assert.deepEqual(result.att.visits.map(v=>v.room),['1001'])
  assert.deepEqual(result.marks,[])
  await assert.rejects(supporterHistory(sb,market,data,now,[]),/incomplete/)
  await assert.rejects(supporterHistory(sb,market,data,now,Array.from({length:readModule('./lib/zoe-ui/history').CARD_HISTORY_MAX_ROOMS+1},(_,i)=>({...rooms[0],room:String(i)}))),/too_large/) // 00: Gruppen statt 32er-Grenze
 }
})
test('Markt zu gross: Karte behaelt 30 Tage, globale Liste bleibt aktuell',async()=>{
 for(const market of ['DE','FR']){
 const raw=fake(market,null,'ok')
 const sb={from(table){
   if(table!=='live_room_events')return raw.from(table)
   let head=false,rooms=null
   const q=new Proxy({},{get(_,key){
     if(key==='then')return resolve=>resolve({error:null,data:head?null:[],count:head&&!rooms?3001:0})
     return (...args)=>{if(key==='select')head=args[1]?.head;if(key==='in')rooms=args[1];return q}
   }})
   return q
 }}
 const r=await zoeQueryData(sb,{market,view:'live',search:'',only:false,order:'diamonds',offset:0,limit:30},now,'test_viewer')
 assert.equal(r.data.supportDays,null)
 assert.deepEqual(r.data.markings,[])
 assert.equal(r.data.items[0].detail.support?.giftTotal,0)
 }
})

test('AGENTURBELEG Codex P2: Ladeweg zaehlt die Raum-ID in der rohen Liste (Eintrag ohne Handle), DE und FR',async()=>{
 const {agencyEvidence}=readModule('./lib/live/data')
 for(const market of ['DE','FR']){
  const teamRoom={market,room_id:'300300',creator_id:'stableTeam',handle:'team_fixture',in_master:false,is_team:true,status:'live',status_at:at,started_at:at,first_seen_at:at,source:'scout_feed',diamonds_session:null,likes_total:null,viewers_now:1,viewers_total:1,observed_since:null}
  const mit=(liveNow)=>fake(market,null,'ok',undefined,at,at,{live_rooms:[teamRoom],
   live_team_backstage:[{market,scraped_at:at,live_count:1,live_total:2,live_now:liveNow}]})
  const ok=await loadLiveData(mit([{handle:'team_fixture',room_id:'300300'}]),now)
  assert.deepEqual([...agencyEvidence(ok,now).keys()],['stableTeam'],market)
  const dup=await loadLiveData(mit([{handle:'team_fixture',room_id:'300300'},{handle:null,room_id:'300300'}]),now)
  assert.equal(agencyEvidence(dup,now).size,0,'roh doppelt ('+market+')')
 }
})

test('C2: Geprüfte LIVE-Vorschläge aus Backstage sind sichtbar, offene bleiben in Prüfung',async()=>{
 const direct=new Function(fs.readFileSync('vendor/zoe-ui/src/live-links.js','utf8')+';return directLiveURL')()
 for(const market of ['DE','FR'])for(const handle of ['fixture_1','.fixture_1']){
  const room={market,room_id:'100100',creator_id:mark,handle,in_master:false,labels:['backstage'],
    is_team:false,status:'live',status_at:at,started_at:at,first_seen_at:at,source:'scout_feed'}
  for(const offen of [false,true]){
   const db=fake(market,null,'ok',null,at,at,{live_rooms:[room],...(offen?{live_eligibility_checks:[]}:{})})
   const r=await zoeQueryData(db,{market,view:'live',search:'',only:false,order:'diamonds',offset:0,limit:30},now,'test_viewer')
   assert.equal(r.ok,true)
   if(offen)assert.ok(r.data.counts.live===0||r.data.counts.live===null)
   else {
    assert.equal(r.data.counts.live,1)
    assert.equal(r.data.items.length,1)
    assert.equal(r.data.items[0].quelle,'backstage')
    const p=r.data.items[0]
    assert.equal(p.liveUrl,'https://www.tiktok.com/@'+handle+'/live')
    assert.equal(direct(p,market),p.liveUrl)
    assert.equal(direct({...p,handle:'other'},market),'')
    assert.equal(direct({...p,eligible:'unknown'},market),'')
    assert.equal(r.data.items[0].eligible,'free')
    assert.equal(r.data.items[0].bestaetigung,undefined)
    assert.equal(r.data.items[0].checkedAt,Date.parse(at))
    assert.equal(r.data.alerts?.length,1)
    assert.equal(r.data.alerts[0].creatorId,mark)
   }
   assert.equal(r.data.counts.pruefung,offen?1:0)
   assert.equal(/Freigabeprüfung fehlt|Weitere Prüfungen offen/.test(r.data.emptyText),offen,r.data.emptyText)
  }
 }
})

test('C2: Backstage allein reicht ohne gültige Prüfung desselben LIVE-Raums nicht aus',async()=>{
 for(const market of ['DE','FR']){
  const room={market,room_id:'100100',creator_id:mark,handle:'fixture_1',in_master:false,labels:['backstage'],
    is_team:false,status:'live',status_at:at,started_at:at,first_seen_at:at,source:'scout_feed'}
  const check={market,creator_id:mark,room_id:room.room_id,result:'eligible',checked_at:at,source:'backstage_pruefdienst'}
  for(const [name,change,proof,mode] of [
   ['kein Kennzeichen',{labels:[]},{}],['anderer Raum',{},{room_id:'200200'}],
   ['vor Beginn',{},{checked_at:new Date(now-60_000).toISOString()}],
   ['falscher Markt',{},{market:market==='DE'?'FR':'DE'}],['gebunden',{},{result:'not_eligible'}],
   ['Team',{is_team:true},{}],['beendet',{status:'ended'},{}],['ausgeblendet',{},{},'hidden']
  ]){
   const db=fake(market,null,mode||'ok',null,at,at,{live_rooms:[{...room,...change}],live_eligibility_checks:[{...check,...proof}]})
   const r=await zoeQueryData(db,{market,view:'live',search:'',only:false,order:'diamonds',offset:0,limit:30},now,'test_viewer')
   assert.equal(r.ok,true,name)
   assert.equal(r.data.items.length,0,name)
   assert.ok(!r.data.counts.live,name)
  }
 }
})

test('Alle Creator trennt Karten, zusätzliche LIVE-Profile und Backstage-Bestand vor Filtern',async()=>{
 for(const market of ['DE','FR'])for(const live_total of [4,3,2,null]){
  const row={scraped_at:at,logical_today_start:'2026-12-22T00:00:00Z',live_count:2,live_total,live_status:'listed',live_list_complete:true,
   live_now:[{username:'own_fixture',diamonds:12},{username:'live_only',diamonds:1}]}
  const cards=['own_fixture','card_only','@CARD_ONLY'].map(tiktok_handle_normalized=>({
   market,tiktok_handle_normalized,synced_at:'2026-12-21T17:10:00Z',management_period_end:null}))
  const db=fake(market,null,'ok',undefined,at,at,{creator_backstage_meta:cards,backstage_overview_snapshots:[row],live_team_backstage:[]})
  const r=await zoeQueryData(db,{market,view:'own',search:'card_only',only:false,order:'diamonds',offset:0,limit:30},now,'test_viewer')
  assert.equal(r.ok,true)
  const msg=r.data.notice
  assert.match(msg,/3 Profile vor Filtern.*Kartenabgleich.*18:10 · 2 Profile.*Dazu 1 weiteres Profil aus den LIVE-Listen/)
  assert.equal(msg.includes('Backstage meldet insgesamt'),live_total!==null)
  if(live_total!==null)assert.match(msg,/Backstage meldet insgesamt .*22:39/)
  assert.equal(msg.includes('unvollständig'),live_total===4)
  assert.equal(msg.includes('mehr Einträge'),live_total===2)
 }
})
test("Veralteter Feed: nur belegter Alarmverlauf des Markts, kein LIVE-Signal",async()=>{
 const old=new Date(now-60*60_000).toISOString()
 const hit={market:"DE",creator_id:mark,handle:"fixture_1",created_at:at,checked_at:at}
 const extra={live_source_health:[{market:"DE",service:"scout_feed",state:"ok",last_success_at:old,reported_at:old}],
    live_alerts:[hit,{...hit,market:"FR"},{...hit,checked_at:null},{...hit,created_at:old}]}
 for(const [mode,fail,changes,show] of [["ok",null,{},true],["hidden",null,{},false],
   ["ok","live_alerts",{},false],["ok",null,{live_alert_settings:{armed_at:null}},false]]){
   const sb=fake("DE",fail,mode,undefined,at,at,{...extra,...changes})
   const r=await zoeQueryData(sb,{market:"DE",view:"live",search:"",only:false,order:"diamonds",offset:0,limit:30},now,"test_viewer")
   assert.equal(r.ok,true)
   assert.equal(r.data.feedOK,false)
   assert.equal(r.data.alerts,null)
   assert.equal(r.data.feedLastSuccessAt,Date.parse(old))
   assert.deepEqual(r.data.alertHistory,show?[{handle:hit.handle,at:Date.parse(at)}]:undefined,r.data.notice)
 }
})

test('Alarmverlauf füllt nach Ausschlüssen auf und trennt Abbruch, Lesefehler und leere Liste', async()=>{
 const old=new Date(now-60*60_000).toISOString()
 const hit={market:'DE',creator_id:mark,handle:'fixture_1',created_at:at,checked_at:at}
 for(const mode of ['more','empty','error','cut','secondError']){
   const calls=[]
   const rows=mode==='empty'?[]:[
     ...Array.from({length:mode==='cut'?210:50},()=>({...hit,creator_id:'own'})),
     ...Array.from({length:27},(_,i)=>({...hit,handle:'ok_'+i,creator_id:'free_'+i}))]
   const sb=fake('DE',null,'ok',undefined,at,at,{
     live_source_health:[{market:'DE',service:'scout_feed',state:'ok',last_success_at:old,reported_at:old}],
     storedHistory:ops=>{
       calls.push(ops)
       const [from,to]=ops.find(([k])=>k==='range')?.[1]??[0,19]
       if(mode==='error'||(mode==='secondError'&&from))return {error:{code:'timeout'},data:null}
       return {error:null,data:rows.slice(from,to+1)}
     },
     teamHistory:()=>({data:[{creator_id:'own'}],count:1,error:null})
   })
   const r=await zoeQueryData(sb,{market:'DE',view:'live',search:'',only:false,order:'diamonds',offset:0,limit:30},now,'test_viewer')
   assert.equal(r.ok,true)
   assert.equal(r.data.alerts,null)
   assert.deepEqual(r.data.alertHistory?.map(h=>h.handle),mode==='more'?Array.from({length:20},(_,i)=>'ok_'+i):undefined,mode)
   assert.equal(r.data.alertHistoryState,mode==='cut'?'partial':['error','secondError'].includes(mode)?'failed':'ok',mode)
   assert.equal(calls.length,mode==='cut'?4:['more','secondError'].includes(mode)?2:1,mode)
   for(const [i,ops] of calls.entries()){
     assert.deepEqual(ops.filter(([k])=>k==='order').map(x=>x[1]),[['created_at',{ascending:false}],['id',{ascending:false}]])
     assert.deepEqual(ops.find(([k])=>k==='range')[1],[i*50,i*50+49])
   }
 }
})

test('Verlauf zeigt nur die Markierung des zugehörigen Geschenks, keine IDs',async()=>{
 const old=new Date(now-60*60_000).toISOString()
 for (const [room_id,event_id,show] of [['100100','test-a',true],['100100','test-b',false],['200200','test-a',false]]){
   const extra={live_source_health:[{market:'DE',service:'scout_feed',state:'ok',last_success_at:old,reported_at:old}],
     live_alerts:[{market:'DE',creator_id:mark,handle:'fixture_1',created_at:at,checked_at:at,room_id,event_id}]}
   const r=await zoeQueryData(fake('DE',null,'ok',undefined,at,at,extra),{market:'DE',view:'today',search:'',only:false,order:'diamonds',offset:0,limit:30},now,'test_viewer')
   assert.equal(r.ok,true)
   assert.deepEqual(r.data.alertHistory,[{handle:'fixture_1',at:Date.parse(at),...(show?{supporter:'Watchlist #999'}:{})}])
   assert.equal(r.data.alerts,null)
 }
})

test('Jetzt LIVE verwendet bei einem Profil den Singular',async()=>{
 for(const market of ['DE','FR'])for(const n of [0,1,2]){
   const snapshot={market,scraped_at:at,live_count:n,live_total:15,live_now:Array.from({length:n},(_,i)=>({handle:'own_'+i,diamonds:1}))}
   const r=await zoeQueryData(fake(market,null,'ok',snapshot),{market,view:'own',search:'',only:false,order:'diamonds',offset:0,limit:30},now,'test_viewer')
   assert.equal(r.ok,true)
   assert.ok(r.data.notice.includes(n+' '+(n===1?'Profil':'Profile')+'. Tageswerte'),r.data.notice)
 }
})

test('Alarmverlauf prüft Team-IDs beider Märkte über volle 24 Stunden, auch ohne sichtbaren Raum',async()=>{
 const past=h=>new Date(now-h*3600_000).toISOString()
 const hit={market:'DE',creator_id:mark,handle:'fixture_1',created_at:past(13),checked_at:past(13)}
 for(const mode of ['roster','older','timeout','partial','ok']){
  let query
  const sb=fake('DE',null,'ok',undefined,at,at,{
    live_source_health:[{market:'DE',service:'scout_feed',state:'ok',last_success_at:past(1),reported_at:past(1)}],
    live_alert_settings:{armed_at:past(25)},
    live_rooms:mode==='roster'?[{market:'FR',is_team:true,source:'backstage',creator_id:mark,status_at:at}]:[],
    live_alerts:[hit,{...hit,market:'FR'},{...hit,checked_at:null}],
    teamHistory:ops=>{
      query=ops
      if(mode==='timeout')return {data:null,count:null,error:{code:'timeout'}}
      if(mode==='partial')return {data:[],count:1,error:null}
      if(mode==='older')return {data:[{creator_id:mark}],count:1,error:null}
      return {data:[],count:0,error:null}
    }
  })
  const r=await zoeQueryData(sb,{market:'DE',view:'live',search:'',only:false,order:'diamonds',offset:0,limit:30},now,'test_viewer')
  assert.equal(r.ok,true)
  assert.equal(r.data.alerts,null)
  assert.deepEqual(r.data.alertHistory,mode==='ok'?[{handle:hit.handle,at:Date.parse(past(13))}]:undefined,mode)
  assert.equal(r.data.alertHistoryState,['timeout','partial'].includes(mode)?'failed':'ok',mode)
  if(mode==='roster'){assert.equal(query,undefined);continue}
  assert.ok(query,mode+' '+r.data.notice+' '+r.data.liveReason+' '+JSON.stringify(r.data.alertState))
  assert.deepEqual(query.find(([k])=>k==='gte')[1],['status_at',past(24)])
  assert.deepEqual(query.find(([k])=>k==='in')[1],['creator_id',[mark]])
  assert.deepEqual(query.filter(([k])=>k==='eq').map(x=>x[1]),[['is_team',true]])
  assert.deepEqual(query.find(([k])=>k==='neq')[1],['source','test'])
 }
})

test('Ausfall des Scout-Feeds: bestätigter Alarmverlauf bleibt nach einem harten Fehler lesbar',async()=>{
 const old=new Date(now-32*60_000).toISOString()
 for(const market of ['DE','FR'])for(const view of ['today','live']){
   const hit={market,creator_id:mark,handle:'fixture_1',created_at:at,checked_at:at}
   const error={market,service:'scout_feed',state:'error',last_error_kind:'no_fresh_feed',
      last_error_at:at,reported_at:at,last_success_at:old}
   const req={market,view,search:'',only:false,order:'diamonds',offset:0,limit:30}
   for(const [mode,fail,changes,show] of [['ok',null,{},true],['hidden',null,{},false],
       ['ok','live_alerts',{},false],['ok',null,{live_alert_settings:{armed_at:null}},false]]){
     const extra={live_source_health:[error],live_alerts:[hit,{...hit,market:market==='DE'?'FR':'DE'},
         {...hit,checked_at:null},{...hit,created_at:old}],...changes}
     const r=await zoeQueryData(fake(market,fail,mode,undefined,at,at,extra),req,now,'test_viewer')
     assert.equal(r.ok,true)
     assert.equal(r.data.feedState,'unreachable')
     assert.equal(r.data.feedOK,false)
     assert.equal(r.data.alerts,null)
     assert.equal(r.data.counts.live,null)
     assert.deepEqual(r.data.alertHistory,show?[{handle:hit.handle,at:Date.parse(at)}]:undefined)
     if(show)assert.equal(r.data.alertHistoryState,'ok')
   }
   for(const state of ['ok','blocked','not_connected']){
     const health=state==='not_connected'?[]:[{market,service:'scout_feed',state,last_success_at:at,reported_at:at}]
     const extra={live_source_health:health,live_alerts:[hit]}
     const r=await zoeQueryData(fake(market,null,'ok',undefined,at,at,extra),req,now,'test_viewer')
     assert.equal(r.data.feedState,state)
     assert.equal(r.data.alertHistoryState,undefined)
     assert.equal(r.data.alertHistory,undefined)
   }
 }
})
