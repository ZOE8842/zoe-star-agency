const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm")
const tick=()=>new Promise(r=>setImmediate(r))
function mount(file,roomTest=false,timers={}){
 const nodes={}, loads=[], path=[], edits=[], store=new Map()
 const localStorage={getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)}
 const win={addEventListener(){},removeEventListener(){},dispatchEvent(){},scrollTo(){},sessionStorage:localStorage,location:{assign:s=>path.push(s)}}
 function node(){return {after(){},classList:{toggle(){},remove(){}},dataset:{},events:{},querySelector:k=>nodes[k]??=node(),querySelectorAll:()=>[],contains:()=>true,addEventListener(k,f){this.events[k]=f},removeEventListener(){},setAttribute(k,v){this[k]=v},showModal(){this.open=true},close(){this.open=false}}}
 const root=node()
 const ctx={window:win,localStorage,AbortController,Event,setInterval:()=>1,setTimeout:()=>1,clearInterval(){},clearTimeout(){},console,...timers}
 vm.runInNewContext(fs.readFileSync('public/zoe-ui/'+file,'utf8'),ctx)
 const app=win.ZoeUI.mount({shadowRoot:root},{query:(q,o)=>new Promise((resolve,reject)=>loads.push({...q,signal:o&&o.signal,resolve,reject})),decide(q){edits.push(q);throw Error('test')}},{start:'live',market:'DE',roomTest})
 const click=(a,id)=>root.events.click({target:{closest:s=>s==='[data-a]'?{dataset:{a},closest:()=>id?{dataset:{id}}:null}:null}})
 const profile={id:'de1',handle:'probe_de',market:'DE',eligible:'free',status:'active',session:1000,live:true,version:1,diamonds:600,minutes:20,liveUrl:'https://www.tiktok.com/@probe_de/live'}
 const resolve=async(p=profile,flags={})=>{loads.at(-1).resolve({counts:{live:1,own:0,master:1,watch:1},total:p?1:0,items:p?[p]:[],summary:{asOf:'10:00'},feedOK:true,...flags});await tick()}
 return {app,click,nodes,loads,resolve,path,profile,edits}
}
test('Ausgeblendete Profile mit negativer Prüfung haben keine belegte Agenturbindung',async()=>{
 const {app,click,loads,resolve,profile,nodes,edits}=mount('zoe.js')
 await resolve()
 click('go-hidden')
 assert.equal(loads.at(-1).view,'hidden')
 await resolve({...profile,hidden:true,eligible:'bound'})
 assert.match(nodes['#results'].innerHTML,/Nicht einladbar/)
 assert.doesNotMatch(nodes['#results'].innerHTML,/\bgebunden\b/i)
 click('profile',profile.id)
 assert.ok(nodes.dialog.open)
 assert.match(nodes.dialog.innerHTML,/Deutschland · Nicht einladbar/)
 assert.doesNotMatch(nodes.dialog.innerHTML,/\bgebunden\b/i)
 assert.equal(edits.length,0)
 app.destroy()
})
for(const file of ['zoe.js','scout-1.1.js']){
 test(file+' Länderwechsel und Fehler ohne fremde Daten',async()=>{
   const {app,click,nodes,loads,resolve,path}=mount(file)
   await resolve()
   assert.match(nodes['#results'].innerHTML,/probe_de/)
   click('market-FR')
   assert.match(nodes['#body'].innerHTML,/geladen/)
   assert.equal(nodes[file==='zoe.js'?'header .u7-bell':'header .bell'].disabled,true)
   assert.doesNotMatch(nodes.aside.innerHTML,/Push-Planung/)
   loads.at(-1).reject(Error('mock'))
   await tick()
   assert.match(nodes.header.innerHTML,/Menü öffnen/)
   assert.match(nodes['#body'].innerHTML,/Erneut versuchen/)
   click('alerts')
   if(file==='zoe.js'){
     assert.ok(nodes.dialog.open)
     assert.match(nodes['[data-supporter-body]'].innerHTML,/scouting#supporter-watchlist/)
     assert.doesNotMatch(nodes['[data-supporter-body]'].innerHTML,/probe_de|tiktok\.com/)
     click('close')
   }else assert.ok(!nodes.dialog.open)
   click('more');assert.doesNotMatch(nodes.dialog.innerHTML,/Push-Planung/)
   click('close');click('market-DE');click('go-push')
   assert.deepEqual(path,['/portal/admin/planung']);app.destroy()
 })
 test(file+' nur eine gefilterte Anfrage für Supporter',async()=>{
   const {app,click,loads,resolve}=mount(file)
   await resolve();click('showwatch')
   assert.equal(loads.length,2)
   assert.ok(loads.at(-1).support==='gift'||loads.at(-1).only);app.destroy()
 })
 test(file+' veraltetes Profil wird geschlossen',async()=>{
   const {app,click,resolve,nodes,profile,edits}=mount(file)
   await resolve();click('profile',profile.id)
   assert.ok(nodes.dialog.open)
   nodes['[data-id]']={dataset:{id:profile.id}}
   app.refresh();await resolve({...profile,eligible:'bound',version:2})
   assert.equal(nodes.dialog.open,false);assert.equal(edits.length,0);app.destroy()
 })
 test(file+' späte DE-Antwort überschreibt FR nicht',async()=>{
   const {app,click,loads,resolve,profile,nodes}=mount(file)
   click('market-FR');await resolve({...profile,market:'FR',handle:'probe_fr'})
   loads[0].resolve({counts:{},total:1,items:[profile],summary:{asOf:'alt'}});await tick()
   assert.match(nodes['#results'].innerHTML,/probe_fr/);assert.doesNotMatch(nodes['#results'].innerHTML,/probe_de/);app.destroy()
 })
}
test('ZOE Navigation, Tages-/Monatswechsel, eigene LIVE und Layoutwechsel',async()=>{
 const {app,click,loads,resolve,nodes}=mount('zoe.js')
 await resolve()
 // Hotfix 7.1.6 (C1): 'go-master' fuehrt ins LIVE-Scouting, keine Masterliste in der App
 for(const view of ['master','off','hidden','mine','today']){
  click('go-'+view);await resolve(null);assert.equal(loads.at(-1).view,view==='master'?'live':view)
  assert.doesNotMatch(nodes['#body'].innerHTML,/nicht geladen/)
 }
 let before=loads.length;click('month');assert.match(nodes['#body'].innerHTML,/im Monat/);click('day');assert.equal(loads.length,before)
 click('go-own');await resolve(null);assert.equal(loads.at(-1).view,'today')
 before=loads.length;click('list');click('grid');assert.equal(loads.length,before)
 click('own-all');await resolve(null);assert.equal(loads.at(-1).view,'own');app.destroy()
})
test('Neue Sitzung bei unveränderter Version schließt altes Profil',async()=>{
 const {app,click,resolve,nodes,profile}=mount('zoe.js')
 await resolve();click('profile',profile.id)
 assert.ok(nodes.dialog.open);nodes['[data-id]']={dataset:{id:profile.id}}
 app.refresh();await resolve({...profile,session:2000})
 assert.equal(nodes.dialog.open,false);app.destroy()
})
for(const file of ['zoe.js','scout-1.1.js']){
 test(file+' Direktlink ohne Vorschau und ohne Videoanfrage',async()=>{
  const {app,click,nodes,profile,resolve}=mount(file)
  await resolve()
  if(file==='zoe.js'){
   // Update 7 (Nesip 22.12.): Liste = eine Zeile je Creator, der Link steht erst im Detail
   assert.match(nodes['#results'].innerHTML,/class="scout-row"[^>]*data-a="profile"/)
   assert.doesNotMatch(nodes['#results'].innerHTML,/tiktok\.com|<video|iframe/)
  }else assert.match(nodes['#results'].innerHTML,/https:\/\/www.tiktok.com\/@probe_de\/live"/)
  click('profile',profile.id)
  assert.doesNotMatch(nodes.dialog.innerHTML,/room-test|iframe/)
  assert.match(nodes.dialog.innerHTML,/noopener noreferrer/)
  if(file==='zoe.js'){
   assert.match(nodes.dialog.innerHTML,/LIVE öffnen · extern/)
   assert.match(nodes.dialog.innerHTML,/<h3>Prüfung<\/h3>/)
  }
  app.destroy()
 })
 test(file+' Scout: kein Einbettungsversuch, nur Direktlink',async()=>{
  const {app,click,nodes,profile,resolve}=mount(file,true)
  await resolve()
  click('profile',profile.id)
  // Agent 04 (Hinweis 00): fremdes Profil -> kein Einbettungsversuch, nur Direktlink
  assert.doesNotMatch(nodes.dialog.innerHTML,/room-test|iframe/)
  assert.match(nodes.dialog.innerHTML,/https:\/\/www.tiktok.com\/@probe_de\/live"[^>]*target="_blank" rel="noopener noreferrer"/)
  click('room-test',profile.id)
  assert.doesNotMatch(nodes.dialog.innerHTML,/iframe|www.tiktok.com\/@probe_de\/live" title/)
  app.destroy()
 })
 test(file+' Scout-Liste Update 7: nur geprüft frei als Karte, Prüfung fehlt nur als Zahl',{skip:file!=='zoe.js'&&'nur ZOE-UI (Scout 1.1 hat eine eigene Oberflaeche)'},async()=>{
  // Korrektur Nesip 22.12.: keine Karte ohne Pruefung; Quelle klein auf der Karte; kein Video
  const offen=mount(file,true)
  await offen.resolve({...offen.profile,eligible:'pending'})
  assert.doesNotMatch(offen.nodes['#results'].innerHTML,/class="scout-card"|data-a="mine"|<video|iframe/)
  offen.app.destroy()
  const frei=mount(file,true)
  await frei.resolve({...frei.profile,quelle:'neu'})
  assert.match(frei.nodes['#results'].innerHTML,/<span class="chip q-neu">neu<\/span>/)
  assert.doesNotMatch(frei.nodes['#results'].innerHTML,/<video|iframe|Prüfung fehlt/)
  frei.app.destroy()
 })
 test(file+' keine unsicheren Handles oder veralteten Links',async()=>{
  for(const [delta,flags] of [[{handle:'bad?x=3'}],[{hidden:true}],[{}, {feedOK:false}],[{market:'FR'}]]){
   const {app,resolve,nodes,profile}=mount(file,true)
   await resolve({...profile,...delta},flags)
   assert.doesNotMatch(nodes['#results'].innerHTML,/tiktok.com\/@|room-test|Prüfung offen/)
   app.destroy()
  }
 })
 test(file+' Backstage nur mit verlustfreier, eigener Raum-ID im Test',async()=>{
  for(const backstageRoomId of ['7721115309029034785',7721115309029034785,undefined,'1&token=x']){
   const {app,click,resolve,nodes,profile}=mount(file,true)
   await resolve();click('go-own')
   await resolve({...profile,own:true,eligible:'own',backstageRoomId})
   click('profile',profile.id)
   assert.match(nodes.dialog.innerHTML,/tiktok.com\/@probe_de\/live/)
   if(backstageRoomId==='7721115309029034785'){
    click('room-test',profile.id)
    assert.match(nodes.dialog.innerHTML,/live-backstage.tiktok.com\/portal\/anchor\/live\/room\?id=7721115309029034785&amp;enter_from=live_list/)
    click('market-FR');assert.equal(nodes.dialog.open,false)
   }else assert.doesNotMatch(nodes.dialog.innerHTML,/room-test/)
   app.destroy()
  }
 })
}
// Agent 04 (Codex P2, Abgleich 1.7): Profil-Link folgt dem Abrufzustand
test('zoe.js offenes Profil: Link weg nach misslungenem Abruf, sofort zurueck nach Erfolg',async()=>{
 const {app,click,nodes,loads,profile,resolve}=mount('zoe.js')
 await resolve()
 click('profile',profile.id)
 assert.match(nodes.dialog.innerHTML,/tiktok.com\/@probe_de\/live/)
 nodes['[data-id]']={dataset:{id:profile.id}}
 nodes['.bigperson']={}
 app.refresh();loads.at(-1).reject(new Error('netz'));await tick()
 assert.doesNotMatch(nodes.dialog.innerHTML,/tiktok.com\/@probe_de\/live/)
 app.refresh();await resolve()
 assert.match(nodes.dialog.innerHTML,/tiktok.com\/@probe_de\/live/)
 app.destroy()
})

for(const market of ['DE','FR'])for(const filter of ['gift','visit'])for(const view of ['live','own']){
 test(market+' '+view+' '+filter+' inaktive Erfassung, Historie, Wiederanlauf und Filter löschen',async()=>{
   const {app,click,resolve,nodes,loads,profile,edits}=mount('zoe.js')
   const p={...profile,market,own:view==='own'}
   const result=()=>nodes['#results'].innerHTML
   await resolve()
   if(market==='FR'){click('market-FR');await resolve(p)}
   if(view==='own'){click('go-own');await resolve(p)}
   click('watch');click('sup-'+filter)
   assert.equal(loads.at(-1).support,filter)
   assert.equal(loads.at(-1).market,market)
   await resolve(null,{supportState:'inactive'})
   assert.match(result(),/Erfassung unklar/)
   if(view==='live') assert.match(result(),/scouting#supporter-watchlist/)
   assert.doesNotMatch(result(),/Keine Treffer/)
   assert.match(result(),/data-a="clear"/)
   app.refresh();await resolve(p,{supportState:'inactive',ownList:{state:'complete',shown:1,total:1,note:'Test'}})
   assert.match(result(),/probe_de/)
   assert.match(result(),/Erfassung unklar/)
   app.refresh();await resolve(null,{supportState:'ok'})
   assert.match(result(),/Keine Treffer/)
   if(view==='live'){
     assert.match(result(),/scouting#supporter-watchlist/)
     assert.match(result(),filter==='gift'?/erfassten Geschenken/:/erfassten Besuchen/)
   }
   assert.doesNotMatch(result(),/Erfassung unklar|Erfassung aus/)
   app.refresh();await resolve(null,{supportState:'missing'})
   assert.match(result(),/Daten nicht verfügbar/)
   if(view==='live') assert.match(result(),/scouting#supporter-watchlist/)
   click('clear');assert.equal(loads.at(-1).support,'all')
   await resolve(p,{supportState:'inactive',ownList:{state:'complete',shown:1,total:1,note:'Test'}})
   assert.match(result(),/probe_de/)
   assert.equal(edits.length,0)
   app.destroy()
 })
}

function delayed(){
 const timers=new Map()
 // Nr. 29: Promise aus demselben Realm wie die Abfragen (sonst verschiebt ein Thenable-Schritt die Reihenfolge in Promise.race)
 const a=mount('zoe.js',false,{Promise,setTimeout(fn,ms){timers.set(fn,ms);return fn},clearTimeout(fn){timers.delete(fn)}})
 return {...a,advance(){for(const [fn,ms] of [...timers])if(ms===12000){timers.delete(fn);fn()}},
  // Nr. 29: alle Zeitgeber mit dieser Frist bzw. nur den zuerst gesetzten auslösen
  fire(ms){for(const [fn,m] of [...timers])if(m===ms){timers.delete(fn);fn()}},
  fireFirst(ms){for(const [fn,m] of [...timers])if(m===ms){timers.delete(fn);fn();return}}}
}
test('Lange Antwort im ersten Aufruf: Hinweis ohne automatische Zweitanfrage, danach Daten',async()=>{
 const {app,advance,nodes,loads,resolve}=delayed()
 advance()
 // FEHLERABSCHLUSS-0559: der Hinweis bietet keinen Neustart an, solange der erste Abruf läuft
 assert.match(nodes['#body'].innerHTML,/läuft weiter, die Ansicht erscheint von selbst/)
 assert.doesNotMatch(nodes['#body'].innerHTML,/Erneut versuchen|neu starten/)
 assert.equal(loads.length,1)
 await resolve()
 assert.match(nodes['#results'].innerHTML,/probe_de/)
 assert.doesNotMatch(nodes['#body'].innerHTML,/dauert länger/)
 app.destroy()
})
test('Meine Creator: manueller Neuversuch, alte Antwort und alte Zeitgeber bleiben wirkungslos',async()=>{
 const {app,advance,nodes,loads,click,resolve,profile,edits}=delayed()
 click('go-own');advance()
 assert.match(nodes['#body'].innerHTML,/dauert länger/)
 // FEHLERABSCHLUSS-0559: ein Neuversuch während des laufenden Abrufs startet keinen zweiten
 click('retry')
 assert.equal(loads.length,2)
 assert.equal(loads.at(-1).view,'today')
 assert.doesNotMatch(nodes['#body'].innerHTML,/Erneut versuchen/)
 await resolve(null,{ownList:{state:'empty',shown:0,total:0,note:'Test'}})
 const html=nodes['#body'].innerHTML
 loads[0].reject(Error('alt'));await tick();advance()
 assert.equal(nodes['#body'].innerHTML,html)
 assert.equal(edits.length,0)
 app.destroy()
})
test('Bestehende Daten bei langer Hintergrundaktualisierung erhalten',async()=>{
 const {app,advance,nodes,resolve}=delayed()
 await resolve()
 const html=nodes['#body'].innerHTML
 app.refresh();advance()
 assert.equal(nodes['#body'].innerHTML,html)
 await resolve()
 app.destroy();advance()
})

test('FEHLERABSCHLUSS-0559: nach einem Fehler startet Erneut versuchen genau einen neuen Abruf',async()=>{
 const {app,nodes,loads,click,resolve}=delayed()
 loads.at(-1).reject(Error('weg'));await tick()
 assert.match(nodes['#body'].innerHTML,/Erneut versuchen/)
 click('retry');click('retry')
 assert.equal(loads.length,2)
 await resolve()
 assert.match(nodes['#results'].innerHTML,/probe_de/)
 app.destroy()
})
// FEHLERABSCHLUSS-0559: "Jetzt LIVE" aus der stündlichen Overview ab 15 Min. als veraltet kennzeichnen (nur Anzeige)
for(const [min,alt] of [[5,false],[14.9,false],[15,true],[20,true]]){
 test('FEHLERABSCHLUSS-0559: Jetzt LIVE nach '+min+' Min. '+(alt?'veraltet':'aktuell'),async()=>{
  const {app,click,nodes,resolve}=mount('zoe.js')
  await resolve()
  click('go-today')
  const at=new Date(Date.now()-min*60000).toISOString()
  const live={key:'liveNow',label:'Jetzt LIVE',value:7,state:'exact',kind:'ist',unit:'count',source:'Backstage Übersicht (Jetzt LIVE)',period:'zum Messzeitpunkt',note:'7 LIVE'}
  await resolve(null,{summary:{asOf:'10:00',board:{market:'DE',day:{valid:true,stale:false,measuredAt:at,metrics:[live]}}}})
  const html=Object.values(nodes).map(n=>n&&n.innerHTML||'').join('\n')
  const tile=(html.match(/<button type="button" data-a="go-own"[^]*?<\/button>/)||[''])[0]
  assert.match(tile,/Jetzt LIVE/)
  assert.equal(/k-old">veraltet/.test(tile),alt)
  assert.equal(/älter als 15 Min\./.test(tile),alt)
  app.destroy()
 })
}
for(const [teamMin,overviewMin,old] of [[3,57,false],[16,5,true]]){
 test('Jetzt LIVE verwendet Teamzeit '+teamMin+' statt Tageskarte '+overviewMin,async()=>{
  const {app,click,nodes,resolve}=mount('zoe.js')
  await resolve()
  click('go-today')
  const now=Date.now(),at=new Date(now-overviewMin*60000).toISOString()
  const live={key:'liveNow',label:'Jetzt LIVE',value:20,state:'exact',kind:'ist',unit:'count',
   source:'Backstage Jetzt LIVE (Team, alle Seiten)',period:'zum Messzeitpunkt',
   note:'vollständige Team-Liste, Stand Teamzeit',teamMeasuredAt:now-teamMin*60000}
  await resolve(null,{summary:{asOf:'10:00',board:{market:'DE',day:{valid:true,stale:false,measuredAt:at,metrics:[live]}}}})
  const html=Object.values(nodes).map(n=>n&&n.innerHTML||'').join('\n')
  const tile=(html.match(/<button type="button" data-a="go-own"[^]*?<\/button>/)||[''])[0]
  assert.match(tile,/Jetzt LIVE/)
  assert.equal(/k-old">veraltet/.test(tile),old)
  assert.match(tile,/Stand Teamzeit/)
  app.destroy()
 })
}
// FEHLERABSCHLUSS-0559 (Prüfer B P3): Beschriftung nennt gespeicherte Räume, nicht "beobachtet seit"
test('FEHLERABSCHLUSS-0559: Historienzeile spricht von gespeicherten LIVEs',()=>{
 const ui=fs.readFileSync('vendor/zoe-ui/src/ui.js','utf8')
 assert.match(ui,/'Erfasste LIVEs'\+\(bSeit\?' ab '\+bSeit:''\)/)
 assert.doesNotMatch(ui,/'Beobachtet'\+\(bSeit/)
})
// RANDFALL-A (FEHLERABSCHLUSS-0559): Antwort eines älteren Abrufs nach Ansichtswechsel
// darf die neue Ansicht weder überschreiben noch deren Ladezustand ändern.
const alt={id:'alt1',handle:'alt_probe',market:'DE',eligible:'free',status:'active',session:1,live:true,version:1,diamonds:1,minutes:1,liveUrl:'https://www.tiktok.com/@alt_probe/live'}
for(const ausgang of ['antwort','fehler']){
 test('RANDFALL-A: erster Abruf ('+ausgang+') nach Wechsel zu Meine Creator ohne Wirkung',async()=>{
  const {app,click,nodes,loads,resolve}=mount('zoe.js')
  click('go-own')
  assert.equal(loads.length,2)
  const laden=nodes['#body'].innerHTML
  if(ausgang==='antwort')loads[0].resolve({counts:{live:9,own:0,master:9,watch:0},total:1,items:[alt],summary:{asOf:'09:00'},feedOK:true})
  else loads[0].reject(Error('alt'))
  await tick()
  assert.equal(nodes['#body'].innerHTML,laden,'Ladeanzeige der neuen Ansicht bleibt')
  assert.doesNotMatch(nodes['#results']?.innerHTML||'',/alt_probe/)
  assert.doesNotMatch(nodes['#body'].innerHTML,/Erneut versuchen|konnten nicht geladen/)
  // Ladezustand unverändert: der neue Abruf läuft noch, ein Neuversuch startet nichts
  click('retry');assert.equal(loads.length,2)
  await resolve(null,{ownList:{state:'empty',shown:0,total:0,note:'Test'}})
  assert.doesNotMatch(nodes['#body'].innerHTML+(nodes['#results']?.innerHTML||''),/alt_probe/)
  assert.match(nodes['#body'].innerHTML,/Meine Creator|Test|Keine|Creator/)
  app.destroy()
 })
}
test('RANDFALL-A: stiller Abruf mit Daten, dann Wechsel; alte Antwort ersetzt die neue Liste nicht',async()=>{
 const {app,click,nodes,loads,resolve,profile}=mount('zoe.js')
 await resolve()
 app.refresh()
 const n=loads.length
 click('go-own')
 assert.equal(loads.length,n+1)
 await resolve(profile,{ownList:{state:'complete',shown:1,total:1,note:'Test'}})
 const html=nodes['#body'].innerHTML
 loads[n-1].resolve({counts:{live:9,own:0,master:9,watch:0},total:1,items:[alt],summary:{asOf:'09:00'},feedOK:true})
 await tick()
 assert.equal(nodes['#body'].innerHTML,html)
 assert.doesNotMatch(nodes['#results'].innerHTML,/alt_probe/)
 app.destroy()
})

// Nr. 29 (Fehlerliste): hängende Dashboard-Anfrage endete erst mit dem Plattform-Zeitlimit.
// Ziel: nach 30 s endet das Warten als gestörte Quelle (nie leer oder 0), keine automatische Wiederholung.
test('Nr. 29: hängende Erstanfrage endet nach 30 s als gestörte Quelle, späte Antwort ohne Wirkung',async()=>{
 const {app,advance,fire,nodes,loads,click}=delayed()
 advance();fire(30000);await tick()
 const html=nodes['#body'].innerHTML
 assert.match(html,/Keine Antwort nach 30 Sekunden/)
 assert.match(html,/Quelle gilt als gestört/)
 assert.match(html,/Erneut versuchen/)
 assert.doesNotMatch(html,/Keine Treffer|>0<|0 freie/)
 assert.equal(loads.length,1)
 assert.equal(loads[0].signal&&loads[0].signal.aborted,true,'Abfrage erhält ein abgebrochenes Signal')
 loads[0].resolve({counts:{live:1,own:0,master:1,watch:1},total:1,items:[{id:'spaet',handle:'spaet_de',market:'DE',eligible:'free',status:'active',session:1,live:true,version:1}],summary:{asOf:'10:00'},feedOK:true})
 await tick()
 assert.equal(nodes['#body'].innerHTML,html,'späte Antwort ändert nichts')
 click('retry')
 assert.equal(loads.length,2,'Neuversuch nur von Hand')
 app.destroy()
})
test('Nr. 29: hängender Hintergrundabruf behält Daten und meldet Störung statt leerer Liste',async()=>{
 const {app,fire,nodes,loads,resolve}=delayed()
 await resolve()
 app.refresh()
 assert.equal(loads.length,2)
 fire(30000);await tick()
 const all=Object.values(nodes).map(n=>n&&n.innerHTML||'').join(' ')
 assert.match(all,/Aktuelle LIVE-Daten fehlen|Stand veraltet|LIVE-Stand unklar/)
 assert.doesNotMatch(all,/Keine Treffer/)
 assert.equal(loads[1].signal&&loads[1].signal.aborted,true)
 app.destroy()
})
test('Nr. 29: Ansichtswechsel hat Vorrang, die Frist der alten Anfrage berührt die neue nicht',async()=>{
 const {app,fireFirst,click,nodes,loads,resolve}=delayed()
 click('go-own')
 assert.equal(loads.length,2)
 const laden=nodes['#body'].innerHTML
 fireFirst(30000);await tick()
 assert.equal(nodes['#body'].innerHTML,laden,'neue Ansicht lädt weiter')
 assert.doesNotMatch(nodes['#body'].innerHTML,/Keine Antwort/)
 await resolve(null,{ownList:{state:'empty',shown:0,total:0,note:'Test'}})
 assert.doesNotMatch(nodes['#body'].innerHTML,/Keine Antwort/)
 app.destroy()
})
test('Nr. 29: nach Abbruch keine automatische Folgeabfrage aus vorgemerkten Signalen',async()=>{
 const {app,fire,loads}=delayed()
 app.refresh();app.refresh()
 assert.equal(loads.length,1,'Signale während der Anfrage werden vorgemerkt')
 fire(30000);await tick()
 assert.equal(loads.length,1,'kein automatischer neuer Abruf nach dem Abbruch')
 app.destroy()
})
// Nr. 29 (Codex-P2 von 00): reagiert api.query sofort auf das Signal, darf dessen AbortError den
// Störungshinweis nicht verdrängen und keine vorgemerkte Folgeabfrage auslösen.
test('Nr. 29: api.query bricht auf das Signal sofort ab: genau ein Aufruf, Störungstext bleibt',async()=>{
 const {app,fire,nodes,loads}=delayed()
 loads[0].signal.addEventListener('abort',()=>loads[0].reject(Object.assign(new Error('The operation was aborted.'),{name:'AbortError'})))
 app.refresh()
 fire(30000);await tick();await tick()
 assert.equal(loads.length,1,'keine zweite Abfrage aus der Warteschlange')
 assert.match(nodes['#body'].innerHTML,/Keine Antwort nach 30 Sekunden/)
 assert.match(nodes['#body'].innerHTML,/Quelle gilt als gestört/)
 app.destroy()
})
test('Nr. 29: stiller Abruf mit sofortigem AbortError: Daten bleiben, keine Folgeabfrage',async()=>{
 const {app,fire,nodes,loads,resolve}=delayed()
 await resolve()
 app.refresh()
 loads[1].signal.addEventListener('abort',()=>loads[1].reject(Object.assign(new Error('aborted'),{name:'AbortError'})))
 app.refresh()
 fire(30000);await tick();await tick()
 assert.equal(loads.length,2)
 const all=Object.values(nodes).map(n=>n&&n.innerHTML||'').join(' ')
 assert.match(all,/Aktuelle LIVE-Daten fehlen|Stand veraltet|LIVE-Stand unklar/)
 app.destroy()
})
// TEAMCHECK-2226 (Codex): Kopfzeit escaped, fehlende Zeiten "unbekannt", Filterzeile ohne zusätzliche Statusansage
test('TEAMCHECK: Kopfzeit escaped und benannt, fehlende Team-Zeit "unbekannt"',async()=>{
 const {app,click,nodes,resolve,profile}=mount('zoe.js')
 await resolve()
 click('go-today')
 await resolve(null,{summary:{asOf:'<img src=x onerror=alert(1)>'}})
 const html=Object.values(nodes).map(n=>n&&n.innerHTML||'').join(' ')
 assert.doesNotMatch(html,/<img src=x/)
 assert.match(html,/Backstage-Übersicht: &lt;img/)
 click('go-own')
 const own={...profile,own:true}
 await resolve(own,{ownList:{state:'complete',shown:1,total:1,note:'Vollständig: 1 von 1 LIVEs.'}})
 const o=Object.values(nodes).map(n=>n&&n.innerHTML||'').join(' ')
 assert.match(o,/Team-Liste Stand unbekannt/)
 assert.match(o,/Quelle vollständig · 1 von 1 LIVE · Stand unbekannt/)
 app.destroy()
})
test('TEAMCHECK: Banner nennt Quelle und Stand; Filterzeile ohne zusätzliche Statusansage',async()=>{
 assert.doesNotMatch(fs.readFileSync('vendor/zoe-ui/src/ui.js','utf8'),/class="ownfilter" role=/)
 const {app,click,nodes,resolve,profile,loads}=mount('zoe.js')
 await resolve()
 click('go-own')
 await resolve({...profile,own:true},{teamAsOf:'12:06',ownList:{state:'complete',shown:3,total:3,note:'x'}})
 const r=Object.values(nodes).map(n=>n&&n.innerHTML||'').join(' ')
 assert.match(r,/Quelle vollständig · 3 von 3 LIVE · Stand 12:06/)
 app.destroy()
})

for(const [fall,stand,erwartet,quelle] of [
  ['reserviert ohne Raum',{status:'mine',live:null,eligible:'unknown',session:undefined,minutes:null},'Stand unklar','nicht belegt'],
  ['beendeter Raum',{status:'mine',live:false,eligible:'unknown',minutes:null,quelle:'master'},'beendet','Masterliste'],
  ['veraltete FR-Sichtung',{live:null,frSuche:true,seenAt:1000,eligible:'unknown',quelle:'neu'},'Stand unklar','neu aus dem Feed'],
  ['laufender Raum',{quelle:'backstage'},'live seit ','Backstage-Vorschlag']
])test('Scouting-Profil · '+fall,async()=>{
  const {app,click,resolve,nodes,profile,edits}=mount('zoe.js')
  if(stand.frSuche)click('market-FR')
  await resolve({...profile,...stand,market:stand.frSuche?'FR':'DE'})
  click('profile',profile.id)
  const html=nodes.dialog.innerHTML
  assert.ok(html.includes('<small>LIVE</small><strong>'+erwartet))
  assert.ok(html.includes('<small>Quelle</small><strong>'+quelle+'</strong>'))
  assert.equal(edits.length,0)
  app.destroy()
})
test('Scouting-Profil · Marktstörung, Filter und Erholung im offenen Dialog',async()=>{
  const {app,click,resolve,nodes,profile,edits,loads}=mount('zoe.js')
  const frisch={...profile,seenAt:Date.now(),checkedAt:Date.now(),quelle:'master'}
  await resolve(frisch);click('profile',profile.id)
  nodes['[data-id]']={dataset:{id:profile.id}}
  app.refresh();loads.at(-1).reject(Error('mock'));await tick()
  const ausfall=nodes.dialog.innerHTML
  assert.match(ausfall,/Deutschland · Zuletzt frei · LIVE unklar/)
  assert.match(ausfall,/Ohne aktuellen Feed ist keine Reservierung möglich/)
  assert.doesNotMatch(ausfall,/reserviert es für dich allein|tiktok\.com\/@probe_de\/live|kein aktueller Raumbeleg/)
  for(const flags of [{feedOK:false},{feedOK:false,feedState:'stale'},
                      {sourceOK:false,feedState:'ok',feedOK:false},{feedState:'unreachable',feedOK:false}]){
    app.refresh();await resolve(frisch,flags)
    const html=nodes.dialog.innerHTML
    assert.match(html,/Deutschland · Zuletzt frei · LIVE unklar/)
    assert.match(html,/<strong>zuletzt geprüft frei<\/strong>/)
    assert.match(html,/<small>LIVE<\/small><strong>LIVE-Quelle für diesen Markt unklar/)
    assert.match(html,/data-a="mine"[^>]*>.*?<span>Bestätigen<\/span>/)
    assert.match(html,/Ohne aktuellen Feed ist keine Reservierung möglich/)
    assert.doesNotMatch(html,/reserviert es für dich allein|tiktok\.com\/@probe_de\/live|kein aktueller Raumbeleg/)
  }
  app.refresh();await resolve(frisch,{feedState:'ok',feedOK:false})
  const filter=nodes.dialog.innerHTML
  assert.match(filter,/Deutschland · Frei · LIVE<\/small>/)
  assert.match(filter,/<strong>geprüft frei<\/strong>/)
  assert.match(filter,/Persönlicher Filter nicht verfügbar/)
  assert.match(filter,/data-a="mine"/)
  assert.doesNotMatch(filter,/Zuletzt frei|LIVE-Quelle für diesen Markt unklar|reserviert es für dich allein|tiktok\.com\/@probe_de\/live/)
  app.refresh();await resolve(frisch,{feedState:'ok',feedOK:true})
  const erholt=nodes.dialog.innerHTML
  assert.match(erholt,/Deutschland · Frei · LIVE<\/small>/)
  assert.match(erholt,/reserviert es für dich allein/)
  assert.match(erholt,/tiktok\.com\/@probe_de\/live/)
  assert.doesNotMatch(erholt,/Zuletzt frei|Persönlicher Filter nicht verfügbar/)
  assert.equal(edits.length,0)
  app.destroy()
})
for(const live of [false,null])test('Scouting-Profil · kein laufender Raum bei aktueller Marktquelle '+live,async()=>{
  const {app,click,resolve,nodes,profile,edits}=mount('zoe.js')
  await resolve({...profile,live,minutes:null},{feedState:'ok',feedOK:true})
  click('profile',profile.id)
  const html=nodes.dialog.innerHTML
  assert.match(html,/Deutschland · Zuletzt frei/)
  assert.match(html,/Kein aktueller LIVE-Status/)
  assert.match(html,live===false?/<strong>beendet<\/strong>/:/kein aktueller Raumbeleg/)
  assert.doesNotMatch(html,/LIVE-Quelle für diesen Markt unklar|reserviert es für dich allein/)
  assert.equal(edits.length,0)
  app.destroy()
})
