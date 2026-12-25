// Gerenderte Details mit simuliertem Postfach und ohne Lesezugriffe im Betrieb.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const ts=require("typescript");
const root=path.join(__dirname,"..");
const load=require("jiti")(__filename);
const {renderToStaticMarkup}=require("react-dom/server");
const fileName=path.join(root,"app/portal/inbox/[id]/page.tsx");
const {outputText}=ts.transpileModule(fs.readFileSync(fileName,"utf8"),{
  fileName,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},
});
async function detail(params={},fault="",role="creator"){
  const marked=[],pages=[],bodies=[];
  const rows=Array.from({length:1103},(_,i)=>({id:"m"+i,category:"direct",requires_ack:true,
    subject:i===1?"Anderes Thema":i===2?"Re: Termin":"Termin",body:"Text-"+i+"!",sent_at:"2025-01-01",
    recipient_id:i%2?"other":"me",sender_id:i%2?"me":"other"}));
  if(fault==="sent")Object.assign(rows.at(-1),{sender_id:"me",recipient_id:"other"});
  if(fault==="foreign")rows.at(-1).recipient_id="third";
  if(fault==="files"||fault==="legacy"){
    for(const i of [1,2,1101,1102])rows[i].attachments=["Datei-"+i+"!"];
  }
  const supabase={from(table){
    let ids,columns;
    const q={eq(){return q},select(c){columns=c;return q},or(){return q},order(){return q},in(_,v){ids=v;return q},
      async maybeSingle(){
        if(table==="messages"){
          if(fault==="load")return {error:{message:"internal"}};
          if(fault==="absent")return {data:null};
          if(fault==="legacy" && columns.includes("attachments"))return {error:{code:"42703"}};
          return {data:rows.at(-1)};
        }
        return {data:null};
      },
      async range(a,b){
        pages.push(a);
        const data=rows.slice(a,b+1);
        if(fault==="short" && a>0)data.pop();
        return {count:rows.length,data};
      },
      then(done){
        if(table==="message_reactions")return done(fault==="reactions"?{error:{message:"internal"}}:{data:[],count:0});
        bodies.push(ids.length);
        if(fault==="legacy" && columns.includes("attachments"))return done({error:{code:"42703"}});
        const data=rows.filter(m=>ids.includes(m.id)).map(m=>columns.includes("attachments")?m:{...m,attachments:undefined});
        if(fault==="changed")data.pop();
        done({data});
      },
    };
    return q;
  }};
  const modules={
    "react/jsx-runtime":require("react/jsx-runtime"),
    "next/link":{__esModule:true,default:({prefetch,...props})=>require("react").createElement("a",props)},
    "next/navigation":{notFound(){throw Error("404")}},
    "@/lib/supabase/auth-helpers":{getAuthedProfile:async()=>({supabase,profile:{id:"me",role}})},
    "@/lib/inbox/mark-displayed":{markDisplayedRead:async ids=>{marked.push(...ids);return true}},
    "@/lib/inbox/profile-labels":{loadProfileLabels:async()=>new Map(),formatPartnerLabel:()=>"Beispiel"},
    "@/components/PortalNav":{PortalNav:()=>null},"@/components/AttachmentList":{AttachmentList:({paths})=>paths.join(",")},
    "@/components/inbox/ReactionBar":{ReactionBar:()=>null},"./ReplyForm":{ReplyForm:()=>null},
    "./AcknowledgeButton":{AcknowledgeButton:()=>"ACK"},
  };
  for(const name of ["admin-return","message-pages","rows"])modules["@/lib/inbox/"+name]=load(path.join(root,"lib/inbox/"+name+".ts"));
  const out={};
  new Function("exports","require",outputText)(out,k=>{assert.ok(k in modules,k);return modules[k]});
  const html=renderToStaticMarkup(await out.default({params:Promise.resolve({id:"m1102"}),searchParams:Promise.resolve(params)}));
  return {html,marked,pages,bodies};
}
test("Jede Antwort zeigt ihre Anlagen im passenden Abschnitt, andere Betreffe bleiben draußen",async()=>{
  const recent=await detail({},"files");
  assert.match(recent.html,/Text-1101![\s\S]*Datei-1101![\s\S]*Text-1102![\s\S]*Datei-1102!/);
  assert.doesNotMatch(recent.html,/Datei-2!/);
  const old=await detail({abschnitt:"1"},"files");
  assert.match(old.html,/Datei-2!/);
  assert.doesNotMatch(old.html,/Datei-1!|Datei-1101!|Datei-1102!/);
});
test("Ohne Anlagenspalte bleiben die Texte mit einem Hinweis verfügbar",async()=>{
  const f=await detail({},"legacy");
  assert.match(f.html,/Anlagen konnten nicht geladen/);
  assert.match(f.html,/Text-1101!/);
  assert.doesNotMatch(f.html,/Datei-1102!/);
});
test("Versandbestätigung nur beim Absender, kein eigener Lesestatus oder Ack",async()=>{
  for(const role of ["creator","manager","admin"]){
    const sent=await detail({sent:"1"},"sent",role);
    assert.match(sent.html,/Nachricht gesendet\./);
    assert.doesNotMatch(sent.html,/ACK/);
    assert.deepEqual(sent.marked,[]);
    await assert.rejects(detail({sent:"1"},"foreign",role),/404/);
  }
  assert.doesNotMatch((await detail({sent:"1"})).html,/Nachricht gesendet\./);
});
test("Die angewählte Nachricht ist auch hinter 1000 Einträgen sichtbar",async()=>{
  const f=await detail({q:"Termin",seite:"3"});
  assert.match(f.html,/Text-1102!/);
  assert.match(f.html,/ACK/);
  assert.match(f.html,/Abschnitt 23 von 23/);
  assert.match(f.html,/inbox\?q=Termin&amp;seite=3/);
  assert.deepEqual(f.pages,[0,500,1000]);
  assert.deepEqual(f.bodies,[2]);
  assert.deepEqual(f.marked,["m1102"]);
});
test("Nur sichtbare eingehende Texte werden markiert, Bestätigung bleibt beim Ziel",async()=>{
  const f=await detail({abschnitt:"1",adminFilter:"waiting"},"","admin");
  assert.doesNotMatch(f.html,/Text-1102!|Text-1!|ACK/);
  assert.match(f.html,/Text-2!/);
  assert.match(f.html,/messages\?f=waiting/);
  assert.match(f.html,/Zur gewählten Nachricht/);
  assert.deepEqual(f.bodies,[50]);
  assert.ok(f.marked.length>0 && f.marked.every(id=>Number(id.slice(1))%2===0 && Number(id.slice(1))<=50));
});
test("Bei Teilantwort nur die gewählte Nachricht anzeigen und markieren",async()=>{
  for(const fault of ["short","changed"]){
    const f=await detail({},fault);
    assert.deepEqual(f.marked,["m1102"]);
    assert.match(f.html,/nicht vollständig/);
    assert.match(f.html,/Text-1102!/);
  }
});
test("Ladefehler und fehlende Nachricht unterscheiden",async()=>{
  const f=await detail({q:"Termin"},"load");
  assert.match(f.html,/nicht geladen/);
  assert.doesNotMatch(f.html,/internal/);
  assert.deepEqual(f.marked,[]);
  await assert.rejects(detail({},"absent"),/404/);
});

test("Fehlende Reaktionsdaten werden nicht als leer angezeigt",async()=>{
  const {html}=await detail({},"reactions");
  assert.match(html,/Reaktionen konnten nicht geladen/);
  assert.match(html,/Text-1102!/);
  assert.doesNotMatch(html,/internal/);
});
