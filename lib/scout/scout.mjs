// Server only. No account secrets, DB client or external fetch in this module.
// freeMs (ZOE-Patch S6, Entscheidung Nesip 19.12.): positive Pruefung je Creator hoechstens 14 Tage alt
export const defaults = Object.freeze({liveMs:90_000,checkMs:300_000,teamMs:2_700_000,feedMs:360_000,freeMs:14*86_400_000})
const markets=['DE','FR'], states=['active','off','mine'], checkSources=['master','talentsuche','pruefdienst']
const key = s=>typeof s==='string' && s.length>0 && s.length<=256 && !/\s/.test(s)
const validTime = n=>Number.isSafeInteger(n)&&n>0
const fresh=(n,now,ms)=>validTime(n)&&n<=now&&now-n<ms
const amount=n=>Number.isSafeInteger(n)&&n>=0?n:null
const handle=s=>typeof s==='string'&&/^[\w.]{1,64}$/.test(s)
const label=n=>validTime(n)?new Date(n).toLocaleString('de-DE',{timeZone:'Europe/Berlin',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}):'unbekannt'
const idOf=r=>r.sec_uid
function latest(rows,market){
 const index=new Map()
 for(const r of rows){
  if(r.market!==market||!key(idOf(r)))continue
  if(!validTime(r.at))throw Error('Zeitstempel fehlt')
  const last=index.get(idOf(r))
  if(!last||last.at<r.at)index.set(idOf(r),r)
  else if(last.at===r.at&&JSON.stringify(last)!==JSON.stringify(r))index.set(idOf(r),{at:r.at,conflict:true})
 }
 return index
}
function request(q){
 if(!q||!markets.includes(q.market)||!['live','master','mine','off','today','own','push'].includes(q.view))throw Error('Ungültige Ansicht')
 const {search='',order='diamonds',only=false,offset=0,limit=24}=q
 if(typeof search!=='string'||search.length>100||typeof only!=='boolean'||!['diamonds','eyes','minutes','name'].includes(order)||amount(offset)===null||amount(limit)===null||limit<1||limit>24)throw Error('Ungültiger Filter')
 return {market:q.market,view:q.view,search:search.trim().toLowerCase().replace(/^@/,''),order,only,offset,limit}
}
function select(s,query,now,ttl,readOnly){
 const {market,view,order,search,only,offset,limit}=query
 if(s.market!==market||s.complete!==true||!validTime(now))throw Error('Unvollständiger Stand')
 const feedOK=s.feed?.ok===true&&fresh(s.feed.at,now,ttl.feedMs)
 const teamOK=s.team?.ok===true&&fresh(s.team.at,now,ttl.teamMs)
 // ZOE-Patch S6 (Codex-Gate P1): creator-bezogene Pruefung mit ungueltiger Zeit (0, negativ, NaN,
 // fehlt) wird vor latest() verworfen = "ohne Prüfung", kein Abbruch. Raeume und raumbezogene
 // Pruefungen behalten den Vertrag: fehlender Zeitstempel bricht ab.
 const rooms=latest(s.rooms,market), checks=latest(s.checks.filter(c=>!(c?.scope==='creator'&&!validTime(c.at))),market)
 const decisions=new Map()
 for(const d of s.decisions){
  if(!key(d.sec_uid)||!states.includes(d.state)||amount(d.version)===null||decisions.has(d.sec_uid))throw Error('Entscheidung nicht eindeutig')
  decisions.set(d.sec_uid,d)
 }
 const seen=new Set(),counts={master:0,off:0,mine:0,own:0,live:0,watch:0,pending:0,freeOld:0}
 const list=[]
 for(const m of s.profiles){
  const id=m.sec_uid
  if(!key(id))continue
  if(seen.has(id))throw Error('Identität doppelt')
  seen.add(id)
  if(m.market!==market||!handle(m.handle)||typeof m.own!=='boolean'||m.active!==true)continue
  const d=decisions.get(id),status=m.own?'active':d?.state??'active'
  const r=rooms.get(id), c=checks.get(id)
  // Latest state wins, including ends and ties. No join on username.
  const source=m.own?'backstage':'feed'
  const live=!!(r&&r.source===source&&r.live===true&&
    (m.own?teamOK:feedOK&&key(r.room_id))&&fresh(r.at,now,m.own?ttl.teamMs:ttl.liveMs)&&
    (r.start==null||validTime(r.start)&&r.start<=r.at))
  // ZOE-Patch S6 (Regel Nesip 19.12.): Pruefung je Creator (scope 'creator', Masterliste +
  // Statusdatei) gilt mit gueltiger Zeit ohne 5-min-Grenze und ohne Raumbindung.
  // Raumbezogene Pruefung (Pruefdienst, scope fehlt oder 'room') wie bisher: gleicher Raum,
  // hoechstens checkMs alt, nach Raumstart. Pro Creator zaehlt nur die juengste Pruefung.
  const byCreator=!!c&&c.scope==='creator'
  const checked=!m.own&&!!c&&(byCreator?validTime(c.at)&&c.at<=now:
    live&&c.room_id===r.room_id&&fresh(c.at,now,ttl.checkMs)&&(r.start==null||c.at>=r.start))
  // Freigabe je Creator aelter als freeMs = eigene Stufe 'free_old' (weder frei noch offen, kein Scout-Treffer)
  const eligible=m.own?'own':checked&&c.free===true?(byCreator&&now-c.at>ttl.freeMs?'free_old':'free'):checked&&c.free===false?'bound':'unknown'
  // Datum und Quelle der juengsten Pruefung, damit die Oberflaeche das Alter zeigen kann
  const checkedAt=!m.own&&c&&validTime(c.at)&&c.at<=now?c.at:null
  const checkSource=checkedAt===null||c.conflict?null:checkSources.includes(c.source)?c.source:byCreator?null:'pruefdienst'
  const active=!m.own&&status==='active', scout=active&&live&&eligible==='free'
  const hit=live&&r.watch?.marked===true&&handle(r.watch.handle)?'@'+r.watch.handle:null
  if(m.own){if(live)counts.own++}
  else if(active){counts.master++;if(scout){counts.live++;if(hit)counts.watch++}else if(live&&eligible==='unknown')counts.pending++;else if(live&&eligible==='free_old')counts.freeOld++}
  else counts[status]++
  const matches={master:active,off:!m.own&&status==='off',mine:!m.own&&status==='mine',live:scout,own:m.own,today:m.own&&live,push:false}
  if(!matches[view]||!m.handle.toLowerCase().includes(search)||(only&&!hit))continue
  const gift=hit&&r.watch.gift
  list.push({id,market,handle:m.handle,own:m.own,version:d?.version??0,status,live,eligible,checkedAt,checkSource,
   session:live&&key(r.room_id)?r.room_id:null,watch:hit,
   gift:gift&&gift.final===true&&gift.recipient===id&&gift.room_id===r.room_id&&key(r.room_id)&&amount(gift.diamonds)>0&&typeof gift.name==='string'?{name:gift.name,amount:gift.diamonds,unit:'Diamanten'}:undefined,
   avatar:typeof m.avatar==='string'&&/^https:\/\//.test(m.avatar)?m.avatar:undefined,
   diamonds:live?amount(r.diamonds):null,eyes:live?amount(r.eyes):null,
   minutes:live?amount(r.minutes)??(r.start?Math.floor((now-r.start)/60000):null):null,
   views:live?amount(r.views):null,likes:live?amount(r.likes):null,
   days:amount(m.days),sessions:amount(m.sessions),league:typeof m.league==='string'?m.league:undefined,
   history:(m.history??[]).slice(0,8).map(h=>({date:label(h.at),minutes:amount(h.minutes),diamonds:amount(h.diamonds)}))})
 }
 list.sort((a,b)=>Number(b.live)-Number(a.live)||(order==='name'?a.handle.localeCompare(b.handle,'de'):(b[order]??-1)-(a[order]??-1))||(a.id<b.id?-1:a.id>b.id?1:0))
 const teamView=['own','today'].includes(view),src=teamView?s.team:s.feed
 const sourceOK=teamView?teamOK:feedOK
 const asOf=(teamView?'Backstage':'Scout-Feed')+' · '+label(src?.at)
 const summary={asOf}
 for(const field of ['today','month','yesterday','bonus','forecast','active','rate','growth']){
  const n=s.team?.summary?.[field]
  summary[field]=teamOK&&Number.isFinite(n)?n:null
 }
 // ZOE-Patch S5 (Entscheidungen Nesip 19.12.): Quellenzustand, uebersprungene Feed-Zeilen und
 // Umfang der Profilliste sichtbar machen (nur Zahlen bzw. feste/kurze Texte)
 const feedSkipped=amount(s.feed?.skipped)??0
 const feedRaw=['ok','outside_window','paused','failure','unknown'].includes(s.feed?.state)?s.feed.state:null
 // Hotfix 7.1.10 (Nesip 23.12.2026): 24 Std. Betrieb ohne Nachtpause. Eine gemeldete Fensterpause ist
 // damit immer ein Ausfall; sie wird nie als geplante Ruhe ("Kein Ausfall") weitergegeben.
 const feedState=feedRaw==='outside_window'?'failure':feedRaw
 // feat/feed-fenster: naechster Fensterbeginn (ms), nur bei outside_window und gueltiger, kuenftiger Zeit
 // Anlaufzeit getrennt: Fensterbeginn (hoechstens 1 h zurueck), dann keine naechste Zeit
 const feedSince=feedState==='outside_window'&&validTime(s.feed?.since)&&s.feed.since<=now&&now-s.feed.since<=3600000?s.feed.since:null
 const feedNext=feedState==='outside_window'&&feedSince===null&&validTime(s.feed?.next)&&s.feed.next>now&&s.feed.next-now<=48*3600000?s.feed.next:null
 const scope=typeof s.scope==='string'&&s.scope.length<=80?s.scope:null
 return {items:list.slice(offset,offset+limit),total:list.length,counts,summary,sourceOK,feedOK,teamOK,readOnly,feedSkipped,feedState,feedNext,feedSince,scope}
}
// Bind to existing, authenticated Next server actions. Never accept a client-supplied snapshot.
export function createScout({requireAdmin,load,commit,clock=Date.now,ttl={}}){
 const bounds={...defaults,...ttl}
 if(!Object.values(bounds).every(validTime))throw Error('Ungültige Zeitgrenze')
 async function admin(){
  const user=await requireAdmin()
  if(!user||user.isAllowedAdmin!==true||!key(user.id))throw Error('Kein Zugriff')
  return user.id
 }
 return {
  async query(input){
   const actor=await admin(),q=request(input)
   const snapshot=await load({actor,market:q.market})
   return select(snapshot,q,clock(),bounds,!commit)
  },
  async decide(input){
   const actor=await admin()
   if(!commit)throw Error('Nur Lesen')
   const {id,version,market,state,session}=input
   if(!key(id)||!markets.includes(market)||amount(version)===null||!states.includes(state)||(state==='mine'&&!key(session)))throw Error('Ungültige Entscheidung')
   // commit must atomically recheck identity, version, assignment, live room and invitation status.
   const out=await commit({actor,sec_uid:id,market,state,version,room_id:state==='mine'?session:null,requestedAt:clock()})
   if(!out||amount(out.revision)===null||out.revision<=version||!states.includes(out.previous))throw Error('Konflikt')
   return {revision:out.revision,previous:out.previous}
  }
 }
}
