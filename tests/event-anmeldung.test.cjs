// Event-Anmeldung ohne Netzwerk. Anwendungs- und Zählzugriff sind getrennte Testobjekte.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const ts=require("typescript");
const root=path.join(__dirname,"..");
const matching=require("jiti")(__filename)(path.join(root,"lib/event-audience.ts"));
const fileName=path.join(root,"app/portal/events/[id]/actions.ts");
const {outputText}=ts.transpileModule(fs.readFileSync(fileName,"utf8"),{
  fileName,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
});
function fixture({event={},profile={},allowed=true,existing=null,count=0,fault="",denied=false,parallel=null,keepOnDelete=false}={}){
  const item={id:"e",status:"open",source:"agency",requires_registration:true,max_participants:2,
    target_categories:["Musik"],target_languages:["de"],visibility_mode:"selected",...event};
  const user={id:"u",role:"creator",creator_category:"Musik",language:"de",...profile};
  const calls=[],writes=[];
  let signup=existing;
  const supabase={from(table){
    calls.push(table);
    const filters={};
    let op="read",payload;
    return {
      select(){return this},eq(k,v){filters[k]=v;return this},in(k,vs){filters[k]=vs;return this},
      delete(){op="delete";return this},insert(p){op="insert";payload=p;return this},
      async single(){return this.maybeSingle()},
      async maybeSingle(){
        if(fault===table)return {error:{message:"internal"}};
        if(table==="events"){assert.equal(filters.id,"e");return {data:item}}
        if(table==="event_allowed_profiles"){
          assert.deepEqual(filters,{event_id:"e",profile_id:"u"});
          return {data:allowed?{event_id:"e"}:null};
        }
        assert.equal(table,"event_signups");
        if(op==="insert"){
          assert.deepEqual(payload,{event_id:"e",creator_id:"u",status:"signed"});
          if(fault==="lastSeat")return {error:{code:"ZEC01",message:"event_full"}};
          // A14: Zweiter Aufruf hat parallel schon angelegt (23505) bzw. Platzprüfung verlangt Wiederholung (ZEC02)
          if(fault==="dupe"||fault==="zec02"){signup=parallel;return {error:{code:fault==="dupe"?"23505":"ZEC02",message:"x"}}}
          if(fault==="rls")return {error:{code:"42501",message:"rls"}};
          if(signup||fault==="conflict")return {error:{message:"internal"}};
          signup="signed";writes.push(op);return {data:{id:"row"}};
        }
        assert.equal(filters.event_id,"e");assert.equal(filters.creator_id,"u");
        if(op==="delete"){
          assert.deepEqual(filters.status,["signed","confirmed"]);
          if(fault==="deleteError")return {error:{message:"timeout"}};
          if(!filters.status.includes(signup)||keepOnDelete)return {data:null};
          signup=null;writes.push(op);return {data:{id:"row"}};
        }
        return {data:signup?{status:signup}:null};
      }
    };
  }};
  const modules={
    "@/lib/event-audience":matching,"next/cache":{revalidatePath(){}},
    "@/lib/supabase/auth-helpers":{getAuthedProfile:async()=>{if(denied)throw Error("denied");return {profile:user,supabase}}},
    "@supabase/supabase-js":{createClient:()=>({from(table){
      calls.push("capacity");assert.equal(table,"event_signups");
      return {select(_,opts){assert.deepEqual(opts,{head:true,count:"exact"});return this},
        eq(k,v){assert.equal(k,"event_id");assert.equal(v,"e");return this},
        async in(k,v){assert.deepEqual(v,["signed","confirmed"]);return {count,error:fault==="capacity"?{message:"internal"}:null}}};
    }})},
  };
  const page={};
  new Function("exports","require","process",outputText)(page,k=>{assert.ok(k in modules);return modules[k]},{env:{}});
  return {calls,writes,get status(){return signup},join:()=>page.signupForEvent("e"),leave:()=>page.cancelEventSignup("e")};
}
test("Anmeldung erfordert aktuellen offenen Termin mit Portal-Anmeldung und passender Zielgruppe",async()=>{
  for(const input of [{allowed:false},{profile:{creator_category:null}},{profile:{language:"fr"}},
    {fault:"event_allowed_profiles"},{event:{status:"closed"}},{event:{source:"tiktok"}},
    {event:{end_at:"2020-01-01T12:00:00Z"}},{event:{requires_registration:false}}]){
    const f=fixture(input);
    assert.equal((await f.join()).ok,false);
    assert.deepEqual(f.writes,[]);assert.ok(!f.calls.includes("capacity"));
  }
  const denied=fixture({denied:true});
  await assert.rejects(denied.join(),/denied/);await assert.rejects(denied.leave(),/denied/);
  assert.deepEqual(denied.calls,[]);
});
test("Kein Erfolg bei fehlendem Platznachweis, vollem Event oder Schreibkonflikt",async()=>{
  for(const input of [{count:2},{count:null},{fault:"capacity"},{fault:"event_signups"},{fault:"conflict"}]){
    const f=fixture(input);const r=await f.join();
    assert.equal(r.ok,false);assert.doesNotMatch(r.error,/internal/);assert.deepEqual(f.writes,[]);
  }
});
test("Letzter Platz nach Vorabzählung belegt: klare Absage ohne Erfolgsmeldung",async()=>{
  const f=fixture({count:1,fault:"lastSeat"});
  assert.deepEqual(await f.join(),{ok:false,error:"Event ist voll."});
  assert.deepEqual(f.writes,[]);
});
test("Vorhandener Status bleibt bei erneuter Anmeldung erhalten",async()=>{
  for(const status of ["signed","confirmed","rejected","no_show"]){
    const f=fixture({existing:status});
    assert.equal((await f.join()).ok,["signed","confirmed"].includes(status));
    assert.equal(f.status,status);assert.deepEqual(f.writes,[]);
    if(["rejected","no_show"].includes(status)){
      assert.equal((await f.leave()).ok,false);assert.equal(f.status,status);
    }
  }
});
test("A14: Doppelter Aufruf und ZEC02 bestätigen nur den nachgelesenen aktiven Stand",async()=>{
  for(const fault of ["dupe","zec02"]){
    for(const parallel of ["signed","confirmed"]){
      const f=fixture({fault,parallel});
      assert.deepEqual(await f.join(),{ok:true,bereits:true});
      assert.deepEqual(f.writes,[]);
    }
    // Parallel abgelehnt: keine Erfolgsmeldung; nichts angelegt: Wiederholung anbieten, kein Erfolg
    assert.equal((await fixture({fault,parallel:"rejected"}).join()).ok,false);
    const leer=await fixture({fault,parallel:null}).join();
    assert.equal(leer.ok,false);assert.match(leer.error,/erneut versuchen/);
  }
});
test("A14: Nach Beginn klare Absage statt allgemeiner Meldung (Regeln 0099)",async()=>{
  const vorbei={start_at:"2020-01-01T10:00:00Z",end_at:"2099-01-01T10:00:00Z"};
  const join=await fixture({fault:"rls",event:vorbei}).join();
  assert.equal(join.ok,false);assert.match(join.error,/bereits begonnen/);
  const vorher=await fixture({fault:"rls",event:{start_at:"2099-01-01T10:00:00Z"}}).join();
  assert.equal(vorher.ok,false);assert.doesNotMatch(vorher.error,/begonnen/);
  const leave=await fixture({existing:"signed",keepOnDelete:true,event:vorbei}).leave();
  assert.equal(leave.ok,false);assert.match(leave.error,/bereits begonnen/);
  const offen=await fixture({existing:"signed",keepOnDelete:true,event:{start_at:"2099-01-01T10:00:00Z"}}).leave();
  assert.equal(offen.ok,false);assert.match(offen.error,/nicht bestätigt/);
  // Prüfer P2/P3: Nur eine Regelabweisung begründet „bereits begonnen“, kein technischer Fehler
  const anderer=await fixture({fault:"conflict",event:vorbei}).join();
  assert.equal(anderer.ok,false);assert.doesNotMatch(anderer.error,/begonnen/);
  const technisch=await fixture({existing:"signed",fault:"deleteError",event:vorbei}).leave();
  assert.equal(technisch.ok,false);assert.match(technisch.error,/nicht bestätigt/);
});
test("Anmelden und Stornieren ändern nur die eigene Zeile mit Bestätigung",async()=>{
  const f=fixture();
  assert.ok((await f.join()).ok);
  assert.ok((await f.join()).ok);
  assert.ok((await f.leave()).ok);
  // A14: Wiederholte Stornierung bestätigt den nachgelesenen Stand (keine Anmeldung mehr), ohne weiteres Löschen
  assert.deepEqual(await f.leave(),{ok:true,bereits:true});
  assert.deepEqual(f.writes,["insert","delete"]);
});
