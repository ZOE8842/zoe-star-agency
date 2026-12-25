// Klassische Seite mit echten Lade- und Anzeigemodulen und lokalem Lese-Doppel.
const test = require("node:test");
// A1-Folge: Keyset-Abfragen in Fakes nachbilden
const {keyset}=require('./helpers/keyset-emul.cjs')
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
function db(failure) {
  return {from(name) {
    const ops=[];
    const query=new Proxy({}, {get(_,key){
      if(key==="then") return (resolve0,reject)=>{
        const resolve=v=>resolve0(v&&Array.isArray(v.data)?{...v,data:keyset(v.data,ops)}:v);
        if(name==="live_room_events" && failure?.startsWith("watch-")) {
          return resolve({data:[{market:"FR",room_id:"27",event_id:"event_27",kind:"visit",
            occurred_at:new Date().toISOString(),supporter_ref:"wl:27"}],error:null,count:1});
        }
        if(name==="recruit_watchlist"){
          if(failure==="watch-reject") return reject(Error("synthetic_detail"));
          if(failure==="watch-empty") return resolve({data:[],error:null,count:0});
          return resolve({data:null,error:{code:failure==="watch-missing"?"42P01":"TEST",message:"synthetic_detail"},count:null});
        }
        if(failure?.startsWith("count-")){
          if(name==="live_alert_settings") return resolve({data:{armed_at:"2026-12-20T08:00:00Z"},error:null});
          if(name==="live_alerts") return resolve({data:null,error:null,count:failure==="count-missing"?null:Number(failure.slice(6))});
        }
        if(name===failure) return resolve({data:null,error:{code:"TEST"},count:null});
        if(name==="live_team_backstage" && failure==="reject") return reject(Error("synthetic_detail"));
        if(name==="live_rooms" && ["missing","error"].includes(failure)){
          return resolve({data:null,error:{code:failure==="missing"?"42P01":"TEST",message:"synthetic_detail"},count:null});
        }
        resolve({data:name==="live_alert_settings"?null:[],error:null,count:0});
      };
      if(["insert","delete","update","upsert","rpc"].includes(key)) throw Error("Keine Schreibzugriffe");
      return (...a)=>{ops.push([key,a]);return query};
    }});
    return query;
  }};
}
async function page(failure) {
  const supabase=db(failure);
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

for (const mode of ["watch-error","watch-reject","watch-missing"]) test("Markiertes Ereignis ohne lesbare Watchlist: "+mode,async()=>{
  const html=await page(mode);
  assert.match(html,/Daten konnten nicht gelesen werden/);
  assert.match(html,/Erneut laden/);
  assert.doesNotMatch(html,/synthetic_detail|Scouting 0|Meine 0|nicht aktiviert/);
  const standard=await live.loadLiveData(db(mode),Date.now());
  assert.deepEqual([standard.connected,standard.problem,standard.events],[true,null,[]]);
  const zoe=await live.loadLiveData(db(mode),Date.now(),undefined,"zoe-display");
  assert.equal(zoe.problem,null);
  assert.equal(zoe.readGaps?.events,true);
});
test("Lesbare Watchlist ohne passenden Eintrag ist kein Lesefehler",async()=>{
  const html=await page("watch-empty");
  assert.match(html,/Scouting 0/);
  assert.doesNotMatch(html,/Erneut laden/);
});
test("Raster bleibt bei fehlgeschlagenen Alarm- und Ereignisabfragen streng",async()=>{
  for (const table of ["live_alert_settings","live_alerts","live_room_events"]) {
    const view=await live.loadLiveBoard(db(table),Date.now());
    assert.equal(view.problem,"read_failed",table);
  }
});

test("Aktive Raumalarme: fehlende Anzahl ist keine Null, der Zeitraum gilt marktübergreifend",async()=>{
  const html=await page("count-missing");
  assert.doesNotMatch(html,/0 offen/);
  assert.match(html,/Anzahl unbekannt/);
  assert.match(html,/Scouting 0/);
  for (const n of [0,4]) {
    const counted=await page("count-"+n);
    assert.ok(counted.includes(n+" offen"));
    assert.match(counted,/DE und FR · letzte 24 Stunden/);
  }
});
