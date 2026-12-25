// Nur lokale Module und simulierte Tabellen. Keine tatsächlichen Profile oder Benachrichtigungen.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const { renderToStaticMarkup } = require("react-dom/server");
function load(file, modules) {
  const fileName = path.join(__dirname, "../app/portal/admin/users",file);
  const {outputText}=ts.transpileModule(fs.readFileSync(fileName,"utf8"),{
    fileName,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},
  });
  const result={};
  new Function("exports","require",outputText)(result,k=>{
    if(k==="react/jsx-runtime")return require(k);
    assert.ok(k in modules,k);
    return modules[k];
  });
  return result;
}
const roster=load("roster.ts",{});
function screen({deny=false,manager=false,fault="",count=102}={}){
  const calls=[];
  const supabase={from(table){
    assert.equal(table,"profiles");
    return { select(_,opts){assert.equal(opts.count,"exact");return this},
      eq(k,v){calls.push([k,v]);return this},
      order(k,opts){calls.push([k,opts.ascending]);return this},
      async range(a,b){
        calls.push([a,b]);
        if(fault==="range")return {status:416,data:null,count:null,error:{code:"PGRST103"}};
        const n=Math.max(0,Math.min(count-a,b-a+1)-(fault==="short"?1:0));
        return {count,error:fault==="read"?{message:"internal"}:null,data:Array.from({length:n},(_,i)=>({id:String(a+i),role:"creator",status:"active",display_name:"Test",joined_at:"2026-01-01"}))};
      }
    };
  }};
  const {UserRow}=load("UserRow.tsx",{react:require("react"),"./options":load("options.ts",{}),"./[id]/actions":{},
    "./useProfileChange":{useProfileChange:()=>({})},
    "next/link":{__esModule:true,default:({prefetch,...props})=>require("react").createElement("a",props)}});
  const mod=load("page.tsx",{
    "@/lib/supabase/auth-helpers":{requireManagerOrAdmin:async()=>{
      if(deny)throw Error("denied");
      return {supabase,profile:{id:"team",role:manager?"manager":"admin"}};
    }},
    "./roster":roster,"@/components/PortalNav":{PortalNav:()=>null},"./UserRow":{UserRow},
  });
  return {calls,render:async params=>renderToStaticMarkup(await mod.default({searchParams:Promise.resolve(params)}))};
}
test("Kachel und Liste stimmen für aktive Creator, Manager behalten den eigenen Bereich",async()=>{
  const text=fs.readFileSync(path.join(__dirname,"../app/portal/admin/page.tsx"),"utf8");
  assert.match(text,/value=\{activeCreators\} href="\/portal\/admin\/users\?status=aktiv"/);
  for(const manager of [false,true]){
    const f=screen({manager});
    const html=await f.render({status:"aktiv",seite:"3"});
    assert.deepEqual(f.calls,[...(manager?[["manager_id","team"]]:[]),["role","creator"],["status","active"],["joined_at",false],["id",true],[100,149]]);
    assert.ok(html.includes('href="/portal/admin/users/101?status=aktiv&amp;seite=3"'));
    assert.ok(html.includes('href="/portal/admin/users?status=aktiv&amp;seite=2"'));
    assert.doesNotMatch(html,/Weiter/);
    assert.equal(html.includes("<select"),!manager);
  }
  const denied=screen({deny:true});await assert.rejects(denied.render({}),/denied/);assert.deepEqual(denied.calls,[]);
});
test("Auch Seite 21 bleibt erreichbar, unzulässige Rückwege werden verworfen",async()=>{
  const f=screen({count:1002});
  const html=await f.render({seite:"20"});
  assert.match(html,/href="\/portal\/admin\/users\?seite=21"/);
  assert.deepEqual(f.calls.slice(-1),[[950,999]]);
  assert.deepEqual(roster.rosterParams({status:["aktiv","bad"],seite:"-1"}),{active:false,page:1});
  assert.equal(roster.rosterSearch(false,1),"");
  assert.equal(roster.rosterSearch(true,3),"?status=aktiv&seite=3");
  const detail=fs.readFileSync(path.join(__dirname,"../app/portal/admin/users/[id]/page.tsx"),"utf8");
  assert.ok(detail.includes('"/portal/admin/users" + rosterSearch(roster.active, roster.page)'));
});
test("Unvollständige Antworten fehlen nicht still, leere Liste bleibt unterscheidbar",async()=>{
  for(const fault of ["read","short"]){
    const html=await screen({fault}).render({});
    assert.match(html,/nicht vollständig/);
    assert.doesNotMatch(html,/Keine Profile|internal|<select/);
  }
  const f=screen({manager:true,count:0});
  assert.match(await f.render({}),/Keine Profile/);
  assert.deepEqual(f.calls.slice(0,2),[["manager_id","team"],["role","creator"]]);
});

test("Entfallene letzte Roster-Seite hält den Aktivfilter und die Managerzuordnung",async()=>{
  const f=screen({fault:"range",manager:true});
  const html=await f.render({status:"aktiv",seite:"4"});
  assert.match(html,/Keine Profile auf dieser Seite/);
  assert.ok(html.includes('href="/portal/admin/users?status=aktiv">Zur ersten Seite'));
  assert.doesNotMatch(html,/nicht vollständig|Weiter|<select/);
  assert.deepEqual(f.calls[0],["manager_id","team"]);
  assert.match(await screen({fault:"range"}).render({}),/nicht vollständig/);
});
