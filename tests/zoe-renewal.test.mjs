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
     const vorGrenze=await run({...opts,age:(15*m-1)/m})
     assert.equal(vorGrenze.length,30)
     assert.ok(!vorGrenze.some(id=>id.startsWith('master')))
     for(const age of [15,(15*m+1)/m,16,23])assert.ok((await run({...opts,age})).some(id=>id.startsWith('master')))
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

// Optionaler lesender Abgleich vor dem Einsatz auf dem Prüfrechner.
// ZOE_PRUEFDIENST_DIR auf das Verzeichnis beider eingeplanter Skripte setzen.
// Keine Ausführung oder Importe von Fremdcode, keine Ergebnisdateien.
if(process.env.ZOE_PRUEFDIENST_DIR) for(const land of ['de','fr']){
 test('Prüfdienst '+land+': Mindestabstand je Handle vor Zyklusplanung abgleichen',()=>{
   const path=process.env.ZOE_PRUEFDIENST_DIR+'/einladbar_pruefdienst_'+land+'.py'
   const code=readFileSync(path,'utf8').replace(/\r/g,'')
   const selection=code.split(/^def auswahl\(/m)[1]?.split(/^def /m)[0]??''
   // Nur Wahrheitswerte melden. Keine Inhalte der lokalen Skripte ins Protokoll.
   assert.ok(/^FRISCHE_MIN\s*=\s*30\s*$/m.test(code),'Dienstabstand stimmt nicht mit 109 überein')
   assert.ok(/^\s+frische_min\s*=\s*max\(FRISCHE_MIN, int\(frische_min\)\)/m.test(selection),'Untergrenze fehlt')
   assert.ok(/^\s+t = zuletzt\.get\(h\)\s+if t and \(jetzt - t\) < timedelta\(minutes=frische_min\):\s+stat\[.frisch_geprueft.\] \+= 1\s+continue/m.test(selection),'Auswahlregeln geändert, Abstand prüfen')
   assert.ok(/^\s+zuletzt = letzte_pruefungen\(pfade, jetzt\)\s+aus, stat = auswahl\(pending, jetzt, zuletzt, a\.frische_min, a\.max_alter_min\)/m.test(code),'Aufruf der Auswahl geändert')
   assert.match(src('lib/sync/live-rooms.ts'),/const dienstAbstand = 30 \* 60_000;/)
 })
}
