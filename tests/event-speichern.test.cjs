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
const old = {status:"open", visibility_mode:"selected", allowed_profile_ids:[a,b], bearbeitungsstand:0};
const edit = {...old, title:"Beispiel", category:"live", source:"agency", start_at:"2027-01-02T00:00:00Z",
  requires_registration:false, allowed_profile_ids:[b,c]};
function setup(fault="", initial=[a,b]) {
  const people = new Set(initial), writes=[], audits=[];
  let row = {id:"e", status:"open", visibility_mode:"selected", requires_registration:true, bearbeitungsstand:0};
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
  // Ab 0092: Bearbeiten läuft als EIN RPC über den Sitzungs-Client.
  // Die Nachbildung prüft Ausgangsstand und Creator wie event_save_atomar.
  const rpcs=[];
  const session={ async rpc(name,args){
    rpcs.push({name,args});
    if(name==="event_create_atomar"){
      if(fault==="rpc.error") return {data:null,error:{message:"abgelehnt"}};
      const p=args.p_payload;
      const wanted=p.visibility_mode==="selected"?[...new Set(args.p_wanted)].sort():[];
      Object.assign(row,p,{bearbeitungsstand:0}); people.clear(); wanted.forEach(x=>people.add(x));
      return {data:{ok:true,id:uuid(500),auswahl:wanted,bearbeitungsstand:0},error:null};
    }
    if(fault==="rpc.error") return {data:null,error:{message:"abgelehnt"}};
    if(fault==="rpc.capacity") return {data:null,error:{code:"ZEC03"}};
    if(fault==="rpc.null") return {data:null,error:null};
    const now=[...people].sort();
    const exp=[...new Set(args.p_expected_ids)].sort();
    if(fault==="rpc.konflikt" || args.p_expected_version!==row.bearbeitungsstand || args.p_expected_status!==row.status || args.p_expected_mode!==row.visibility_mode ||
        now.join()!==exp.join()) return {data:{ok:false,grund:"konflikt"},error:null};
    const p=args.p_payload;
    const wanted=p.visibility_mode==="selected"?[...new Set(args.p_wanted)].sort():[];
    if(fault==="inactive" && wanted.some(x=>!people.has(x))) return {data:{ok:false,grund:"auswahl_ungueltig"},error:null};
    Object.assign(row,p,{bearbeitungsstand:row.bearbeitungsstand+1}); people.clear(); wanted.forEach(x=>people.add(x));
    const auswahl=fault==="rpc.abweichend"?[...wanted,uuid(999)]:wanted;
    return {data:{ok:true,auswahl,status:p.status,visibility_mode:p.visibility_mode,
      requires_registration:p.requires_registration,bearbeitungsstand:row.bearbeitungsstand},error:null};
  }};
  const auth = async()=>({profile:{id:"manager",role:"admin"},supabase:session});
  const modules = {
    "./save-event":helpers,"next/cache":{revalidatePath(){}}, "next/navigation":{},
    "@/lib/supabase/auth-helpers":{requireManagerOrAdmin:auth,requireAdmin:auth},
    "@supabase/supabase-js":{createClient:()=>db},
    "@/lib/audit/log":{writeAudit:async({action})=>audits.push(action)},
  };
  const actions={};
  new Function("exports","require","process",outputText)(actions,key=>modules[key],{env:{}});
  return {people,writes,audits,actions,rpcs,save:(patch={},previous=old)=>actions.adminUpdateEvent("e",{...edit,...patch},previous)};
}
test("Änderung läuft als ein RPC mit Sitzung und bestätigt erst das Endergebnis",async()=>{
  const f=setup();
  const result=await f.save({allowed_profile_ids:[c,b,c]});
  assert.equal(result.ok,true);
  assert.equal(result.verified_requires_registration,false);
  assert.deepEqual([...f.people].sort(),[b,c]);
  assert.deepEqual(f.writes,[],"keine Einzelaufrufe mehr über den Service-Role-Client");
  assert.equal(f.rpcs.length,1);
  assert.equal(f.rpcs[0].name,"event_save_atomar");
  assert.deepEqual(f.rpcs[0].args.p_expected_ids,[a,b].sort());
  assert.deepEqual(f.rpcs[0].args.p_wanted,[b,c].sort());
  assert.equal(f.rpcs[0].args.p_expected_version,0);
  assert.equal(result.bearbeitungsstand,1);
  assert.deepEqual(f.audits,["event.update"]);
});
test("Zu kleine Grenze erklärt die Ablehnung ohne Erfolgsmeldung",async()=>{
  const f=setup("rpc.capacity");
  const r=await f.save({max_participants:1});
  assert.equal(r.ok,false);
  assert.match(r.error,/mehr Plätze belegt/);
  assert.deepEqual(f.audits,[]);
  assert.deepEqual(f.writes,[]);
});
test("Veralteter Bearbeitungsstand bei gleicher Auswahl ist ein Konflikt",async()=>{
  const f=setup();
  assert.ok((await f.save({title:"Erste"})).ok);
  const r=await f.save({title:"Veraltet"});
  assert.equal(r.ok,false);
  assert.match(r.error,/neu laden/);
  assert.equal(f.audits.length,1);
  for(const v of [null,undefined,-1,1.5,"0"]){
    const g=setup();
    assert.equal((await g.save({},{...old,bearbeitungsstand:v})).ok,false);
    assert.equal(g.rpcs.length,0,"ohne gültigen Bearbeitungsstand kein Aufruf");
  }
});
test("Ungültige Eingaben ohne RPC, veraltete Auswahl als Konflikt ohne Änderung", async()=>{
  for(const patch of [{allowed_profile_ids:[]},{allowed_profile_ids:["falsch"]},{visibility_mode:null},
    {visibility_mode:undefined},{max_participants:NaN},{max_participants:2.4}]) {
    const f=setup();
    assert.equal((await f.save(patch)).ok,false);
    assert.equal(f.rpcs.length,0);
    assert.deepEqual(f.writes,[]);
  }
  for(const previous of [{...old,status:"closed"},{...old,allowed_profile_ids:[a]},{...old,visibility_mode:"all"}]){
    const f=setup();
    const r=await f.save({},previous);
    assert.equal(r.ok,false);
    assert.match(r.error,/neu laden/);
    assert.deepEqual([...f.people].sort(),[a,b]);
    assert.deepEqual(f.audits,[]);
  }
  const kaputt=setup();
  assert.equal((await kaputt.save({},{...old,allowed_profile_ids:["x"]})).ok,false);
  assert.equal(kaputt.rpcs.length,0);
});
for(const fault of ["rpc.error","rpc.null","rpc.konflikt","inactive","rpc.abweichend"]) {
  test("Speicherfehler ohne Erfolgsquittung · "+fault, async()=>{
    const f=setup(fault);
    assert.equal((await f.save()).ok,false);
    assert.deepEqual(f.audits,[]);
  });
}
test("Große Auswahl wird vollständig als Ausgangsstand übergeben",async()=>{
  const ids=Array.from({length:190},(_,i)=>uuid(i+100));
  const f=setup("",ids);
  assert.ok((await f.save({}, {...old,allowed_profile_ids:ids})).ok);
  assert.deepEqual([...f.people].sort(),[b,c]);
  assert.equal(f.rpcs[0].args.p_expected_ids.length,190);
});
test("Wechsel zu allen: leere Auswahl, Fehler ohne Quittung",async()=>{
  const f=setup("rpc.error");
  assert.equal((await f.save({visibility_mode:"all"})).ok,false);
  assert.deepEqual([...f.people].sort(),[a,b]);
  const ok=setup();
  assert.ok((await ok.save({visibility_mode:"all"})).ok);
  assert.equal(ok.people.size,0);
});
test("Anlegen läuft als ein RPC mit Sitzung, Fehler ohne Erfolgsquittung",async()=>{
  const f=setup("rpc.error",[]);
  const result=await f.actions.adminCreateEvent(edit);
  assert.equal(result.ok,false);
  assert.deepEqual(f.audits,[]);
  assert.deepEqual(f.writes,[],"kein Rückfall auf getrennte Schreibvorgänge");
  const ok=setup("",[]);
  const r=await ok.actions.adminCreateEvent({...edit,allowed_profile_ids:[a,a,b]});
  assert.ok(r.ok);
  assert.equal(ok.rpcs[0].name,"event_create_atomar");
  assert.deepEqual(ok.rpcs[0].args.p_wanted,[a,b]);
  assert.deepEqual([...ok.people].sort(),[a,b]);
  assert.deepEqual(ok.writes,[]);
  assert.deepEqual(ok.audits,["event.create"]);
});
test("Status oder Löschen ohne betroffene Zeile sind kein Erfolg",async()=>{
  const f=setup("lost");
  assert.equal((await f.actions.adminSetEventStatus("e","closed","open")).ok,false);
  assert.equal((await f.actions.adminDeleteEvent("e")).ok,false);
  assert.deepEqual(f.audits,[]);
});
