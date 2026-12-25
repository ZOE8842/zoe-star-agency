const test = require("node:test");
const assert = require("node:assert/strict");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const ts = require("typescript");
const fs = require("node:fs");
const path = require("node:path");
const admin = path.join(__dirname,"../app/portal/admin");
const navigation = require("jiti")(__filename)(path.join(__dirname,"../lib/inbox/admin-return.ts"));
const helpers = require("jiti")(__filename)(path.join(admin,"messages/overview.ts"));
const { waitingIds, knownCount, operationTotal, INBOX_WINDOW } = helpers;
const admins = [{ id:"admin" }];
const msg = { sender_id:"user", recipient_id:"admin", subject:"Frage", recipient_group:null,
  sent_at:"2026-12-25T10:00:00Z", id:"older", category:"direct" };
test("Antworten schließen nur das zugehörige Gespräch",()=>{
  const answer = { ...msg, sender_id:"admin", recipient_id:"user", subject:" RE: Re: Frage ", id:"reply" };
  const other = { ...msg, subject:"Andere Frage", id:"other" };
  assert.deepEqual([...waitingIds([answer, msg, other, {...msg, recipient_group:"all", id:"group"}],admins)],["other"]);
  assert.deepEqual([...waitingIds([msg,answer],admins)], ["older"]);
});
test("Cockpit zählt die Inbox mit, ohne eine Teilzahl als Gesamtstand auszugeben",()=>{
  assert.equal(knownCount({count:0,error:null}),0);
  assert.equal(knownCount({count:5,error:{}}),null);
  assert.equal(knownCount({count:null,error:null}),null);
  assert.equal(operationTotal([0,2,1]),3);
  assert.equal(operationTotal([0,null,1]),null);
  const src=fs.readFileSync(path.join(admin,"page.tsx"),"utf8");
  assert.match(src,/operationTotal\(\[\.\.\.Object.values\(ops\), inboxWaiting\]\)/);
  assert.match(src,/order\("sent_at", \{ ascending: false \}\)\s*\.order\("id", \{ ascending: false \}\)\s*\.limit\(INBOX_WINDOW\)/);
});
test("Cockpit fragt dasselbe persönliche Fenster wie die Nachrichtenübersicht ab",async()=>{
  const src=fs.readFileSync(path.join(admin,"page.tsx"),"utf8");
  const start=src.indexOf('supabase.from("messages")');
  const end=src.indexOf('.limit(INBOX_WINDOW)',start);
  assert.ok(start>0 && end>start);
  const read=new Function("supabase","profile","INBOX_WINDOW",
    "return "+src.slice(start,end+'.limit(INBOX_WINDOW)'.length));
  const calls=[];
  const db=require("@supabase/supabase-js").createClient("https://local.invalid","fixture",{
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
    global:{fetch:async(url,init)=>{
      calls.push([new URL(url),init.method]);
      return Response.json([]);
    }},
  });
  for(const id of ["admin-a","admin-b"]){
    const result=await read(db,{id},INBOX_WINDOW);
    assert.equal(result.error,null);
    const [url,method]=calls.shift();
    assert.equal(method,"GET");
    assert.equal(url.pathname,"/rest/v1/messages");
    assert.equal(url.searchParams.get("or"),`(sender_id.eq.${id},recipient_id.eq.${id},recipient_group.eq.all_creators)`);
    assert.equal(url.searchParams.get("order"),"sent_at.desc,id.desc");
    assert.equal(url.searchParams.get("limit"),"150");
  }
});
async function render(f, fault) {
  const fileName=path.join(admin,"messages/page.tsx");
  const {outputText}=ts.transpileModule(fs.readFileSync(fileName,"utf8"),{fileName,compilerOptions:{
    module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}});
  // Absteigend wie die Datenbank. Die ersten 151 Zeilen gehören anderen Personen.
  const messages = [
    ...Array.from({length:151},(_,i)=>({...msg,id:"foreign"+i,recipient_id:"other",sent_at:"2026-12-25T12:00:00Z"})),
    ...Array.from({length:148},(_,i)=>({...msg,id:"broadcast"+i,recipient_id:null,recipient_group:"all_creators",
      sent_at:"2026-12-25T11:00:00Z"})),
    {...msg,id:"sent",sender_id:"admin",recipient_id:"other",sent_at:"2026-12-25T10:30:00Z"},
    msg,
    {...msg,id:"outside",subject:"Noch älter",sent_at:"2026-12-25T09:00:00Z"},
  ];
  const result=(key,data)=>fault===key?{data:null,error:{message:"internal"}}:{data,error:null};
  const supabase={from(table){
    const order=[];
    let rows=messages;
    return {
      select(){return this},order(k,opts){assert.equal(opts.ascending,false);order.push(k);return this},
      or(filter){
        assert.equal(table,"messages");
        assert.equal(filter,"sender_id.eq.admin,recipient_id.eq.admin,recipient_group.eq.all_creators");
        const terms=filter.split(",").map(term=>term.split(".eq."));
        rows=rows.filter(m=>terms.some(([key,value])=>m[key]===value));
        return this;
      },
      limit(n){assert.deepEqual(order,["sent_at","id"]);assert.equal(n,150);return result("messages",rows.slice(0,n))},
      eq(k){return table==="profiles"?result("admins",admins):this},
      in(){return table==="profiles"?result("names",[]):result("reads",[])},
    };
  }};
  const modules={
    "@/lib/inbox/admin-return":navigation,"./overview":helpers,"./BroadcastForm":{BroadcastForm:()=>null},"@/components/PortalNav":{PortalNav:()=>null},
    "@/lib/supabase/auth-helpers":{requireAdmin:async()=>({supabase,profile:admins[0]})},
    "next/link":{__esModule:true,default:({prefetch,...props})=>React.createElement("a",props)},
    "react/jsx-runtime":require("react/jsx-runtime"),
    // B3: gemeinsamer Seitenkopf "Admin › Bereich"
    "@/components/admin/PageHead":{PageHead:({section})=>require("react").createElement("nav",{"aria-label":"Pfad"},"Admin › "+section)},
  };
  const out={};new Function("exports","require",outputText)(out,k=>modules[k]);
  return renderToStaticMarkup(await out.default({searchParams:Promise.resolve({f})}));
}
test("Wartet und Ungelesen öffnen auch Nachricht 150",async()=>{
  assert.equal(INBOX_WINDOW,150);
  for(const filter of ["waiting","unread"])assert.ok((await render(filter)).includes('href="/portal/inbox/older?adminFilter='+filter+'"'));
});
test("Fremde Direktnachrichten verdrängen weder eigene Nachrichten noch Broadcasts aus dem Fenster",async()=>{
  const html=await render("all");
  assert.match(html,/150 von 150/);
  for(const id of ["sent","broadcast0","older"])assert.ok(html.includes('/portal/inbox/'+id+'?adminFilter=all'));
  assert.doesNotMatch(html,/foreign|outside/);
});
test("Lesefehler ergeben weder eine leere Inbox noch ungelesene Nachrichten",async()=>{
  for(const [f,fault] of [["waiting","admins"],["all","messages"],["unread","reads"]]){
    const html=await render(f,fault);
    assert.match(html,/role="status"/);
    assert.doesNotMatch(html,/internal|Keine Nachrichten|\/portal\/inbox\/older|aria-label="ungelesen"/);
  }
  assert.match(await render("waiting","reads"),/\/portal\/inbox\/older/);
});

test("Alle drei Rückwege führen nur als Admin in einen zugelassenen Nachrichtenfilter zurueck",()=>{
  const {inboxReturn}=navigation;
  for(const key of ["all","waiting","direct","broadcast","unread"]){
    assert.equal(inboxReturn("admin",key),"/portal/admin/messages"+(key==="all"?"":"?f="+key));
    for(const role of ["creator","manager"])assert.equal(inboxReturn(role,key),"/portal/inbox");
  }
  for(const key of [undefined,["waiting"],"//other.invalid","waiting&x=1",""]){
    assert.equal(inboxReturn("admin",key),"/portal/inbox");
  }
  const src=fs.readFileSync(path.join(admin,"../inbox/[id]/page.tsx"),"utf8");
  assert.ok(src.includes("inboxReturn(profile.role, sp.adminFilter)"));
  assert.equal(src.split("href={returnHref}").length,4);
});
