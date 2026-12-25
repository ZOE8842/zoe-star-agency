// Nur lokale Attrappen der React-Hooks, Uhr und HTTP-Antworten.
const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
const source = fs.readFileSync("components/zoe-ui/RefreshButton.tsx", "utf8");
const {outputText} = ts.transpileModule(source, {fileName: "RefreshButton.tsx", compilerOptions: {
  jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
}});

function mount(reply, path="/portal/admin/events") {
  const calls = [], views = [], exports = {};
  let time = 1_000_000, start, cookie = "zoe_admin_region=DE", selected = "DE", overlay = null;
  const effects = [], timers = [], events = {};
  const button = () => selected ? {dataset:{a:"market-"+selected,zoeRefreshMarket:selected}} : null;
  const select = key => {
    if (key.includes("data-zoe-overlay")) return overlay;
    if (key.includes("data-zoe-refresh-market")) return button();
    return null;
  };
  const modules = {
    react: {
      useRef: current => ({current}), useEffect(fn) {effects.push(fn)}, useLayoutEffect() {},
      useState(initial) {
        let value=initial;
        return [initial, update => {
          const next=typeof update==="function" ? update(value) : update;
          if (!Object.is(value,next)) views.push(next);
          value=next;
        }];
      },
      useCallback(fn) { if (fn.constructor.name === "AsyncFunction") start = fn; return fn },
    },
    "react/jsx-runtime": {jsx() {}, jsxs() {}},
    "next/navigation": {useRouter: () => ({refresh() {}}), usePathname: () => path},
  };
  const ctx = {
    setCookie(value){ cookie = value }, advance(ms){ time += ms }, calls, views,
    setMarket(m){selected=m},
    overlay(ready){overlay=ready ? {shadowRoot:{querySelector:key=>key==="header"?{}:button(),querySelectorAll:()=>button()?[button()]:[]}} : {}},
    async auto(){ for (const fn of effects) fn(); await new Promise(resolve=>setImmediate(resolve)) },
    async tick(){ for(const fn of timers) fn(); await new Promise(resolve=>setImmediate(resolve)) },
    async ready(){ events["zoe:refresh-market"]?.(); await new Promise(resolve=>setImmediate(resolve)) },
  };
  vm.runInNewContext(outputText, {
    exports, require: key => modules[key], Event, queueMicrotask,
    AbortSignal: {timeout: () => ({})},
    Date: class extends Date { static now(){return time} },
    document: {querySelector: select, querySelectorAll: k=>select(k)?[select(k)]:[],
      visibilityState:"visible", addEventListener(){}, get cookie(){
      if (cookie == null) throw Error("gesperrt");
      return cookie;
    }},
    window: {dispatchEvent() {}, setTimeout(fn, ms){time += ms; fn()},
      addEventListener(k,fn){events[k]=fn}, setInterval(fn,ms){if(ms===15000)timers.push(fn)}},
    fetch: async (url, opts) => { calls.push({url, opts}); return reply(ctx) },
  });
  exports.RefreshButton();
  return {...ctx, start};
}
const ok = body => ({ok:true,json:async()=>body});

for (const failed of [false,true]) test("Marktwechsel beim ersten Auftrag, Fehler=" + failed, async () => {
  const ui = mount(ctx => {
    if (ctx.calls.length > 1) return ok({ok:false});
    ctx.setCookie("zoe_admin_region=FR");
    if (failed) throw Error("offline");
    return ok({ok:true,id:"alt"});
  });
  await ui.start();
  assert.equal(ui.views.at(-1).kind,"idle");
  assert.equal(ui.calls.length,1);
  // Auch ohne den Ein-Sekunden-Timer ist der neue Markt sofort bedienbar.
  ui.setMarket("FR");
  await ui.start();
  assert.equal(JSON.parse(ui.calls[1].opts.body).market,"FR");
});

test("Gesperrtes Regionscookie startet keinen Auftrag im falschen Markt", async () => {
  const ui = mount(() => ok({ok:false}));
  ui.setCookie(null);
  await ui.start();
  assert.equal(ui.calls.length,0);
  assert.equal(ui.views.at(-1).kind,"choose");
  ui.setCookie("zoe_admin_region=FR");
  ui.setMarket("FR");
  await ui.start();
  assert.equal(JSON.parse(ui.calls[0].opts.body).market,"FR");
});

test("Spaete Quittung nach zwei Minuten ergibt keinen aktuellen Stand",async()=>{
  const ui = mount(ctx => {
    if(ctx.calls.length===1)return ok({ok:true,id:"a"});
    ctx.advance(120000);
    return ok({ok:true,id:"a",status:"erledigt",finished_at:"2026-12-25T06:00:00Z"});
  });
  await ui.start();
  assert.equal(ui.views.at(-1).kind,"fail");
  assert.equal(ui.calls.length,2);
});

test("Rechtzeitige Quittung im selben Markt bleibt sichtbar",async()=>{
  const ui = mount(() => ok({ok:true,id:"a",status:"erledigt",finished_at:"2026-12-25T06:00:00Z"}));
  await ui.start();
  assert.equal(ui.views.at(-1).kind,"done");
  assert.equal(ui.views.at(-1).market,"DE");
});

for (const cookie of ["", "zoe_admin_region=FRA", "zoe_admin_region=IT",
    "zoe_admin_region=DE; zoe_admin_region=FR", "zoe_admin_region=FR"]) {
  test("Marktwahl: kein manueller oder automatischer Start bei fehlendem, falschem oder fremdem Cookie "+cookie, async()=>{
    const ui=mount(()=>ok({ok:false}));
    ui.setCookie(cookie);
    await ui.auto(); await ui.tick(); await ui.start();
    assert.equal(ui.calls.length,0);
    assert.equal(ui.views.at(-1).kind,"choose");
  });
}
test("Marktwahl: gemeinsam genutztes Cookie allein ist keine Wahl im Tab",async()=>{
  const ui=mount(()=>ok({ok:false}));
  ui.setMarket(null);
  await ui.auto(); await ui.start();
  assert.equal(ui.calls.length,0);
  ui.setMarket("DE");
  await ui.ready();
  assert.equal(ui.calls.length,1);
});
test("Marktwahl: im ladenden Overlay nie das Cookie eines anderen Tabs verwenden",async()=>{
  const ui=mount(()=>ok({ok:false}),"/portal/admin/zoe/heute");
  ui.overlay(false);
  await ui.auto(); await ui.tick(); await ui.start();
  assert.equal(ui.calls.length,0);
  ui.setMarket(null); ui.overlay(true);
  await ui.tick(); await ui.start();
  assert.equal(ui.calls.length,0);
  ui.setMarket("FR");
  await ui.ready();
  assert.equal(ui.calls.length,1);
  assert.equal(JSON.parse(ui.calls[0].opts.body).market,"FR");
});

test("Automatik zeigt die fehlende Marktwahl auch ohne Klick nur einmal",async()=>{
  const ui=mount(()=>ok({ok:false}));
  ui.setMarket(null);
  await ui.auto();
  const hints=()=>ui.views.filter(v=>v?.kind==="choose").length;
  assert.equal(hints(),1);
  await ui.tick(); await ui.ready(); await ui.tick();
  assert.equal(hints(),1);
  assert.equal(ui.calls.length,0);
  ui.setMarket("DE");
  await ui.ready();
  assert.equal(ui.calls.length,1);
});
test("Auch der 15-Sekunden-Takt erkennt die fehlende Wahl ohne Bereitschaftsereignis",async()=>{
  const ui=mount(()=>ok({ok:false}));
  ui.overlay(false);
  await ui.auto();
  ui.setMarket(null); ui.overlay(true);
  await ui.tick(); await ui.tick();
  assert.equal(ui.views.filter(v=>v?.kind==="choose").length,1);
  assert.equal(ui.calls.length,0);
});
test("Kein automatischer Hinweis vor dem Overlay-Kopf, danach bei fehlender Wahl",async()=>{
  const ui=mount(()=>ok({ok:false}),"/portal/admin/zoe/heute");
  ui.overlay(false);
  await ui.auto(); await ui.tick();
  assert.equal(ui.views.some(v=>v?.kind==="choose"),false);
  ui.setMarket(null); ui.overlay(true);
  await ui.ready();
  assert.equal(ui.views.at(-1)?.kind,"choose");
  assert.equal(ui.calls.length,0);
});
