// Oberchat 23.12.2026, Befund 20:59: Die stuendliche Uebersicht liest nur Seite 1 des Kastens "Jetzt LIVE"
// (8 von 13, live_list_complete=false). NUR ERGAENZEN, nie ersetzen: die gelisteten Profile der Uebersicht bleiben
// (neuere Daten, Raum, Sitzung); dazu kommen die fehlenden Profile eines frischen, vollstaendigen Team-Stands desselben
// Quelltags, der dieselbe Gesamtzahl meldet und jedes gelistete Profil enthaelt. Sonst exakt wie bisher.
// Runde 2: "bisher" wird aus demselben Quelltext erzeugt (Ergaenzungsaufruf durch "return merged;" ersetzt) und per
// deepEqual verglichen; echte normalizeLiveHandle aus lib/live/view.ts; guardOverview und Kachel-Quelle mitgeprueft.
const {test}=require('node:test')
const {readFileSync}=require('node:fs')
const {stripTypeScriptTypes}=require('node:module')
const assert=require('node:assert/strict')
const read=p=>readFileSync('lib/'+p+'.ts','utf8')
const model=stripTypeScriptTypes(read('zoe-ui/model')).replace(/^import .*$/gm,'').replace(/^export /gm,'')
const view=read('live/view')
const vs=view.indexOf('function normalizeLiveHandle(')
const ve=view.slice(vs).search(/\r?\n\}\r?\n/)                 // Funktionsende (LF oder CRLF)
assert.ok(vs>=0&&ve>0,'normalizeLiveHandle in lib/live/view.ts gefunden')
const normalize=new Function(stripTypeScriptTypes(view.slice(vs,vs+ve)+'\n}\n')+';return normalizeLiveHandle')()
const server=read('zoe-ui/server')
const STALE=15*60000
const guardOverview=new Function('TEAM_LIVE_STALE_MS',stripTypeScriptTypes(server.slice(server.indexOf('function guardOverview('),server.indexOf('function teamNow(')))+';return guardOverview')(STALE)
const teil=server.slice(server.indexOf('function teamNow('),server.indexOf('const RECRUITING'))
const AUFRUF='return fillPartialOverview(merged, overview, latest, at, now, dayStart, market, stamp) ?? merged;'
assert.equal(teil.split(AUFRUF).length,2,'Ergaenzungsaufruf genau einmal vorhanden')
const bau=src=>new Function('normalizeLiveHandle','formatLocal','BOARD_ROOM_TTL_MS','TEAM_LIVE_STALE_MS','TZ',
  model+'\n'+stripTypeScriptTypes(src)+'\nreturn {teamNow,teamTileSource}')(normalize,s=>s,360000,STALE,'Europe/Berlin')
const {teamNow,teamTileSource}=bau(teil)
const alt=bau(teil.replace(AUFRUF,'return merged;')).teamNow     // Verhalten ohne Ergaenzung (wie bisher)

const now=Date.parse('2026-12-23T20:01:00Z')                   // 21:01 Berlin
const dayStart=new Date(Date.parse('2026-12-23T05:00:00Z')).toISOString()
const ovAt=Date.parse('2026-12-23T19:59:07Z')                  // Uebersicht 20:59:07, nur Seite 1
const teamAt=Date.parse('2026-12-23T19:48:30Z')                // vollstaendiger Team-Stand 20:48:30
// wie ownInfo(): 8 gelistete Profile der Uebersicht mit eigenen (neueren) Werten und Raum, Zahl 13, dazu Historie
const acht=Array.from({length:8},(_,i)=>({market:'DE',handle:'p'+i,listed:true,diamonds:1000+i,roomId:'700000000000000010'+i}))
const alt0={market:'DE',handle:'frueher',listed:false,diamonds:null}
const info={own:[...acht,alt0],liveCount:13,summary:{asOf:'Stand'},text:'Übersicht'}
const snap=(o={})=>({kind:'ok',rows:[{scraped_at:new Date(ovAt).toISOString(),live_status:'listed',
  live_list_complete:false,live_count:13,logical_today_start:dayStart,...o}]})
const eintrag=(i,o={})=>({handle:'p'+i,diamonds:100+i,roomId:'7000000000000001'+String(i).padStart(2,'0'),...o})
const voll=(o={})=>({market:'DE',scrapedAt:teamAt,liveCount:13,liveNow:Array.from({length:13},(_,i)=>eintrag(i)),...o})
const gelistet=out=>out.own.filter(p=>p.listed).map(p=>p.handle).sort()
const ergaenzt=out=>out.own.some(p=>p.handle==='p12'&&p.listed)

test('20:59-Fall: fehlende 5 Profile ergänzt, die 8 der Übersicht bleiben, Quellenzeiten gesetzt',()=>{
  const s=snap(), out=teamNow(info,s,[voll()],'DE',now)
  assert.equal(out.liveCount,13)
  assert.equal(out.stale,false)
  assert.equal(gelistet(out).length,13)
  for(const p of acht){
    const q=out.own.find(x=>x.handle===p.handle)
    assert.equal(q.diamonds,p.diamonds)                             // neuere Werte bleiben
    assert.equal(q.roomId,p.roomId)                                 // Raum der Uebersicht bleibt
  }
  const p12=out.own.find(x=>x.handle==='p12')
  assert.equal(p12.listed,true)
  assert.equal(p12.diamonds,112)
  assert.equal(p12.teamMeasuredAt,teamAt)                           // Momentwerte mit ihrer (aelteren) Messzeit
  assert.ok(out.own.some(x=>x.handle==='frueher'&&!x.listed))        // Historie bleibt
  assert.match(out.text,/ergänzt aus Team-Stand/)
  assert.equal(out.teamAt,teamAt)                                   // vorsichtige Quellenzeit (teamAsOf)
  assert.equal(out.pageOneAt,ovAt)
  assert.equal(guardOverview(info,out,s,now),out)                   // frisch: guardOverview laesst durch
  const k=teamTileSource(out)
  assert.equal(k.teamMeasuredAt,teamAt)
  assert.match(k.note,/Seite 1\) ergänzt aus Team-Liste, Stand /)
  assert.ok(k.note.includes(new Date(teamAt).toISOString()) && k.note.includes(new Date(ovAt).toISOString()))
  assert.match(k.source,/Übersicht Seite 1 \+ Team/)
})

test('Kachel-Quelle der vollständigen Team-Liste bleibt wie bisher',()=>{
  assert.deepEqual(teamTileSource({teamAt}),{teamMeasuredAt:teamAt,note:'vollständige Team-Liste, Stand '+new Date(teamAt).toISOString(),
    source:'Backstage Jetzt LIVE (Team, alle Seiten)'})
  assert.equal(teamTileSource({}).note,'vollständige Team-Liste, Stand unbekannt')
})

test('Grenzen: Team-Stand genau 15 Min. alt und genau zum Quelltag-Beginn wird noch ergänzt',()=>{
  assert.ok(ergaenzt(teamNow(info,snap(),[voll()],'DE',teamAt+STALE)))
  assert.ok(ergaenzt(teamNow(info,snap({logical_today_start:new Date(teamAt).toISOString()}),[voll()],'DE',now)))
})

test('kein Ergänzen ohne passenden Team-Stand: Ergebnis exakt wie bisher (deepEqual)',()=>{
  const zukunft=now+5*60000
  const fallen=[
    ['Übersicht vollständig',info,snap({live_list_complete:true}),[voll()],now],
    ['Vollständigkeit unbekannt (null)',info,snap({live_list_complete:null}),[voll()],now],
    ['Vollständigkeit fehlt',info,snap({live_list_complete:undefined}),[voll()],now],
    ['live_status unknown',info,snap({live_status:'unknown'}),[voll()],now],
    ['live_status confirmed_empty',info,snap({live_status:'confirmed_empty'}),[voll()],now],
    ['Team-Stand 15 Min. + 1 ms alt',info,snap(),[voll()],teamAt+STALE+1],
    ['Team-Stand Länge ≠ Zahl (13 gemeldet, 12 da)',info,snap(),[voll({liveNow:Array.from({length:12},(_,i)=>eintrag(i))})],now],
    ['Team-Stand mit 0 Profilen (Zahl gleich)',info,snap({live_count:0}),[voll({liveCount:0,liveNow:[]})],now],
    ['Team-Stand vom Vortag',info,snap({logical_today_start:new Date(teamAt+1).toISOString()}),[voll()],now],
    ['Quelltag unbekannt',info,snap({logical_today_start:null}),[voll()],now],
    ['Quelltag ungültig',info,snap({logical_today_start:'kaputt'}),[voll()],now],
    ['fremde Profile im Team-Stand',info,snap({live_count:3}),[voll({liveCount:3,liveNow:[{handle:'x1',diamonds:1},{handle:'x2',diamonds:2},{handle:'x3',diamonds:3}]})],now],
    ['Gesamtzahl weicht ab',info,snap({live_count:14}),[voll()],now],
    ['gelistetes Profil fehlt im Team-Stand',info,snap(),[voll({liveNow:[...Array.from({length:12},(_,i)=>eintrag(i+1)),eintrag(13)]})],now],
    ['ungültiger Handle im Team-Stand',info,snap(),[voll({liveNow:[...Array.from({length:12},(_,i)=>eintrag(i)),{handle:'bad/handle',diamonds:1}]})],now],
    ['doppelter Team-Handle nach Normalisierung',info,snap(),[voll({liveNow:[...Array.from({length:12},(_,i)=>eintrag(i)),{handle:'@P0',diamonds:1}]})],now],
    ['doppelter Handle auf Seite 1',{...info,own:[...acht,{...acht[0]},alt0]},snap(),[voll()],now],
    ['Übersicht in der Zukunft',info,snap({scraped_at:new Date(zukunft).toISOString()}),[voll({scrapedAt:now-5*60000})],now],
    ['nur Team-Stand eines anderen Markts',info,snap(),[voll({market:'FR'})],now],
    ['gleicher Zeitstempel wie Übersicht',info,snap(),[voll({scrapedAt:ovAt})],now],
    ['Team-Stand neuer als Übersicht',info,snap(),[voll({scrapedAt:ovAt+1000})],now],
    ['nichts zu ergänzen (alle schon auf Seite 1)',info,snap({live_count:8}),[voll({liveCount:8,liveNow:Array.from({length:8},(_,i)=>eintrag(i))})],now],
  ]
  for(const [name,i,s,t,n] of fallen){
    const neu=teamNow(i,s,t,'DE',n), vorher=alt(i,s,t,'DE',n)
    assert.deepEqual(neu,vorher,name)
    assert.deepEqual(guardOverview(i,neu,s,n),guardOverview(i,vorher,s,n),name+' (guardOverview)')
    assert.equal(neu.pageOneAt,undefined,name)
  }
  // Zukunftsfall ausdruecklich: bleibt "LIVE-Stand abgelaufen" (stale, Zahl unklar)
  const s=snap({scraped_at:new Date(zukunft).toISOString()}), t=[voll({scrapedAt:now-5*60000})]
  const g=guardOverview(info,teamNow(info,s,t,'DE',now),s,now)
  assert.equal(g.stale,true)
  assert.equal(g.liveCount,null)
})

test('Sitzungswechsel: neuerer Raum der Übersicht bleibt, älterer Team-Raum wird nicht übernommen',()=>{
  const t=voll({liveNow:Array.from({length:13},(_,i)=>eintrag(i,i===0?{roomId:'7000000000000000999'}:{}))})
  const out=teamNow(info,snap(),[t],'DE',now)
  assert.equal(out.own.find(x=>x.handle==='p0').roomId,acht[0].roomId)
  assert.equal(gelistet(out).length,13)
})

test('ohne Raum-ID der Übersicht ergänzt mergeTeamFields weiter die Räume, auch wenn das Ergänzen nicht greift',()=>{
  const ohneRaum={...info,own:acht.map(({roomId,...p})=>p)}
  // aelterer Team-Stand: mergeTeamFields ergaenzt nur mit Team-Messwerten (server.ts, "at < stamp && !raw")
  const mitWerten=voll({liveNow:Array.from({length:13},(_,i)=>eintrag(i,{teamMetrics:{duration:600}}))})
  const out=teamNow(ohneRaum,snap({live_count:14}),[mitWerten],'DE',now)  // Gesamtzahl weicht ab: kein Ergaenzen
  assert.equal(gelistet(out).length,8)
  assert.equal(out.own.find(x=>x.handle==='p3').roomId,'700000000000000103')
})

test('Keine doppelte Raum-ID beim Zusammenfuehren zweier jeweils eindeutiger Listen',()=>{
  const team=voll()
  team.liveNow[12].roomId=acht[0].roomId
  assert.equal(new Set(team.liveNow.map(p=>p.roomId)).size,13)
  const out=teamNow(info,snap(),[team],'DE',now)
  assert.equal(gelistet(out).length,8)
  assert.equal(out.own.find(p=>p.handle==='p0').roomId,acht[0].roomId)
  assert.equal(ergaenzt(out),false)
})
