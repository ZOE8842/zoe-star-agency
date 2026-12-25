const test=require("node:test");
const assert=require("node:assert/strict");
const ts=require("typescript");
const {randomUUID}=require("node:crypto");
const owner=randomUUID(), me=randomUUID(), other=randomUUID();
const path=owner+"/123-abc-Datei.pdf";
const row={sender_id:owner,recipient_id:me,attachments:[path]};
const helper=require("jiti")(__filename)("../lib/inbox/attachment-path.ts");
function compile(file){
  const {outputText}=ts.transpileModule(require("node:fs").readFileSync(require.resolve(file),"utf8"),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
  });
  return new Function("exports","require","process",outputText);
}
const download=compile("../app/api/messages/download/route.ts");
const compose=compile("../app/portal/inbox/compose/actions.ts");
function fixture(id,rows=[row],error=null){
  const signed=[],sent=[];
  const session={auth:{getUser:async()=>({data:{user:id?{id}:null}})},from(table){
    assert.equal(table,"messages");
    let matches=rows;
    return {
      select(){return this},
      eq(k,v){assert.equal(k,"sender_id");matches=matches.filter(m=>m[k]===v);return this},
      is(k,v){assert.equal(k,"conversation_id");assert.equal(v,null);matches=matches.filter(m=>m[k]==null);return this},
      or(condition){
        assert.equal(condition,`sender_id.eq.${id},recipient_id.eq.${id},recipient_group.eq.all_creators`);
        matches=matches.filter(m=>m.sender_id===id || m.recipient_id===id || m.recipient_group==="all_creators");return this;
      },
      contains(k,[v]){matches=matches.filter(m=>m[k].includes(v));return this},
      limit(n){matches=matches.slice(0,n);return this},maybeSingle:async()=>({data:matches[0],error}),
    };
  }};
  const admin={storage:{from:bucket=>({createSignedUrl:async p=>{
    assert.equal(bucket,"message-attachments");signed.push(p);return {data:{signedUrl:"local"}};
  }})},from:table=>({insert(v){assert.equal(table,"messages");sent.push(v);return this},
    select(){return this},single:async()=>({data:{id:"saved"}})})};
  const modules={
    "next/server":{NextResponse:{json:(body,{status=200}={})=>({body,status})}},
    "next/cache":{revalidatePath(){}},
    "@/lib/notifications/center":{createNotification:async()=>{}},
    "@/lib/inbox/attachment-path":helper,
    "@/lib/supabase/server":{createClient:async()=>session},
    "@supabase/supabase-js":{createClient:()=>admin},
  };
  const api={};
  for(const fn of [download,compose])fn(api,k=>{assert.ok(k in modules,k);return modules[k]},{env:{}});
  return {signed,sent,get:(p=path)=>api.GET({nextUrl:{searchParams:new URLSearchParams({path:p})}}),
    send:attachments=>api.sendMessage({recipientId:me,subject:"Beispiel",body:"Test",attachments})};
}
test("Absender, tatsächlicher Empfänger und Rundnachricht, auch bei erneutem Versand",async()=>{
  for(const f of [fixture(owner),fixture(me,[{...row,recipient_id:other},row]),fixture(other,[{...row,recipient_group:"all_creators",recipient_id:null}])]){
    assert.equal((await f.get()).status,200);
    assert.deepEqual(f.signed,[path]);
  }
});
test("Unbeteiligte erhalten keine URL, Fehler geben keinen Pfad frei",async()=>{
  for(const [f,status] of [[fixture(null),401],[fixture(other),404],[fixture(me,[]),404],
    [fixture(me,[{...row,sender_id:other}]),404],[fixture(me,[{...row,conversation_id:"g"}]),404],
    [fixture(me,[row],{}),503]]){
    assert.equal((await f.get()).status,status);
    assert.deepEqual(f.signed,[]);
  }
});
test("Nur flache Upload-Pfade aus dem eigenen Verzeichnis dürfen versendet werden",async()=>{
  const f=fixture(owner);
  for(const p of [other+"/x",owner+"/..",owner+"/a/b",owner+"/a\\b",owner+"/%2e",owner+"/x\n","x",null]){
    assert.ok((await f.send([path,p])).error);
    assert.equal((await f.get(p)).status,404);
  }
  assert.ok((await f.send(path)).error);
  assert.deepEqual(f.sent,[]);
  assert.equal((await f.send([path])).success,true);
  assert.deepEqual(f.sent.map(m=>m.attachments),[[path]]);
});
