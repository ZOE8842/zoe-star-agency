// Nur die Supporter-Karte und ihre Lesepfade. Andere Aufgabenkarten sind hier nicht beteiligt.
const {test} = require("node:test");
// A1-Folge: Keyset-Abfragen in Fakes nachbilden
const {keyset}=require('./helpers/keyset-emul.cjs')
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const root = path.resolve(__dirname, "..");
const load = require("jiti")(__filename, {alias: {"@":root}});
const now = Date.parse("2026-12-25T10:00:00Z");
const iso = minutes => new Date(now-minutes*60000).toISOString();
const modules = {
  "@/lib/live/data":load(path.join(root,"lib/live/data.ts")),
  "@/lib/supporter/events":load(path.join(root,"lib/supporter/events.ts")),
  "./aufgaben":load(path.join(root,"lib/heute/aufgaben.ts")),
};
const fileName=path.join(root,"lib/heute/load-aufgaben.ts");
const {outputText}=ts.transpileModule(fs.readFileSync(fileName,"utf8")+"\nexport { supporterCard };",{
  fileName,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
});
const mod={};
new Function("exports","require",outputText)(mod,k=>modules[k]??{});

function db(mode) {
  const rows={
    live_rooms:[{market:"FR",room_id:"123",creator_id:"host_test",handle:"test",source:"scout_feed",
      status:"live",status_at:iso(1),started_at:iso(20)}],
    live_room_events:[{market:"FR",room_id:"123",event_id:"event_test",occurred_at:iso(2),kind:"gift",
      final:true,realtime:true,recipient_role:"host",supporter_ref:"wl:27",gift_count:1,diamonds:2,gift_name:"Test"}],
    recruit_watchlist:[{id:"27",active:mode!=="inactive",activated_at:iso(10)}],
  };
  return {from(name) {
    const ops=[];
    const query=new Proxy({}, {get(_,key){
      if(key==="then") return (resolve,reject)=>{
        if(name==="recruit_watchlist" && mode==="reject") return reject(Error("synthetic"));
        if((name==="recruit_watchlist" && ["missing","error"].includes(mode)) || name===mode)
          return resolve({data:null,error:{code:mode==="missing"?"42P01":"TEST"},count:null});
        const data=keyset(rows[name]??[],ops);
        resolve({data,error:null,count:data.length});
      };
      return (...a)=>{ops.push([key,a]);return query};
    }});
    return query;
  }};
}
for (const mode of ["missing","error","reject","live_room_events"]) test("Heute: Supporter-Zahl unbekannt bei "+mode,async()=>{
  const card=await mod.supporterCard(db(mode),now,"FR");
  assert.equal(card.value,null);
  assert.match(card.why,/nicht lesbar/);
});
test("Heute: nur aktive Markierungen aus dem gewaehlten Markt zaehlen",async()=>{
  assert.equal((await mod.supporterCard(db("ok"),now,"FR")).value,1);
  assert.equal((await mod.supporterCard(db("ok"),now,"DE")).value,0);
  assert.equal((await mod.supporterCard(db("inactive"),now,"FR")).value,0);
});
