// Wie zoe-refresh-gesamt.cjs mit lokalem Playwright: node --test tests/live-raster-wechsel.cjs
// Echte React-Zustaende, keine Anmeldung, kein Netz und keine echte Entscheidung.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const pw = require("playwright");
const {makeBoard, now} = require("./live-raster-daten.cjs");

function bundle() {
  const sources = [];
  function add(name, js) {
    sources.push("reg["+JSON.stringify(name)+"]=function(exports,require){\n"+js+"\n};");
  }
  for (const [name, pkg, file] of [
    ["react","react","react"], ["react/jsx-runtime","react","react-jsx-runtime"],
    ["react-dom","react-dom","react-dom"], ["client","react-dom","react-dom-client"],
    ["scheduler","scheduler","scheduler"],
  ]) {
    const dir = path.dirname(require.resolve(pkg+"/package.json"));
    add(name,fs.readFileSync(path.join(dir,"cjs",file+".production.js"),"utf8"));
  }
  for (const [key,fileName] of [["@/lib/live/view","lib/live/view.ts"],["board","app/portal/admin/scouting/live/LiveBoard.tsx"]]) {
    add(key,ts.transpileModule(fs.readFileSync(path.resolve(__dirname,"..",fileName),"utf8"), {
      fileName,compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}
    }).outputText);
  }
  add("next/navigation","exports.useRouter=()=>window.router");
  add("./actions","exports.decideLive=window.decide");
  add("lucide-react","for(const icon of 'Check Clock ExternalLink Eye Gem Gift Star Undo2 UserPlus Users VideoOff X'.split(' '))exports[icon]=()=>null");
  return "const cache={},reg={};function req(k){if(cache[k])return cache[k];const e=cache[k]={};reg[k](e,req);return e;}\n"+
    sources.join("\n")+"\nreq('client').createRoot(document.querySelector('main')).render(req('react').createElement(req('board').default,{board:window.board}));";
}

test("Offene DE-Karte, Marktwechsel, spaete Antwort und Rueckgaengig mit React",async t=>{
  const engine=process.env.ZOE_ENGINE==="webkit"?"webkit":"chromium";
  const browser=await pw[engine].launch(engine==="chromium"?{executablePath:process.env.CHROMIUM||undefined}:{});
  t.after(()=>browser.close());
  const page=await browser.newPage({serviceWorkers:"block"});
  page.setDefaultTimeout(5000);
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",route=>route.fulfill({contentType:"text/html",body:"<main></main>"}));
  await page.goto("https://raster.example.test/");
  const board=makeBoard();
  board.mine=["DE","FR"].map((market,i)=>({market,creatorKey:"mine_"+market,roomId:String(700+i),
    handle:"mine_"+market,decidedAt:now-60000,version:11+i,state:"green",tiktokUrl:null}));
  await page.evaluate(data=>{
    window.board=data;
    window.calls=[];
    window.refreshes=0;
    window.router={refresh(){window.refreshes++}};
    window.decide=input=>{
      window.calls.push(input);
      return new Promise(resolve=>{window.finish=message=>resolve({ok:true,message})});
    };
  },board);
  await page.addScriptTag({content:bundle()});
  const button=name=>page.getByRole("button",{name,exact:true});
  const card=page.locator("article").filter({hasText:"@host_123"});
  const toggle=card.locator("[aria-expanded]");
  await button("DE").click();
  await toggle.click();
  await button("Übernehmen").click();
  await page.waitForFunction(()=>window.calls.length===1);
  assert.equal(await toggle.getAttribute("aria-expanded"),"true");
  await button("FR").click();
  await button("Scouting 2").waitFor();
  assert.equal(await toggle.getAttribute("aria-expanded"),"false");
  await toggle.click();
  assert.equal(await button("Übernehmen").isDisabled(),true);
  const before=await card.innerText();
  await page.evaluate(()=>window.finish("Antwort nur DE"));
  await page.waitForFunction(()=>window.refreshes===1);
  await card.locator("button:enabled").filter({hasText:"Übernehmen"}).waitFor();
  assert.equal(await card.innerText(),before);
  assert.equal(await card.locator("[role=status]").count(),0);
  await button("DE").click();
  await toggle.click();
  await card.getByText("Antwort nur DE").waitFor();
  await button("FR").click();
  await button("Meine 1").click();
  await page.getByText("@mine_FR").waitFor();
  await button("Rückgängig").click();
  await page.waitForFunction(()=>window.calls.length===2);
  assert.deepEqual(await page.evaluate(()=>window.calls),[
    {market:"DE",creatorKey:"host_123",roomId:"123",action:"green",expectedVersion:0},
    {market:"FR",creatorKey:"mine_FR",roomId:"701",action:"undo",expectedVersion:12},
  ]);
  await button("DE").click();
  await page.getByText("@mine_DE").waitFor();
  await page.evaluate(()=>window.finish("Antwort nur FR"));
  await page.waitForFunction(()=>window.refreshes===2);
  await page.locator("li button:enabled").waitFor();
  assert.equal(await page.locator("li [role=status]").count(),0);
  await button("FR").click();
  await page.getByText("Antwort nur FR").waitFor();
  assert.deepEqual(errors,[]);
});
