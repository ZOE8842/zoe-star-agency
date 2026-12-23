import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
const M=await import('data:text/javascript;base64,'+Buffer.from(stripTypeScriptTypes(readFileSync('lib/zoe-ui/model.ts','utf8'))).toString('base64'))
test('only explicit room evidence counts',()=>{
  for(const labels of [null,[],['neu','arabic','game','ar','standbild'],['zoe_speech_ar_only','zoe_speech_fr'],['zoe_speech_de','zoe_speech_ar_only']])
    assert.deepEqual(M.scoutReasons(labels),[])
  assert.deepEqual(M.scoutReasons(['zoe_game_confirmed','zoe_static_confirmed','zoe_speech_ar_only']),['Gaming','Standbild','Nur Arabisch'])
})
for(const market of ['DE','FR'])test(market+' fresh room evidence before pagination, no exclusions',()=>{
  const now=Date.parse('2026-12-23T09:00:00Z')
  const rooms=[['zoe_game_confirmed'],['neu','zoe_still_review','zoe_ar_sample'],['zoe_static_confirmed'],[]].map((scoutLabels,i)=>({
    market,scoutLabels,id:'sec'+i,room:String(111+i),handle:'gamer'+i,status:'live',at:now-1000,
    start:now-10000,startKnown:true,inMaster:true,isTeam:false,diamonds:10-i,viewersNow:null,viewersTotal:null,likes:null}))
  const input={now,rooms,checks:rooms.map(({id,room},i)=>({id,room,market,eligible:true,at:now-2000,invite:i%2?'regular':'premium'})),
    freeIds:{DE:new Set(),FR:new Set(),[market]:new Set(rooms.map(r=>r.id))},decisions:[],watch:new Map(),own:[],ownStale:{DE:true,FR:true},roomTTL:60000,checkTTL:60000}
  const all=M.buildCandidates(input)
  const page=(offset,search='')=>M.queryProfiles(all,{market,view:'live',search,only:false,order:'diamonds',offset,limit:2})
  assert.equal(page(0).total,4)
  assert.deepEqual(page(0).items[0].scoutHints,['15 s ohne Bildwechsel','Arabisch in Tonprobe'])
  assert.deepEqual(page(0).items[0].scoutReasons,[])
  assert.deepEqual(page(0).items.map(p=>p.id),['sec1','sec3'])
  assert.deepEqual(page(2).items.map(p=>p.id),['sec0','sec2'])
  assert.deepEqual(page(0,'gamer0').items[0].scoutReasons,['Gaming'])
  assert.equal(page(2).items[0].invitation,'premium')
  assert.equal(page(0).items[0].invitation,'regular')
  assert.ok(M.buildCandidates({...input,checks:[]}).every(p=>!p.scoutReasons))
})
