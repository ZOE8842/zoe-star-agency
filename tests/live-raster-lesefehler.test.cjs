// Klassische Seite mit echten Lade- und Anzeigemodulen und lokalem Lese-Doppel.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const { renderToStaticMarkup } = require("react-dom/server");
const root = path.resolve(__dirname, "..");
const load = require("jiti")(__filename, {alias: {"@":root}});
const live = load(path.join(root, "lib/live/data.ts"));
function component(file, stubs) {
  const fileName = path.join(root,"app/portal/admin/scouting/live",file);
  const {outputText} = ts.transpileModule(fs.readFileSync(fileName,"utf8"),{
    fileName,compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}
  });
  const mod={};
  new Function("exports","require",outputText)(mod,k=>stubs[k]??require(k));
  return mod;
}
const nav = {useRouter:()=>({})};
const board = component("LiveBoard.tsx",{
  "next/navigation":nav, "./actions":{}, "@/lib/live/view":load(path.join(root,"lib/live/view.ts")),
});
async function page(failure) {
  const supabase = {from(name) {
    const query=new Proxy({}, {get(_,key){
      if(key==="then") return (resolve,reject)=>{
        if(name==="live_team_backstage" && failure==="reject") return reject(Error("synthetic_detail"));
        if(name==="live_rooms" && ["missing","error"].includes(failure)){
          return resolve({data:null,error:{code:failure==="missing"?"42P01":"TEST",message:"synthetic_detail"},count:null});
        }
        resolve({data:name==="live_alert_settings"?null:[],error:null,count:0});
      };
      if(["insert","delete","update","upsert","rpc"].includes(key)) throw Error("Keine Schreibzugriffe");
      return ()=>query;
    }});
    return query;
  }};
  const route=component("page.tsx",{
    "@/lib/supabase/auth-helpers":{requireAdmin:async()=>({supabase,profile:{}})},
    "@/components/PortalNav":{PortalNav:()=>null},
    "@/components/mobile/MobileBackWrapper":{MobileBackWrapper:({children})=>children},
    "@/lib/live/data":live,"@/lib/live/access-once":{hasLiveAccess:async()=>true},
    "./LiveBoard":board,"next/navigation":nav,"@/lib/zoe-ui/legacy":{legacyScoutRedirect:()=>false},
  });
  return renderToStaticMarkup(await route.default({searchParams:Promise.resolve({})}));
}

for (const mode of ["error","reject","missing"]) test("LIVE-Raster zeigt keine falschen Nullwerte bei "+mode,async()=>{
  const html=await page(mode);
  assert.match(html,mode==="missing"?/Noch nicht verbunden/:/Daten konnten nicht gelesen werden/);
  assert.doesNotMatch(html,/synthetic_detail|Scouting 0|Meine 0|nicht aktiviert|Offene Prüfungen|Stand .* Uhr/);
  assert.match(html,/Erneut laden/);
});
test("Erfolgreich gelesenes leeres LIVE-Raster zeigt weiterhin alle Tabs",async()=>{
  const html=await page(null);
  assert.match(html,/Scouting 0/);
  assert.match(html,/Meine 0/);
  assert.doesNotMatch(html,/Erneut laden/);
});
