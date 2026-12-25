// Isolierte Planungsansicht mit React. Keine Serveraktionen und kein Versand.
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
  const fileName = "app/portal/admin/planung/PushRunde.tsx";
  add("ui", ts.transpileModule(fs.readFileSync(path.resolve(__dirname,"..",fileName),"utf8"), {
    fileName, compilerOptions: { module:ts.ModuleKind.CommonJS, jsx:ts.JsxEmit.ReactJSX, target:ts.ScriptTarget.ES2022 }
  }).outputText);
  add("next/navigation","exports.useRouter=()=>({refresh(){}})");
  add("./push-actions", `
    const person={creatorId:"11111",handle:"w".repeat(24)};
    exports.deviceKlaerenAction=async previous=>({ok:true,previous,week:previous?"2026-12-23":"2026-12-30",
      range:previous?"23.12.–27.12.":"30.12.–03.01.",klaeren:[{...person,status:"link_ausgestellt"}]});
    exports.createLinksAction=async()=>({ok:true,links:[{...person,language:"DE",message:"Beispiel"}]});
  `);
  return "const cache={},reg={};function req(k){if(cache[k])return cache[k];const e=cache[k]={};reg[k](e,req);return e;}\n"+
    sources.join("\n")+
    "\nreq('client').createRoot(document.querySelector('main')).render(req('react').createElement(req('ui').PushRunde,{week:'2026-12-30',connected:true,storageReady:true}));";
}

for (const width of [375,390]) test("Geräteansicht und Wochenwechsel bei "+width+" px", async t => {
  const browser = await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined});
  t.after(()=>browser.close());
  const page=await browser.newPage({serviceWorkers:"block",viewport:{width,height:820}});
  page.setDefaultTimeout(3000);
  await page.route("**/*",route=>route.abort());
  await page.setContent('<style>*{box-sizing:border-box}body{margin:0}main{padding:0 12px}</style><main></main>');
  await page.addScriptTag({content:bundle()});
  const button=name=>page.getByRole("button",{name,exact:true});
  async function checkLayout(label){
    const outside=await page.locator("section button, section span").evaluateAll(nodes=>nodes.filter(n=>{
      const r=n.getBoundingClientRect();
      return r.left<0||r.right>innerWidth||n.scrollWidth>n.clientWidth+1;
    }).map(n=>n.textContent));
    assert.deepEqual(outside,[],label);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  for(const [which,period] of [["aktuelle Runde","30.12."],["Vorwoche","23.12."],["aktuelle Runde","30.12."]]){
    await button("Unklare Geräteversände · "+which).click();
    await page.locator("strong").filter({hasText:period}).waitFor();
    assert.equal(await button("Ist angekommen").count(),1);
    assert.equal(await button("Nicht angekommen").count(),1);
    await checkLayout(which);
  }
  await button("Persönliche Links erstellen").click();
  await button("Nachricht kopieren").waitFor();
  await checkLayout("Geräteansicht mit persönlichen Links");
});
