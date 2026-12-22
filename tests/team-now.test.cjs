const {test}=require('node:test')
const {readFileSync}=require('node:fs')
const {stripTypeScriptTypes}=require('node:module')
const assert=require('node:assert/strict')
const read=p=>readFileSync('lib/zoe-ui/'+p+'.ts','utf8')
const model=stripTypeScriptTypes(read('model')).replace(/^import .*$/gm,'').replace(/^export /gm,'')
const server=read('server')
const team=stripTypeScriptTypes(server.slice(server.indexOf('function teamNow('),server.indexOf('const RECRUITING')))
const {teamNow,buildCandidates,queryProfiles}=new Function('normalizeLiveHandle','formatLocal','BOARD_ROOM_TTL_MS','TEAM_LIVE_STALE_MS','TZ',model+'\n'+team+'\nreturn {teamNow,buildCandidates,queryProfiles}')(h=>h.toLowerCase(),s=>s,360000,15*60000,'Europe/Berlin')
const now=Date.parse('2026-12-19T20:00:00Z')
const base={own:[{market:'DE',handle:'past',listed:true,diamonds:1}],liveCount:8,summary:{asOf:'Stand'}}
const list={market:'DE',scrapedAt:now,liveCount:81,liveNow:Array.from({length:81},(_,i)=>({handle:'c'+i,diamonds:i}))}
const snapshot={kind:'ok',rows:[{scraped_at:new Date(now-3000).toISOString(),live_status:'listed',live_list_complete:false,live_count:81}]}
test('Vollständige Teamliste ersetzt gekürzte Übersicht, ohne alte oder fremde Lives',()=>{
 const info=teamNow(base,snapshot,[list], 'DE',now)
 const all=buildCandidates({now,rooms:[],checks:[],freeIds:{DE:new Set(),FR:new Set()},decisions:[],watch:new Map(),own:info.own,ownStale:{DE:info.stale,FR:false},roomTTL:360000,checkTTL:300000})
 const req={market:'DE',view:'today',search:'',only:false,order:'diamonds',offset:0,limit:24}
 const result=queryProfiles(all,req)
 assert.equal(result.items.length,81)
 assert.equal(result.items[0].handle,'c80')
 assert.equal(result.items[80].diamonds,0)
 assert.equal(queryProfiles(all,{...req,market:'FR'}).total,0)
 assert.equal(queryProfiles(all,{...req,view:'live'}).total,0)
 assert.equal(queryProfiles(all,{...req,view:'own'}).items.length,24)
})
test('Falscher Markt, unvollständige, doppelte, ältere und zukünftige Stände ersetzen keine Daten',()=>{
 for(const patch of [{market:'FR'},{scrapedAt:now-4000},{scrapedAt:now+1}])
   assert.equal(teamNow(base,snapshot,[{...list,...patch}],'DE',now),base)
 // Integration 1.4 (Codex-P2 Runde 2): neuerer, aber unvollstaendiger oder doppelter Team-Stand
 // faellt nicht auf die aeltere Uebersicht zurueck ('past' darf nicht wieder LIVE sein)
 // Codex-P3 Runde 3: auch ein syntaktisch ungueltiges Handle macht den Stand unbrauchbar
 for(const patch of [{liveCount:82},{liveCount:2,liveNow:[list.liveNow[0],list.liveNow[0]]},{liveCount:1,liveNow:[{handle:'bad/handle',diamonds:1}]}]){
   const out=teamNow(base,snapshot,[{...list,...patch}],'DE',now)
   assert.equal(out.liveCount,null)
   assert.equal(out.stale,true)
   assert.ok(out.own.every(p=>!p.listed))
 }
 // gleicher Zeitstempel wie die Uebersicht: Uebersicht bleibt gueltig
 const same=Date.parse(snapshot.rows[0].scraped_at)
 // Hotfix 7.1.7 (teamAsOf getrennt): Ergebnis inhaltlich gleich der Uebersicht (Kopie statt Referenz)
 assert.deepEqual(teamNow(base,snapshot,[{...list,scrapedAt:same,liveCount:82}],'DE',now),base)
 // Integration 1.4: abgelaufener, aber neuerer Team-Stand holt keine beendeten Lives zurueck
 const expired=teamNow(base,{kind:'empty'},[{...list,scrapedAt:now-15*60000-1}],'DE',now) // Update 7: Gueltigkeit 15 Min. (10-Min.-Takt + 5, wie teamFreshness)
 assert.equal(expired.liveCount,null)
 assert.equal(expired.stale,true)
 assert.ok(expired.own.every(p=>!p.listed))
})
test('Eine neue bestätigte leere Liste beendet die bisher laufenden Streams',()=>{
 const out=teamNow(base,snapshot,[{...list,liveCount:0,liveNow:[]}],'DE',now)
 assert.equal(out.liveCount,0)
 assert.ok(out.own.every(p=>!p.listed))
})
