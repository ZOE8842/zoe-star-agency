import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync as read} from 'node:fs'
import {stripTypeScriptTypes as strip} from 'node:module'
const load=async path=>import('data:text/javascript;base64,'+Buffer.from(strip(read(path,'utf8'))).toString('base64'))
const {planDecision,statusFromDb,queryProfiles,buildCandidates}=await load('lib/zoe-ui/model.ts')
const {roomAttribution,attributeEvents,supportFor}=await load('lib/supporter/events.ts')
const id='stable_uid_test',market='DE',now=Date.parse('2026-12-20T11:22:00Z')
const room=(room,at)=>({market,room,id,creatorId:id,handle:'test_sample',start:now-120000,startKnown:true,status:'live',at,inMaster:true,isTeam:false})
const rooms=[room('1001',now-2000),room('1002',now-1000)]
const mk=(mods={})=>buildCandidates({rooms,now,checks:[{market,id,room:'1002',eligible:true,at:now-200}],freeIds:{DE:new Set([id]),FR:new Set()},decisions:[],viewer:'a',own:[],ownStale:{DE:false,FR:false},watch:new Map(),supportByRoom:true,roomTTL:180000,checkTTL:180000,...mods})
const list=(rows,view='live',support='all')=>queryProfiles(rows,{market,view,support,limit:24,offset:0,order:'diamonds'}).items
test('Two viewers: exclusive take, other user cannot undo, stale version blocked',()=>{
 const green={state:'green',version:1,by:'a',id,market}
 const a=mk({decisions:[green]}), b=mk({decisions:[green],viewer:'b'})
 assert.equal(list(mk()).length,1)
 assert.equal(planDecision(id,null,'mine',0,{viewer:'a'}).action,'green')
 assert.equal(list(a).length+list(b).length,0)
 assert.equal(list(a,'mine').length,1);assert.equal(list(b,'mine').length,0)
 assert.equal(statusFromDb('green','a','b'),'taken')
 assert.equal(planDecision(id,green,'mine',0,{viewer:'b'}).reason,'version_conflict')
 assert.equal(planDecision(id,green,'active',1,{viewer:'b'}).reason,'not_owner')
 assert.equal(planDecision(id,green,'active',1,{viewer:'a'}).action,'undo')
})
test('Personal hide and unhide are not global',()=>{
 const hidden=mk({hidden:new Set([id])})
 assert.equal(planDecision(id,null,'off',0,{viewer:'a'}).action,'hide')
 assert.equal(list(hidden).length,0);assert.equal(list(hidden,'hidden').length,1)
 assert.equal(list(hidden,'off').length,0);assert.equal(list(mk({viewer:'b'})).length,1)
 assert.equal(planDecision(id,null,'active',0,{viewer:'a',hidden:true}).action,'unhide')
 const off=mk({decisions:[{id,market,state:'red',version:1}]})
 assert.equal(list(off,'off').length,1);assert.equal(list(off).length,0)
})
test('Old room gift is not a new gift, current visit is not a gift, markets separated',()=>{
 const gift={market,room_id:'1001',event_id:'g:1001:a',kind:'gift',occurred_at:new Date(now-30000).toISOString(),recipient_role:'host',gift_name:'Rose',gift_count:3,diamonds:3,final:true,realtime:true,supporter_ref:'m:s1',supporter_marked:true}
 const visit={...gift,room_id:'1002',kind:'visit',event_id:'v:1002:b'}
 const att=attributeEvents([gift,visit],rooms,now),get=roomAttribution(att,market)
 assert.equal(roomAttribution(att,'FR')('1002'),null)
 const support=new Map(rooms.map(r=>[JSON.stringify([market,id,r.room]),supportFor(id,market,get(r.room),[r.room],now)]))
 const all=mk({support})
 assert.equal(list(all,'live','gift').length,0)
 assert.equal(list(all,'live','visit').length,1)
 assert.equal(all[0].gift,null)
 assert.equal(mk({rooms:rooms.slice(0,1),support})[0].gift.amount,3)
})
