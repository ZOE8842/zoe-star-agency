// Nur lokaler Supabase-Adapter mit synthetischen Ergebnissen. Kein Netzwerk.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const ts=require("typescript");
const root=path.join(__dirname,"../app/portal/admin/events");
const audience=require("jiti")(__filename)(path.join(root,"audience.ts"));
const {outputText}=ts.transpileModule(fs.readFileSync(path.join(root,"chat-actions.ts"),"utf8"),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
});

function fixture({fault="",n=1,chat="group",existing=["admin"],denied=false}={}){
  const writes=[],audits=[],reads=[],problems=[];
  const members=new Map(existing.map(id=>[id,"member"]));
  const owner="admin";
  let linked=chat;
  const reply=(data,status=200,count=data.length)=>new Response(JSON.stringify(data),{
    status,headers:{"Content-Type":"application/json","Content-Range":"*/"+count},
  });
  const fail=()=>reply({message:"internal",code:"42501"},403,0);
  const local=async(url,init)=>{
    const u=new URL(url),q=u.searchParams,table=u.pathname.split("/").pop();
    const method=init.method;
    const body=init.body && JSON.parse(init.body);
    const check=(v,key)=>{if(!v)problems.push(key)};
    if(method==="GET"){
      reads.push(table);
      if(fault===table)return fail();
      if(table==="events"){
        if(fault==="changed" && reads.filter(t=>t==="events").length>1)linked="other";
        return reply([{id:"e",title:"Beispiel",chat_conversation_id:linked}]);
      }
      if(table==="conversations"){
        check(q.get("type")==="eq.group" && q.get("id")==="eq.group","group");
        return reply([{id:"group",created_by:owner}]);
      }
      let rows=[];
      if(table==="profiles"){
        check(q.get("status")==="eq.active" && q.get("role")==="in.(admin,manager)","staff");
        rows=[{id:owner},{id:"manager"}];
      }else if(table==="event_signups"){
        check(q.get("event_id")==="eq.e" && q.get("status")==="eq.confirmed","confirmed");
        rows=Array.from({length:n},(_,i)=>({creator_id:"p"+i}));
      }else if(table==="conversation_members"){
        check(q.get("conversation_id")==="eq.group","members");
        if(fault==="verify" && writes.includes("conversation_members.POST"))return fail();
        rows=[...members.keys()].map(profile_id=>({profile_id}));
      }else throw Error("unexpected table");
      const start=Number(q.get("offset")),end=start+Number(q.get("limit"));
      check(q.has("order") && end>start,"page");
      const page=rows.slice(start,end);
      if(fault==="short" && table==="event_signups")page.pop();
      return reply(page,200,rows.length);
    }
    const key=table+"."+method;
    writes.push(key);
    if(fault===key)return fail();
    if(key==="conversations.POST")return reply({id:"group"},201,1);
    if(key==="events.PATCH"){
      check(q.get("chat_conversation_id")==="is.null" && q.get("id")==="eq.e","link");
      if(fault==="race")return reply([]);
      linked=body.chat_conversation_id;
      return reply([{id:"e",chat_conversation_id:linked}]);
    }
    if(key==="conversations.DELETE"){
      check(q.get("id")==="eq.group" && q.get("created_by")==="eq.admin" &&
        q.get("last_message_at")==="is.null","cleanup");
      return reply([{}]);
    }
    if(key==="conversation_members.POST"){
      for(const row of body){
        check(row.conversation_id===linked && !members.has(row.profile_id),"duplicate");
        members.set(row.profile_id,row.role);
      }
      return reply([],201,body.length);
    }
    throw Error("unexpected write");
  };
  const db=require("@supabase/supabase-js").createClient("https://local.invalid","fixture",{
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:local},
  });
  const modules={
    "./audience":audience,"next/cache":{revalidatePath(){}},
    "@/lib/supabase/auth-helpers":{requireAdmin:async()=>{if(denied)throw Error("denied");return {profile:{id:owner,role:"admin"}}}},
    "@supabase/supabase-js":{createClient:()=>db},
    "@/lib/audit/log":{writeAudit:async({action})=>audits.push(action)},
  };
  const actions={};
  new Function("exports","require","process",outputText)(actions,key=>modules[key],{env:{}});
  return {writes,reads,problems,audits,members,create:()=>actions.createEventChat("e"),sync:()=>actions.syncEventChatMembers("e")};
}

test("Anlegen bindet genau eine Gruppe vor Freigabe und erhält Besitzer und bestätigte Anmeldungen",async()=>{
  const f=fixture({chat:null,existing:[],n:1001});
  assert.equal((await f.create()).ok,true);
  assert.deepEqual(f.writes,["conversations.POST","events.PATCH","conversation_members.POST"]);
  assert.equal(f.members.size,1003);
  assert.equal(f.members.get("admin"),"owner");
  assert.deepEqual(f.problems,[]);
  assert.deepEqual(f.audits,["event.chat.create"]);
  assert.equal((await f.create()).ok,false);
  assert.equal(f.writes.length,3);
});
test("Parallele Anlage überschreibt keine Gruppe und verteilt keine Mitgliedschaften",async()=>{
  const f=fixture({chat:null,fault:"race",existing:[]});
  assert.equal((await f.create()).ok,false);
  assert.deepEqual(f.writes,["conversations.POST","events.PATCH","conversations.DELETE"]);
  assert.deepEqual(f.audits,[]);
  assert.deepEqual(f.problems,[]);
});
test("Unbestätigte Verknüpfung wird weder gelöscht noch als Erfolg gemeldet",async()=>{
  const f=fixture({chat:null,fault:"events.PATCH",existing:[]});
  assert.equal((await f.create()).ok,false);
  assert.deepEqual(f.writes,["conversations.POST","events.PATCH"]);
  assert.deepEqual(f.audits,[]);
});
test("Abgleich ergänzt nur fehlende Mitglieder und kann den Besitzer wiederherstellen",async()=>{
  const f=fixture({existing:["other","p0"],n:1002});
  const result=await f.sync();
  assert.equal(result.added,1003); // 1002 Bestätigte minus p0 plus zwei Teammitglieder
  assert.equal(f.members.get("admin"),"owner");
  assert.ok(f.members.has("other"));
  assert.equal((await f.sync()).added,0);
  assert.deepEqual(f.writes,["conversation_members.POST"]);
  assert.deepEqual(f.problems,[]);
});
for(const fault of ["profiles","event_signups","conversation_members","short","changed","conversations","verify","conversation_members.POST"]){
  test("Kein falsches Sync-OK bei "+fault,async()=>{
    const f=fixture({fault});
    assert.equal((await f.sync()).ok,false);
    assert.deepEqual(f.audits,[]);
    if(!["verify","conversation_members.POST"].includes(fault))assert.deepEqual(f.writes,[]);
    assert.deepEqual(f.problems,[]);
  });
}
test("Ohne Adminprüfung oder bei unvollständiger Teilnehmerliste findet keine Anlage statt",async()=>{
  for(const opts of [{denied:true},{fault:"profiles"},{fault:"short"}]){
    const f=fixture({chat:null,...opts});
    assert.equal((await f.create()).ok,false);
    assert.deepEqual(f.writes,[]);
    if(opts.denied)assert.deepEqual(f.reads,[]);
  }
});
