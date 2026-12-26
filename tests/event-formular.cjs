// Isolierter React-Formulartest in lokalem Chromium, ohne Netz oder Anmeldung.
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
  const fileName = "app/portal/admin/events/EventForm.tsx";
  add("form",ts.transpileModule(fs.readFileSync(path.resolve(__dirname,"..",fileName),"utf8"), {
    fileName,compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}
  }).outputText);
  // B12: gemeinsame deutsche Bezeichnungen, vom Formular importiert
  const labels = "app/portal/events/labels.ts";
  add("../../events/labels",ts.transpileModule(fs.readFileSync(path.resolve(__dirname,"..",labels),"utf8"), {
    fileName:labels,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
  }).outputText);
  add("next/navigation","exports.useRouter=()=>window.router");
  add("./actions","exports.adminUpdateEvent=window.update");
  add("@/lib/imageCompress","");
  return "const cache={},reg={};function req(k){if(cache[k])return cache[k];const e=cache[k]={};reg[k](e,req);return e;}\n"+
    sources.join("\n")+"\nconst root=req('client').createRoot(document.querySelector('main'));window.renderForm=()=>root.render(req('react').createElement(req('form').EventForm,window.props));window.renderForm();";
}

test("Eventauswahl über 30, fehlende Profile, Abbruch, erneutes Speichern und Statusleiste",async t=>{
  const engine=process.env.ZOE_ENGINE==="webkit"?"webkit":"chromium";
  const browser=await pw[engine].launch(engine==="chromium"?{executablePath:process.env.CHROMIUM||undefined}:{});
  t.after(()=>browser.close());
  const page=await browser.newPage({serviceWorkers:"block"});
  page.setDefaultTimeout(5000);
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",route=>route.fulfill({contentType:"text/html",body:"<main></main>"}));
  await page.goto("https://event.example.test/");
  await page.evaluate(()=>{
    window.calls=[];
    window.router={refresh(){}};
    window.props={
      creators:Array.from({length:61},(_,i)=>({id:"p"+i,label:"Person "+i})),
      initial:{id:"test", title:"Testevent", start_at:"2027-01-02T10:00:00Z", category:"live",
        status:"open", source:"agency", visibility_mode:"selected", allowed_profile_ids:["alt","p1"]},
    };
    window.update=async(id,payload,previous)=>{
      window.calls.push({payload,previous});
      if(window.calls.length===1) throw Error("offline");
      return {ok:true};
    };
  });
  await page.addScriptTag({content:bundle()});
  const button = name=>page.getByRole("button",{name});
  const title=page.locator('input[type="text"][required]');
  const submit=page.locator('button[type="submit"]');
  await title.fill("Bearbeiteter Titel");
  await button(/Inaktive aus/).click();
  // Nur die Auswahlknöpfe der Creator-Liste zählen (seit B2 melden auch die Umschaltknöpfe aria-pressed)
  assert.equal(await page.locator("li > button[aria-pressed]").count(),30);
  await button(/Mehr anzeigen/).click();
  await button(/Mehr anzeigen/).click();
  await button(/Person 60/).click();
  await submit.click();
  await page.getByText(/Speichern nicht bestätigt/).waitFor();
  assert.equal(await title.inputValue(),"Bearbeiteter Titel");
  assert.equal(await submit.isEnabled(),true);
  await submit.click();
  await page.getByText("Event aktualisiert.").waitFor();
  await page.evaluate(()=>{
    window.props={...window.props,initial:{...window.props.initial,status:"closed"}};
    window.renderForm();
  });
  await page.waitForFunction(()=>document.querySelector('option[value="closed"]')?.selected);
  assert.equal(await title.inputValue(),"Bearbeiteter Titel");
  await submit.click();
  const calls=await page.evaluate(()=>window.calls);
  assert.equal(calls.length,3);
  assert.deepEqual(calls[0].previous.allowed_profile_ids,["alt","p1"]);
  assert.deepEqual(calls[1].payload.allowed_profile_ids,["p1","p60"]);
  assert.deepEqual(calls[2].previous.allowed_profile_ids,["p1","p60"]);
  assert.equal(calls[2].previous.status,"closed");
  assert.equal(calls[2].payload.status,"closed");
  assert.deepEqual(errors,[]);
});
