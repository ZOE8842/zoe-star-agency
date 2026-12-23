const {test}=require('node:test')
const assert=require('node:assert/strict')
const {stripTypeScriptTypes}=require('node:module')
const src=stripTypeScriptTypes(require('node:fs').readFileSync('lib/zoe-ui/model.ts','utf8')).replace(/^import .*$/gm,'').replace(/^export /gm,'')
const {buildCandidates,coverageFor,funnelFor,queryProfiles,countsFor,berlinDayStart}=new Function(src+';return {buildCandidates,coverageFor,funnelFor,queryProfiles,countsFor,berlinDayStart}')()
const now=Date.parse('2026-12-20T05:30:00+01:00')
const team=(room,mods={})=>({id:'aa',market:'DE',room,handle:'name',status:'live',at:now-12000,start:now-600000,startKnown:true,inMaster:false,isTeam:true,viewersNow:3,diamonds:12,viewersTotal:7,likes:4,...mods})
const source=(rooms,mods={})=>({now,rooms,checks:[],decisions:[],freeIds:{DE:new Set(),FR:new Set()},own:[{market:'DE',handle:'name',diamonds:null,listed:true}],watch:new Map([['aa','mark']]),ownStale:{DE:false,FR:false},roomTTL:359999,checkTTL:300000,...mods})
const own=(rooms,mods)=>buildCandidates(source(rooms,mods)).find(p=>p.own)
test('Room choice does not depend on database order',()=>{
 const rooms=[team('1'),team('2',{at:now-5000,viewersNow:17})]
 for(const order of [rooms,rooms.slice().reverse()]){
  const p=own(order);assert.equal(p.eyes,17);assert.equal(p.backstageRoomId,'2')
  const q=own(order,{own:[{market:'DE',handle:'name',roomId:'1',diamonds:null,listed:true}]})
  assert.equal(q.eyes,3)
 }
})
test('Missing match never attributes gifts or visits from a different room',()=>{
 const p=own([team('1')],{own:[{market:'DE',handle:'name',roomId:'2',diamonds:null,listed:true}],support:new Map([['aa',{state:'ok',giftTotal:1,gifts:[{gift:'R',count:1}]}]])})
 assert.equal(p.eyes,null);assert.equal(p.watch,null);assert.equal(p.gift,null);assert.equal(p.supporter,null)
})
test('A later end, ambiguous tie, or stale team state cannot resurrect an older stream',()=>{
 for(const r of [team('2',{at:now-3000,status:'ended'}),team('2')]){
  const p=own([team('1'),r]);assert.equal(p.eyes,null);assert.equal(p.backstageRoomId,undefined);assert.equal(p.watch,null)
 }
 assert.equal(own([team('1')],{ownStale:{DE:true,FR:false}}).watch,null)
})
test('Handles match regardless of @ and case, but never cross markets',()=>{
 const p=own([team('3',{handle:'@NaMe'}),team('5',{market:'FR',at:now})]);assert.equal(p.backstageRoomId,'3')
})
const scout=(id,mods={})=>team('1',{id,isTeam:false,inMaster:true,...mods})
// 23.12. (Entscheidung Codex/Oberchat): Master-Abdeckung je Creator-ID und Markt - 'ac' hat heute einen Masterraum
// und zaehlt daher mit, auch wenn sein juengster Raum nicht Master ist (vorher: nur juengste Raumkennung, 2)
test('Coverage counts master per creator and market, a two-hour window and unambiguous checks',()=>{
 const checks=[{market:'DE',id:'aa',at:now-1000,eligible:true,room:'1'},{market:'DE',id:'aa',at:now-1000,eligible:false,room:'1'},{market:'DE',id:'ab',at:now-7200001,eligible:true,room:'1'}]
 const input=source([scout('aa'),scout('ab'),scout('ac'),scout('ac',{at:now-50,inMaster:false}),scout('ad',{at:now+50})],{own:[],checks})
 const c=coverageFor(input,'DE',{total:4,at:now})
 assert.equal(c.seenToday,3);assert.equal(c.checkedFresh,0);assert.equal(c.checked2h,1)
 assert.equal(funnelFor(input,buildCandidates(input),'DE').freeFresh,0)
})
test('Deduct only once and only from the freshly free pool',()=>{
 const input=source([scout('aa'),scout('ab',{status:'ended'})],{own:[],hidden:new Set(['aa','ab']),checks:[{market:'DE',id:'aa',at:now-1000,eligible:true,room:'1'}],decisions:[{id:'aa',state:'green'},{id:'ab',state:'red'}]})
 const f=funnelFor(input,buildCandidates(input),'DE')
 assert.deepEqual([f.freeFresh,f.reserved,f.globalOff,f.hiddenMine,f.visible],[1,1,0,0,0])
})
test('Stable alphabetical sorting ignores case and @. Zero values sort before missing values.',()=>{
 const x=[{id:'b',own:true,market:'DE',handle:'Bravo',diamonds:0},{id:'a',own:true,market:'DE',handle:'alpha',diamonds:null},{id:'c',own:true,market:'DE',handle:'@Charlie',diamonds:9},{id:'fr',own:true,market:'FR',handle:'zz',diamonds:50}]
 const list=order=>queryProfiles(x,{view:'own',market:'DE',order,limit:10}).items.map(p=>p.id)
 assert.deepEqual(list('diamonds'),['c','b','a']);assert.deepEqual(list('name'),['a','b','c'])
})
test('Berlin day boundary stays correct on both DST changes',()=>{
 for(const [stamp,expected] of [['2026-03-29T20:00:00+02:00','2026-03-29T00:00:00+01:00'],['2026-10-25T20:00:00+01:00','2026-10-25T00:00:00+02:00']])assert.equal(berlinDayStart(Date.parse(stamp)),Date.parse(expected))
})
