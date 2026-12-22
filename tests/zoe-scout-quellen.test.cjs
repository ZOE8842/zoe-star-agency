// Anzeige-Test mit isolierten Daten. Keine Abfrage und keine echte Auswahl.
const test = require('node:test')
const assert = require('node:assert/strict')
const {stripTypeScriptTypes} = require('node:module')
const src = stripTypeScriptTypes(require('node:fs').readFileSync('lib/zoe-ui/model.ts','utf8'))
  .replace(/^import .*$/gm,'').replace(/^export /gm,'')
const {buildCandidates, countsFor, funnelFor, funnelText, queryProfiles} = new Function(src +
  ';return {buildCandidates, countsFor, funnelFor, funnelText, queryProfiles}')()

const now = Date.parse('2026-12-22T21:40:00Z')
function sample(master, neu, backstage, market='DE'){
  const rooms = Array.from({length:master+neu+backstage},(_,i)=>({
    id:'test_'+i, handle:'test_'+i, market, room:String(1000+i), status:'live',
    start:now-120000, at:now-5500, inMaster:i<master, neu:i>=master,
    backstage:i>=master+neu, isTeam:false, diamonds:null, viewersNow:12,
    likes:null, viewersTotal:null, startKnown:true
  }))
  const input = {
    now, rooms, hidden:new Set(), decisions:[], watch:new Map(), own:[],
    ownStale:{DE:true,FR:true}, roomTTL:120000, checkTTL:120000,
    checks:rooms.map(({id,room})=>({id,room,eligible:true,at:now-1000,market})),
    freeIds:{DE:new Set(),FR:new Set()}
  }
  input.freeIds[market] = new Set(rooms.map(x=>x.id))
  return input
}
test('DE 17 insgesamt, vier aus Masterliste und 13 neu',()=>{
  const input=sample(4,13,0)
  const list=buildCandidates(input)
  const f=funnelFor(input,list,'DE')
  assert.equal(f.freeFresh,4)
  assert.equal(f.visible,countsFor(list,'DE').live)
  assert.equal(f.visible,17)
  assert.match(funnelText(f),/17 sichtbar insgesamt .*4 Masterliste .*13 neu .*0 Backstage/)
})
test('DE nur neue Treffer, keine irreführende Null',()=>{
  const input=sample(0,4,0)
  const text=funnelText(funnelFor(input,buildCandidates(input),'DE'))
  assert.match(text,/4 sichtbar insgesamt/)
  assert.doesNotMatch(text,/0 sichtbar/)
})
test('FR alle drei Quellen vor Suchfilter und Seitenwechsel, DE bleibt getrennt',()=>{
  const input=sample(6,23,3,'FR')
  const list=[...buildCandidates(input),...buildCandidates(sample(2,2,2))]
  const f=funnelFor(input,list,'FR')
  const req={market:'FR',view:'live',search:'',limit:24,offset:24,order:'name'}
  assert.equal(queryProfiles(list,req).items.length,8)
  assert.equal(f.visible,queryProfiles(list,req).total)
  assert.equal(f.visible,countsFor(list,'FR').live)
  assert.deepEqual(f.visibleBySource,{master:6,neu:23,backstage:3,unknown:0})
  assert.match(funnelText(f),/vor Suche und Supporter-Filter/)
})
test('Eine stabile ID mit Quellenwechsel nur einmal unter der neuesten Quelle',()=>{
  const input=sample(1,1,1)
  input.rooms.push({...input.rooms[1],inMaster:true,neu:false,at:now-2000})
  const list=buildCandidates(input)
  const f=funnelFor(input,list,'DE')
  assert.equal(f.visible,3)
  assert.deepEqual(f.visibleBySource,{master:2,neu:0,backstage:1,unknown:0})
})
test('Ausgeblendet, belegt, deaktiviert, eigenes Team und ungeprüft zählen nicht',()=>{
  const input=sample(1,4,1)
  input.hidden.add('test_0')
  input.decisions=[{id:'test_1',state:'green',by:'other',market:'DE'}, {id:'test_2',state:'red',market:'DE'}]
  input.rooms[3].isTeam=true
  input.freeIds.DE.delete('test_4')
  const list=buildCandidates(input)
  const f=funnelFor(input,list,'DE')
  assert.equal(f.visible,1)
  assert.equal(f.visible,countsFor(list,'DE').live)
  assert.deepEqual(f.visibleBySource,{master:0,neu:0,backstage:1,unknown:0})
})
test('Ohne bestätigte Treffer wird kein „niemand live“ behauptet',()=>{
  const input=sample(0,1,0,'FR')
  input.freeIds.FR.clear()
  const f=funnelFor(input,buildCandidates(input),'FR')
  assert.equal(f.visible,0)
  assert.match(funnelText(f),/Kein bestätigtes freies Profil für dich sichtbar/)
})
