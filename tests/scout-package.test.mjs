// Paket-Tests ZOE Scout 1.1 (unveraendert bis auf Pfade). Aufruf: node --test tests/scout-package.test.mjs
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createScout} from '../lib/scout/scout.mjs'
import {makeClient} from '../lib/scout/client.mjs'
import {readSightings} from '../tools/scout-1.1/feed.mjs'
import {probe} from '../tools/scout-1.1/probe.mjs'
const now=Date.parse('2026-12-19T18:00:00Z')
const base={market:'DE',sec_uid:'12345678901234567890'}, room_id='9234567890123456789'
const m={...base,handle:'test',own:false,active:true}
const room={...base,room_id,at:now-5000,live:true,source:'feed',eyes:30,start:now-120000}
const check={...base,room_id,free:true,at:now-5000}
const good={ok:true,at:now-4000}
const state=(patch={})=>({market:'DE',complete:true,profiles:[m],rooms:[room],checks:[check],decisions:[],feed:good,team:good,...patch})
const opts={requireAdmin:async()=>({id:'admin-test',isAllowedAdmin:true}),clock:()=>now}
const api=(s,options={})=>createScout({...opts,load:async()=>s,...options})
const q={view:'live',market:'DE'}
const live=(s,filter={})=>api(s).query({...q,...filter})
test('Server und Browser · vollständige IDs, keine Rohdaten, fehlende Diamanten bleiben unbekannt',async()=>{
 const b=api(state({rooms:[{...room,token:'secret'}]})),x=await makeClient(b.query).query(q)
 assert.equal(x.total,1);assert.equal(x.items[0].session,room_id);assert.equal(x.items[0].id,base.sec_uid)
 assert.equal(x.items[0].diamonds,null);assert.equal(x.items[0].eyes,30);assert.equal(x.items[0].minutes,2)
 assert(!JSON.stringify(x).includes('secret'));assert.equal(x.readOnly,true)
})
test('Stopp, veraltet, in Zukunft, widersprüchlich oder anderer Markt',async()=>{
 for(const r of [{...room,live:false,at:now},{...room,at:now-90000},{...room,at:now+1},{...room,market:'FR'},{...room,room_id:123}]){
 assert.equal((await live(state({rooms:[r]}))).total,0)}
 assert.equal((await live(state({rooms:[room,{...room,live:false}]}))).total,0)
 assert.equal((await live(state({rooms:[room,{...room,live:false,at:now}]}))).total,0)
})
test('Keine Freigabe über alte oder falsche Prüfung',async()=>{
 for(const c of [{free:null},{free:false},{room_id:'other'},{market:'FR'},{at:now-400000},{at:now-125000}]){
 assert.equal((await live(state({checks:[{...check,...c}]}))).total,0)}
 const x=await live(state({checks:[]}));assert.equal(x.total,0);assert.equal(x.counts.pending,1)
})
test('Identität · kein Abgleich über Namen oder unvollständige IDs',async()=>{
 for(const p of [{sec_uid:'other'},{sec_uid:12},{active:false},{own:null},{own:true},{market:'FR'}])assert.equal((await live(state({profiles:[{...m,...p}]}))).total,0)
 await assert.rejects(live(state({profiles:[m,m]})))
})
test('Wiederimport mit anderem Namen respektiert Sperre und Zuordnung',async()=>{
 for(const status of ['off','mine']){
 const s=state({profiles:[{...m,handle:'renamed'}],decisions:[{...base,state:status,version:3}]})
 assert.equal((await live(s)).total,0);assert.equal((await live(s,{view:status})).items[0].version,3)}
})
test('Backstage getrennt nach Markt und Alter',async()=>{
 const t=state({profiles:[{...m,own:true}],rooms:[{...room,source:'backstage',room_id:undefined}],team:{...good,summary:{today:0}}})
 assert.equal((await live(t)).total,0);const x=await live(t,{view:'today'});assert.equal(x.total,1);assert.equal(x.summary.today,0)
 t.team.at=now-2700001;const y=await live(t,{view:'today'});assert.equal(y.sourceOK,false);assert.equal(y.total,0);assert.equal(y.summary.today,null)
})
test('Feed-Ausfall ist kein erfolgreicher Leerlauf',async()=>{
 for(const feed of [null,{ok:false,at:now},{ok:true,at:now-361000}]){
 const x=await live(state({feed}));assert.equal(x.sourceOK,false);assert.equal(x.total,0)}
 assert.equal((await live(state({rooms:[]}))).sourceOK,true)
})
test('Markierung und bestätigtes Geschenk getrennt',async()=>{
 const hit={handle:'support',marked:true,gift:{room_id,recipient:'guest',final:true,diamonds:2,name:'Rose'}}
 const s=state({rooms:[{...room,watch:hit}]})
 assert.equal((await live(s,{only:true})).items[0].gift,undefined)
 hit.gift.recipient=base.sec_uid;assert.equal((await live(s)).items[0].gift.amount,2)
 hit.gift.final=false;assert.equal((await live(s)).items[0].gift,undefined)
})
test('Berechtigung vor Datenzugriff, Schreibsperre, Eingabeprüfung',async()=>{
 let read=false
 const a=api(state(),{requireAdmin:async()=>({id:'user',isAllowedAdmin:false}),load:async()=>{read=true}})
 await assert.rejects(a.query(q));await assert.rejects(a.decide({}));assert.equal(read,false)
 await assert.rejects(api(state()).decide({}));await assert.rejects(live(state(),{market:'GB'}))
 await assert.rejects(live(state(),{limit:50_000}));await assert.rejects(live(state({complete:false})))
})
test('Angebundene Aktion bekommt Identität nur aus Serversitzung, Konflikt wird weitergegeben',async()=>{
 let count=0
 const b=api(state(),{commit:async x=>{assert.equal(x.actor,'admin-test');assert.equal(x.room_id,room_id);if(x.version!==count)throw Error('conflict');return {revision:++count,previous:'active'}}})
 const d={market:'DE',version:0,session:room_id,id:base.sec_uid,state:'mine',actor:'spoof'}
 await assert.rejects(b.decide({...d,session:null}));await b.decide(d);await assert.rejects(b.decide(d))
})
test('50.000 Profile · stabile Seiten, Marker und Suche, Diamanten absteigend',async()=>{
 const profiles=Array.from({length:50000},(_,i)=>({...m,sec_uid:String(i),handle:'test'+i}))
 const rooms=profiles.slice(0,41).map((p,i)=>({...room,sec_uid:p.sec_uid,diamonds:i}))
 const s=state({profiles,rooms,checks:rooms.map(p=>({...check,sec_uid:p.sec_uid}))})
 const a=await live(s),b=await live(s,{offset:24})
 assert.equal(a.counts.master,50000);assert.equal(a.total,41);assert.equal(a.items.length,24);assert.equal(a.items[0].diamonds,40)
 assert.equal(new Set([...a.items,...b.items].map(x=>x.id)).size,41)
 assert.equal((await live(s,{view:'master',search:'@test49999'})).total,1)
})
test('JSONL → Stand → UI · wiederholte Sichtung, LIVE-Ende, defekte Zeile',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'zoe-'));t.after(()=>rm(dir,{recursive:true,force:true}))
 const file=join(dir,'feed.jsonl'),snap=join(dir,'state.json')
 await writeFile(snap,JSON.stringify(state()))
 const line=JSON.stringify(room)+'\n'
 await writeFile(file,line+line)
 assert.equal((await probe(snap,[file],()=>now)).counts.live,1)
 const b=api(state({rooms:await readSightings([file])}))
 assert.equal((await makeClient(b.query).query(q)).items[0].eyes,30)
 await writeFile(file,line+JSON.stringify({...room,at:now,live:false}))
 assert.equal((await probe(snap,[file],()=>now)).counts.live,0)
 await writeFile(file,line+'{');await assert.rejects(readSightings([file]))
})
test('FR-Feed mit DE-Sichtung gleicher ID bleibt getrennt',async()=>{
 const fr=row=>({...row,market:'FR'})
 const s=state({market:'FR',profiles:[fr(m)],rooms:[fr(room),{...room,live:false,at:now}],checks:[check,fr(check)]})
 assert.equal((await live(s,{market:'FR'})).total,1)
 await assert.rejects(live(s))
})
test('Zeitablauf beim nächsten Abruf ohne neue Zeile',async()=>{
 let time=now;const b=api(state(),{clock:()=>time}),client=makeClient(b.query)
 assert.equal((await client.query(q)).total,1)
 time+=90000;assert.equal((await client.query(q)).total,0)
})
// ── ZOE-Patch S6: Einladbarkeit je Creator (Regel Nesip 19.12.), fiktive Handles ──
const DAY=86_400_000
const byCreator=(patch={})=>({...base,scope:'creator',source:'master',free:true,at:now-5*DAY,...patch})
test('Creator-Prüfung frei mit Alter, ohne Raum und ohne 5-min-Grenze',async()=>{
 const x=await live(state({checks:[byCreator()]}))
 assert.equal(x.total,1);assert.equal(x.counts.live,1);assert.equal(x.counts.pending,0)
 assert.deepEqual([x.items[0].eligible,x.items[0].checkedAt,x.items[0].checkSource],['free',now-5*DAY,'master'])
 // gilt auch ohne LIVE (Masterliste zeigt frei mit Datum), LIVE bleibt unveraendert
 const off=await live(state({rooms:[],checks:[byCreator()]}),{view:'master'})
 assert.deepEqual([off.items[0].live,off.items[0].eligible,off.items[0].checkedAt],[false,'free',now-5*DAY])
})
test('Creator-Prüfung abgelehnt → gebunden, Widerspruch → offen, ohne Datum → ohne Prüfung',async()=>{
 const bound=await live(state({checks:[byCreator({free:false})]}),{view:'master'})
 assert.equal(bound.items[0].eligible,'bound');assert.equal(bound.counts.live,0)
 assert.equal((await live(state({checks:[byCreator({free:false})]}))).total,0)
 const open=await live(state({checks:[byCreator({free:null})]}))
 assert.deepEqual([open.total,open.counts.pending],[0,1])
 const o=(await live(state({checks:[byCreator({free:null})]}),{view:'master'})).items[0]
 assert.deepEqual([o.eligible,o.checkedAt,o.checkSource],['unknown',now-5*DAY,'master'])
 const none=(await live(state({checks:[]}),{view:'master'})).items[0]
 assert.deepEqual([none.eligible,none.checkedAt,none.checkSource],['unknown',null,null])
 // Creator-Pruefung mit ungueltiger Zeit: verworfen = ohne Pruefung, kein Abbruch (Codex-Gate P1)
 for(const at of [undefined,0,-1,NaN,1.5,'2026-12-01']){
  const r=await live(state({checks:[byCreator({at})]}),{view:'master'})
  assert.deepEqual([r.items[0].eligible,r.items[0].checkedAt,r.items[0].checkSource],['unknown',null,null])
  // eine gueltige aeltere Creator-Pruefung bleibt wirksam
  assert.equal((await live(state({checks:[byCreator({at:now-DAY}),byCreator({at,free:false})]}))).total,1)
 }
 // raumbezogene Pruefung und Raum ohne Zeitstempel brechen weiter ab (Vertrag unveraendert)
 await assert.rejects(live(state({checks:[{...check,at:undefined}]})))
 await assert.rejects(live(state({checks:[{...check,scope:'room',at:0}]})))
 await assert.rejects(live(state({rooms:[{...room,at:0}]})))
 // Pruefdatum in der Zukunft gilt nicht
 const future=(await live(state({checks:[byCreator({at:now+60_000})]}),{view:'master'})).items[0]
 assert.deepEqual([future.eligible,future.checkedAt],['unknown',null])
})
test('Raumbezogene Prüfung wie bisher, Quelle Prüfdienst',async()=>{
 const x=await live(state());assert.deepEqual([x.items[0].eligible,x.items[0].checkSource,x.items[0].checkedAt],['free','pruefdienst',now-5000])
 // ohne scope = raumbezogen: ohne LIVE kein frei, anderer Raum kein frei
 assert.equal((await live(state({rooms:[]}),{view:'master'})).items[0].eligible,'unknown')
 assert.equal((await live(state({checks:[{...check,room_id:'other'}]}))).total,0)
 assert.equal((await live(state({checks:[{...check,scope:'room',at:now-400000}]}))).total,0)
})
test('Jüngste Prüfung je Creator gewinnt',async()=>{
 const older=byCreator({at:now-10*DAY}),newer=byCreator({at:now-DAY,free:false})
 for(const checks of [[older,newer],[newer,older]])assert.equal((await live(state({checks}),{view:'master'})).items[0].eligible,'bound')
 assert.equal((await live(state({checks:[byCreator({at:now-10*DAY,free:false}),byCreator({at:now-DAY})]}))).total,1)
 // juengere, aber veraltete Raum-Pruefung verdraengt die aeltere Creator-Freigabe → offen
 const stale={...check,at:now-3600_000}
 const y=await live(state({checks:[byCreator(),stale]}));assert.deepEqual([y.total,y.counts.pending],[0,1])
 // juengere Creator-Pruefung vor aelterer Raum-Pruefung
 assert.equal((await live(state({checks:[{...check,at:now-60_000,free:false},byCreator({at:now-10_000})]}))).total,1)
 // gleiche Zeit, anderer Inhalt = Widerspruch → offen, ohne Quelle
 const z=(await live(state({checks:[byCreator({at:now-DAY}),byCreator({at:now-DAY,free:false})]}),{view:'master'})).items[0]
 assert.deepEqual([z.eligible,z.checkSource],['unknown',null])
})
test('Altersgrenze 14 Tage: frei, danach eigene Stufe free_old ohne Scout-Treffer',async()=>{
 // genau 14 Tage alt = frei
 const a=await live(state({checks:[byCreator({at:now-14*DAY})]}))
 assert.deepEqual([a.total,a.counts.live,a.counts.freeOld,a.items[0].eligible],[1,1,0,'free'])
 // 15 Tage alt = free_old: kein Scout-Treffer, nicht offen, getrennt gezaehlt
 const b=await live(state({checks:[byCreator({at:now-15*DAY})]}))
 assert.deepEqual([b.total,b.counts.live,b.counts.pending,b.counts.freeOld,b.counts.watch],[0,0,0,1,0])
 const o=(await live(state({checks:[byCreator({at:now-15*DAY})]}),{view:'master'})).items[0]
 assert.deepEqual([o.eligible,o.checkedAt,o.checkSource],['free_old',now-15*DAY,'master'])
 // ohne LIVE nicht gezaehlt; raumbezogene Freigabe kennt keine Altersstufe
 assert.equal((await live(state({rooms:[],checks:[byCreator({at:now-15*DAY})]}))).counts.freeOld,0)
 assert.equal((await live(state())).items[0].eligible,'free')
 // eigene Grenze ueber ttl
 const c=await api(state({checks:[byCreator({at:now-3*DAY})]}),{ttl:{freeMs:2*DAY}}).query(q)
 assert.deepEqual([c.total,c.counts.freeOld],[0,1])
})
