const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const { renderToStaticMarkup } = require("react-dom/server");
const { createClient } = require("@supabase/supabase-js");
const root = path.join(__dirname, "..");
const status = require("jiti")(__filename)(path.join(root, "lib/invite-status.ts"));
const now = new Date("2026-12-25T13:00:00Z");
function load(file, imports) {
  const fileName = path.join(root, file);
  const { outputText } = ts.transpileModule(fs.readFileSync(fileName, "utf8"), {
    fileName, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const result = {};
  const modules = {"@/lib/invite-status":status, "react/jsx-runtime":require("react/jsx-runtime"), ...imports};
  new Function("exports","require","Date",outputText)(result,k=>{
    assert.ok(k in modules,k);
    return modules[k];
  },class extends Date { constructor(...args){ super(...(args.length?args:[now])); } });
  return result;
}
const row = { id:"x", code:"SAMPLE", intended_role:"creator", created_at:"2026-12-01T10:00:00Z", expires_at:null, used_at:null };
function page(rows,{deny=false, fault=false,count=rows.length}={}) {
  const calls = [];
  const supabase = createClient("https://local.invalid", "synthetic", {
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
    global:{fetch:async(url, init)=>{
      assert.equal(init.method,"GET");
      const q = new URL(url);
      assert.equal(q.pathname,"/rest/v1/invites");
      calls.push(q.searchParams);
      if (fault==="range" || fault==="other") {
        return Response.json({code:fault==="range"?"PGRST103":"unknown",message:"internal"},
          {status:416,headers:{"content-range":"*/3"}});
      }
      return fault ? Response.json({message:"internal"},{status:400}) :
        Response.json(rows,{headers:{"content-range":"*/"+count}});
    }},
  });
  const {default: Invites} = load("app/portal/admin/invites/page.tsx",{
    "@/lib/supabase/auth-helpers":{requireAdmin:async()=>{
      if(deny)throw Error("denied");
      return {supabase,profile:{id:"admin"}};
    }},
    "@/components/PortalNav":{PortalNav:()=>null},"./InviteGenerator":{InviteGenerator:()=>null},
  });
  return {calls,render:async params=>renderToStaticMarkup(await Invites({searchParams:Promise.resolve(params)}))};
}
test("Offene Einladungen im Dashboard und der Liste folgen der Einlösefrist",async()=>{
  const text = fs.readFileSync(path.join(root,"app/portal/admin/page.tsx"),"utf8");
  assert.match(text,/from\("invites"\)\.select\("id", .*\.is\("used_at", null\)\.or\(inviteWindow\(now\)\)/);
  assert.match(text,/stat_open_invites[^\n]+invites\?status=offen/);
  const f=page([row],{count:101});
  const html=await f.render({status:"offen",seite:"2"});
  const [query]=f.calls;
  assert.equal(query.get("used_at"),"is.null");
  assert.equal(query.get("or"),"(expires_at.is.null,expires_at.gt.2026-12-25T13:00:00.000Z)");
  assert.equal(query.get("order"),"created_at.desc,id.asc");
  assert.equal(query.get("offset"),"100");
  assert.equal(query.get("limit"),"100");
  assert.match(html,/SAMPLE/);
  assert.match(html,/status=offen&amp;seite=1/);
  assert.doesNotMatch(html,/Weiter/);
  const first=await page(Array(100).fill(row),{count:101}).render({status:"offen"});
  assert.match(first,/status=offen&amp;seite=2/);
});
test("Verlauf unterscheidet abgelaufene, verwendete und unbefristete Codes",async()=>{
  const expired={...row,expires_at:now.toISOString()};
  const f=page([row,expired,{...expired,used_at:"2026-12-03T22:00:00Z"}]);
  const html=await f.render({});
  assert.equal(f.calls[0].has("or"),false);
  assert.equal((html.match(/Abgelaufen/g)||[]).length,1);
  assert.match(html,/Verwendet am/);
  assert.match(html,/>Offen<\/span>/);
});
test("Fehlende Rechte, Lesefehler, Teilantwort und echte Leere",async()=>{
  const f=page([],{deny:true});
  await assert.rejects(f.render({}),/denied/);
  assert.equal(f.calls.length,0);
  for(const opts of [{fault:true},{count:2}]){
    const html=await page([row],opts).render({});
    assert.match(html,/nicht vollständig/);
    assert.doesNotMatch(html,/internal|SAMPLE|Keine Einladungen/);
  }
  assert.match(await page([]).render({}),/Keine Einladungen/);
});
test("Vorprüfung lehnt den exakten Ablaufzeitpunkt bereits ab",async()=>{
  for(const [expires_at,expected] of [[null,true],[now.toISOString(),false],["2026-12-25T14:00:00.001+01:00",true]]){
    const db={from(){return this}, select(){return this}, eq(){return this}, async maybeSingle(){return {data:{...row,expires_at}}}};
    const {POST}=load("app/api/check-invite/route.ts",{
      "@supabase/supabase-js":{createClient:()=>db},"next/server":{NextResponse:Response},
    });
    const res=await POST({json:async()=>({invite_code:"sample"})});
    assert.equal((await res.json()).ok,expected);
  }
});

test("Nicht mehr vorhandene Folgeseite zeigt einen Ausweg, echte Fehler bleiben sichtbar",async()=>{
  for(const status of ["offen","alle"]){
    const f=page([],{fault:"range"});
    const html=await f.render({status,seite:"4"});
    assert.match(html,/Keine Einladungen auf dieser Seite/);
    assert.doesNotMatch(html,/nicht vollständig|internal|insgesamt|Weiter/);
    assert.ok(html.includes('href="/portal/admin/invites?'+(status==="offen"?"status=offen&amp;":"")+'seite=1"'));
    assert.equal(f.calls.length,1);
  }
  for(const [fault,seite] of [["range","1"],["other","4"],[true,"4"]]){
    const html=await page([],{fault}).render({status:"offen",seite});
    assert.match(html,/nicht vollständig/);
    assert.doesNotMatch(html,/Keine Einladungen|internal/);
  }
  const empty=await page([],{count:3}).render({status:"offen",seite:"4"});
  assert.match(empty,/Keine Einladungen auf dieser Seite/);
  assert.match(empty,/3 insgesamt/);
});
