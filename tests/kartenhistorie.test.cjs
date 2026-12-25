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

// KARTENFRIST-1235 (Buero): kein automatischer SDK-Folgeversuch nach der Frist (echtes SDK, Ersatztransport, kein Netz)
const {createClient}=require('@supabase/supabase-js')
test('Kartenhistorie: kein SDK-Folgeversuch nach Frist (KARTENFRIST-1235)',async()=>{
 let time=0
 const calls=[]
 const sb=createClient('https://offline.invalid','offline-test-only',{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:async(url,init)=>{
   calls.push([init.method,time])
   time=3001
   return new Response(null,{status:520,headers:{'Retry-After':'0'}})
 }}})
 for(const head of [false,true]){
   time=0;calls.length=0
   const guarded=H.deadlineClient(sb,3000,()=>time)
   const result=await guarded.from('live_room_events').select('event_id',{count:'exact',head}).eq('market','FR')
   assert.ok(result.error)
   assert.equal(calls.length,1)
 }
})
const now=Date.parse('2026-12-22T21:40:00Z')
const stamp=h=>new Date(now-h*3600000).toISOString()

// In-Memory-Abfrage: wertet die Filter wirklich aus und protokolliert jede Abfrage
function db(tables,opt={}){
  const log=[]
  return {log,from(table){
    const f=[];let head=false,lo=0,hi=Infinity,order=null,limit=null,ranged=false
    const entry={table,in:[],head:false}
    const q=new Proxy({},{get(_,key){
      if(key==='then')return (resolve)=>{
        log.push(entry)
        // A1-Folge: feste Test-ID je Zeile (Position in der Tabelle) fuer Keyset-Abfragen
        let rows=(tables[table]??[]).map((r,i)=>r.id==null?{...r,id:'t'+String(i).padStart(8,'0')}:r).filter(r=>f.every(fn=>fn(r)))
        const count=rows.length
        entry.count=count
        if(head)return resolve({error:null,count:opt.headCount??count,data:null})
        if(order&&!ranged){
          rows=[...rows].sort((a,b)=>String(a[order])<String(b[order])?-1:String(a[order])>String(b[order])?1:0)
          const n=Math.min(limit??Infinity,opt.pageSize??Infinity)
          return resolve({error:null,data:rows.slice(0,n)})
        }
        rows=rows.slice(lo,opt.pageSize?Math.min(hi+1,lo+opt.pageSize):hi+1)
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
        if(key==='range'){lo=a[0];hi=a[1];ranged=true}
        if(key==='gt')f.push(r=>String(r[a[0]])>String(a[1]))
        if(key==='order')order=order??a[0]
        if(key==='limit')limit=a[0]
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

// volle Seite: 24 Karten (12 eigene, 12 Scouts), je 30 Raeume (taeglich LIVE) = 720 Raum-IDs (Pruefer B P2-1)
function vollSeite(market,karten=24,jeKarte=30){
  const page=[]
  for(let k=0;k<karten;k++)for(let j=0;j<jeKarte;j++){
    const own=k<karten/2
    page.push(room(market,String(7000000+k*100+j),own?'own'+k:'sc'+k,own?'own_'+k:'sc_'+k,own))
  }
  return page
}

test('volle Seite (24 Karten x 30 Raeume = 720): 30 Tage je Karte in Gruppen zu 128, nur Kartenraeume, DE und FR',async()=>{
  for(const market of ['DE','FR']){
    const page=vollSeite(market)
    const events=[...Array.from({length:3001},(_,i)=>ev(market,'999'+i,i)),  // fremde Raeume: Markt zu gross
      ...page.flatMap((r,i)=>i%2?[]:[ev(market,r.room,0)])]
    const sb=db({live_room_events:events,recruit_watchlist:watch})
    const data={events:[],rooms:[],roster:new Map()}
    await assert.rejects(H.supporterHistory(sb,market,data,now),/too_large/)
    sb.log.length=0
    const res=await H.supporterHistory(sb,market,data,now,page)
    assert.equal(res.att.visits.length,360,market)
    assert.ok(res.att.visits.every(v=>page.some(r=>r.room===v.room)),market)
    assert.deepEqual(res.marks,[])
    const evQ=sb.log.filter(l=>l.table==='live_room_events')
    assert.ok(evQ.every(l=>l.in.every(n=>n<=128)),'Gruppen hoechstens 128 Raum-IDs')
    assert.equal(evQ.filter(l=>l.head).length,6,'eine Zaehlung je Gruppe (720 -> 6 Gruppen)')
    assert.ok(evQ.length<=H.CARD_HISTORY_MAX_QUERIES,'feste Obergrenze der Abfragen')
  }
})

test('Summengrenze ueber alle Gruppen: jede Gruppe unter 3.000, zusammen darueber -> zu gross (bisheriger Hinweis)',async()=>{
  for(const market of ['DE','FR']){
    const page=vollSeite(market)
    // 3 Gruppen je 1.001 Ereignisse = 3.003 > 3.000
    const groups=[...new Set(page.map(r=>r.room))].sort()
    const events=[0,200,400].flatMap(g=>Array.from({length:1001},(_,i)=>ev(market,groups[g],i)))  // 3 Gruppen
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

test('48 Karten x 32 Raeume = 1.536 gehen durch, ein Raum mehr -> zu gross',async()=>{
  const page=vollSeite('FR',48,32)
  assert.equal(page.length,H.CARD_HISTORY_MAX_ROOMS)
  const sb=db({live_room_events:[ev('FR',page[0].room,0)],recruit_watchlist:watch})
  const res=await H.supporterHistory(sb,'FR',{events:[],rooms:[],roster:new Map()},now,page)
  assert.equal(res.att.visits.length,1)
  await assert.rejects(H.supporterHistory(sb,'FR',{events:[],rooms:[],roster:new Map()},now,
    [...page,room('FR','1','x','x',false)]),/too_large/)
})

test('Buero KARTENGRENZE: Nachlieferung zwischen Kopf und erster Seite -> zu gross, nie mehr als 3.000 ausgewertet (geladene Zeilen werden ganz verworfen)',async()=>{
  for(const market of ['DE','FR']){
    const page=vollSeite(market)
    const rows=Array.from({length:3001},(_,i)=>ev(market,page[0].room,i))
    const sb=db({live_room_events:rows,recruit_watchlist:watch},{headCount:0})   // Kopf meldet 0
    await assert.rejects(H.supporterHistory(sb,market,{events:[],rooms:[],roster:new Map()},now,page),/too_large/)
    // Marktweg (Oberchat): nur abbrechen, wenn die erste Seite ueber 3.000 liegt; 3.000 nach Kopf 2.999 laedt
    await assert.rejects(H.supporterHistory(sb,market,{events:[],rooms:[],roster:new Map()},now),/too_large/)
    const ok=db({live_room_events:rows.slice(1),recruit_watchlist:watch},{headCount:2999})
    const res=await H.supporterHistory(ok,market,{events:[],rooms:[page[0]],roster:new Map()},now)
    assert.equal(res.att.visits.length,3000)
  }
})

test('Buero KARTENGRENZE: kurze PostgREST-Seiten -> Lesebudget greift, nie Teildaten',async()=>{
  const page=vollSeite('DE',1,30)                                   // eine Gruppe: Budget 2*1 + 3 = 5 Seiten (Keyset-Endseite)
  const rows=Array.from({length:25},(_,i)=>ev('DE',page[0].room,i))
  const sb=db({live_room_events:rows,recruit_watchlist:watch},{pageSize:1})
  await assert.rejects(H.supporterHistory(sb,'DE',{events:[],rooms:[],roster:new Map()},now,page),/incomplete/)
  const evQ=sb.log.filter(l=>l.table==='live_room_events')
  assert.equal(evQ.filter(l=>!l.head).length,H.cardReadBudget(1))
  assert.ok(evQ.length<=H.CARD_HISTORY_MAX_QUERIES)
  // Marktweg ohne Budget: kurze Seiten bleiben erlaubt
  const res=await H.supporterHistory(db({live_room_events:rows,recruit_watchlist:watch},{pageSize:1}),'DE',
    {events:[],rooms:[page[0]],roster:new Map()},now)
  assert.equal(res.att.visits.length,25)
})

test('Raumfenster des Kartenwegs 31 Tage: Raum mit Status vor 30,5 Tagen kommt mit (Pruefer A P3-1)',async()=>{
  const row=(id,h)=>({market:'DE',room_id:id,handle:'own_x',creator_id:'ownX',started_at:stamp(h+2),first_seen_at:stamp(h+2),
    status:'ended',status_at:stamp(h),in_master:false,is_team:true,source:'room_ws',labels:[]})
  const sb=db({live_rooms:[row('5001',24),row('5002',30.5*24)]})
  const prof=[{market:'DE',own:true,handle:'own_x',id:'bs:DE:own_x'}]
  assert.deepEqual((await H.pageRooms(sb,'DE',prof,now)).map(r=>r.room),['5001'])
  assert.deepEqual((await H.pageRooms(sb,'DE',prof,now,H.CARD_SCOPE_WINDOW_MS)).map(r=>r.room).sort(),['5001','5002'])
})

test('Server: Kartenweg mit eigenem Raumfenster, Gesamtfrist, Grund im Log, Hinweis zaehlt uebersprungene Karten',()=>{
  const s=fs.readFileSync('lib/zoe-ui/server.ts','utf8')
  assert.match(s,/cardScopeRooms\(guarded, req\.market, page\.items, now, roomsResult\.value\)/)
  assert.match(s,/supporterHistory\(guarded, req\.market, data, now, scope\)/)
  assert.match(s,/deadlineClient\(sb, Date\.now\(\) \+ CARD_HISTORY_TIMEOUT_MS\)/)
  // Codex P2 (Runde 2): Start auch bei leerem 30-Tage-Ergebnis
  assert.doesNotMatch(s,/roomsResult\.status === "fulfilled" && roomsResult\.value\.length\)/)
  assert.match(s,/CARD_HISTORY_TIMEOUT_MS/)
  assert.match(s,/console\.warn\("card_history_failed"/)
  assert.match(s,/if \(ids\.size > 1\) cardSkipped\+\+/)
  assert.match(s,/historyHint\(hintReason, true, cardSkipped\)/)
})

test('Frist: nach Ablauf startet keine neue Abfrage (Codex P3, Pruefer B P3-1), laufende enden von selbst, alles oder nichts',async()=>{
  let t=0
  const inner=db({live_room_events:[ev('DE','7000000',0)],recruit_watchlist:watch})
  const g=H.deadlineClient(inner,100,()=>t)
  const page=vollSeite('DE',24,30)
  t=50
  const res=await H.supporterHistory(g,'DE',{events:[],rooms:[],roster:new Map()},now,page)
  assert.equal(res.att.visits.length,1)
  const n=inner.log.length
  t=101                                                         // Frist vorbei
  await assert.rejects(H.supporterHistory(g,'DE',{events:[],rooms:[],roster:new Map()},now,page))
  assert.equal(inner.log.length,n,'keine Abfrage nach der Frist')
  assert.throws(()=>g.from('live_rooms'),/card_history_timeout/)
})

test('Parallelitaet: Kopfzaehlungen und Watchlist hoechstens 4 gleichzeitig (Pruefer B P3-2/P3-3)',async()=>{
  const page=vollSeite('FR',48,32)                              // 12 Gruppen
  const refs=Array.from({length:950},(_,i)=>String(i+1))        // 10 Watchlist-Stuecke zu 100
  const events=refs.map((r,i)=>({...ev('FR',page[i%page.length].room,i),supporter_ref:'wl:'+r}))
  const inner=db({live_room_events:events,recruit_watchlist:refs.map(id=>({id,supporter_id:'s',active:true,activated_at:'2026-01-01T00:00:00Z'}))})
  let open=0,max={head:0,watch:0}
  // verzoegerte Abfrage: zaehlt gleichzeitig offene Kopfzaehlungen und Watchlist-Abfragen
  const slow={}
  slow.from=function(table){const q=inner.from(table);let head=false;const px=new Proxy({},{get(_,key){
    if(key==='then')return (res,rej)=>{const k=table==='recruit_watchlist'?'watch':head?'head':null
      if(k){open++;max[k]=Math.max(max[k],open)}
      setTimeout(()=>{if(k)open--;q.then(res,rej)},2)}
    return (...a)=>{if(key==='select'&&a[1]?.head)head=true;q[key](...a);return px}}});return px}
  const res=await H.supporterHistory(slow,'FR',{events:[],rooms:[],roster:new Map()},now,page)
  assert.equal(res.att.visits.length,950)
  assert.ok(max.head<=4&&max.head>=2,'Kopfzaehlungen '+max.head)
  assert.ok(max.watch<=4&&max.watch>=2,'Watchlist '+max.watch)
})

test('Watchlist parallel: ein Stueck scheitert, die anderen gelingen -> ganzes Ergebnis unvollstaendig',async()=>{
  const page=vollSeite('DE',48,32)
  const refs=Array.from({length:950},(_,i)=>String(i+1))
  const events=refs.map((r,i)=>({...ev('DE',page[i%page.length].room,i),supporter_ref:'wl:'+r}))
  const inner=db({live_room_events:events,recruit_watchlist:refs.map(id=>({id,supporter_id:'s',active:true,activated_at:'2026-01-01T00:00:00Z'}))})
  let watchCalls=0
  const sb={from(table){
    if(table!=='recruit_watchlist')return inner.from(table)
    const k=++watchCalls,q=inner.from(table)
    const px=new Proxy({},{get(_,key){
      if(key==='then')return (res)=>k===3?res({error:{code:'TEST'},data:null}):q.then(res)
      return (...a)=>{q[key](...a);return px}}})
    return px
  }}
  await assert.rejects(H.supporterHistory(sb,'DE',{events:[],rooms:[],roster:new Map()},now,page),/incomplete/)
  assert.ok(watchCalls>=3)
})

test('Frist laeuft mitten im Kartenweg ab: Ergebnis verworfen, danach keine neue Abfrage gestartet (laufende werden nicht abgebrochen)',async()=>{
  for(const stop of [1,3,7]){
    const page=vollSeite('FR',48,32)
    const inner=db({live_room_events:[ev('FR',page[0].room,0)],recruit_watchlist:watch})
    let calls=0
    const counting={from(t){calls++;return inner.from(t)}}
    const g=H.deadlineClient(counting,stop,()=>calls)               // Uhr = Zahl der begonnenen Abfragen
    await assert.rejects(H.supporterHistory(g,'FR',{events:[],rooms:[],roster:new Map()},now,page))
    assert.equal(calls,stop+1,'nach der Frist keine neue Abfrage (stop '+stop+')')
  }
})

test('Codex P3 (KARTENFRIST): Frist laeuft zwischen from() und select() ab -> select wirft, kein Transport',async()=>{
 let time=0
 const calls=[]
 const sb=createClient('https://offline.invalid','offline-test-only',{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:async()=>{calls.push(1);return new Response('[]',{status:200})}}})
 const guarded=H.deadlineClient(sb,3000,()=>time)
 const b=guarded.from('live_room_events')
 time=3001
 assert.throws(()=>b.select('event_id'),/card_history_timeout/)
 assert.equal(calls.length,0)
})

for(const market of ['DE','FR'])test(market+' Beobachtung nur je sichtbarem freien Profil mit eigener Zeit und echten Messungen',async()=>{
  const free=new Set([...Array.from({length:220},(_,i)=>'off'+i),'a','b','team'])
  const visible=['a','b','team','blocked'].map(id=>({id,market,own:id==='team'}))
  const row=(id,creator_id,h,viewers_now)=>({market,creator_id,room_id:id,first_seen_at:stamp(h),measured_at:stamp(h),viewers_now,source:'room_ws'})
  const other=market==='DE'?'FR':'DE'
  const sb=db({live_rooms:[
    row('1','a',2,0),row('2','a',25,20),row('3','b',3,null),row('4','off1',500,99),
    row('5','blocked',900,88),row('6','team',200,77),row('7','a',-3,66),
    {...row('8','a',800,55),market:other},{...row('9','a',77,44),source:'other'}
  ]},{pageSize:2})
  assert.equal((await H.loadBeobachtet(sb,market,[...visible.slice(2),{market:other,id:'a'}],free,now)).size,0)
  assert.equal(sb.log.length,0)
  const history=await H.loadBeobachtet(sb,market,visible,free,now)
  assert.equal(history.size,2)
  assert.deepEqual(history.get('a'),{lives:2,seit:Date.parse(stamp(25)),avgZuschauer:10})
  assert.deepEqual(history.get('b'),{lives:1,seit:Date.parse(stamp(3)),avgZuschauer:null})
  // A1-Folge (Keyset): Seiten 2 + 1 und die leere Endseite, je Gruppe mit 2 IDs
  assert.equal(sb.log.length,3)
  assert.ok(sb.log.every(q=>q.in[1]===2))
})

test('Kartenweg liest nur den Randtag, auch wenn die ersten 30 Tage leer sind',async()=>{
  const row=(id,d)=>({market:'DE',room_id:id,handle:'own_x',creator_id:'ownX',first_seen_at:stamp(d*24+1),
    status:'ended',status_at:stamp(d*24),is_team:true,source:'room_ws'})
  const sb=db({live_rooms:[row('1',2),row('2',30),row('3',30.5),row('4',31),row('5',31.1),{...row('6',31),market:'FR'}]})
  const prof=[{market:'DE',own:true,handle:'own_x',id:'bs:DE:own_x'}]
  const recent=await H.pageRooms(sb,'DE',prof,now)
  const scope=await H.cardScopeRooms(sb,'DE',prof,now,recent)
  assert.deepEqual(scope.map(r=>r.room).sort(),['1','2','3','4'])
  // A1-Folge (Keyset): je Abfrage eine Datenseite und die leere Endseite
  assert.deepEqual(sb.log.map(q=>q.count),[2,0,3,0])
  const empty=db({live_rooms:[row('3',30.5)]})
  assert.deepEqual((await H.cardScopeRooms(empty,'DE',prof,now,[])).map(r=>r.room),['3'])
})

test('Gekürzte Watchlist ist keine vollständige Supporter-Historie, auch im Kartenweg', async () => {
  for (const market of ['DE','FR']) {
    const host=room(market,'7001','host','beispiel',false)
    const events=[ev(market,'7001',1),{...ev(market,'7001',2),supporter_ref:'wl:998'}]
    const entries=[...watch,{...watch[0],id:'998'}]
    const data={events:[],rooms:[host],roster:new Map()}
    for (const scope of [undefined,[host]]) {
      const short=db({live_room_events:events,recruit_watchlist:entries},{pageSize:1})
      await assert.rejects(H.supporterHistory(short,market,data,now,scope), /support_history_incomplete/)
      const missing=db({live_room_events:events,recruit_watchlist:watch},{pageSize:1})
      const result=await H.supporterHistory(missing,market,data,now,scope)
      assert.equal(result.att.visits.length,1)
    }
  }
})
test('Watchlist verlangt eine vollständige eindeutige Antwort für die angefragten IDs',async()=>{
  const {activeWatch}=readModule('./lib/live/data')
  for(const [count,data] of [[null,watch],[2,watch],[2,[watch[0],watch[0]]],[1,[{...watch[0],id:'997'}]]]){
    const sb={from:()=>({select:(_cols,options)=>({in:async()=>({data,count:options?.count==='exact'?count:undefined,error:null})})})}
    assert.equal(await activeWatch(sb,['wl:999','wl:998']),null)
  }
  let exact=false
  const sb={from:()=>({select:(_cols,options)=>{exact=options?.count==='exact';return {in:async()=>({data:watch,count:1,error:null})}}})}
  const active=await activeWatch(sb,['wl:999','wl:998'])
  assert.equal(exact,true)
  assert.deepEqual([...active.keys()],['wl:999'])
})

test('Kartenhistorie: alte Teamräume derselben ID verdrängen keine Scout-Besuche am Randtag',async()=>{
  for (const market of ['DE','FR']) {
    const row=(id,h,team)=>({market,room_id:id,handle:'beispiel',creator_id:'creator',
      first_seen_at:stamp(h+2),status:'ended',status_at:stamp(h),is_team:team,source:'room_ws'})
    const sb=db({live_rooms:[row('101',24,false),row('102',30.5*24,false),row('103',30.5*24,true)],
      live_room_events:[ev(market,'101',1),...Array.from({length:3001},(_,i)=>ev(market,'103',i))],
      recruit_watchlist:watch})
    const prof=[{own:false,market,id:'creator',handle:'beispiel'}]
    const recent=await H.pageRooms(sb,market,prof,now)
    const page=await H.cardScopeRooms(sb,market,prof,now,recent)
    const h=await H.supporterHistory(sb,market,{events:[],rooms:[],roster:new Map()},now,page)
    assert.deepEqual(page.map(r=>r.room).sort(),['101','102'])
    assert.equal(h.att.visits.length,1)
  }
})
test('Kartenräume: fremder Markt löst keine Abfrage aus, gleiche Schlüssel werden nur einmal gelesen',async()=>{
  const sb=db({live_rooms:[]})
  const prof=[{market:'FR',own:true,handle:'team'},{market:'FR',own:false,id:'gast'}]
  await H.pageRooms(sb,'DE',prof,now)
  assert.equal(sb.log.length,0)
  await H.pageRooms(sb,'FR',Array.from({length:40},()=>prof).flat(),now)
  // A1-Folge (Keyset): zwei Schluessel-Gruppen, je eine (leere) Seite
  assert.equal(sb.log.length,2)
  assert.ok(sb.log.every(q=>q.in[1]===1))
})

for(const market of ['DE','FR'])test(market+' Zuschauerstichprobe lässt künftige Messungen aus und behält bekannte LIVEs',async()=>{
  const visible=[{market,id:'a',own:false},{market,id:'b',own:false}]
  const row=(room_id,creator_id,viewers_now,ms)=>({market,room_id,creator_id,viewers_now,source:'scout_feed',
    first_seen_at:stamp(1),measured_at:new Date(now+ms).toISOString()})
  const rooms=[row('100','a',10,-60000),row('101','a',90,60000),row('102','b',42,1)]
  const get=async time=>H.loadBeobachtet(db({live_rooms:rooms},{pageSize:1}),market,visible,new Set(['a','b']),time)
  const current=await get(now)
  assert.deepEqual(current.get('a'),{lives:2,seit:now-3600000,avgZuschauer:10})
  assert.deepEqual(current.get('b'),{lives:1,seit:now-3600000,avgZuschauer:null})
  const later=await get(now+60000)
  assert.equal(later.get('a').avgZuschauer,50)
  assert.equal(later.get('b').avgZuschauer,42)
})

for(const market of ['DE','FR'])test(market+' Nr. 63: Erstsichtung ersetzt keinen Messzeitpunkt',async()=>{
  const visible=[{market,id:'a',own:false},{market,id:'b',own:false}]
  const row=(room_id,creator_id,viewers_now,measured_at)=>({market,room_id,creator_id,viewers_now,source:'scout_feed',
    first_seen_at:stamp(24),measured_at})
  const rooms=[row('100','a',42,null),row('101','b',42,undefined),row('102','b',90,'ungueltig'),
    row('103','b',0,stamp(2)),row('104','b',10,stamp(1))]
  const history=await H.loadBeobachtet(db({live_rooms:rooms},{pageSize:2}),market,visible,new Set(['a','b']),now)
  assert.deepEqual(history.get('a'),{lives:1,seit:Date.parse(stamp(24)),avgZuschauer:null})
  assert.deepEqual(history.get('b'),{lives:4,seit:Date.parse(stamp(24)),avgZuschauer:5})
})
