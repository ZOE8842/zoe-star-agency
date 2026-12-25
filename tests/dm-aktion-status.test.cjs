// Ausschließlich isolierte Daten. Keine echte Queue oder Serveraktion.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const ts=require("typescript");
function load(file,modules) {
  const fileName=path.join(__dirname,"../app/portal/admin/notifications-queue",file);
  const {outputText}=ts.transpileModule(fs.readFileSync(fileName,"utf8"),{
    fileName,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},
  });
  const result={};
  new Function("exports","require",outputText)(result,k=>{assert.ok(k in modules,k);return modules[k]});
  return result;
}
function setup(status,mode,type="event_started") {
  const record={id:"test",profile_id:"owner",type,status,sent_at:mode==="sent"?"2026-01-01":null};
  const calls=[],updates=[];
  const supabase={from(table){
    if(table==="showcase_creators")return {
      select(){return this},eq(k,v){assert.equal(k,"profile_id");assert.equal(v,"owner");return this},
      async maybeSingle(){
        if(mode==="unknown")return {data:null};
        return {error:mode==="unavailable"?{message:"internal"}:null,data:{
          profile_id:"owner",is_approved:mode!=="unapproved",is_featured:mode!=="hidden",
        }};
      },
    };
    assert.equal(table,"platform_notifications");
    const filters={};
    let patch;
    return {
      update(value){patch=value;updates.push(value);return this},
      eq(k,v){filters[k]=v;return this},
      is(k,v){filters[k]=v;return this},
      select(fields){assert.equal(fields,patch?"id, status":"id, profile_id, type, status, sent_at");return this},
      async maybeSingle(){
        if(!patch)return {data:filters.id===record.id?{...record}:null};
        if(mode==="race")record.status="sending";
        if(mode==="raceSent")record.sent_at="2026-01-01";
        if(mode==="raceProfile")record.profile_id="other";
        if(mode==="raceType")record.type="other";
        if(mode==="failed")return {data:null,error:{message:"internal"}};
        if(mode==="wrong")return {data:{...record,id:"other",status:patch.status},error:null};
        if(mode==="unchanged")return {data:{...record},error:null};
        if(!Object.entries(filters).every(([k,v])=>record[k]===v))return {data:null,error:null};
        Object.assign(record,patch);
        return {data:{...record},error:null};
      },
    };
  }};
  const actions=load("actions.ts",{
    "next/cache":{revalidatePath:p=>calls.push(p)},
    "@/lib/supabase/auth-helpers":{requireAdmin:async()=>{if(mode==="deny")throw Error("denied");return {supabase}}},
  });
  return {calls,updates,record,skip:actions.skipLiveShowcase,retry:actions.retryPlatformNotification,cancel:actions.cancelPlatformNotification};
}
for(const [a,allowed,next] of [["retry",["failed","skipped"],"queued"],["cancel",["queued","failed"],"skipped"]]) {
  test(a+" akzeptiert nur den bestätigten Übergang, kein Doppelklick",async()=>{
    for(const before of allowed){
      const f=setup(before);
      const results=await Promise.all([f[a]("test",before),f[a]("test",before)]);
      assert.equal(results.filter(r=>r.ok).length,1);
      assert.equal(f.record.status,next);
      assert.deepEqual(f.calls,["/portal/admin/notifications-queue"]);
      if(a==="retry")assert.equal(f.record.attempts,0);
    }
  });
  test(a+" verweigert veraltete, fremde oder nicht bestätigte Änderungen",async()=>{
    for(const mode of ["sent","wrong","failed","unchanged"]){
      const f=setup(allowed[0],mode);
      const r=await f[a]("test",allowed[0]);
      assert.equal(r.ok,false);
      assert.doesNotMatch(r.error,/internal/);
      assert.equal(f.calls.length,0);
    }
    const f=setup(allowed[1]);
    assert.equal((await f[a]("test",allowed[0])).ok,false);
    assert.equal((await f[a]("other",allowed[1])).ok,false);
    assert.equal(f.record.status,allowed[1]);
    assert.deepEqual(f.calls,[]);
    const denied=setup(allowed[0],"deny");
    await assert.rejects(denied[a]("test",allowed[0]),/denied/);
    const bad=setup("sending");
    assert.equal((await bad[a]("test","sending")).ok,false);
    assert.deepEqual(bad.updates,[]);
  });
}
test("Doppelklick löst eine Aktion aus und Verbindungsfehler lösen die Sperre",async()=>{
  let state=[],attempts=0,fail;
  const {RowActions}=load("RowActions.tsx",{
    "react/jsx-runtime":require("react/jsx-runtime"),
    react:{useRef:()=>({current:false}),useState(value){const pos=state.push(value)-1;return [value,x=>state[pos]=x]}},
    "next/navigation":{useRouter:()=>({refresh(){throw Error("unerwartet")}})},
    "./actions":{retryPlatformNotification:async(id,status)=>{
      assert.equal(status,"failed");attempts++;
      return new Promise((ok,reject)=>{fail=reject});
    }},
  });
  const click=RowActions({id:"test",status:"failed"}).props.children[0].props.onClick;
  const pending=click();await click();
  assert.equal(attempts,1);
  fail(Error("internal"));await pending;
  assert.equal(state[0],false);
  assert.match(state[1],/neu laden/);
  const second=click();assert.equal(attempts,2);fail(Error("internal"));await second;
});

test("Aktiver Showcase wird nur ausdrücklich und nach erneuter Prüfung übersprungen",async()=>{
  const f=setup("queued","ok","showcase_approved");
  const results=await Promise.all([f.skip("test","owner"),f.skip("test","owner")]);
  assert.equal(results.filter(r=>r.ok).length,1);
  assert.equal(f.record.status,"skipped");
  assert.match(f.record.error_message,/Showcase bereits live/);
  assert.equal(f.calls.length,1);
  assert.equal((await f.retry("test","skipped")).ok,false);
  assert.equal(f.record.status,"skipped");
  const denied=setup("queued","deny","showcase_approved");
  await assert.rejects(denied.skip("test","owner"),/denied/);
  assert.deepEqual(denied.updates,[]);
  for(const [type,owner] of [["event_started","owner"],["showcase_approved","other"]]){
    const wrong=setup("queued","ok",type);
    assert.equal((await wrong.skip("test",owner)).ok,false);
    assert.deepEqual(wrong.updates,[]);
  }
});
test("Kein Überspringen bei unklarem Showcase, Worker-Übernahme oder unbestätigter Änderung",async()=>{
  for(const mode of ["unknown","unavailable","unapproved","hidden","race","raceSent","raceProfile","raceType","failed","wrong","unchanged"]){
    const f=setup("queued",mode,"showcase_approved");
    const result=await f.skip("test","owner");
    assert.equal(result.ok,false,mode);
    assert.doesNotMatch(result.error,/internal/);
    assert.deepEqual(f.calls,[]);
    assert.equal(f.record.status,mode==="race"?"sending":"queued");
  }
});
test("Retry prüft auch ohne UI den Showcase neu und lehnt live oder unbekannt ab",async()=>{
  for(const mode of ["unknown","unavailable","ok","hidden"]){
    const f=setup("failed",mode,"showcase_approved");
    const result=await f.retry("test","failed");
    assert.equal(result.ok,mode==="hidden");
    assert.equal(f.record.status,mode==="hidden"?"queued":"failed");
  }
});
test("Nur der beschriftete Klick startet die Live-Showcase-Aktion und meldet das Ergebnis",async()=>{
  const state=[],calls=[];
  const {RowActions}=load("RowActions.tsx",{
    "react/jsx-runtime":require("react/jsx-runtime"),
    react:{useRef:()=>({current:false}),useState(value){const pos=state.push(value)-1;return [value,x=>state[pos]=x]}},
    "next/navigation":{useRouter:()=>({refresh(){calls.push("refresh")}})},
    "./actions":{skipLiveShowcase:async(id,profileId)=>{calls.push([id,profileId]);return {ok:true}}},
  });
  const button=RowActions({id:"test",profileId:"owner",showcase:"live",status:"queued"}).props.children[1];
  assert.deepEqual(calls,[]);
  assert.match(button.props.children,/DM überspringen.*Showcase bereits live/);
  await button.props.onClick();
  assert.deepEqual(calls,[["test","owner"],"refresh"]);
  assert.match(state[1],/bestätigt/);
  for(const showcase of ["live","unknown"])assert.equal(
    RowActions({id:"test",profileId:"owner",showcase,status:"skipped"}).props.children[0],false
  );
});
