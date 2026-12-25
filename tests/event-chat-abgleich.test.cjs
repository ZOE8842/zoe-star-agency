// Lokale Antworten auf einen einzigen RPC. Die Datenbankfälle stehen in event-chat-atomar.db.cjs.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const ts=require("typescript");
const {randomUUID}=require("node:crypto");
const {outputText}=ts.transpileModule(fs.readFileSync(path.join(__dirname,"../app/portal/admin/events/chat-actions.ts"),"utf8"),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
});
const event=randomUUID(),admin=randomUUID(),chat=randomUUID();
function fixture({mode="",patch={}}={}){
  const calls=[],audits=[],paths=[];
  const db={async rpc(fn,args){
    calls.push({fn,args});
    if(mode==="offline")throw Error("internal");
    const result={status:"ok",event_id:event,created:args.p_erwarteter_chat===null,conversation_id:chat,added:1004};
    return {data:{...result,...patch},error:mode==="error"?{message:"internal"}:null};
  }};
  const modules={
    "next/cache":{revalidatePath:p=>paths.push(p)},
    "@/lib/supabase/auth-helpers":{requireAdmin:async()=>{
      if(mode==="denied")throw Error("denied");
      return {profile:{id:admin,role:"admin"}};
    }},
    "@supabase/supabase-js":{createClient:()=>db},
    "@/lib/audit/log":{writeAudit:async entry=>audits.push(entry)},
  };
  const out={};
  new Function("exports","require","process",outputText)(out,k=>{assert.ok(k in modules,k);return modules[k]},{env:{}});
  return {calls,audits,paths,create:()=>out.createEventChat(event),sync:id=>out.syncEventChatMembers(event,id)};
}
test("Anlage bindet das Event einmal an den angemeldeten Admin",async()=>{
  const f=fixture(),result=await f.create();
  assert.ok(result.ok);assert.equal(result.conversationId,chat);
  assert.deepEqual(f.calls,[{fn:"event_chat_atomar",args:{p_admin:admin,p_event:event,p_erwarteter_chat:null}}]);
  assert.equal(f.audits[0].action,"event.chat.create");
  assert.equal(f.audits[0].payload.member_count,1004);
  assert.ok(f.paths.includes("/portal/inbox/group/"+chat));
});
test("Abgleich bleibt an den angezeigten Chat gebunden, Leerlauf ohne Änderungsprotokoll",async()=>{
  for(const added of [0,5]){
    const f=fixture({patch:{added}});
    assert.equal((await f.sync(chat)).added,added);
    assert.deepEqual(f.calls,[{fn:"event_chat_atomar",args:{p_admin:admin,p_event:event,p_erwarteter_chat:chat}}]);
    assert.deepEqual(f.audits.map(a=>a.action),added?["event.chat.sync"]:[]);
  }
});
test("Ohne Berechtigung und bei alten oder falschen Abgleichparametern kein Schreibzugriff",async()=>{
  const f=fixture({mode:"denied"});
  await assert.rejects(f.create(),/denied/);await assert.rejects(f.sync(chat),/denied/);
  const g=fixture();
  for(const value of [undefined,null,"","x"])assert.equal((await g.sync(value)).ok,false);
  assert.deepEqual(f.calls,[]);assert.deepEqual(g.calls,[]);
});
for(const [label,opts] of [
  ["Transportabbruch",{mode:"offline"}],["Datenbankfehler",{mode:"error"}],
  ["veralteter Link",{patch:{status:"conflict"}}],["anderes Event",{patch:{event_id:randomUUID()}}],
  ["fehlender Link",{patch:{conversation_id:null}}],["negativer Zähler",{patch:{added:-1}}],
  ["unbekannter Zähler",{patch:{added:null}}],["falsche Operation",{patch:{created:null}}],
]){
  test("Keine Wiederholung, Löschung oder falsche Bestätigung bei "+label,async()=>{
    for(const action of ["create","sync"]){
      const f=fixture(opts),result=await f[action](chat);
      assert.equal(result.ok,false);assert.doesNotMatch(result.error,/internal/);
      assert.equal(f.calls.length,1);assert.deepEqual(f.audits,[]);assert.deepEqual(f.paths,[]);
    }
  });
}
test("Anlage ohne Besitzer und Abgleich mit fremder Gruppe nie quittieren",async()=>{
  assert.equal((await fixture({patch:{added:0}}).create()).ok,false);
  assert.equal((await fixture({patch:{conversation_id:randomUUID()}}).sync(chat)).ok,false);
});
