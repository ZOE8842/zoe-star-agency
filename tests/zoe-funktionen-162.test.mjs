import {readFileSync} from "node:fs"
import {stripTypeScriptTypes} from "node:module"
import test from "node:test"
import assert from "node:assert/strict"
const root=new URL('../',import.meta.url)
const read=p=>readFileSync(new URL(p,root),'utf8')
async function pure(path) {
 const src=stripTypeScriptTypes(read(path)).replace('from "./core"','from "' + new URL('lib/planung/core.ts',root).href + '"')
 return import("data:text/javascript;base64,"+Buffer.from(src).toString("base64"))
}
const {select,validateTake}=await pure('lib/live/selection.ts')
const {statusFromDb,planDecision,queryProfiles,buildCandidates}=await pure('lib/zoe-ui/model.ts')
const {adminLanding,zoeAreaOf}=await pure('lib/zoe-ui/entry.ts')
const {attributeEvents}=await pure('lib/supporter/events.ts')
const {buildFoldOrder}=await pure('lib/akademie/fold.ts')
const {roster}=await pure('lib/planung/core.ts')
const {academyPreview}=await pure('lib/planung/akademie.ts')
const now=Date.parse('2026-12-20T14:00:00Z')
const a={market:'DE',room:'room1',id:'probeA',handle:'probe_a',live:true,at:now,start:now-600000}
const c={market:a.market,room:a.room,id:a.id,at:now,eligible:true}
const s={rooms:[a],checks:[c],market:'DE',now,master:new Set([a.id]),blocked:new Set(),roster:new Map(),decided:new Set()}
test('LIVE-Freigabe an Markt und laufenden Raum gebunden',()=>{
 assert.equal(select(s).scout.length,1)
 for(const diff of [{at:now-360000},{eligible:false},{room:'alt'},{market:'FR'},{eligible:null}]){
  assert.equal(select({...s,checks:[{...c,...diff}]}).scout.length,0)
 }
 assert.equal(select({...s,checks:[c,{...c,eligible:false}]}).scout.length,0)
 assert.equal(select({...s,rooms:[{...a,at:now-100000}]}).scout.length,0)
})
test('Eigene Creator kommen ausschließlich ins Team',()=>{
 const r=select({...s,roster:new Map([[a.id,'DE']])})
 assert.equal(r.team.length,1);assert.equal(r.scout.length,0)
})
test('Neue Sitzung und alte Kontrollwerte verhindern Zuordnung',()=>{
 assert.equal(validateTake(s,a,now).creator,a.id)
 assert.throws(()=>validateTake(s,{...a,start:a.start-1},now))
 assert.throws(()=>validateTake({...s,checks:[{...c,at:now-1}]},a,now))
})
test('Grün für A reserviert, B darf weder nehmen noch freigeben',()=>{
 const state={state:'green',version:2,by:'A'}
 assert.equal(statusFromDb('green','A','A'),'mine')
 assert.equal(statusFromDb('green','A','B'),'taken')
 assert.equal(planDecision(a.id,state,'mine',2,{viewer:'B'}).reason,'taken')
 assert.equal(planDecision(a.id,state,'active',2,{viewer:'B'}).reason,'not_owner')
 assert.equal(planDecision(a.id,state,'active',2,{viewer:'A'}).action,'undo')
 assert.equal(planDecision(a.id,state,'active',1,{viewer:'A'}).reason,'version_conflict')
})
test('Rot nur für A, globale Deaktivierung gesondert',()=>{
 assert.equal(planDecision(a.id,null,'off',0,{viewer:'A'}).action,'hide')
 const snapshot={now,rooms:[{...a,status:'live',inMaster:true,isTeam:false,startKnown:true}],checks:[c],freeIds:{DE:new Set([a.id]),FR:new Set()},decisions:[],watch:new Map(),own:[],ownStale:{DE:false,FR:true},roomTTL:180000,checkTTL:180000}
 const query=(viewer,decisions=[])=>queryProfiles(buildCandidates({...snapshot,viewer,hidden:viewer==='A'?new Set([a.id]):new Set(),decisions}),{market:'DE',view:'live',order:'diamonds',offset:0,limit:24,search:''}).total
 assert.equal(query('A'),0);assert.equal(query('B'),1);assert.equal(query('B',[{id:a.id,state:'red',version:1}]),0)
})
const ev={market:'DE',room_id:a.room,event_id:'test-1',kind:'gift',occurred_at:new Date(now).toISOString(),recipient_role:'host',gift_name:'Rose',gift_count:2,diamonds:2,final:true,realtime:true,supporter_ref:'test_ref',supporter_marked:true}
const events=rows=>attributeEvents(rows,[{market:'DE',room:a.room,creatorId:a.id,handle:a.handle,start:a.start}],now)
test('Geschenk einmal, ohne Verwechslung von Gast, Besuch und Host',()=>{
 const out=events([ev,ev,{...ev,event_id:'test-2',recipient_role:'guest'},{...ev,event_id:'visit',kind:'visit'}])
 assert.equal(out.gifts.length,1);assert.equal(out.gifts[0].recipientId,a.id);assert.equal(out.visits.length,1);assert.equal(out.skipped.guest,1)
})
test('Widersprüchliche, offene oder unmarkierte Geschenke fallen heraus',()=>{
 assert.equal(events([ev,{...ev,gift_count:8}]).gifts.length,0)
 for(const diff of [{final:false},{supporter_marked:false},{market:'FR'},{room_id:'other'},{recipient_role:'unknown'}]) assert.equal(events([{...ev,...diff}]).gifts.length,0)
})
const user={id:'a',handle:'probe1',market:'DE',active:true,sent:['T1']}
const direct={...user,id:'b',handle:'probe2',extra:true,sent:[]}
const training={groups:[{market:'DE',ids:['a','c'],current:true}],people:[user,direct,{...user,id:'c',handle:'probe3',blocked:true},{...user,id:'d',handle:'probe4'}],lessons:[{id:'T1',title:'Start'},{id:'T2',title:'Ton'}]}
test('Aktuelle Gruppe plus Direktliste, gesperrte Personen und Dubletten draußen',()=>{
 assert.deepEqual(roster(training,'DE').map(p=>p.id),['a','b'])
 assert.equal(roster(training,'FR').length,0)
 assert.throws(()=>roster({...training,people:[user,{...user,id:'neu'}]},'DE'))
})
test('Akademie plant nächste ungesendete Lektion, Z-Fold nur simuliert',()=>{
 const pre=academyPreview(training,'DE')
 assert.equal(pre.ok,true);assert.equal(pre.due,2)
 const facts={sentAt:{a:{T1:'2026-12-19T15:00:00+01:00'}},lessonDays:{T1:0,T2:3}}
 const order=buildFoldOrder([...pre.batches,...pre.batches],facts,'DE','2026-12-20')
 assert.equal(order.mode,'simulation');assert.equal(order.dispatched,false)
 assert.deepEqual(order.jobs.map(x=>x.id),['b']);assert.equal(order.later[0].dueOn,'2026-12-22');assert.equal(order.skipped,2)
})
test('Installation startet im Portal, Dashboard nur mit passender Rolle',()=>{
 const m=JSON.parse(read('public/manifest.webmanifest'))
 assert.equal(m.display,'standalone');assert.equal(m.start_url,'/portal')
 assert.equal(adminLanding(true),'/portal/admin/zoe/heute');assert.equal(adminLanding(false),null)
 assert.equal(adminLanding(true,true),null)
 assert.equal(zoeAreaOf('/portal/admin/akademie'),'akademie')
 assert.equal(zoeAreaOf('/portal/admin/planung'),'planung')
})
test('Gemeinsames Bereichsmenü und zusätzliche Einträge beider Oberflächen',()=>{
 assert.match(read('components/zoe-ui/ZoeSwitch.tsx'),/aria-label="Bereichsmenü"/)
 for(const f of ['components/zoe-ui/ZoeAdmin.tsx','components/scout/ScoutPanel.tsx'])assert.match(read(f),/href: "\/portal\/admin\/akademie"/)
 for(const f of ['public/zoe-ui/zoe.js','public/zoe-ui/scout-1.1.js']){
  const src=read(f)
  assert.match(src,/safe-area-inset-top/);assert.match(src,/safe-area-inset-bottom/);assert.match(src,/safe-area-inset-left/);assert.match(src,/safe-area-inset-right/)
 }
})
