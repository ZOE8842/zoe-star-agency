// Reale Server-Actions mit isolierten Daten, ohne Netz oder Supabase-Zugang.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const root = path.join(__dirname, "../app/portal/admin/events");
const helpers = require("jiti")(__filename)(path.join(root, "save-event.ts"));
const { outputText } = ts.transpileModule(fs.readFileSync(path.join(root, "actions.ts"), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const uuid = n => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const [a,b,c] = [1,2,3].map(uuid);
const old = {status:"open", visibility_mode:"selected", allowed_profile_ids:[a,b]};
const edit = {...old, title:"Beispiel", category:"live", source:"agency", start_at:"2027-01-02T00:00:00Z",
  requires_registration:false, allowed_profile_ids:[b,c]};
function setup(fault="", initial=[a,b]) {
  const people = new Set(initial), writes=[], audits=[];
  let row = {id:"e", status:"open", visibility_mode:"selected", requires_registration:true};
  const db = { from(table) {
    const filters = {};
    let op="read", payload;
    const chain = {
      select(){return chain;}, order(){return chain;}, range(){return chain;},
      eq(k,v){filters[k]=v;return chain;}, in(k,v){filters[k]=v;return chain;},
      update(v){op="update";payload=v;return chain;}, delete(){op="delete";return chain;},
      insert(v){op="insert";payload=v;return chain;},
      single(){return chain;}, maybeSingle(){return chain;},
      then(done,failed){return Promise.resolve().then(run).then(done,failed);},
    };
    function run() {
      const key=table+"."+op;
      if(op!=="read") writes.push(key);
      if(fault.split("+").includes(key)) return {error:{message:"abgelehnt"}};
      if(table==="profiles") {
        assert.equal(filters.role,"creator");
        assert.equal(filters.status,"active");
        assert.ok(filters.id.length<=80);
        return {count:fault==="inactive"?0:filters.id.length};
      }
      if(table==="events") {
        if(fault==="missing" || (filters.status && filters.status!==row.status) ||
            (fault==="lost" && op!=="read")) return {data:null};
        if(op==="update" || op==="insert") Object.assign(row,payload);
        return {data:{...row}};
      }
      if(op==="delete") {
        assert.equal(filters.event_id,"e");
        assert.ok(filters.profile_id.length<=80);
        const count=filters.profile_id.filter(id=>people.delete(id)).length;
        return {count};
      }
      if(op==="insert") {
        for(const r of payload){assert.equal(r.event_id,"e");people.add(r.profile_id);}
        return {count:payload.length};
      }
      if(fault==="verify" && writes.includes("event_allowed_profiles.insert")) return {error:{}};
      const data=[...people].sort().map(profile_id=>({profile_id}));
      return {data,count:data.length+(fault==="short"?1:0)};
    }
    return chain;
  }};
  const auth = async()=>({profile:{id:"manager",role:"admin"}});
  const modules = {
    "./save-event":helpers,"next/cache":{revalidatePath(){}}, "next/navigation":{},
    "@/lib/supabase/auth-helpers":{requireManagerOrAdmin:auth,requireAdmin:auth},
    "@supabase/supabase-js":{createClient:()=>db},
    "@/lib/audit/log":{writeAudit:async({action})=>audits.push(action)},
  };
  const actions={};
  new Function("exports","require","process",outputText)(actions,key=>modules[key],{env:{}});
  return {people,writes,audits,actions,save:(patch={},previous=old)=>actions.adminUpdateEvent("e",{...edit,...patch},previous)};
}
test("Änderung behält gemeinsame Auswahl und bestätigt erst das Endergebnis",async()=>{
  const f=setup();
  const result=await f.save({allowed_profile_ids:[c,b,c]});
  assert.equal(result.ok,true);
  assert.equal(result.verified_requires_registration,false);
  assert.deepEqual([...f.people],[b,c]);
  assert.deepEqual(f.writes,["event_allowed_profiles.delete","events.update","event_allowed_profiles.insert"]);
  assert.deepEqual(f.audits,["event.update"]);
});
test("Reine Textänderung schreibt keine Freigaben",async()=>{
  const f=setup();
  assert.ok((await f.save({allowed_profile_ids:[b,a]})).ok);
  assert.deepEqual(f.writes,["events.update"]);
});
test("Ungültige Eingaben und veraltete Auswahl bleiben ohne Schreibzugriff", async()=>{
  for(const patch of [{allowed_profile_ids:[]},{allowed_profile_ids:["falsch"]},{visibility_mode:null},
    {visibility_mode:undefined},{max_participants:NaN},{max_participants:2.4}]) {
    const f=setup();
    assert.equal((await f.save(patch)).ok,false);
    assert.deepEqual(f.writes,[]);
  }
  for(const previous of [{...old,status:"closed"},{...old,allowed_profile_ids:[a]},{...old,visibility_mode:"all"}]){
    const f=setup();
    assert.equal((await f.save({},previous)).ok,false);
    assert.deepEqual(f.writes,[]);
  }
});
for(const fault of ["short","inactive","missing","event_allowed_profiles.read","profiles.read",
  "event_allowed_profiles.delete","events.update","lost","event_allowed_profiles.insert","verify"]) {
  test("Speicherfehler ohne Erfolgsquittung · "+fault, async()=>{
    const f=setup(fault);
    assert.equal((await f.save()).ok,false);
    assert.deepEqual(f.audits,[]);
    assert.ok(f.people.has(b));
    if(fault!=="verify") assert.ok(!f.people.has(c));
    if(fault==="event_allowed_profiles.delete") assert.deepEqual(f.writes,["event_allowed_profiles.delete"]);
    if(["short","inactive","missing","event_allowed_profiles.read","profiles.read"].includes(fault)) assert.deepEqual(f.writes,[]);
  });
}
test("Große Auswahl bleibt vollständig und auf das Event begrenzt",async()=>{
  const ids=Array.from({length:190},(_,i)=>uuid(i+100));
  const f=setup("",ids);
  assert.ok((await f.save({}, {...old,allowed_profile_ids:ids})).ok);
  assert.deepEqual([...f.people],[b,c]);
  assert.equal(f.writes.filter(x=>x.endsWith(".delete")).length,3);
});
test("Wechsel zu allen entfernt Freigaben erst nach bestätigtem Status",async()=>{
  const f=setup("lost");
  assert.equal((await f.save({visibility_mode:"all"})).ok,false);
  assert.deepEqual([...f.people],[a,b]);
  const ok=setup();
  assert.ok((await ok.save({visibility_mode:"all"})).ok);
  assert.equal(ok.people.size,0);
});
test("Anlegen meldet Fehlschlag einer Rücknahme und dedupliziert IDs",async()=>{
  const f=setup("event_allowed_profiles.insert+events.delete",[]);
  const result=await f.actions.adminCreateEvent(edit);
  assert.equal(result.ok,false);
  assert.match(result.error,/Rücknahme/);
  assert.deepEqual(f.audits,[]);
  const ok=setup("",[]);
  assert.ok((await ok.actions.adminCreateEvent({...edit,allowed_profile_ids:[a,a,b]})).ok);
  assert.deepEqual([...ok.people],[a,b]);
});
test("Status oder Löschen ohne betroffene Zeile sind kein Erfolg",async()=>{
  const f=setup("lost");
  assert.equal((await f.actions.adminSetEventStatus("e","closed","open")).ok,false);
  assert.equal((await f.actions.adminDeleteEvent("e")).ok,false);
  assert.deepEqual(f.audits,[]);
});
