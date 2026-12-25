// Alle Datenbank- und Benachrichtigungswege sind lokale Attrappen.
const test=require("node:test");
const assert=require("node:assert/strict");
const ts=require("typescript");
const load=require("jiti")(__filename);
function compile(file){
  const {outputText}=ts.transpileModule(require("node:fs").readFileSync(require.resolve(file),"utf8"),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
  });
  const exec=new Function("exports","require","process",outputText);
  return modules=>{
    const out={};
    exec(out,k=>{assert.ok(k in modules,k);return modules[k]},{env:{}});
    return out;
  };
}
const writer=compile("../lib/notifications/admin-inbox.ts");
const challenges=compile("../app/portal/admin/challenges/actions.ts");
const showcase=compile("../app/portal/admin/showcase/actions.ts");
const inbox=load("../lib/notifications/inbox.ts");
const notice={user_id:"creator",type:"match",title:"Beispiel",body:"Hinweis",link:"/portal/services/big-match",bundle_key:"match"};
function fixture(mode=""){
  const writes=[],clients=[];
  const helper=writer({"server-only":{},"./inbox":inbox,"@supabase/supabase-js":{createClient(){
    clients.push(1);
    return {from(table){
      assert.equal(table,"notifications");
      const filters={};let change;
      const q={
        select(){return q},gte(){return q},order(){return q},limit(){return q},eq(k,v){filters[k]=v;return q},
        insert(v){writes.push({op:"insert",v});return q},
        update(v){change=v;return q},
        single:async()=>({data:mode==="missing"?null:{id:"n"}}),
        async maybeSingle(){
          if(change){
            writes.push({op:"update",v:change,filters});
            return {data:mode==="race"?null:{id:"n"}};
          }
          if(mode==="offline")throw Error("offline");
          if(mode==="read")return {error:{}};
          return {data:["update","race"].includes(mode)?{id:"n",bundle_count:2,title:"Alt"}:null};
        },
      };
      return q;
    }};
  }}});
  return {writes,clients,notify:helper.adminInbox({role:"admin"}),helper};
}
test("Nur geprüfte Adminrolle, nur intern und nur in die Hinweistabelle",async()=>{
  const f=fixture();
  assert.equal((await f.helper.adminInbox({role:"manager"})(notice)).ok,false);
  assert.equal(f.clients.length,0);
  assert.ok((await f.notify({...notice,channel:["other"],external_push_id:"other"})).ok);
  assert.deepEqual(f.writes[0].v.channel,["in_app"]);
  assert.equal(f.writes[0].v.external_push_id,null);
  assert.equal(f.writes[0].v.user_id,"creator");
});
test("Zusammenfassung bleibt an Empfänger, ungelesenen Zustand und Zähler gebunden",async()=>{
  const f=fixture("update");
  assert.ok((await f.notify(notice)).ok);
  assert.deepEqual(f.writes[0].filters,{id:"n",user_id:"creator",bundle_key:"match",status:"unread",bundle_count:2});
  assert.equal(f.writes[0].v.bundle_count,3);
  for(const mode of ["missing","read","offline","race"]){
    const fail=fixture(mode);
    assert.equal((await fail.notify(notice)).ok,false);
    assert.ok(fail.writes.length<2);
  }
});
function actions(mode=""){
  const f=fixture(mode);
  const session={auth:{getUser:async()=>({data:{user:{id:"staff"}}})},from(table){
    const filters={};
    let update;
    const q={select(){return q},eq(k,v){filters[k]=v;return q},order(){return q},
      update(v){update=v;return q},insert(v){update=v;return q},
      async range(a,b){
        assert.deepEqual(filters,{role:"creator",status:"active"});
        const count=1001;
        return {count,data:Array.from({length:Math.min(count,b+1)-a},(_,i)=>({id:"c"+(a+i)}))};
      },
      async single(){
        if(table==="profiles")return {data:{role:"admin"}};
        if(table==="academy_challenges")return {data:{id:"a",title:"Titel",...update}};
        if(table==="showcase_creators")return {data:{profile_id:"creator",is_approved:false,
          showcase_images:[{url:"https://example.invalid/a"},{url:"https://example.invalid/b"}]}};
        return {data:{id:"s",profile_id:"creator",status:"pending",challenge_id:"a"}};
      },
      async maybeSingle(){
        if(table==="academy_challenges")assert.equal(filters.is_active,false);
        else assert.equal(filters.profile_id,"creator");
        return {data:mode==="stale"?null:{...filters,...update,title:"Titel"}};
      },
    };
    return q;
  }};
  const modules={
    "next/cache":{revalidatePath(){}},
    "@/lib/notifications/admin-inbox":f.helper,"@/lib/inbox/rows":load("../lib/inbox/rows.ts"),
    "@/lib/supabase/auth-helpers":{requireAdmin:async()=>({supabase:session,profile:{id:"staff",role:"admin"}})},
    "@/lib/supabase/server":{createClient:async()=>session},
    "@/lib/notifications/inbox":{pushActivityFeed:async db=>assert.equal(db,session)},
    "@/lib/notifications/platform":{queuePlatformNotification:async db=>assert.equal(db,session)},
    "@/lib/showcase/invalidation":{invalidateShowcase:async()=>{}},
  };
  const a=challenges(modules),s=showcase(modules);
  return {...f,activate:()=>a.toggleChallengeActive("a",true),
    review:()=>a.reviewSubmission({submission_id:"s",status:"approved"}),approve:()=>s.approveShowcase("s",true)};
}
test("Alle aktiven Challenge-Empfänger auch hinter der ersten Seite genau einmal",async()=>{
  const f=actions();
  assert.equal((await f.activate()).ok,true);
  assert.equal(f.writes.length,1001);
  assert.equal(new Set(f.writes.map(w=>w.v.user_id)).size,1001);
  assert.equal(f.clients.length,1);
});
test("Challenge und Showcase nur nach bestätigter Änderung, Warnung bei fehlender Quittung",async()=>{
  const stale=actions("stale");
  for(const fn of [stale.activate,stale.approve,stale.review])assert.equal((await fn()).ok,false);
  assert.equal(stale.clients.length,0);
  const f=actions("missing");
  for(const fn of [f.review,f.approve]){
    const result=await fn();assert.equal(result.ok,true);assert.match(result.warning,/nicht wiederholen/);
  }
  assert.deepEqual(f.writes.map(w=>w.v.user_id),["creator","creator"]);
});
