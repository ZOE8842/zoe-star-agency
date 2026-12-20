// Exercise server actions on the real adapter, with fake transport, admin session and clock.
const {registerHooks} = require('node:module');
process.env.ZOE_SCOUT_INTENT_KEY = require('node:crypto').randomBytes(32).toString('hex');
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {pathToFileURL} = require('node:url');
const {resolve} = require('node:path');
const hooks = registerHooks({
 resolve(s,ctx,next) {
   if(ctx.parentURL?.endsWith('.ts')){
     if(s==='@/lib/supabase/auth-helpers' || s==='next/cache')
       return {shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent('export const requireAdmin=()=>globalThis.scoutAdmin;export const revalidatePath=()=>{};')};
     if(s.startsWith('@/'))s=pathToFileURL(resolve(__dirname,'..',s.slice(2)+'.ts')).href;
     else if(s.startsWith('.')&&!s.endsWith('.ts'))s+='.ts';
   }
   return next(s,ctx);
 }
});
const {zoeQuery,zoeDecide}=require('../app/portal/admin/zoe/actions.ts');
const {readScoutCoverage}=require('../lib/zoe-ui/model.ts');
hooks.deregister();
const now=Date.parse('2026-12-20T14:00:00Z');
const iso=(delta=0)=>new Date(now+delta).toISOString();
const stats={active:50000,checked:2,unknown:49998,live:1,attempted:50000,sampled:2};
const note=JSON.stringify(stats);
const id='scout_alpha', market='DE', room_id='7721115309029034785';
const req={view:'live',market};
function init(t){
 t.mock.method(Date,'now',()=>now);
 const room={market,creator_id:id,room_id,handle:id,source:'scout_feed',is_team:false,in_master:true,started_at:iso(-90000),status:'live',status_at:iso(-1000),diamonds_session:42};
 const check={market,creator_id:id,room_id,source:'agent',result:'eligible',reason:'zoe:invite:regular',checked_at:iso(-500)};
 const health={market,service:'scout_feed',state:'ok',last_success_at:iso(-500),reported_at:iso(-500)};
 const tables={live_rooms:[room,{...room,room_id:'123',status:'ended',status_at:iso(-121000),started_at:iso(-140000)}],
    live_eligibility_checks:[check],live_source_health:[health,{...health,service:'scout_coverage',state:'degraded',coverage_note:note}],live_personal_hides:[]};
 const writes=[];
 const supabase={from(table){
   let rows=tables[table]||[],cols,head;
   return {
     select(c,o={}){cols=c.split(',');head=o.head;return this},
     eq(k,v){rows=rows.filter(r=>r[k]===v);return this},
     neq(k,v){rows=rows.filter(r=>r[k]!==v);return this},
     is(k,v){return this.eq(k,v)},
     in(k,v){rows=rows.filter(r=>v.includes(r[k]));return this},
     gte(k,v){rows=rows.filter(r=>r[k]>=v);return this},
     order(){return this},range(){return this},limit(){return this},
     maybeSingle(){return Promise.resolve({error:null,data:rows[0]??null})},
     then(done){return done({error:null,count:rows.length,data:head?null:rows.map(r=>Object.fromEntries(cols.map(k=>[k,r[k]])))})}
   }
 },async rpc(name,p){
   if(name==='portal_is_allowed_admin')return {data:true,error:null};
   writes.push({name,p});
   if(name==='live_request_check')return {data:room.check_requested_at??iso(),error:null};
   return {data:{ok:true,version:1},error:null};
 }};
 globalThis.scoutAdmin={supabase,user:{id:'viewer'}};
 t.after(()=>delete globalThis.scoutAdmin);
 return {room,check,health,tables,writes};
}
async function profile(){
 const res=await zoeQuery(req);
 assert.ok(res.ok,res.message);assert.equal(res.data.total,1);
 return res.data.items[0];
}
function take(p){return {id,market,version:0,state:'mine',scoutSession:p.scoutSession}}
test('Gesichtete IDs, unbekannte Profile und echte Raumhistorie getrennt',async t=>{
 init(t);
 const response=await zoeQuery(req);
 assert.ok(response.ok,response.message);
 assert.deepEqual(response.data.scoutInfo,stats);
 const p=await profile();
 assert.equal(p.liveUrl,'https://www.tiktok.com/@scout_alpha/live');
 assert.equal(p.diamonds,42);assert.equal(p.sightings.length,1);
 assert.match(p.scoutSession,/^[0-9a-f]{64}$/);
 assert.equal(JSON.stringify(p).includes(room_id),false);
});
test('Erst Prüfauftrag, dann genau die erwartete Raum-ID und Version an live_decide',async t=>{
 const {room,check,writes}=init(t);const action=take(await profile());
 const initial=await zoeDecide(action);
 assert.equal(initial.retryCheck,true);
 assert.deepEqual(writes.map(r=>r.name),['live_request_check']);
 room.check_requested_at=iso();
 Date.now.mock.mockImplementation(()=>now+3000);
 assert.equal((await zoeDecide({...action,ticket:initial.ticket})).retryCheck,true);
 room.status_at=iso(1200);
 assert.equal((await zoeDecide({...action,ticket:initial.ticket})).retryCheck,true);
 globalThis.scoutAdmin.user.id='someone_else';
 assert.equal((await zoeDecide({...action,ticket:initial.ticket})).ok,false);
 globalThis.scoutAdmin.user.id='viewer';
 check.checked_at=iso(1800);
 assert.equal((await zoeDecide({...action,ticket:initial.ticket})).ok,true);
 assert.equal(writes.length,2);
 assert.equal(writes[1].name,'live_decide');
 assert.equal(writes[1].p.p_room_id,room_id);
 assert.equal(writes[1].p.p_expected_version,0);
});
for(const [label,mutate] of Object.entries({
 'neuer Raum':({room,check})=>room.room_id=check.room_id='4444',
 'neuer Sitzungsstart':({room})=>room.started_at=iso(-80000),
 'anderer Markt':(_,a)=>a.market='FR',
 'persönlich verborgen':({tables})=>tables.live_personal_hides.push({market,user_id:'viewer',creator_id:id}),
 'nicht mehr auf Masterliste':({room})=>room.in_master=false,
 'Quelle ausgefallen':({health})=>health.state='error',
 'zukünftige Quellzeit':({health})=>health.last_success_at=iso(3000),
 'Einladungsart gewechselt':({check})=>check.reason='zoe:invite:premium',
 'nicht mehr frei':({check})=>check.result='not_eligible',
 'fremde Reservierung':({tables})=>tables.live_decisions=[{market,creator_id:id,state:'green',version:1,decided_by:'other'}],
 'keine Sitzung':(_,a)=>delete a.scoutSession,
 'Team im anderen Land':({tables,room})=>tables.live_rooms.push({...room,room_id:'999',market:'FR',is_team:true,source:'backstage'})
})){
 test('Kein Auftrag oder Schreibversuch bei Änderung – '+label,async t=>{
   const f=init(t);const a=take(await profile());mutate(f,a);
   const v=await zoeDecide(a);assert.equal(v.ok,false);assert.notEqual(v.retryCheck,true);assert.equal(f.writes.length,0);
 });
}
test('Rot verwendet nur die persönliche RPC',async t=>{
 const {writes}=init(t);assert.equal((await zoeDecide({market,id,state:'off',version:0})).ok,true);
 assert.deepEqual(writes.map(r=>r.name),['live_hide_for_me']);
});
test('Ungültige, alte und gestrige Abdeckungen werden nicht als aktuell gezählt',()=>{
 for(const stamp of [now-360000,now+1,null])assert.equal(readScoutCoverage(note,stamp,now),null);
 for(const wrong of ['bad',null,'{}',JSON.stringify({...stats,live:3}),JSON.stringify({...stats,active:42})])assert.equal(readScoutCoverage(wrong,now,now),null);
 const midnight=Date.parse('2026-12-20T23:00:00Z');
 assert.equal(readScoutCoverage(note,midnight-1,midnight),null);
});
test('Einladungsart nur aus dem aktuellen positiven Raumcheck, nie aus Freitext oder alter Zeile',async t=>{
 const {check,tables}=init(t);
 assert.equal((await profile()).invitation,'regular');
 check.reason='zoe:invite:premium';
 assert.equal((await profile()).invitation,'premium');
 tables.live_eligibility_checks.push({...check,checked_at:iso(-250),reason:'Premium laut Notiz'});
 assert.equal((await profile()).invitation,undefined);
 tables.live_eligibility_checks.push({...check,checked_at:iso(-10),result:'not_eligible'});
 assert.equal((await zoeQuery(req)).data.total,0);
});
test('Auch ein kürzlich gestellter Prüfauftrag ersetzt keine neue Prüfung nach dem Klick',async t=>{
 const {room,check,writes}=init(t);room.check_requested_at=iso(-5000);
 const action=take(await profile());const start=await zoeDecide(action);
 Date.now.mock.mockImplementation(()=>now+2000);
 assert.equal((await zoeDecide({...action,ticket:start.ticket})).retryCheck,true);
 check.checked_at=iso(1000);room.status_at=iso(500);
 check.result='not_eligible';
 const stop=await zoeDecide({...action,ticket:start.ticket});
 assert.equal(stop.ok,false);assert.notEqual(stop.retryCheck,true);
 assert.equal(writes.length,1);
});
test('Typfilter greift vor dem Seitenumbruch und über alle Treffer',async t=>{
 const {room,check,tables}=init(t);
 for(let i=0;i<60;i++){
   const k={room_id:String(i+200),creator_id:'creator_'+i,handle:'creator_'+i};
   tables.live_rooms.push({...room,...k,diamonds_session:1000-i});
   tables.live_eligibility_checks.push({...check,...k,reason:i===59?'zoe:invite:premium':'zoe:invite:regular'});
 }
 const out=await zoeQuery({...req,invitation:'premium'});
 assert.equal(out.data.total,1);
 assert.equal(out.data.items[0].handle,'creator_59');
 assert.equal((await zoeQuery({...req,invitation:'regular'})).data.total,60);
});
test('Abgelaufener Prüfauftrag kann nicht übernommen werden',async t=>{
 const {room,writes}=init(t);room.check_requested_at=iso(-100);
 const action=take(await profile());const start=await zoeDecide(action);
 Date.now.mock.mockImplementation(()=>now+61000);
 const v=await zoeDecide({...action,ticket:start.ticket});
 assert.equal(v.ok,false);assert.equal(writes.length,1);
});
