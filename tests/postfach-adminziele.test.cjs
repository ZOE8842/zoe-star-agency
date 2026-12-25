const test=require("node:test");
const assert=require("node:assert/strict");
const ts=require("typescript");
const load=require("jiti")(__filename);
const {renderToStaticMarkup}=require("react-dom/server");

test("Adminübersicht trennt Gruppen, eigene Direktnachrichten und Broadcasts",async()=>{
  const fileName=require.resolve("../app/portal/admin/messages/page.tsx");
  const {outputText}=ts.transpileModule(require("node:fs").readFileSync(fileName,"utf8"),{
    fileName,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},
  });
  const data=[
    {id:"own",recipient_id:"other"},{id:"group-post",conversation_id:"group-id"},
    {id:"broadcast",recipient_group:"all_creators"},{id:"foreign",sender_id:"other",recipient_id:"third"},
  ].map(m=>({sender_id:"me",subject:m.id,sent_at:"2026-01-01",...m}));
  const supabase={from(table){
    return {
      select(columns){if(table==="messages")assert.match(columns,/conversation_id/);return this},
      // Absichtlich ungefilterte Antwort: die zusätzliche Prüfung in der Ansicht bleibt wirksam.
      or(filter){assert.equal(filter,"sender_id.eq.me,recipient_id.eq.me,recipient_group.eq.all_creators");return this},
      order(){return this},eq(){return {data:[{id:"me"}]}},in(){return {data:[]}},limit(){return {data}},
    };
  }};
  const modules={
    "react/jsx-runtime":require("react/jsx-runtime"),
    "next/link":{__esModule:true,default:({prefetch,...props})=>require("react").createElement("a",props)},
    "@/lib/supabase/auth-helpers":{requireAdmin:async()=>({supabase,profile:{id:"me"}})},
    "@/components/PortalNav":{PortalNav:()=>null},"./BroadcastForm":{BroadcastForm:()=>null},
    "@/lib/inbox/admin-return":load("../lib/inbox/admin-return.ts"),
    "./overview":load("../app/portal/admin/messages/overview.ts"),
  };
  const out={};
  new Function("exports","require",outputText)(out,k=>{assert.ok(k in modules,k);return modules[k]});
  const render=async f=>renderToStaticMarkup(await out.default({searchParams:Promise.resolve({f})}));
  const all=await render("all");
  assert.match(all,/selbst gesendet oder erhalten/);
  assert.match(all,/href="\/portal\/inbox\/group\/group-id"/);
  assert.doesNotMatch(all,/inbox\/group-post|foreign/);
  assert.match(all,/inbox\/broadcast\?adminFilter=all/);
  const direct=await render("direct");
  assert.match(direct,/inbox\/own\?adminFilter=direct/);
  assert.doesNotMatch(direct,/group-id|foreign|inbox\/broadcast/);
});
