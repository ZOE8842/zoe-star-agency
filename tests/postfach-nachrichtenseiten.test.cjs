// PostgREST-Adapter ohne Netzwerk. Prüft die Anfragen und die sichtbare Liste.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const ts=require("typescript");
const root=path.join(__dirname,"..");
const { renderToStaticMarkup }=require("react-dom/server");
const pages=require("jiti")(__filename)(path.join(root,"lib/inbox/message-pages.ts"));
const fileName=path.join(root,"app/portal/inbox/page.tsx");
const {outputText}=ts.transpileModule(fs.readFileSync(fileName,"utf8"),{
  fileName,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},
});
async function render(params={},fault="",count=221){
  const calls=[];
  const supabase=require("@supabase/supabase-js").createClient("https://local.invalid","fixture",{
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
    global:{fetch:async(url,init)=>{
      const u=new URL(url),q=u.searchParams,table=u.pathname.split("/").pop();
      calls.push({method:init.method,table,q});
      const result=(data,total,status=200)=>new Response(init.method==="HEAD"?null:JSON.stringify(data),{
        status,headers:{"Content-Type":"application/json","Content-Range":"*/"+total},
      });
      if(init.method==="HEAD")return result([],table==="messages"?209:3,fault==="badge"?403:200);
      if(fault==="fail")return result({message:"internal"},0,403);
      if(fault==="gone")return result({code:"PGRST103"},0,416);
      const start=Number(q.get("offset")),limit=Number(q.get("limit"));
      const data=Array.from({length:Math.min(count-start,limit)},(_,i)=>({
        id:"m"+(i+start),subject:"Test-"+(i+start)+"!",body:"Beispiel",sent_at:"2026-01-01",
        requires_ack:true,recipient_id:"me",message_reads:fault==="badRead"?null:i===0?[{acknowledged_at:"2026-01-02"}]:[],
      }));
      if(fault==="short")data.pop();
      return result(data,count);
    }},
  });
  const modules={
    "@/lib/inbox/counts":require("jiti")(__filename)(path.join(root,"lib/inbox/counts.ts")),
    "react/jsx-runtime":require("react/jsx-runtime"),
    "next/link":{__esModule:true,default:({prefetch,...props})=>require("react").createElement("a",props)},
    "@/lib/i18n":{loadLocale:async()=>({t:v=>v})},
    "@/lib/supabase/auth-helpers":{getAuthedProfile:async()=>({supabase,profile:{id:"me",role:"creator"}})},
    "@/lib/inbox/profile-labels":{loadProfileLabels:async()=>new Map(),formatPartnerLabel:()=>""},
    "@/lib/inbox/message-pages":pages,
    "@/components/PortalNav":{PortalNav:()=>null},
    "@/components/inbox/GroupConversationList":{inboxGroups:async()=>[],GroupConversationList:()=>null},
  };
  for(const name of ["InboxRealtime","ActivityFeed","ParticipationShortcuts","SystemNotificationsList"]){
    modules["@/components/inbox/"+name]={[name]:()=>null};
  }
  const out={};
  new Function("exports","require",outputText)(out,k=>{assert.ok(k in modules,k);return modules[k]});
  const html=renderToStaticMarkup(await out.default({searchParams:Promise.resolve(params)}));
  return {html,calls};
}
test("Ältere Nachrichten und eigener Lesestatus jenseits der bisherigen 80 und 200",async()=>{
  const {html,calls}=await render({seite:"3"});
  assert.match(html,/Test-220!/);
  assert.match(html,/221 Nachrichten/);
  assert.match(html,/60 ungelesen auf dieser Seite/);
  assert.match(html,/>209<\/span>/);
  assert.match(html,/m160\?seite=3/);
  assert.doesNotMatch(html,/Weiter|Test-159!/);
  const msg=calls.filter(c=>c.table==="messages");
  assert.equal(msg.length,2);
  for(const {q} of msg){
    assert.equal(q.get("message_reads.reader_id"),"eq.me");
    assert.equal(q.get("or"),"(recipient_id.eq.me,recipient_group.eq.all_creators)");
  }
  const head=msg.find(c=>c.method==="HEAD").q;
  assert.equal(head.get("message_reads"),"is.null");
  assert.equal(head.has("limit"),false);
  assert.equal(msg.find(c=>c.method==="GET").q.get("order"),"sent_at.desc,id.desc");
});
test("Suche mit Klammern, Komma und Anführungszeichen behält Empfängerfilter und Rückweg",async()=>{
  const q='Termin (A, B) "neu"';
  const {html,calls}=await render({q,seite:"2"});
  const ors=calls.find(c=>c.method==="GET").q.getAll("or");
  const pattern=JSON.stringify("%"+q+"%");
  assert.deepEqual(ors,["(recipient_id.eq.me,recipient_group.eq.all_creators)","(subject.ilike."+pattern+",body.ilike."+pattern+")"]);
  const route=pages.messagePage({q,seite:"2"});
  assert.ok(html.includes("m80"+route.search(2).replace("&","&amp;")));
  assert.ok(html.includes(route.search(3).replace("&","&amp;")));
  const malformed=await render({q:["a","b"],seite:["2","3"]});
  assert.match(malformed.html,/Test-0!/);
});
test("Lese- und Zählfehler von leeren Treffern unterscheiden",async()=>{
  for(const fault of ["badRead","short","fail"]){
    const {html}=await render({},fault);
    assert.match(html,/nicht vollständig/);
    assert.doesNotMatch(html,/Noch kein Chat|Test-0!|internal/);
  }
  assert.match((await render({q:"leer"},"",0)).html,/Keine Nachrichten zur Suche/);
  assert.match((await render({seite:"4"},"gone")).html,/Zur ersten Seite/);
  assert.match((await render({},"badge")).html,/Anzahl nicht verfügbar/);
});
test("System-Tab sendet beim Rendern keine Aktualisierung",async()=>{
  const {calls}=await render({tab:"system"});
  assert.deepEqual(calls.map(c=>c.method),["HEAD","HEAD"]);
});
