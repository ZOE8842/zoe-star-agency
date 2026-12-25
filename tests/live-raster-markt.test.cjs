// Raum in zwei Maerkten: echte Board-Auswahl und echte Klick-Handler,
// nur synthetische Daten und eine lokale Attrappe statt der Serveraktion.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const root = path.resolve(__dirname, "..");
const load = require("jiti")(__filename, { alias: { "@": root } });
const { makeBoard, now } = require("./live-raster-daten.cjs");

const fileName = "app/portal/admin/scouting/live/LiveBoard.tsx";
const {outputText} = ts.transpileModule(fs.readFileSync(fileName,"utf8"), {
  fileName, compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}
});
function render(board,market,tab='scout') {
  const mod={}, cards=[];
  let component;
  function jsx(type,props) {
    if (type?.name==="Grid" && props.kind===tab) type(props);
    if (type?.name==="Card") { component=type; cards.push(props.c); }
    return {type,props};
  }
  const modules = {
    react:{useState:v=>[v==="ALL"?market:v==="scout"?tab:v,()=>{}],useTransition:()=>[false],
      useEffect(){},useMemo:fn=>fn(),useCallback:fn=>fn},
    "react/jsx-runtime":{jsx,jsxs:jsx}, "next/navigation":{useRouter:()=>({refresh(){}})},
    "lucide-react":{}, "@/lib/live/view":load(path.join(root,"lib/live/view.ts")),
    "./actions":{},
  };
  new Function("exports","require",outputText)(mod,k=>modules[k]);
  mod.default({board});
  const sent=[];
  const selected=cards.find(c=>c.roomId==="123");
  function visit(el) {
    if (Array.isArray(el)) return el.forEach(visit);
    if (!el?.props) return;
    if (el.type==="button" && !("aria-expanded" in el.props)) el.props.onClick();
    visit(el.props.children);
  }
  visit(component({c:selected,kind:tab,isOpen:true,now,busy:false,act:(key,input)=>sent.push([key,input.market,input.action])}));
  return {cards,sent};
}

test("FR-Filter nutzt FR-Messwerte, Sortierung und FR fuer beide Entscheidungen",()=>{
  const board=makeBoard();
  const fr=render(board,"FR");
  assert.deepEqual(fr.sent,[["FR:123","FR","red"],["FR:123","FR","green"]]);
  assert.deepEqual(fr.cards.map(c=>[c.key,c.diamonds]),[["FR:456",50],["FR:123",20]]);
  assert.deepEqual(fr.cards[1].markets,["FR"]);
});
test("Alle bewahrt beide Kennzeichnungen, DE zeigt nur den DE-Befund",()=>{
  const board=makeBoard();
  const de=render(board,"DE");
  assert.deepEqual(de.cards.map(c=>[c.key,c.markets,c.diamonds]),[["DE:123",["DE"],100]]);
  const alle=render(board,"ALL");
  assert.equal(alle.cards.length,2);
  assert.deepEqual(alle.cards[0].markets,["DE","FR"]);
});

test("Team-Raster zeigt im FR-Filter nur die FR-Messung, ohne Entscheidungsaktionen",()=>{
  const board=makeBoard();
  const team=render({...board,team:board.scout,scout:[]},"FR","team");
  assert.deepEqual(team.cards.map(c=>[c.key,c.diamonds]),[["FR:456",50],["FR:123",20]]);
  assert.deepEqual(team.sent,[]);
});
