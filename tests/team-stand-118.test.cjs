// Paket 118: Team-LIVE-Stand je Markt in der Kachel "Jetzt LIVE" (Zeit, Alter, Zustand in Klartext).
// Nur aus der vorhandenen Gesundheitszeile backstage_team_live; keine Codes, keine Notiztexte nach außen.
const {test}=require('node:test')
const fs=require('node:fs')
const path=require('node:path')
const vm=require('node:vm')
const {stripTypeScriptTypes}=require('node:module')
const assert=require('node:assert/strict')
const server=fs.readFileSync('lib/zoe-ui/server.ts','utf8').replace(/\r\n/g,'\n')

// teamTeilstand und teamStandAll aus dem Quelltext lösen (wie team-teilstand-112)
const cut=(von,name)=>{const a=server.indexOf(von),b=server.indexOf('\n}\n',server.indexOf(name));assert.ok(a>=0&&b>a,name);return stripTypeScriptTypes(server.slice(a,b+3).replace(/export function/g,'function'))}
const teamStandAll=new Function('ZOE_MARKETS','TEAM_LIVE_STALE_MS',
  cut('const TEILSTAND_RE','export function teamTeilstand(')+cut('export function teamStandAll(','export function teamStandAll(')+';return teamStandAll')(['DE','FR'],15*60_000)

const now=Date.parse('2026-12-28T00:30:00Z')
const min=m=>now-m*60_000
const row=(market,state,success,extra={})=>({service:'backstage_team_live',market,state,lastSuccessAt:success,lastErrorAt:null,lastErrorKind:null,reportedAt:now-30_000,...extra})
const of=(l,m)=>l.find(x=>x.market===m)

test('beide Märkte: DE verworfen (degraded) mit altem Stand, FR aktuell vollständig',()=>{
  const l=teamStandAll({health:[row('DE','degraded',min(42),{lastErrorAt:now-60_000,lastErrorKind:'team_list_incomplete'}),row('FR','ok',min(1))],healthNotes:[]},now)
  assert.deepEqual(of(l,'DE'),{market:'DE',at:min(42),ageMin:42,state:'unvollstaendig'})
  assert.deepEqual(of(l,'FR'),{market:'FR',at:min(1),ageMin:1,state:'ok'})
  // keine Codes, keine Notiz in der Antwort
  assert.doesNotMatch(JSON.stringify(l),/team_list_incomplete|Gegenprobe|Listenende/)
})

test('fehlgeschlagen, abgelaufen, Teilstand, unbekannt, mehrere Zeilen',()=>{
  const note=(m,n)=>({service:'backstage_team_live',market:m,roomsSeen:4,note:n})
  const l=teamStandAll({health:[row('DE','error',min(5)),row('FR','ok',min(16))],healthNotes:[]},now)
  assert.equal(of(l,'DE').state,'fehler')
  assert.equal(of(l,'FR').state,'alt')
  const t=teamStandAll({health:[row('DE','ok',min(2))],healthNotes:[note('DE','Teilstand: 4 von 5, 1 Zeile unlesbar (handle_form), Diamanten 12')]},now)
  assert.equal(of(t,'DE').state,'teilstand')
  assert.deepEqual(of(t,'FR'),{market:'FR',at:null,ageMin:null,state:'unbekannt'})
  // Zeit in der Zukunft gilt nicht als Stand
  assert.equal(of(teamStandAll({health:[row('DE','ok',now+60_000)],healthNotes:[]},now),'DE').state,'unbekannt')
  // Bei mehreren Zeilen zählt die neueste Meldung
  const zwei=teamStandAll({health:[row('DE','ok',min(3),{reportedAt:min(3)}),row('DE','degraded',min(3),{reportedAt:now-10_000})],healthNotes:[]},now)
  assert.equal(of(zwei,'DE').state,'unvollstaendig')
})

test('Server sendet teamStand in der Antwort, Modell hat den Typ',()=>{
  assert.match(server,/teamStand: teamStandAll\(data, now\),/)
  assert.match(fs.readFileSync('lib/zoe-ui/model.ts','utf8'),/teamStand\?: ZoeTeamStand\[\];/)
})

// Oberfläche: Kachel "Jetzt LIVE" im Dashboard (Quellen ohne Netz, wie supporter-dialogstand)
const read=f=>fs.readFileSync(path.join('vendor/zoe-ui/src',f+'.js'),'utf8')
const source=['icons','brand','live-links','creator-detail','ui','supporter','meine-creator'].map(read).join('\n')
async function dashboard(flags,market='DE',exercise){
  const nodes={},loads=[]
  let time=now,tick
  function node(){return {after(){},classList:{toggle(){},remove(){}},dataset:{},events:{},querySelector:k=>nodes[k]??=node(),querySelectorAll:()=>[],contains:()=>true,
    addEventListener(k,f){this.events[k]=f},removeEventListener(){},setAttribute(k,v){this[k]=v},showModal(){this.open=true},close(){this.open=false}}}
  const root=node();nodes.dialog=node()
  const store={getItem:()=>null,setItem(){}}
  const window={addEventListener(){},removeEventListener(){},dispatchEvent(){},scrollTo(){},sessionStorage:store,localStorage:store,location:{}}
  const ctx={window,AbortController,Event,Promise,setInterval:(f,ms)=>{if(ms===15000)tick=f;return 1},setTimeout:()=>1,clearInterval(){},clearTimeout(){},Date:class extends Date{static now(){return time}}}
  vm.runInNewContext('(()=>{"use strict";const styles="";\n'+source+'\n})();',ctx)
  const app=window.ZoeUI.mount({shadowRoot:root},{decide(){throw Error('nein')},query:()=>new Promise((res,rej)=>loads.push({res,rej}))},{start:'today',market})
  const result={total:0,items:[],summary:{asOf:'01:30'},feedOK:true,counts:{live:0,own:0,watch:0,pruefung:0},alerts:[],...flags}
  loads[0].res(result)
  await new Promise(r=>setImmediate(r))
  if(exercise)await exercise({
    html:()=>live(nodes['#body'].innerHTML),
    expire(){time+=181000;tick();assert.equal(loads.length,1)},
    async refresh(ok){
      app.refresh()
      if(ok)loads.at(-1).res(result)
      else loads.at(-1).rej(Error('offline'))
      await new Promise(r=>setImmediate(r))
    }
  })
  return nodes['#body'].innerHTML
}
const live=html=>{const m=/<section class="u7-sec" id="u7-live"[\s\S]*?<\/section>/.exec(html);assert.ok(m,'Abschnitt Jetzt LIVE');return m[0]}

for(const reason of ['Frist','Lesefehler'])test('Team-LIVE zeigt nach '+reason+' keine eingefrorene relative Zeit',async()=>{
  const teamStand=[{market:'DE',at:now,ageMin:0,state:'ok'},{market:'FR',at:min(8),ageMin:8,state:'unvollstaendig'}]
  await dashboard({teamStand},'FR',async ui=>{
    assert.match(ui.html(),/vor 8 Min\..*gerade eben/s)
    if(reason==='Frist')ui.expire()
    else await ui.refresh(false)
    assert.doesNotMatch(ui.html(),/gerade eben|vor 8 Min\.|vollständiger Stand/)
    assert.match(ui.html(),/FR.*01:22.*nicht vollständig lesbar.*DE.*01:30/s)
    assert.match(ui.html(),/Aktualisierung fehlgeschlagen|Stand veraltet/)
    await ui.refresh(true)
    assert.match(ui.html(),/vor 8 Min\..*gerade eben/s)
    assert.doesNotMatch(ui.html(),/Aktualisierung fehlgeschlagen|Stand veraltet/)
  })
})

test('Kachel: je Markt Zeit, Alter und ruhiger Hinweis; gewählter Markt zuerst',async()=>{
  const teamStand=[{market:'DE',at:min(42),ageMin:42,state:'unvollstaendig'},{market:'FR',at:min(1),ageMin:1,state:'ok'}]
  const de=live(await dashboard({teamStand}))
  assert.match(de,/<b>DE<\/b>: letzter gültiger Stand 00:48 · vor 42 Min\. · seitdem nicht vollständig lesbar<\/p><p class="u7-stand"><b>FR<\/b>: vollständiger Stand 01:29 · vor 1 Min\.<\/p>/)
  assert.match(de,/Team-Liste Stand/)                          // bisherige Zeile bleibt
  assert.doesNotMatch(de,/team_list|degraded|unvollstaendig</)  // keine Codes
  const fr=live(await dashboard({teamStand},'FR'))
  assert.ok(fr.indexOf('<b>FR</b>')<fr.indexOf('<b>DE</b>'),'gewählter Markt zuerst')
})

test('Kachel: übrige Zustände in Klartext, ohne Daten keine Zeile',async()=>{
  const html=live(await dashboard({teamStand:[{market:'DE',at:min(5),ageMin:5,state:'fehler'},{market:'FR',at:null,ageMin:null,state:'unbekannt'}]}))
  assert.match(html,/<b>DE<\/b>: letzter gültiger Stand 01:25 · vor 5 Min\. · seitdem Abruf fehlgeschlagen/)
  assert.match(html,/<b>FR<\/b>: noch kein gültiger Stand/)
  assert.match(live(await dashboard({teamStand:[{market:'DE',at:min(20),ageMin:20,state:'alt'}]})),/vor 20 Min\. · seitdem keine neue Lesung/)
  assert.match(live(await dashboard({teamStand:[{market:'DE',at:now,ageMin:0,state:'teilstand'}]})),/<b>DE<\/b>: Stand 01:30 · gerade eben · einzelne Zeilen nicht lesbar/)
  assert.doesNotMatch(live(await dashboard({})),/u7-teamstand/)
  // Markt nur aus der festen Liste, Fremdwerte werden nicht ausgegeben
  assert.doesNotMatch(live(await dashboard({teamStand:[{market:'<x>',at:now,ageMin:0,state:'ok'}]})),/u7-teamstand|&lt;x/)
})

test('Codex p118: bekannter Fehlschlag ohne bisherigen gültigen Stand bleibt sichtbar',async()=>{
  const l=teamStandAll({health:[row('DE','degraded',null),row('FR','error',null)],healthNotes:[]},now)
  assert.deepEqual(of(l,'DE'),{market:'DE',at:null,ageMin:null,state:'unvollstaendig'})
  assert.deepEqual(of(l,'FR'),{market:'FR',at:null,ageMin:null,state:'fehler'})
  const html=live(await dashboard({teamStand:l}))
  assert.match(html,/<b>DE<\/b>: noch kein gültiger Stand · letzte Lesung nicht vollständig lesbar/)
  assert.match(html,/<b>FR<\/b>: noch kein gültiger Stand · letzter Abruf fehlgeschlagen/)
})

test('Codex p118: ausgeliefertes Bundle enthält die Anzeige (Kennung und Bundle passen zusammen)',()=>{
  const b=fs.readFileSync('public/zoe-ui/zoe.js','utf8')
  assert.match(b,/function teamStandLines\(\)/)
  assert.match(b,/u7-teamstand/)
})

test('118b: Zeile ALL wie in sourceState – neuere ALL-Sperre/-Fehler = fehler, ältere oder ALL ok ändern nichts',()=>{
  const all=(state,rep)=>({service:'backstage_team_live',market:'ALL',state,lastSuccessAt:null,lastErrorAt:rep,lastErrorKind:null,reportedAt:rep})
  const de=row('DE','ok',min(2),{reportedAt:min(2)})
  for(const st of ['blocked','error']){
    const neu=teamStandAll({health:[de,all(st,min(1))],healthNotes:[]},now)
    assert.deepEqual(of(neu,'DE'),{market:'DE',at:min(2),ageMin:2,state:'fehler'},st)
    assert.equal(of(neu,'FR').state,'fehler',st+': ohne eigene Marktzeile gilt der ALL-Fehler')
    assert.equal(of(teamStandAll({health:[de,all(st,min(3))],healthNotes:[]},now),'DE').state,'ok',st+' älter als DE-Bericht')
  }
  const ok=teamStandAll({health:[de,{...all('ok',min(1)),lastSuccessAt:min(1)}],healthNotes:[]},now)
  assert.deepEqual(of(ok,'DE'),{market:'DE',at:min(2),ageMin:2,state:'ok'})
  assert.deepEqual(of(ok,'FR'),{market:'FR',at:null,ageMin:null,state:'unbekannt'})
})

