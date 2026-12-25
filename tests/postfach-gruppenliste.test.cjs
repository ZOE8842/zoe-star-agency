// Keine echten Gruppen. Die PostgREST-Abfrage läuft über einen lokalen Antwortadapter.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const ts=require("typescript");
const { renderToStaticMarkup }=require("react-dom/server");
const root=path.join(__dirname,"..");
const rows=require("jiti")(__filename)(path.join(root,"lib/inbox/rows.ts"));
const fileName=path.join(root,"components/inbox/GroupConversationList.tsx");
const {outputText}=ts.transpileModule(fs.readFileSync(fileName,"utf8"),{
  fileName,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},
});
async function load(fault="",count=1002){
  const calls=[];
  const db=require("@supabase/supabase-js").createClient("https://local.invalid","fixture",{
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
    global:{fetch:async(url,init)=>{
      const u=new URL(url),q=u.searchParams;
      calls.push([init.method,u.pathname.split("/").pop(),q.get("profile_id"),q.get("order"),q.get("offset")]);
      const start=Number(q.get("offset")),len=Number(q.get("limit"));
      const data=Array.from({length:Math.min(count-start,len)},(_,i)=>{
        const j=start+i;
        const id="g"+j;
        const conversation={id,title:"Beispiel "+j,type:j===0?"dm":j===2?"event":"group",last_message_at:j===1?"2025-01-01":"2025-01-03"};
        return {conversation_id:id,conversation:fault==="missing"?null:conversation,last_read_at:j===2?null:"2025-01-02"};
      });
      if(fault==="short")data.pop();
      if(fault==="mismatch")data[0].conversation.id="other";
      return new Response(JSON.stringify(fault==="error"?{message:"internal"}:data),{
        status:fault==="error"?403:200,headers:{"Content-Type":"application/json","Content-Range":"*/"+count},
      });
    }},
  });
  const modules={
    react:require("react"),
    "react/jsx-runtime":require("react/jsx-runtime"),
    "next/link":{__esModule:true,default:({prefetch,...props})=>{assert.equal(prefetch,false);return require("react").createElement("a",props)}},
    "@supabase/supabase-js":{createClient:()=>db},"@/lib/inbox/rows":rows,
  };
  const mod={};
  new Function("exports","require","process",outputText)(mod,k=>modules[k],{env:{}});
  const visible=await mod.inboxGroups("me");
  const html=renderToStaticMarkup(mod.GroupConversationList({visible}));
  return {calls,visible,html};
}
test("Drei Seiten nur eigener Mitgliedschaften, DM ausgefiltert, Zähler und Anzeige deckungsgleich",async()=>{
  const {calls,visible,html}=await load();
  assert.deepEqual(calls,["0","500","1000"].map(offset=>["GET","conversation_members","eq.me","conversation_id.asc",offset]));
  assert.equal(visible.length,1001);
  assert.equal(visible.at(-1).conversation.id,"g1");
  assert.equal(visible.filter(r=>r.unread).length,1000);
  assert.equal((html.match(/aria-label="ungelesen"/g)||[]).length,1000);
  assert.doesNotMatch(html,/group\/g0"/);
});
test("Nur wirklich leere Listen zeigen Keine Gruppen",async()=>{
  assert.match((await load("",0)).html,/Keine Gruppen/);
  assert.match((await load("",1)).html,/Keine Gruppen/);
  for(const fault of ["error","short","missing","mismatch"]){
    const {html,visible}=await load(fault,5);
    assert.equal(visible,null);
    assert.match(html,/nicht vollständig/);
    assert.doesNotMatch(html,/Keine Gruppen|internal/);
  }
});
