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
// pause: portal_pause_gate (RESTRICTIVE) blendet Profil und eigene Anmeldung für SELECT und DELETE aus
// (fehlerfrei 0 Zeilen). snapshot: Ersatz für die Antwort der eingebetteten Abfrage profiles(id, event_signups(status))
// (Funktion (signup) => {data, error}); ohne Angabe wie die Datenbank: Profil mit eingebetteter Anmeldung.
function fixture({event={},profile={},allowed=true,existing=null,count=0,fault="",denied=false,parallel=null,keepOnDelete=false,
  pause=false,snapshot=null}={}){
  const item={id:"e",status:"open",source:"agency",requires_registration:true,max_participants:2,
    target_categories:["Musik"],target_languages:["de"],visibility_mode:"selected",...event};
  const user={id:"u",role:"creator",creator_category:"Musik",language:"de",...profile};
  const calls=[],writes=[];
  let signup=existing;
  const supabase={async rpc(name){throw Error("keine RPC erwartet: "+name)},from(table){
    calls.push(table);
    const filters={};
    let op="read",payload,auswahl;
    return {
      select(s){auswahl=s;return this},eq(k,v){filters[k]=v;return this},in(k,vs){filters[k]=vs;return this},
      delete(){op="delete";return this},insert(p){op="insert";payload=p;return this},
      async single(){return this.maybeSingle()},
      async maybeSingle(){
        if(fault===table)return {error:{message:"internal"}};
        if(table==="events"){assert.equal(filters.id,"e");return {data:item}}
        if(table==="profiles"){
          // Codex out27: EIN Statement für Freigabe (Profil sichtbar) und eigene Anmeldung zu genau diesem Event
          assert.equal(auswahl,"id, event_signups(status)");
          assert.deepEqual(filters,{id:"u","event_signups.event_id":"e"});
          if(snapshot)return snapshot(signup);
          if(pause)return {data:null};
          return {data:{id:"u",event_signups:signup?[{status:signup}]:[]}};
        }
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
        if(pause)return {data:null};                    // Zeile ausgeblendet: weder gelöscht noch sichtbar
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
test("Codex out27: Portalpause blendet die Anmeldung aus, daraus folgt keine Stornierungsbestätigung",async()=>{
  // Pause wird nach der Anmeldeprüfung aktiv: DELETE und SELECT liefern fehlerfrei 0 Zeilen, Anmeldung bleibt
  for(const status of ["signed","confirmed"]){
    const f=fixture({existing:status,pause:true});
    const r=await f.leave();
    assert.equal(r.ok,false,status);assert.equal(r.bereits,undefined);
    assert.match(r.error,/nicht bestätigt/);assert.doesNotMatch(r.error,/internal/);
    assert.equal(f.status,status);assert.deepEqual(f.writes,[]);
    // Nachlesen in EINEM Statement über das Profil, kein getrenntes SELECT auf event_signups
    assert.equal(f.calls.filter(c=>c==="profiles").length,1);
    assert.equal(f.calls.filter(c=>c==="event_signups").length,1);          // nur das DELETE
  }
  // Unklare Antworten der Schnappschuss-Abfrage: nie eine Erfolgsmeldung
  for(const [name,snapshot] of [
    ["Fehler",()=>({data:null,error:{message:"internal"}})],
    ["fremdes Profil",()=>({data:{id:"x",event_signups:[]},error:null})],
    ["Einbettung fehlt",()=>({data:{id:"u"},error:null})],
    ["Einbettung kein Feld",()=>({data:{id:"u",event_signups:null},error:null})],
    ["zwei Anmeldungen",()=>({data:{id:"u",event_signups:[{status:"signed"},{status:"signed"}]},error:null})],
    ["Status kein Text",()=>({data:{id:"u",event_signups:[{status:null}]},error:null})],
  ]){
    const f=fixture({existing:"signed",keepOnDelete:true,snapshot});
    const r=await f.leave();
    assert.equal(r.ok,false,name);assert.equal(r.bereits,undefined,name);
  }
  // Echte Abwesenheit: Profil sichtbar (Freigabe im selben Schnappschuss), Einbettung leer -> "bereits storniert"
  const echt=fixture({existing:null});
  assert.deepEqual(await echt.leave(),{ok:true,bereits:true});
  // Wiederholungsfall der Anmeldung (23505): parallel angelegte, aber ausgeblendete Zeile ist kein Erfolg und
  // keine Abwesenheit (Prüfer P3-4: aussagekräftig mit parallel "signed" und Pause)
  const dupe=fixture({fault:"dupe",parallel:"signed",pause:true});
  const j=await dupe.join();
  assert.equal(j.ok,false);assert.equal(j.bereits,undefined);
  // Ohne Pause wird dieselbe parallele Anmeldung als Wiederholung bestätigt
  assert.deepEqual(await fixture({fault:"dupe",parallel:"signed"}).join(),{ok:true,bereits:true});
  // Unklare Einbettung im Wiederholungsfall: weder Erfolg noch "nicht verfügbar", sondern Stand unklar
  for(const [name,snapshot] of [
    ["zwei Anmeldungen",()=>({data:{id:"u",event_signups:[{status:"signed"},{status:"signed"}]},error:null})],
    ["Status kein Text",()=>({data:{id:"u",event_signups:[{status:null}]},error:null})],
  ]){
    const r=await fixture({fault:"dupe",parallel:"signed",snapshot}).join();
    assert.equal(r.ok,false,name);assert.match(r.error,/nicht abgeschlossen/,name);
  }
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
