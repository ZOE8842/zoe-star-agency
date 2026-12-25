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
function setup(status,mode) {
  const record={id:"test",status,sent_at:mode==="sent"?"2026-01-01":null};
  const calls=[],updates=[];
  const supabase={from(table){
    assert.equal(table,"platform_notifications");
    const filters={};
    let patch;
    return {
      update(value){patch=value;updates.push(value);return this},
      eq(k,v){filters[k]=v;return this},
      is(k,v){filters[k]=v;return this},
      select(fields){assert.equal(fields,"id, status");return this},
      async maybeSingle(){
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
  return {calls,updates,record,retry:actions.retryPlatformNotification,cancel:actions.cancelPlatformNotification};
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
