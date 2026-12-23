import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'

const read = p => readFileSync(new URL('../'+p, import.meta.url),'utf8')
const {creatorDetail,prepareCreatorDetails} = await import('data:text/javascript;base64,'+
  Buffer.from(stripTypeScriptTypes(read('lib/zoe-ui/creator-detail.ts'))).toString('base64'))
const render = new Function('esc','fmt','time',read('vendor/zoe-ui/src/creator-detail.js')+'\nreturn creatorDetailPanel')(
  x=>String(x).replaceAll('<','&lt;'), x=>String(x??'–'), x=>x==null?'–':x+' min',
)
const now = Date.parse('2026-12-20T00:02:00+01:00')
const p = {id:'bs:DE:example',market:'DE',handle:'example',own:true}
const official = {
  source:'Backstage',at:now,month:'2026-12',handle:'@Example',market:'DE',liveMinutes:345,
  validDays:3,league:'B1',livePro:false,starCreator:true,graduations:0,
}
const iso = minutes => new Date(now-minutes*60000).toISOString()
const source = (...rooms)=>({connected:true,problem:null,rooms})
function room(key='A', offset=1, row={}, extra={}){
  return {
    at:now-offset*60000,room:key,market:'DE',diamonds:5,
    row:{market:'DE',room_id:key,creator_id:'agent-affiliated',handle:'example',is_team:true,
      started_at:iso(99),observed_since:iso(99),measured_at:iso(offset),status:'live',source:'room_ws',...row},
    ...extra,
  }
}

test('Creator · Monatswerte nur aus datiertem, passendem Backstage-Stand, inklusive 0 und Nein',()=>{
  const d=creatorDetail(p,source(room()),now,official),html=render(d)
  assert.equal(d.official.graduations,0)
  assert.equal(d.official.livePro,false)
  assert.equal(d.official.starCreator,true)
  for(const word of ['LIVE-Zeit','345 min','Gültige Tage','B1','Nein','Ja','Graduierungen','Backstage','20.12.','19.12.','98 min','5 Diamanten']) assert.ok(html.includes(word),word)
  assert.doesNotMatch(html,/agent-affiliated|Teilwert/)
  for(const patch of [{at:now+1},{month:'2026-11'},{source:'test'},{market:'FR'},{handle:'other'}])
    assert.equal(creatorDetail(p,source(),now,{...official,...patch}).official,null)
  assert.doesNotMatch(render(creatorDetail(p,source(),now,{...official,league:'<script>'})),/<script>/)
  assert.equal(creatorDetail(p,source(),now,{...official,validDays:21}).official.validDays,null)
})
test('Creator · fehlende Daten, falscher Markt, Fremdprofile und veraltete oder zukünftige Meldungen',()=>{
  assert.equal(creatorDetail({...p,own:false},source(room()),now),undefined)
  const d=creatorDetail(p,source(room('A',1,{market:'FR'}),room('B',1,{is_team:false}),room('C',-1),room('D',43201)),now)
  assert.deepEqual(d.history,[])
  assert.match(render(d),/Monatswerte .* fehlen/)
  assert.match(render(d),/Kein bestätigter Raum/)
  const broken=creatorDetail(p,{...source(room()),problem:'read_failed'},now)
  assert.deepEqual(broken.history,[])
  assert.match(render(broken),/nicht verbunden/)
})
test('Creator · neuester Stand je Raum, keine Hochrechnung von erster Sichtung oder Ende',()=>{
  const d=creatorDetail(p,source(room('A',4),room('A',1,{status:'ended'}),room('A',1,{status:'ended'}),
    room('B',2,{started_at:null,observed_since:null},{diamonds:0}),room('C',3,{measured_at:null})),now)
  assert.equal(d.history.length,3)
  assert.equal(d.history[0].state,'ended')
  assert.equal(d.history[0].minutesAtObservation,null)
  assert.equal(d.history[1].minutesAtObservation,null)
  assert.equal(d.history[1].diamonds,0)
  assert.equal(d.history[2].diamonds,null)
  // 7.1.9: Raumdiamanten sind Geschenke × Katalogpreis, deshalb als berechnet gekennzeichnet
  assert.match(render(d),/0 Diamanten berechnet \(Geschenke × Katalogpreis\) \(Teilwert\)/)
  assert.ok(!d.official)
})
test('Creator · gemischte Identitäten und widersprüchliche gleichzeitige Daten nicht zusammenführen',()=>{
  for (const other of [room('A',1,{}, {diamonds:999}),room('B',1,{creator_id:'another'})]) {
    const d = creatorDetail(p,source(room(),other),now)
    assert.equal(d.ambiguous,true)
    assert.deepEqual(d.history,[])
    assert.match(render(d),/Widersprüchliche/)
  }
})

test('Creator · Index trennt Märkte, IDs, Quellen und Abfragen derselben Person',()=>{
  const data=source(
    room('A',1,{handle:' @Example '}),
    room('A',1,{market:'FR',creator_id:'fr-id'},{market:'FR',diamonds:42}),
    room('B',1,{handle:'other'}),room('C',1,{source:'test'}),room('D',1,{is_team:false}),
    room('E',1,{room_id:'wrong'}),room('F',1,{market:'FR'}),room('G',43201),room('H',-1),
  )
  const get=prepareCreatorDetails(data,now)
  const first=get(p,official)
  assert.deepEqual(first,creatorDetail(p,data,now,official))
  assert.deepEqual(first.history.map(x=>x.diamonds),[5])
  first.history[0].diamonds=500
  assert.equal(get(p).history[0].diamonds,5)
  assert.equal(get(p).official,null)
  assert.equal(get({...p,own:false}),undefined)
  assert.deepEqual(get({...p,market:'FR',id:'fr-id'}).history.map(x=>x.diamonds),[42])
  assert.equal(get({...p,id:'fr-id'}).ambiguous,true)
  assert.deepEqual(get({...p,id:'fr-id'}).history,[])
  const mixed=source(...data.rooms,room('I',1,{creator_id:'changed'}))
  assert.equal(prepareCreatorDetails(mixed,now)(p).ambiguous,true)
  assert.deepEqual(prepareCreatorDetails(mixed,now)(p).history,[])
})

test('Creator · kein geteilter Cache zwischen Zeitpunkten oder Datenständen',()=>{
  const data=source(room('A',43200))
  assert.equal(prepareCreatorDetails(data,now)(p).history.length,1)
  assert.deepEqual(prepareCreatorDetails(data,now+1)(p).history,[])
  data.rooms[0]=room('B',1,{}, {diamonds:99})
  assert.equal(prepareCreatorDetails(data,now)(p).history[0].diamonds,99)
  data.problem='read_failed'
  assert.deepEqual(prepareCreatorDetails(data,now)(p).history,[])
})

test('Creator · 100 Profile und 1.000 Räume, ein Durchlauf statt 100',t=>{
  let reads=0
  const rows=Array.from({length:1000},(_,i)=>room('room'+i,1,{handle:'creator'+i,creator_id:'id'+i}))
  const profiles=Array.from({length:100},(_,i)=>({...p,handle:'creator'+i,id:'id'+i}))
  const data=source(...rows)
  data.rooms=new Proxy(rows,{get(list,key){
    if(typeof key==='string' && /^\d+$/.test(key)) reads++
    return Reflect.get(list,key)
  }})
  const get=prepareCreatorDetails(data,now)
  get({...p,own:false})
  assert.equal(reads,0)
  const actual=profiles.map(profile=>get(profile))
  const indexed=reads
  assert.equal(indexed,1000)
  reads=0
  const expected=profiles.map(profile=>creatorDetail(profile,data,now))
  assert.deepEqual(actual,expected)
  assert.equal(reads,100000)
  t.diagnostic('Gelesene Raumzeilen, Einzelabfragen '+reads+', gemeinsamer Index '+indexed)
})

// ZOE 1.5 (03/09): Monatswerte aus creator_monthly_metrics/creator_revenue_metrics,
// Status (Liga, Star Creator, LIVE Pro, Graduierung) bleibt "fehlen noch"
test('Creator · Monatswerte Diamanten und Agenturanteil, Status fehlt ausdruecklich',()=>{
  const monthly = {...official, league:null, starCreator:null, livePro:null, graduations:null, diamonds:1234, revenueUsd:56.5}
  const d = creatorDetail(p, source(room()), now, monthly)
  assert.equal(d.official.diamonds, 1234)
  assert.equal(d.official.revenueUsd, 56.5)
  const html = render(d)
  assert.match(html, /Diamanten \(Monat\)/)
  assert.match(html, /Agenturanteil USD/)
  assert.match(html, /Liga, Star Creator, LIVE Pro und Graduierung fehlen noch/)
  // ungueltige Werte werden nie angezeigt
  const bad = creatorDetail(p, source(), now, {...monthly, diamonds:-1, revenueUsd:Number.NaN})
  assert.equal(bad.official.diamonds, null)
  assert.equal(bad.official.revenueUsd, null)
  // ohne Monatswerte: klarer Hinweis
  assert.match(render(creatorDetail(p, source(), now)), /Monatswerte und Status aus Backstage fehlen noch/)
})

test('Scouting: 30 Tage je stabiler ID trotz Namenswechsel, ohne Team-Umsatz',()=>{
 const scout={...p,own:false,id:'scout-a'}
 const data=source(room('old',43200,{creator_id:'scout-a',handle:'oldname',is_team:false}),
  room('older',43201,{creator_id:'scout-a',is_team:false}),
  room('other',20,{creator_id:'scout-b',is_team:false}),room('team',10))
 for(const d of [creatorDetail(scout,data,now,official),prepareCreatorDetails(data,now)(scout,official)]){
   assert.equal(d.official,null)
   assert.equal(d.history.length,1)
   assert.equal(d.history[0].at,now-43200*60000)
   assert.doesNotMatch(render({...d,days:30}),/Agenturanteil/)
   assert.match(render({...d,days:30}),/30 Tage/)
 }
})
