// Bestätigung mit isoliertem, sitzungsgebundenem Datenspeicher.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const ts=require("typescript");
function compile(file){
  const fileName=path.join(__dirname,"..",file);
  const {outputText}=ts.transpileModule(fs.readFileSync(fileName,"utf8"),{
    fileName,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},
  });
  const execute=new Function("exports","require","process",outputText);
  return modules=>{
    const out={};
    execute(out,k=>{assert.ok(k in modules,k);return modules[k]},{env:{}});
    return out;
  };
}
const actions=compile("app/portal/inbox/[id]/actions.ts");
const reader=compile("lib/inbox/mark-displayed.ts");
function setup({fault="",group=false,recipient="me",sender="other",required=true,role="creator"}={}){
  const records=new Map(),writes=[],refreshes=[];
  const message={id:"m",requires_ack:required,sender_id:sender,recipient_id:recipient,conversation_id:group?"g":null};
  function from(table){
    const filters={};
    const q={select(){return q},eq(k,v){filters[k]=v;return q},is(k,v){filters[k]=v;return q},
      match(v){Object.assign(filters,v);return q},
      async maybeSingle(){
        if(table==="conversation_members"){
          assert.deepEqual(filters,{conversation_id:"g",profile_id:"me"});
          return {data:fault==="absent"?null:{id:"cm"}};
        }
        if(table==="messages"){
          return {data:Object.entries(filters).every(([k,v])=>message[k]===v)?message:null};
        }
        assert.equal(filters.reader_id,"me");
        return {data:fault==="verify"?null:records.get(filters.message_id)};
      },
      async upsert(rows,opts){
        assert.equal(table,"message_reads");
        assert.deepEqual(opts,{onConflict:"message_id,reader_id",ignoreDuplicates:true});
        const list=Array.isArray(rows)?rows:[rows];
        writes.push(list.length);
        if(fault==="insert")return {error:{}};
        for(const entry of list){
          assert.equal(entry.reader_id,"me");
          if(!records.has(entry.message_id))records.set(entry.message_id,{...entry});
        }
        return {};
      },
      update(v){return {match(key){return {async is(k,value){
        assert.equal(key.reader_id,"me");
        assert.equal(k,"acknowledged_at");assert.equal(value,null);
        if(fault==="update")return {error:{}};
        const row=records.get(key.message_id);
        if(!row.acknowledged_at)Object.assign(row,v);
        return {};
      }}}}},
    };
    return q;
  }
  const modules={"server-only":{},"next/cache":{revalidatePath:p=>refreshes.push(p)},
    "@/lib/supabase/auth-helpers":{getAuthedProfile:async()=>({profile:{id:"me",role},supabase:{from}})},
    "@supabase/supabase-js":{createClient:()=>({from:t=>{assert.notEqual(t,"message_reads");return from(t)}})},
  };
  return {...actions(modules),...reader(modules),records,writes,refreshes};
}
test("Gelesen und bestätigt bleiben bei Wiederholung erhalten",async()=>{
  const f=setup();
  f.records.set("m",{read_at:"vorher"});
  assert.ok((await f.acknowledgeMessage("m")).success);
  const first=f.records.get("m").acknowledged_at;
  assert.ok(first);
  await f.markDisplayedRead(["m","m"]);
  assert.ok((await f.acknowledgeMessage("m")).success);
  assert.deepEqual(f.records.get("m"),{read_at:"vorher",acknowledged_at:first});
});
test("Kein Erfolg bei fehlendem Schreib- oder Lesenachweis",async()=>{
  for(const fault of ["insert","update","verify"]){
    const f=setup({fault});
    assert.ok((await f.acknowledgeMessage("m")).error);
    assert.deepEqual(f.refreshes,[]);
  }
});
test("Nur passende Empfänger und zugehörige Gruppen mit erforderlicher Bestätigung",async()=>{
  for(const opts of [{recipient:"other"},{sender:"me"},{required:false},{group:true}]){
    const f=setup(opts);
    assert.ok((await f.acknowledgeMessage("m")).error);
    assert.deepEqual(f.writes,[]);
  }
  for(const opts of [{group:true,fault:"absent"},{group:true,fault:"absent",role:"manager"},{group:false},{group:true,sender:"me"},{group:true,required:false}]){
    const f=setup(opts);
    assert.ok((await f.acknowledgeGroupMessage("m","g")).error);
    assert.deepEqual(f.writes,[]);
  }
  const member=setup({group:true});
  assert.ok((await member.acknowledgeGroupMessage("m","g")).success);
  assert.ok(member.refreshes.includes("/portal/inbox/group/g"));
});
test("Lesestand nur für die Sitzung in begrenzten Blöcken schreiben",async()=>{
  const f=setup();
  assert.ok(await f.markDisplayedRead([...Array.from({length:211},(_,i)=>String(i)),"0"]));
  assert.deepEqual(f.writes,[100,100,11]);
  assert.equal(await setup({fault:"insert"}).markDisplayedRead(["m"]),false);
});
for(const group of [false,true]){
  const button=compile(group?"components/inbox/GroupAckButton.tsx":"app/portal/inbox/[id]/AcknowledgeButton.tsx");
  test("Abbruch zeigt Fehler und lässt neuen Versuch zu · "+(group?"Gruppe":"Einzel"),async()=>{
    const changes=[];
    let pending;
    const calls={acknowledgeMessage:async()=>{throw Error("offline")},acknowledgeGroupMessage:async()=>{throw Error("offline")}};
    const out=button({"react/jsx-runtime":require("react/jsx-runtime"),
      react:{useState:i=>[i,v=>changes.push(v)],useTransition:()=>[false,fn=>{pending=fn()}]},
      "next/navigation":{useRouter:()=>({})},"./actions":calls,"@/app/portal/inbox/[id]/actions":calls});
    const tree=(group?out.GroupAckButton:out.AcknowledgeButton)({messageId:"m",conversationId:"g",acknowledged:false});
    await tree.props.children[0].props.onClick();
    await pending;
    assert.ok(changes.some(v=>typeof v==="string"&&v.includes("Keine Bestätigung")));
    if(!group)assert.equal(changes.at(-1),false);
  });
}
