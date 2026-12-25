// Isolierte Archivansicht mit React. Keine Serveraktionen und kein Versand.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const pw = require("playwright");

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
  const fileName="app/portal/admin/planung/GeraeteArchiv.tsx";
  add("ui", ts.transpileModule(fs.readFileSync(path.resolve(__dirname, "..", fileName), "utf8"), {
    fileName,compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}
  }).outputText);
  add("./push-actions", `exports.deviceArchiveAction=async week=>{
    window.calls.push(week);
    if(week==="2026-12-09") throw Error("offline");
    return {ok:true,week,range:week,entries:week==="2026-12-16"?[{handle:"beispiel",status:"unklar"}]:[]};
  }`);
  return "window.calls=[];const cache={},reg={};function req(k){if(cache[k])return cache[k];const e=cache[k]={};reg[k](e,req);return e;}\n"+
    sources.join("\n")+"\nreq('client').createRoot(document.querySelector('main')).render(req('react').createElement(req('ui').GeraeteArchiv,{latest:'2026-12-16'}));";
}
test("Ältere Wochen bleiben lesend, ein Wechsel löscht das vorige Ergebnis",async t=>{
  const browser=await pw.chromium.launch({executablePath:process.env.CHROMIUM||undefined});
  t.after(()=>browser.close());
  const page=await browser.newPage({serviceWorkers:"block",viewport:{width:375,height:780}});
  await page.route("**/*",route=>route.abort());
  page.setDefaultTimeout(3000);
  await page.setContent("<main></main>");
  await page.addScriptTag({content:bundle()});
  await page.locator("summary").click();
  const date=page.getByLabel("Mittwoch der Runde");
  const load=page.getByRole("button",{name:"Runde anzeigen"});
  const status=page.getByRole("status");
  assert.deepEqual(await page.evaluate(()=>window.calls),[]);
  await load.click();
  await status.filter({hasText:"@beispiel"}).waitFor();
  assert.equal(await page.getByRole("button").count(),1);
  await date.fill("2026-12-09");
  assert.equal(await status.innerText(),"");
  await load.click();
  await status.filter({hasText:"erneut versuchen"}).waitFor();
  await date.fill("2025-12-31");
  await load.click();
  await status.filter({hasText:"Keine unklaren"}).waitFor();
  assert.doesNotMatch(await status.innerText(),/@beispiel/);
  await date.fill("2026-12-23");
  assert.equal(await date.evaluate(d=>d.checkValidity()),false);
  assert.deepEqual(await page.evaluate(()=>window.calls),["2026-12-16","2026-12-09","2025-12-31"]);
});
