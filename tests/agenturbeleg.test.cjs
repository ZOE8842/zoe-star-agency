// AGENTURBELEG-1305: "ZOE Star Agency" nur mit aktuellem Nachweis und stabiler ID.
// Nachweis = frischer Backstage-Teamstand ("Jetzt LIVE", hoechstens TEAM_LIVE_STALE_MS alt) mit eindeutiger Raum-ID,
// deren Raumzeile in live_rooms eine creator_id und denselben Handle traegt. Ein Handle aus der Monatsquelle
// (creator_monthly_metrics) allein ergibt keine Agentur. Scouting-Ausschluss (is_team, data.roster) unveraendert.
// Nur synthetische Daten, kein Netz. Aufruf: node --test tests/agenturbeleg.test.cjs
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
const D=readModule('./lib/live/data')
const H=readModule('./lib/zoe-ui/history')
const now=Date.parse('2026-12-24T12:00:00Z')
const stamp=m=>new Date(now-m*60000).toISOString()
const SEC='MS4wLjABAAAA_supporter_team_x'

// In-Memory-Abfrage (Filter eq/in/gte/lt/lte, count/head, range), wie tests/kartenhistorie.test.cjs
function db(tables){
  return {from(table){
    const f=[];let head=false,lo=0,hi=Infinity
    const q=new Proxy({},{get(_,key){
      if(key==='then')return (resolve)=>{
        let rows=(tables[table]??[]).filter(r=>f.every(fn=>fn(r)))
        const count=rows.length
        if(head)return resolve({error:null,count,data:null})
        resolve({error:null,count,data:rows.slice(lo,hi+1)})
      }
      return (...a)=>{
        if(key==='select')head=!!a[1]?.head
        if(key==='eq')f.push(r=>r[a[0]]===a[1])
        if(key==='in')f.push(r=>a[1].includes(r[a[0]]))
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
const room=(market,id,creator,handle)=>({id:creator,market,room:id,start:now-3600000,at:now-60000,live:true,
  row:{creator_id:creator,handle,started_at:stamp(60),is_team:true,in_master:false}})
const snap=(market,minAlt,liveNow)=>({market,scrapedAt:now-minAlt*60000,liveCount:liveNow.length,liveTotal:null,
  liveNow:liveNow.map(([handle,roomId],_,all)=>({handle,diamonds:null,roomId,roomUnique:all.filter(x=>x[1]===roomId).length===1}))})
const live=(market,{alt=2,handle='team_x',roomHandle='team_x',dup=false,mitRaum=true}={})=>({
  rooms:mitRaum?[room(market,'7001',SEC,roomHandle)]:[],
  teamBackstage:[snap(market,alt,[[handle,'7001'],...(dup?[['andere','7001']]:[])])],
  roster:new Map([[SEC,market]]),                                  // Monatsquelle/is_team: wie bisher
  events:[]})

test('Nachweis: frischer Teamstand mit eindeutiger Raum-ID, Raumzeile mit creator_id und gleichem Handle, DE und FR',()=>{
  for(const m of ['DE','FR']){
    assert.deepEqual([...D.agencyEvidence(live(m),now).keys()],[SEC],m)
    assert.deepEqual([...D.agencyEvidence(live(m),now).get(SEC)],[m+':7001'],'nur der belegte Raum')
    assert.equal(D.agencyEvidence(live(m,{alt:16}),now).size,0,'veraltet (> 15 min)')
    assert.equal(D.agencyEvidence(live(m,{alt:-2}),now).size,0,'Zukunft')
    assert.equal(D.agencyEvidence(live(m,{roomHandle:'jemand'}),now).size,0,'Handle passt nicht zur Raumzeile')
    assert.equal(D.agencyEvidence(live(m,{dup:true}),now).size,0,'Raum-ID doppelt in der Liste')
    assert.equal(D.agencyEvidence(live(m,{mitRaum:false}),now).size,0,'kein Raum in live_rooms')
    // nur Monatsquelle / is_team (data.roster) ohne Teamstand: kein Nachweis
    assert.equal(D.agencyEvidence({...live(m),teamBackstage:[]},now).size,0,'nur Monatsquelle')
  }
})

const ev=(market)=>({market,room_id:'8001',event_id:'v:8001:wl_999',kind:'visit',occurred_at:stamp(10),recipient_role:'unknown',
  gift_name:null,gift_count:null,diamonds:null,final:true,realtime:true,supporter_ref:'wl:999',supporter_marked:true})
const watch=[{id:'999',supporter_id:SEC,active:true,activated_at:'2026-01-01T00:00:00Z'}]

test('Supporter-Historie: nur Monatsquelle -> keine Agentur; aktueller Nachweis -> Agentur; Besuche vollstaendig, DE und FR',async()=>{
  for(const m of ['DE','FR']){
    const host=room(m,'8001','hostCreatorId_abcdefghij','host_y')
    const base={...live(m),rooms:[host],events:[ev(m)]}            // Supporter nur in data.roster (Monatsquelle)
    const sb=db({live_room_events:[],recruit_watchlist:watch})
    const ohne=await H.supporterHistory(sb,m,{...base,teamBackstage:[]},now)
    assert.equal(ohne.att.visits.length,1,m)
    assert.equal(ohne.agencies.get('wl:999'),undefined,'nur Monatsquelle: keine Agentur ('+m+')')
    const mit=await H.supporterHistory(sb,m,{...base,rooms:[host,room(m,'7001',SEC,'team_x')]},now)
    assert.equal(mit.att.visits.length,1)
    assert.equal(mit.agencies.get('wl:999'),'ZOE Star Agency','aktueller Nachweis ('+m+')')
  }
})

test('Server: beide supportFor-Aufrufe nutzen den Nachweis, nicht data.roster; Scouting-Ausschluss unveraendert',()=>{
  const s=fs.readFileSync('lib/zoe-ui/server.ts','utf8')
  assert.doesNotMatch(s,/data\.roster\.has\(id\) \? "ZOE Star Agency"/)
  assert.match(s,/members\.get\(id\)\?\.has\(r\.market \+ ":" \+ r\.room\) \? "ZOE Star Agency" : null/)
  assert.match(s,/\[\.\.\.roomIds\]\.some\(x => members\.get\(id\)\?\.has\(req\.market \+ ":" \+ x\)\) \? "ZOE Star Agency" : null/)
  assert.match(s,/const members = agencyEvidence\(data, now\)/)
  assert.match(s,/known: \(r\.row\.creator_id && data\.roster\.has\(r\.row\.creator_id\)\) \|\| r\.row\.is_team/)
  const h=fs.readFileSync('lib/zoe-ui/history.ts','utf8')
  assert.doesNotMatch(h,/data\.roster\.has\(w\.supporter_id\)/)
  // teamHandles (is_team) unveraendert inklusive Monatsquelle
  assert.match(fs.readFileSync('lib/sync/live-rooms.ts','utf8'),/sb\.from\("creator_monthly_metrics"\)/)
})

test('Pruefer A P1: Mischidentitaet (gleiche ID mit anderem Handle, gleicher Handle mit anderer ID) -> kein Beleg, DE und FR',()=>{
  for(const m of ['DE','FR']){
    const base=live(m)
    // Raster hat Raum 7001 (gehoert b) mit creator_id A und Handle b; eigener Raum von A traegt Handle a
    const misch={...base,rooms:[...base.rooms,room(m,'7002',SEC,'anna_eigen')]}
    assert.equal(D.agencyEvidence(misch,now).size,0,'ID mit zwei Handles ('+m+')')
    const zweiIds={...base,rooms:[...base.rooms,room(m,'7003','MS4wLjABAAAA_andere_id_xyz','team_x')]}
    assert.equal(D.agencyEvidence(zweiIds,now).size,0,'Handle mit zwei IDs ('+m+')')
  }
})

test('Codex P2: Raum-ID in der ROHEN Liste doppelt (zweiter Eintrag ohne Handle) -> kein Beleg',()=>{
  for(const m of ['DE','FR']){
    const base=live(m)
    const roh={...base,teamBackstage:[{...base.teamBackstage[0],liveNow:[{handle:'team_x',diamonds:null,roomId:'7001',roomUnique:false}]}]}
    assert.equal(D.agencyEvidence(roh,now).size,0,m)
    const ohneFeld={...base,teamBackstage:[{...base.teamBackstage[0],liveNow:[{handle:'team_x',diamonds:null,roomId:'7001'}]}]}
    assert.equal(D.agencyEvidence(ohneFeld,now).size,0,'ohne roomUnique fail-closed')
  }
})

test('Oberchat 24.12.: Texte ohne Mitgliedschaftsbehauptung, Quelle benannt; Bundle und Cache-Kennung', () => {
  const src = fs.readFileSync('vendor/zoe-ui/src/supporter.js', 'utf8')
  const js = fs.readFileSync('public/zoe-ui/zoe.js', 'utf8')
  for (const t of [src, js]) {
    assert.match(t, /k==='team'\?'im Teambestand'/)
    assert.doesNotMatch(t, /'eigener Creator'/)
    assert.match(t, /s\.agency\?'Agentur des Creators: '\+esc\(s\.agency\)\+'\.':'Agentur des Creators: ZOE Star Agency derzeit nicht nachgewiesen\.'/)
    assert.match(t, /k==='master'\?'Masterliste':'in unseren Listen nicht gefunden · nur Hinweis'/)
    assert.doesNotMatch(t, /aktuell kein Live-Nachweis|nicht im Bestand/)
    assert.doesNotMatch(t, /s\.agency\|\|'nicht belegt'/)
  }
  assert.match(fs.readFileSync('components/zoe-ui/ZoeOverlay.tsx', 'utf8'), /src="\/zoe-ui\/zoe\.js\?v=scout-profilstand-r2-2912"/)
  const k = fs.readFileSync('lib/sync/live-rooms.ts', 'utf8')
  assert.doesNotMatch(k, /Der 10-Min\.-Leser ist aus, live_team_backstage veraltet daher/)
})

test('Gekürzte Agenturantwort meldet fehlenden Nachweis und behält die Besuche',async()=>{
  for (const market of ['DE','FR']) {
    const base=live(market)
    const data={...base,rooms:[...base.rooms,room(market,'8001','hostCreator','host_y')],events:[ev(market)]}
    for (const answer of [{count:2,data:watch},{count:null,data:watch},{count:1,data:null}]) {
      const inner=db({live_room_events:[]})
      const sb={from(name){
        if(name!=='recruit_watchlist')return inner.from(name)
        return {select:(_cols,opts)=>({in:async()=>({error:null,data:answer.data,count:opts?.count==='exact'?answer.count:null})})}
      }}
      const h=await H.supporterHistory(sb,market,data,now)
      assert.equal(h.att.visits.length,1)
      assert.equal(h.agencyMissing,true)
      assert.equal(h.agencies.size,0)
    }
  }
})
