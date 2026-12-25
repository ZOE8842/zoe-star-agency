// Echtes LIVE-Raster mit lokalen Hooks und leeren Beispieldaten, keine Serveraktionen.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const path = "app/portal/admin/scouting/live/LiveBoard.tsx";
const { outputText } = ts.transpileModule(fs.readFileSync(path, "utf8"), {
  fileName: path, compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 }
});

function mount(browser) {
  const effects = [], buttons = {}, mod = {};
  let market = "ALL";
  const jsx = (type, props) => {
    if (type === "button") buttons[props.children] = props.onClick;
  };
  const modules = {
    react: {
      useEffect: fn => effects.push(fn), useCallback: fn => fn, useMemo: fn => fn(), useTransition: () => [false],
      useState: initial => [initial, next => { if (initial === "ALL") market = next; }],
    },
    "react/jsx-runtime": { jsx, jsxs: jsx }, "next/navigation": {useRouter: () => ({})},
    "lucide-react": {}, "./actions": {}, "@/lib/live/view": { emptyText: () => "" },
  };
  new Function("exports","require","window","document",outputText)(mod, k => modules[k],
    Object.assign(Object.create(browser), {setInterval() {}}), {addEventListener() {}});
  mod.default({board:{scout:[],team:[],mine:[],out:[],markets:{DE:{},FR:{}},generatedAt:0,connected:true,problem:null}});
  for (const effect of effects) effect();
  return { buttons, market: () => market };
}

test("LIVE-Raster bleibt ohne Zugriff auf localStorage bedienbar", () => {
  const ui = mount({get localStorage() {throw Error("gesperrt");}});
  assert.equal(ui.market(),"ALL");
  ui.buttons.FR();
  assert.equal(ui.market(),"FR");
});
test("Auch bei vollem Speicher bleibt die neue Auswahl im Raster", () => {
  const ui = mount({localStorage:{getItem: () => "FR", setItem() {throw Error("voll");}}});
  assert.equal(ui.market(),"FR");
  ui.buttons.DE();
  assert.equal(ui.market(),"DE");
});
test("Unbekannter Filter wird ignoriert, Wechsel weiterhin unter dem bisherigen Schluessel gespeichert", () => {
  const writes = [];
  const ui = mount({localStorage:{getItem: () => "IT", setItem: (...args) => writes.push(args)}});
  assert.equal(ui.market(),"ALL");
  ui.buttons.FR();
  assert.deepEqual(writes,[["zoe_live_market","FR"]]);
});
