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

// Hotfix 7.1.10 (Sichtpruefung 23.12.2026 03:04): Uebersicht 03:00 NEUER als Team-Stand 02:55.
// Vorher: Team-Felder komplett verworfen, Kacheln ohne Dauer/Zuschauer ("kein Raum").
test('7.1.10: neuere Übersicht behält LIVE-Liste, Team-Felder derselben Sitzung werden ergänzt', () => {
  const ovAt = now - 60_000, teamAt = now - 6 * 60_000
  const own = [{market:'DE',handle:'anna',listed:true,diamonds:500},{market:'DE',handle:'bert',listed:true,diamonds:7,roomId:'7000000000000000002'},{market:'DE',handle:'cleo',listed:false,diamonds:null}]
  const info = {own, liveCount:2, summary:{asOf:'Stand'}, text:'Übersicht'}
  const snap = {kind:'ok',rows:[{scraped_at:new Date(ovAt).toISOString(),live_status:'listed',live_list_complete:true,live_count:2}]}
  const m = (d) => ({start:null,eyes:null,views:null,average:null,plays:null,likes:null,duration:d,totalEst:1200,avgEst:35})
  const teamList = {market:'DE',scrapedAt:teamAt,liveCount:3,liveNow:[
    {handle:'anna',diamonds:400,roomId:'7000000000000000001',teamMetrics:m(3600)},
    {handle:'bert',diamonds:5,roomId:'7000000000000000099',teamMetrics:m(60)},   // anderer Raum -> nicht mischen
    {handle:'cleo',diamonds:1,roomId:'7000000000000000003',teamMetrics:m(60)}]}  // laut Übersicht nicht LIVE
  const out = teamNow(info, snap, [teamList], 'DE', now)
  const a = out.own.find(p => p.handle === 'anna')
  assert.equal(a.listed, true); assert.equal(a.diamonds, 500)             // Übersicht bleibt maßgeblich
  assert.equal(a.roomId, '7000000000000000001')
  assert.equal(a.teamMeasuredAt, teamAt)                                  // Messzeit des Team-Stands
  assert.deepEqual([a.teamMetrics.duration, a.teamMetrics.totalEst, a.teamMetrics.avgEst], [3600, 1200, 35])
  assert.equal(out.own.find(p => p.handle === 'bert').teamMetrics, undefined)
  assert.equal(out.own.find(p => p.handle === 'cleo').listed, false)
  assert.equal(out.liveCount, 2)
  // Kachel: Dauer und Schätzwerte sichtbar, "seit ca." = Messzeit - Dauer
  const all = buildCandidates({now,rooms:[],checks:[],freeIds:{DE:new Set(),FR:new Set()},decisions:[],watch:new Map(),own:out.own,ownStale:{DE:false,FR:false},roomTTL:360000,checkTTL:300000})
  const item = queryProfiles(all,{market:'DE',view:'own',search:'anna',only:false,order:'diamonds',offset:0,limit:24}).items.find(i => i.handle === 'anna')
  assert.equal(item.minutes, 60)
  assert.equal(item.seitCa, teamAt - 3600_000)
  assert.deepEqual([item.viewsEst, item.averageEst], [1200, 35])
  // zu alter Team-Stand (> 15 Min.) oder Abstand zur Übersicht > 15 Min.: nichts ergänzen
  assert.equal(teamNow(info, snap, [{...teamList, scrapedAt: now - 15*60000 - 1}], 'DE', now), info)
  const snapNew = {kind:'ok',rows:[{...snap.rows[0], scraped_at:new Date(now).toISOString()}]}
  assert.equal(teamNow(info, snapNew, [{...teamList, scrapedAt: now - 15*60000 - 1}], 'DE', now), info)
  // doppelter Handle im Team-Stand: nicht zuordnen
  const dup = {...teamList, liveNow:[teamList.liveNow[0], {...teamList.liveNow[0], roomId:'7000000000000000004'}]}
  assert.equal(teamNow(info, snap, [dup], 'DE', now), info)
})

test('7.1.10 Codex-P2: Übersichtswerte behalten ihre Messzeit, Dauer eigene; beendete Sitzung wird nicht gemischt', () => {
  const ovAt = now - 60_000, teamAt = now - 6 * 60_000, roomAt = now - 3 * 60_000
  const m = (o) => ({start:null,eyes:null,views:null,average:null,plays:null,likes:null,duration:null,totalEst:null,avgEst:null,...o})
  const ovStart = teamAt - 3600_000
  const own = [{market:'DE',handle:'anna',listed:true,diamonds:500,teamMeasuredAt:ovAt,teamMetrics:m({start:ovStart,eyes:100,views:1000})}]
  const info = {own, liveCount:1, summary:{asOf:'Stand'}, text:'Übersicht'}
  const snap = {kind:'ok',rows:[{scraped_at:new Date(ovAt).toISOString(),live_status:'listed',live_list_complete:true,live_count:1}]}
  const teamList = {market:'DE',scrapedAt:teamAt,liveCount:1,liveNow:[{handle:'anna',diamonds:400,roomId:'7000000000000000001',teamMetrics:m({eyes:50,views:500,duration:3600,totalEst:1200})}]}
  const out = teamNow(info, snap, [teamList], 'DE', now)
  const a = out.own[0]
  assert.deepEqual([a.teamMeasuredAt, a.teamDurationAt], [ovAt, teamAt])
  assert.deepEqual([a.teamMetrics.eyes, a.teamMetrics.views, a.teamMetrics.duration], [100, 1000, 3600])
  const room = {market:'DE',room:'7000000000000000001',handle:'anna',start:ovStart,startKnown:true,live:true,at:roomAt,measuredAt:roomAt,viewersNow:70,viewersTotal:700,likes:null,diamonds:null}
  const all = buildCandidates({now,rooms:[room],checks:[],freeIds:{DE:new Set(),FR:new Set()},decisions:[],watch:new Map(),own:out.own,ownStale:{DE:false,FR:false},roomTTL:360000,checkTTL:300000})
  const item = queryProfiles(all,{market:'DE',view:'own',search:'anna',only:false,order:'diamonds',offset:0,limit:24}).items.find(i => i.handle === 'anna')
  assert.deepEqual([item.eyes, item.views], [100, 1000])          // Übersicht 1 Min. alt ist neuer als Raum 3 Min.
  assert.equal(item.seitCa, teamAt - 3600_000)
  // Neustart: Übersicht-Start 2 Min. vor jetzt, Team-Stand zeigt 60 Min. Dauer -> nicht mischen
  const restart = {...info, own:[{...own[0], teamMetrics:m({start:now-2*60_000,eyes:3})}]}
  assert.equal(teamNow(restart, snap, [teamList], 'DE', now), restart)
})

test('7.1.10 Codex-P2 Runde 2: ältere Team-Momentwerte nie mit Übersichts-Messzeit; Start ohne Team-Beleg mischt nicht', () => {
  const ovAt = now - 60_000, teamAt = now - 6 * 60_000, roomAt = now - 3 * 60_000
  const m = (o) => ({start:null,eyes:null,views:null,average:null,plays:null,likes:null,duration:null,totalEst:null,avgEst:null,...o})
  const own = [{market:'DE',handle:'anna',listed:true,diamonds:500,teamMeasuredAt:ovAt,teamMetrics:m({})}]
  const info = {own, liveCount:1, summary:{asOf:'Stand'}, text:'Übersicht'}
  const snap = {kind:'ok',rows:[{scraped_at:new Date(ovAt).toISOString(),live_status:'listed',live_list_complete:true,live_count:1}]}
  const teamList = {market:'DE',scrapedAt:teamAt,liveCount:1,liveNow:[{handle:'anna',diamonds:400,roomId:'7000000000000000001',teamMetrics:m({eyes:50,views:500,duration:3600})}]}
  const a = teamNow(info, snap, [teamList], 'DE', now).own[0]
  assert.deepEqual([a.teamMetrics.eyes, a.teamMetrics.views, a.teamMetrics.duration], [null, null, 3600])
  // Übersicht kennt Start, Team-Stand hat weder Start noch Dauer: nicht mischen
  const withStart = {...info, own:[{...own[0], teamMetrics:m({start:now-30*60_000})}]}
  const bare = {...teamList, liveNow:[{...teamList.liveNow[0], teamMetrics:m({totalEst:900})}]}
  assert.equal(teamNow(withStart, snap, [bare], 'DE', now), withStart)
})
