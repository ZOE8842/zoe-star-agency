const test=require("node:test");
const assert=require("node:assert/strict");
const ts=require("typescript");
const file=require.resolve("../app/portal/onboarding/actions.ts");
const {outputText}=ts.transpileModule(require("node:fs").readFileSync(file,"utf8"),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
});
const form={display_name:"Test",tiktok_username:"beispiel",region:"DE",language:"de",goals:["community"],
  role:"admin",id:"other",status:"active",manager_id:"other",metadata:{override:true}};
function setup(mode){
  const writes=[];
  const session={auth:{getUser:async()=>({data:{user:mode==="guest"?null:{id:"me"}}})},from:()=>({
    select(){return this},eq(){return this},neq(){return this},limit(){return this},
    maybeSingle:async()=>({data:null}),
    single:async()=>({data:mode==="absent"?null:{metadata:{previous:true},onboarding_completed:mode==="done"}}),
  })};
  const modules={
    "next/navigation":{},"@/lib/supabase/server":{createClient:async()=>session},
    "@supabase/supabase-js":{createClient:()=>({from(table){
      assert.equal(table,"profiles");const filters={};
      return {update(v){writes.push({v,filters});return this},eq(k,v){filters[k]=v;return this},
        select(){return this},maybeSingle:async()=>mode==="error"?{error:{message:"private"}}:
          {data:mode==="race"?null:{id:"me",onboarding_completed:true}}};
    }})},
  };
  const out={};
  new Function("exports","require","process",outputText)(out,k=>modules[k],
    {env:mode==="missing"?{}:{NEXT_PUBLIC_SUPABASE_URL:"https://local.invalid",SUPABASE_SERVICE_ROLE_KEY:"fixture"}});
  return {writes,submit:(v=form)=>out.upsertOnboarding(v)};
}
test("Erstabschluss setzt nur erlaubte Felder und ist an die Sitzung gebunden",async()=>{
  const f=setup();
  assert.ok((await f.submit()).ok);
  assert.equal(f.writes.length,1);
  const [{filters,v}]=f.writes;
  assert.deepEqual(filters,{id:"me",onboarding_completed:false});
  for(const key of ["id","role","status","manager_id"])assert.ok(!(key in v));
  assert.equal(v.onboarding_completed,true);
  assert.equal(v.metadata.previous,true);
  assert.ok(!v.metadata.override);
});
test("Kein Schreiben ohne Sitzung, Profil, gültige Eingabe oder bei Wiederholung",async()=>{
  for(const mode of ["guest","absent","done","invalid","missing"]){
    const f=setup(mode);
    assert.equal((await f.submit(mode==="invalid"?{...form,display_name:""}:form)).ok,mode==="done");
    assert.equal(f.writes.length,0);
  }
});
test("Konflikt und Schreibfehler bestätigen keinen Abschluss",async()=>{
  for(const mode of ["race","error"]){
    const result=await setup(mode).submit();
    assert.equal(result.ok,false);assert.doesNotMatch(result.error,/private/);
  }
});
