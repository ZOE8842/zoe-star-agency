// KARTENHISTORIE (Folge zu 0436): 30 Tage je Karte bei grossem Markt, in Gruppen zu 32 Raum-IDs,
// Summengrenze 3.000 ueber alle Gruppen, feste Obergrenze fuer Raeume und Abfragen, alles oder nichts.
// Nur synthetische Daten in einer kleinen In-Memory-Abfrage (Filter eq/in/gte/lt/lte, count/head, range).
// Kein Netz, keine Datenbank. Aufruf: node --test tests/kartenhistorie.test.cjs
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
const H=readModule('./lib/zoe-ui/history')
const now=Date.parse('2026-12-22T21:40:00Z')
const stamp=h=>new Date(now-h*3600000).toISOString()

// In-Memory-Abfrage: wertet die Filter wirklich aus und protokolliert jede Abfrage
function db(tables){
  const log=[]
  return {log,from(table){
    const f=[];let head=false,lo=0,hi=Infinity
    const entry={table,in:[],head:false}
    const q=new Proxy({},{get(_,key){
      if(key==='then')return (resolve)=>{
        log.push(entry)
        let rows=(tables[table]??[]).filter(r=>f.every(fn=>fn(r)))
        const count=rows.length
        if(head)return resolve({error:null,count,data:null})
        rows=rows.slice(lo,hi+1)
        resolve({error:null,count,data:rows})
      }
      return (...a)=>{
        if(['insert','update','delete','upsert','rpc'].includes(key))throw Error('Schreiben verboten')
        if(key==='select'){head=!!a[1]?.head;entry.head=head}
        if(key==='eq')f.push(r=>r[a[0]]===a[1])
        if(key==='in'){entry.in.push(a[1].length);f.push(r=>a[1].includes(r[a[0]]))}
        if(key==='gte')f.push(r=>r[a[0]]>=a[1])
        if(key==='lt')f.push(r=>r[a[0]]<a[1])
        if(key==='lte')f.push(r=>r[a[0]]<=a[1])
        if(key==='range'){lo=a[0];hi=a[1]}
        return q
      }
    }})
    return q
  }}
}
const ev=(market,room,i,h=12)=>({market,room_id:room,event_id:'e'+room+'-'+i,kind:'visit',occurred_at:stamp(h),recipient_role:'host',
  gift_name:null,gift_count:null,diamonds:null,final:true,realtime:false,supporter_ref:'wl:999',supporter_marked:true})
const room=(market,id,creator,handle,is_team)=>({market,room:id,start:now-26*3600000,at:now-25*3600000,
  row:{creator_id:creator,handle,started_at:stamp(26),is_team,in_master:!is_team}})
const watch=[{id:'999',supporter_id:'stableTeam',active:true,activated_at:'2026-01-01T00:00:00Z'}]

// volle Seite: 24 Karten (12 eigene, 12 Scouts), je 3 Raeume = 72 Raum-IDs
function vollSeite(market){
  const page=[]
  for(let k=0;k<24;k++)for(let j=0;j<3;j++){
    const own=k<12
    page.push(room(market,String(700000+k*10+j),own?'own'+k:'sc'+k,own?'own_'+k:'sc_'+k,own))
  }
  return page
}

test('volle Seite (24 Karten, 72 Raeume): 30 Tage je Karte in Gruppen zu 32, nur Kartenraeume, DE und FR',async()=>{
  for(const market of ['DE','FR']){
    const page=vollSeite(market)
    const events=[...Array.from({length:3001},(_,i)=>ev(market,'999'+i,i)),  // fremde Raeume: Markt zu gross
      ...page.flatMap((r,i)=>i%2?[]:[ev(market,r.room,0)])]
    const sb=db({live_room_events:events,recruit_watchlist:watch})
    const data={events:[],rooms:[],roster:new Map()}
    await assert.rejects(H.supporterHistory(sb,market,data,now),/too_large/)
    sb.log.length=0
    const res=await H.supporterHistory(sb,market,data,now,page)
    assert.equal(res.att.visits.length,36,market)
    assert.ok(res.att.visits.every(v=>page.some(r=>r.room===v.room)),market)
    assert.deepEqual(res.marks,[])
    const evQ=sb.log.filter(l=>l.table==='live_room_events')
    assert.ok(evQ.every(l=>l.in.every(n=>n<=32)),'Gruppen hoechstens 32 Raum-IDs')
    assert.equal(evQ.filter(l=>l.head).length,3,'eine Zaehlung je Gruppe (72 -> 3 Gruppen)')
    assert.ok(evQ.length<=H.CARD_HISTORY_MAX_QUERIES,'feste Obergrenze der Abfragen')
  }
})

test('Summengrenze ueber alle Gruppen: jede Gruppe unter 3.000, zusammen darueber -> zu gross (bisheriger Hinweis)',async()=>{
  for(const market of ['DE','FR']){
    const page=vollSeite(market)
    // 3 Gruppen je 1.001 Ereignisse = 3.003 > 3.000
    const groups=[...new Set(page.map(r=>r.room))].sort()
    const events=[0,32,64].flatMap(g=>Array.from({length:1001},(_,i)=>ev(market,groups[g],i)))
    const sb=db({live_room_events:events,recruit_watchlist:watch})
    await assert.rejects(H.supporterHistory(sb,market,{events:[],rooms:[],roster:new Map()},now,page),/too_large/)
    // genau 3.000 gehen durch
    const ok=db({live_room_events:events.slice(3),recruit_watchlist:watch})
    const res=await H.supporterHistory(ok,market,{events:[],rooms:[],roster:new Map()},now,page)
    assert.equal(res.att.visits.length,3000)
  }
})

test('feste Obergrenze der Raeume: mehr als CARD_HISTORY_MAX_ROOMS -> zu gross, ohne eine Abfrage',async()=>{
  const page=Array.from({length:H.CARD_HISTORY_MAX_ROOMS+1},(_,i)=>room('DE',String(800000+i),'c'+i,'h'+i,false))
  const sb=db({live_room_events:[],recruit_watchlist:watch})
  await assert.rejects(H.supporterHistory(sb,'DE',{events:[],rooms:[],roster:new Map()},now,page),/too_large/)
  assert.equal(sb.log.length,0)
  const genau=page.slice(0,H.CARD_HISTORY_MAX_ROOMS)
  await H.supporterHistory(db({live_room_events:[],recruit_watchlist:watch}),'DE',{events:[],rooms:[],roster:new Map()},now,genau)
})

test('Raeume ohne Ereignis aus der Seite kommen nicht in die Zuordnung (keine neue Mehrdeutigkeit)',async()=>{
  // eigene Karte own_1: Raum A mit Ereignis (ID own1), Raum B ohne Ereignis mit anderer ID (Handle neu vergeben)
  const page=[room('FR','900001','own1','own_1',true),room('FR','900002','fremd','own_1',true)]
  const sb=db({live_room_events:[ev('FR','900001',0)],recruit_watchlist:watch})
  const res=await H.supporterHistory(sb,'FR',{events:[],rooms:[],roster:new Map()},now,page)
  assert.deepEqual(res.rooms.map(r=>r.room),['900001'])
  // aktuelle Raeume (data.rooms) bleiben wie im bisherigen Weg enthalten
  const cur=room('FR','900003','x','y',false)
  const res2=await H.supporterHistory(sb,'FR',{events:[],rooms:[cur],roster:new Map()},now,page)
  assert.deepEqual(res2.rooms.map(r=>r.room).sort(),['900001','900003'])
})

test('Hinweistext: "Karten 30 Tage" nur, wenn es fuer alle Karten der Seite stimmt (mehrdeutige genannt)',()=>{
  assert.equal(H.historyHint('support_history_too_large',true,0),'Supporter-Übersicht (nur 6 Std., Karten 30 Tage)')
  assert.equal(H.historyHint('support_history_too_large',true,2),'Supporter-Übersicht (nur 6 Std., Karten 30 Tage außer 2 mehrdeutigen Karten)')
  assert.equal(H.historyHint('support_history_too_large',false,0),'Supporter-Historie (über 3.000 Ereignisse, nur aktuelles 6-Std.-Fenster)')
  assert.equal(H.historyHint('support_history_incomplete',false,0),'Supporter-Historie')
  const s=fs.readFileSync('lib/zoe-ui/server.ts','utf8')
  assert.match(s,/historyHint\(/)
})
