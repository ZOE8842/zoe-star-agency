// Klassisches LIVE-Raster mit isolierten Daten und der echten Kartenansicht.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const root = path.resolve(__dirname, "..");
const load = require("jiti")(__filename, {alias:{"@":root}});
const live = load(path.join(root,"lib/live/data.ts"));
const now = Date.parse("2026-12-25T10:00:00Z");
const fileName = path.join(root,"app/portal/admin/scouting/live/LiveBoard.tsx");
const {outputText} = ts.transpileModule(fs.readFileSync(fileName,"utf8"), {
  fileName,compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}
});
const mod = {};
const modules = {"next/navigation":{}, "./actions":{}, "@/lib/live/view":load(path.join(root,"lib/live/view.ts"))};
new Function("exports","require",outputText+";exports.Card=Card;")(mod,k=>modules[k]??require(k));
const text = c => renderToStaticMarkup(React.createElement(mod.Card,{c,kind:"team",now,isOpen:true})).replace(/<[^>]*>/g," ");

function cards({age=5,roomId="42",withRoom=false,diamonds=55,extra=[]}={}) {
  const iso = n => new Date(now-n*60000).toISOString();
  const rooms = withRoom ? [live.toRoom({market:"DE",creator_id:"test",room_id:"42",handle:"team_test",
    status:"live",status_at:iso(1),started_at:iso(20),source:"scout_feed",diamonds_session:17})] : [];
  return live.buildBoard({connected:true,problem:null,rooms,checks:[],master:new Set(),roster:new Map([["test","DE"]]),
    decided:new Set(),blocked:new Set(),decisions:[],healthNotes:[],events:[],armedAt:null,alertsOpen:0,
    health:[{market:"DE",service:"backstage_team_live",state:"ok",lastSuccessAt:now}],
    teamBackstage:[{market:"DE",scrapedAt:age===null?null:now-age*60000,liveCount:1,liveTotal:1,
      liveNow:[{handle:"team_test",diamonds,roomId,roomUnique:true},...extra]}]},now).team;
}

test("Verschiedene Raum-IDs beim selben Handle mischen keine Messwerte",()=>{
  const team=cards({withRoom:true,roomId:"77"});
  assert.deepEqual(team.map(c=>[c.roomId,c.diamonds]),[["77",55],["42",17]]);
  assert.equal(cards({withRoom:true})[0].diamonds,55);
});
test("Jetzt-LIVE-Daten nach 16 Minuten veraltet, keine falsche 75-Minuten-Aussage",()=>{
  const label=text(cards({age:16})[0]);
  assert.match(label,/Stand veraltet/);
  assert.doesNotMatch(label,/75 Minuten/);
  assert.match(text(cards({age:10})[0]),/LIVE laut Backstage/);
});
test("Ohne Zeitpunkt weder LIVE noch einen Start oder eine aktuelle Sichtung erfinden",()=>{
  const missing=cards({age:null})[0];
  assert.equal(missing.statusAt,null);
  assert.doesNotMatch(text(missing),/LIVE laut Backstage|gesehen ab|gerade eben/);
  assert.doesNotMatch(text(cards({age:-10})[0]),/gerade eben|75 Minuten|gesehen ab/);
});
test("Diamanten aus Raumdaten werden nicht als Backstage-Zahl ausgewiesen",()=>{
  const room=cards({withRoom:true,diamonds:null})[0];
  assert.equal(room.diamonds,17);
  assert.doesNotMatch(text(room),/Diamanten laut Backstage/);
  assert.match(text(cards({withRoom:true})[0]),/Diamanten laut Backstage/);
});

test("Zwei Backstage-Raeume desselben Handles bleiben getrennt aufklappbar",()=>{
  const team=cards({extra:[{handle:"team_test",diamonds:2,roomId:"77",roomUnique:true}]});
  assert.equal(team.length,2);
  assert.notEqual(team[0].key,team[1].key);
});
