// Nur lokale Tests mit frei erfundenen Daten. Kein Netz, kein TikTok, keine Datenbank.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
const src=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')
const moduleFrom=js=>import('data:text/javascript;base64,'+Buffer.from(stripTypeScriptTypes(js)).toString('base64'))
const S=await moduleFrom(src('lib/live/selection.ts'))
const t=Date.parse('2026-12-23T12:00:00Z'), m=60000
const seq=(n,f)=>Array.from({length:n},(_,i)=>f(i))
for(const market of ['DE','FR']){
 const fresh=seq(50,i=>({market,room:'n'+i,id:'new'+i,handle:'test_n'+i,at:t,requestedAt:null,neu:true}))
 const renew=seq(20,i=>({market,room:'r'+i,id:'renew'+i,handle:'test_r'+i,at:t,requestedAt:t-29*m,checkedAt:t-(12+i/2)*m,neu:false,retainFree:true}))
 const plan=(a,n=0,block=30)=>S.planCheckRequests(a,n,{market,now:t,block})
 test(market+' 30 neue, fünf bestätigte Masterräume kurz vor Ablauf',()=>{
   const p=plan([...fresh.slice(0,30),...renew.slice(0,5)])
   assert.equal(p.length,30)
   assert.equal(p.filter(x=>x.retainFree).length,5)
   assert.equal(p.filter(x=>x.neu).length,25)
 })
 test(market+' Raumwechsel: keine Änderung an Mastervorrang, Raumwahl und Wartefolge',()=>{
   const delayed={...fresh[0],previousRoomFresh:true}
   const older={...fresh[0],room:'vorher',at:t-1}
   const waiting={...fresh[2],waitingSince:t-5*m}
   assert.deepEqual(plan([delayed,older,fresh[1],waiting],179),[waiting])
   assert.deepEqual(plan([delayed,older,fresh[1],waiting],178),[waiting,fresh[1]])
   assert.deepEqual(plan([delayed,older,fresh[1],waiting],177),[waiting,delayed,fresh[1]])
   const master={...delayed,neu:false}
   assert.deepEqual(plan([master,fresh[1],waiting],179),[master])
 })
 test(market+' zuerst fällige Bestätigungen, auch bei vielen neuen Masterräumen',()=>{
   const p=plan([...fresh.map(x=>({...x,neu:false})),...renew])
   assert.deepEqual(p.filter(x=>x.retainFree).map(x=>x.id).sort(),['renew15','renew16','renew17','renew18','renew19'])
 })
 test(market+' ohne positive Raumprüfung, mit falschem Markt oder ohne neue Sichtung kein Vorrang',()=>{
   const bad=[{checkedAt:null},{checkedAt:t-26*m},{checkedAt:t-10*m},{retainFree:false},{neu:true},
     {market:market==='FR'?'DE':'FR'},{at:t-7*m},{at:t+1},{requestedAt:t-2*m},{at:t-20*m}]
   for(const change of bad) assert.deepEqual(plan([...fresh,{...renew[0],...change}]),fresh.slice().sort((a,b)=>a.id<b.id?-1:1).slice(0,30))
 })
 test(market+' kleine Restblöcke, Dubletten und Stundenlimit',()=>{
   for (let b=0;b<=30;b++) {
     const p=plan([...fresh,...renew,...renew],180-b)
     assert.equal(p.length,b)
     assert.equal(new Set(p.map(x=>x.id)).size,b)
     assert.equal(new Set(p.map(x=>x.room)).size,b)
     assert.equal(p.filter(x=>x.retainFree).length,b<2?0:Math.ceil(b/6))
   }
 })
 test(market+' keine leeren Plätze bei geringer Nachfrage, keine doppelte Prüfung',()=>{
   assert.equal(plan(renew).length,20)
   assert.equal(plan([...fresh,...renew.slice(0,1)]).length,30)
   const p=plan([...fresh,{...renew[0],id:fresh[0].id},{...renew[1],room:fresh[1].room}])
   assert.ok(p.every(x=>!x.retainFree))
   assert.equal(plan(renew.map(x=>({...x,checkedAt:null}))).length,0)
 })
 test(market+' vier Stunden fortlaufende Last je 50 neue und fünf bekannte Profile',()=>{
   const tasks=[], periods=[]
   let ongoing=renew.slice(0,5)
   for(let i=0;i<240;i+=5){
     const now=t+i*m
     const recent=age=>tasks.filter(at=>now-at<=age*m).length
     const roomPool=fresh.map(x=>({...x,id:x.id+'_'+i,room:x.room+'_'+i,at:now}))
     ongoing=ongoing.map(x=>({...x,at:now,checkedAt:x.checkedAt===null&&now-x.requestedAt>=5*m?now:x.checkedAt}))
     const p=S.planCheckRequests([...roomPool,...ongoing],recent(60),{market,now,block:30-recent(10)})
     tasks.push(...p.map(()=>now))
     assert.ok(recent(10)<=30&&recent(60)<=180)
     if(!p.length)continue
     const kept=p.filter(x=>x.retainFree)
     periods.push(kept.length)
     ongoing=ongoing.map(x=>kept.includes(x)?{...x,requestedAt:now,checkedAt:null}:x)
   }
   assert.equal(periods.length,16)
   assert.deepEqual(periods.slice(0,4),[5,0,5,0])
   assert.ok(periods.every((v,i)=>v===(i%2?0:5)))
 })
}

// Echte Auswahl, Fristen und Sync-Planung mit lokalem Speicher statt Datenbank.
const sync=src('lib/sync/live-rooms.ts')
const fragment=(a,b)=>sync.slice(sync.indexOf(a),sync.indexOf(b,sync.indexOf(a)+1))
const input=src('lib/live/data.ts').split('export function selectInput(')[1].split('export function toLiveEvents')[0]
const missing=src('lib/live/data.ts').split('export function isMissingRelation(')[1].split('export async function hasLiveAccess')[0]
const planSync=await moduleFrom('export function isMissingRelation('+missing+src('lib/live/selection.ts')+'\n'+src('lib/live/view.ts')+'\n'+src('lib/zoe-ui/model.ts')+
 '\nexport function selectInput('+input+'\n'+fragment('export const FR_BLOCK_GAP_MS','async function autoRequestChecks(')+
 '\nexport '+fragment('async function autoRequestChecksMarket(', 'type OpenCheck ='))
for (const market of ['DE','FR']) {
 async function run({age=23,dienst=false,alarm=false,recent=0,protokoll=recent,wait=61,source='ok',skip=false,denied=false,loss=false,proto=false,used=false,outside=false,unreadable=false,cap=7}={}){
  const shown=seq(5,i=>'master'+i),old=['lost1','lost2']
  const all=[...shown,...old,...seq(50,i=>'discovery'+i)]
  const rooms=all.map((id,i)=>{
    const at=i===5&&skip?t-7*m:t
    const requested=i<5?t-28*m:i===5?t-wait*m:i===6&&!proto?t-59*m:null
    return {market,id,room:'room'+id,live:true,at,start:t-100*m,row:{market,handle:id,creator_id:id,
      in_master:i<7,labels:i<7?[]:['neu'],check_requested_at:requested===null?null:new Date(requested).toISOString()}}
  })
  const checks=shown.map((id,i)=>({market,id,room:'room'+id,eligible:!(i===0&&denied),at:t-age*m}))
  const data={rooms,checks,dienstZeiten:dienst?checks:[],roster:new Map(),decided:new Set(),blocked:new Set(),master:new Set([...shown,...old]),
     health:[{market,service:'scout_feed',lastSuccessAt:t,lastErrorAt:null,reportedAt:t,state:source}]}
  const writes=[]
  const db={async rpc(fn,args){
   assert.equal(fn,'live_check_attempt');assert.equal(args.p_market,market)
   assert.equal(args.p_block,30)
   if(args.p_creator_id==='lost1'){
     assert.equal(args.p_kind,'unbeantwortet')
     assert.equal(args.p_old,new Date(t-wait*m).toISOString())
   }
   writes.push(args.p_creator_id)
   return {data:'ok',error:null}
  },from(table){
   if(table==='live_check_attempts'){
    let cols='',kind
    return {
     select(c){cols=c;return this},eq(k,v){if(k==='kind')kind=v;return this},
     in(){return this},lte(){return this},
     gt(k,iso){if(cols!=='id')return this
       return {count:Date.parse(iso)===t-60*m?cap:protokoll,error:unreadable?{code:'unavailable'}:proto?null:{code:'42P01'}}},
     limit(){
       if(cols==='id')return {data:[{id:1}],error:null}
       if(kind==='unbeantwortet')return {data:used?[{room_id:'roomlost1',creator_id:'lost1'}]:[],error:null}
       return {data:rooms.filter(x=>x.row.check_requested_at&&!(outside&&x.id==='lost1')).map(x=>({
         creator_id:x.id,room_id:x.room,attempted_at:x.row.check_requested_at})),error:null}
     }
    }
   }
   assert.equal(table,'live_rooms')
   const keys={}
   let update=false,cutoff
   return {select(_,opt){if(opt)return this
     assert.ok(update)
     const r=rooms.find(s=>s.id===keys.creator_id&&s.room===keys.room_id&&s.market===keys.market)
     assert.ok(r);assert.equal(r.row.check_requested_at,keys.check_requested_at)
     if(loss&&r.id==='lost1')return {data:[],error:null}
     writes.push(r.id);return {data:[{room_id:r.room}],error:null}},
     eq(k,v){keys[k]=v;return this},is(k,v){keys[k]=v;return this},
     gte(k,v){cutoff=Date.parse(v);return {count:recent+rooms.filter(r=>Date.parse(r.row[k])>=cutoff).length,error:null}},
     update(v){assert.deepEqual(v,{check_requested_at:new Date(t).toISOString()});update=true;return this}
   }
  }}
  assert.equal(await planSync.autoRequestChecksMarket(db,data,market,t,alarm?new Set([market+'|master0|roommaster0']):new Set()),writes.length)
  return writes
 }
 test(market+' Zyklus nur dann verschieben, wenn der Auftrag vor der nächsten Prüfung verfallen würde',async()=>{
   for (const proto of [true,false]){
     const opts={proto,dienst:true,age:10.1}
     const early=await run(opts)
     assert.equal(early.length,30)
     assert.ok(!early.some(id=>id.startsWith('master')))
     for(const age of [15,16,23])assert.ok((await run({...opts,age})).some(id=>id.startsWith('master')))
     assert.ok((await run({...opts,dienst:false})).some(id=>id.startsWith('master')))
     assert.ok((await run({...opts,alarm:true})).includes('master0'))
   }
 })
 test(market+' Aufträge im zweiten Feed-Takt nur für die freien Plätze',async()=>{
   for (const recent of [1, 18, 19, 20, 29, 30, 31]) {
     const slots=Math.max(0,30-recent)
     const ids=await run({recent,proto:true,cap:70})
     assert.equal(ids.length,slots)
     assert.equal(new Set(ids).size,slots)
     assert.equal((await run({recent})).length,slots)
   }
   assert.equal((await run({recent:19,proto:true,protokoll:27,cap:80})).length,3)
   assert.equal((await run({recent:19,proto:true,cap:178})).length,2)
   assert.deepEqual(await run({recent:19,proto:true,unreadable:true}),[])
   assert.deepEqual(await run({recent:19,proto:true,cap:180}),[])
 })
 test(market+' 0085 unter Last nach mehr als 15 Minuten, 4 Erneuerungen plus 1 Wiederholung',async()=>{
   const ids=await run({proto:true,wait:16})
   assert.equal(ids.length,30)
   assert.ok(ids.includes('lost1'))
   assert.equal(ids.filter(i=>i.startsWith('master')).length,4)
 })
 test(market+' 0085 genau 15 Min., fremd, verbraucht oder Sichtung abgelaufen',async()=>{
   for (const change of [{wait:15},{outside:true},{used:true},{skip:true}]){
     const ids=await run({proto:true,wait:16,...change})
     assert.equal(ids.length,30)
     assert.equal(ids.filter(i=>i.startsWith('master')).length,5)
     assert.ok(!ids.includes('lost1'))
   }
 })
 test(market+' 0085 Stundenbudget und Lesefehler',async()=>{
   for (const change of [{cap:180},{unreadable:true}])assert.deepEqual(await run({proto:true,wait:16,...change}),[])
   assert.equal((await run({proto:true,wait:16,cap:177})).length,3)
 })
 test(market+' Sync priorisiert echte fällige Räume unter Last ohne Zusatzbudget',async()=>{
   const ids=await run()
   assert.equal(ids.length,30);assert.ok(ids.includes('lost1'));assert.ok(!ids.includes('lost2'))
   assert.equal(ids.filter(i=>i.startsWith('master')).length,4)
   assert.equal(ids.filter(i=>i.startsWith('discovery')).length,25)
 })
 test(market+' Sync nach genau 60 min, ohne erneute Sichtung und bei Quellensperre',async()=>{
   for (const opts of [{wait:60},{wait:16},{skip:true}]){
    const ids=await run(opts)
    assert.equal(ids.filter(i=>i.startsWith('master')).length,5)
    assert.equal(ids.filter(i=>i.startsWith('lost')).length,0)
   }
   assert.deepEqual(await run({source:'blocked'}),[])
 })
 test(market+' keine Priorität für negatives Ergebnis und kein Überschreiben bei verlorenem Vergleich',async()=>{
    const ids=await run({denied:true,loss:true})
    assert.equal(ids.length,29);assert.ok(!ids.includes('lost1'));assert.ok(!ids.includes('master0'))
 })
}

// Reale Zeitabstände des 05:25-Blocks, ausschließlich erfundene Profile.
for(const market of ['DE','FR']){
 async function follow({early=20,late=10,fresh=20,age=390000,alter=()=>{},source='ok',hour=early+late,result='ok',full=true}={}){
  const at=t-age, iso=n=>new Date(n).toISOString()
  const attempts=seq(hour,i=>({creator_id:'done'+i,room_id:'done-room'+i,
      attempted_at:iso(t-(i<early?558000:i<early+late?298000:1800000))}))
  const rooms=seq(10+fresh,i=>{
    const id=(i<10?'gap':'aaa')+i, seen=i<10?at:t-90000
    return {market,id,room:'r'+id,live:true,at:seen,start:seen,row:{market,handle:id,creator_id:id,
      room_id:'r'+id,first_seen_at:iso(seen),status_at:iso(seen),is_team:false,status:'live',
      source:'scout_feed',in_master:false,labels:['neu'],check_requested_at:null}}
  })
  const data={rooms,checks:[],roster:new Map(),decided:new Set(),blocked:new Set(),master:new Set(),
    health:[{market,service:'scout_feed',lastSuccessAt:t,lastErrorAt:null,reportedAt:t,state:source}]}
  alter(data,attempts)
  const writes=[]
  const db={from(table){
   let cols
   return {select(c){cols=c;return this},eq(k,v){assert.equal(k,'market');assert.equal(v,market);return this},
    gte(k,v){return {count:Date.parse(v)===t-60*m?hour:late}},
    gt(k,v){return cols==='id'?{count:Date.parse(v)===t-60*m?hour:late}:this},lte(){return this},
    limit(){return {data:cols==='id'?(full?[{id:1}]:[]):attempts}}}
  },async rpc(name,p){
    assert.equal(name,'live_check_attempt');assert.equal(p.p_market,market)
    assert.equal(p.p_kind,'neu');assert.equal(p.p_old,null);assert.equal(p.p_block,30)
    assert.equal(p.p_hour_cap,full?180:180-hour);assert.equal(p.p_room_id,'r'+p.p_creator_id)
    writes.push(p.p_creator_id);return {data:result}
  }}
  const before=structuredClone(data)
  assert.equal(await planSync.autoRequestChecksMarket(db,data,market,t),result==='ok'?writes.length:0)
  assert.deepEqual(data,before)
  return writes
 }
 const gaps=ids=>ids.filter(i=>i.startsWith('gap')).length
 test(market+' Raumwechsel: erst abholbare Aufträge, bei Platz weiter alle neuen Räume',async()=>{
   const run=(age,adjust=()=>{},opts={})=>follow({age:90000,...opts,alter:(d,a)=>{
     d.dienstZeiten=[]
     for(const r of d.rooms.slice(10,15)){
       const room='previous'+r.id,old={...r,room,at:t-20*m,start:t-25*m,
         row:{...r.row,room_id:room,first_seen_at:new Date(t-25*m).toISOString()}}
       const check={market,id:r.id,room,at:t-age,eligible:true}
       d.rooms.push(old)
       d.checks.push(check)
       d.dienstZeiten.push({...check})
       adjust({r,old,d,a})
     }
   }})
   const first=await run(15*m-1)
   assert.equal(first.length,20)
   assert.equal(gaps(first),5)
   assert.ok(!first.includes('aaa10'))
   for(const age of [15*m,15*m+1,-1])assert.equal(gaps(await run(age)),0)
   assert.equal(gaps(await run(m,()=>{},{full:false})),0)
   for(const adjust of [
     ({old})=>old.row.handle='other',
     ({old})=>old.row.creator_id='other',
     ({old})=>old.row.handle='',
     ({d})=>d.dienstZeiten.at(-1).market=market==='DE'?'FR':'DE',
     ({d})=>d.dienstZeiten.pop(),
     ({a})=>a.pop(),
   ])assert.equal(gaps(await run(m,adjust)),0)
   const spare=await run(m,()=>{},{late:0})
   assert.equal(spare.length,30)
   assert.ok(spare.includes('aaa10'))
   assert.deepEqual(spare,await run(15*m,()=>{},{late:0}))
   const lastSlot=await run(m,()=>{},{hour:179})
   assert.deepEqual(lastSlot,['aaa15'])
 })
 const seenAgain=d=>{for(const r of d.rooms.slice(0,10)){
   r.at=t-90000;r.row.status_at=new Date(r.at).toISOString()
 }}
 test(market+' 05:25:02 allein reicht um 05:31:32 nicht. Neue Sichtung erhält Vorrang',async()=>{
   assert.equal(gaps(await follow()),0)
   assert.equal(gaps(await follow({alter:seenAgain,full:false})),0)
   assert.equal(gaps(await follow({alter:(d,a)=>{seenAgain(d);a.pop()}})),0)
   assert.deepEqual(await follow({fresh:0,age:6*m}),[])
   assert.equal((await follow({fresh:0,age:6*m-1})).length,10)
   assert.equal(gaps(await follow({age:5*m+30000})),10) // noch gültig, ein Marktblock dazwischen
   assert.equal(gaps(await follow({age:4*m})),0) // erste Runde für beide Gruppen
   const ids=await follow({alter:seenAgain})
   assert.equal(new Set(ids).size,20)
   assert.equal(gaps(ids),10)
   assert.equal(gaps(await follow({alter:seenAgain,age:57*m,hour:179})),1)
   assert.equal((await follow({alter:seenAgain,result:'block'})).length,1)
 })
 test(market+' neuer Raum desselben Profils bekommt den Platz, nie der alte Raum',async()=>{
   const ids=await follow({age:57*m,alter:d=>{
     for(const r of d.rooms.slice(0,10)){
       r.room='old'+r.id;r.row.room_id=r.room
       d.rooms.push({...r,room:'r'+r.id,at:t-90000,row:{...r.row,room_id:'r'+r.id,
         first_seen_at:new Date(t-90000).toISOString(),status_at:new Date(t-90000).toISOString()}})
     }
   }})
   assert.equal(gaps(ids),10)
 })
 test(market+' kein Nachholen bei fehlendem Feed, ohne Budget oder bei überholten Sichtungen',async()=>{
   for (const opts of [{source:'blocked'},{late:30},{hour:180}])
     assert.deepEqual(await follow({...opts,alter:seenAgain}),[])
   assert.deepEqual(await follow({fresh:0,alter:d=>{
     seenAgain(d)
     const r=d.rooms
     d.blocked.add(r[0].id);d.decided.add(r[1].id);d.roster.set(r[2].id,market)
     r[3].live=false;r[4].row.creator_id=null;r[5].row.labels=[]
     r[6].live=null;r[7].at=t-6*m;r[8].at=t+1
     d.rooms.push({...r[9],room:'ended',at:t,live:false})
   }}),[])
 })
 test(market+' fr_suche: Vorrang nur im richtigen Markt und innerhalb der Auftragsfrist',async()=>{
   const label=d=>{for(const r of d.rooms) r.row.labels.push('fr_suche')}
   const wieder=d=>{label(d);seenAgain(d)}
   const expected=market==='FR'?10:0
   assert.equal(gaps(await follow({age:6*m-1,alter:label})),expected)
   assert.equal(gaps(await follow({age:6*m,alter:label})),0)
   assert.equal(gaps(await follow({age:14*m,alter:label})),0)
   assert.equal(gaps(await follow({age:14*m,alter:wieder})),expected)
   assert.equal(gaps(await follow({age:14*m,alter:wieder,full:false})),0)
   assert.equal(gaps(await follow({age:14*m,alter:wieder,hour:179})),Math.min(1,expected))
   assert.equal(gaps(await follow({alter:d=>{
     wieder(d)
     for(const r of d.rooms.slice(10)) r.row.in_master=true
   }})),0)
 })
 test(market+' keine Zusatzpriorität für bereits bearbeitete, falsche oder unklare Profile',async()=>{
   assert.equal(gaps(await follow({alter:(d,a)=>{
     seenAgain(d)
     const r=d.rooms
     r[0].row.first_seen_at='?';r[1].row.first_seen_at=new Date(t).toISOString()
     r[2].row.is_team=true;r[3].row.source='room_euler';r[4].row.market=market==='FR'?'DE':'FR'
     r[5].row.first_seen_at=new Date(t-3*m).toISOString()
     r[6].row.first_seen_at=new Date(t-7*60*m).toISOString()
     a[0].creator_id=r[7].id
     d.checks.push({id:r[8].id,market,room:'other',eligible:false,at:t-4*m})
     r[9].row.creator_id='other'
   }})),0)
 })
}
