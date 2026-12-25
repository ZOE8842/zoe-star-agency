// node --test tests/service-formulare.cjs · Creator-Formulare mit isoliertem React und lokalen Antworten
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const { chromium } = require("playwright");
const root = path.resolve(__dirname, "..");
const read = file => fs.readFileSync(path.resolve(root, file), "utf8");
const forms = ["big-match/BigMatchForm", "phone-request/PhoneForm"].map(x => "app/portal/services/"+x+".tsx");

function source() {
  const modules = [];
  function add(name, code) {
    modules.push("reg["+JSON.stringify(name)+"]=function(exports,require){\n"+code+"\n};");
  }
  for (const [key, file] of Object.entries({react:"react/react", "react/jsx-runtime":"react/react-jsx-runtime",
    "react-dom":"react-dom/react-dom", client:"react-dom/react-dom-client", scheduler:"scheduler/scheduler"})) {
    const [pkg,name] = file.split("/");
    add(key, read(path.join(path.dirname(require.resolve(pkg+"/package.json")), "cjs", name+".production.js")));
  }
  for (const [name,fileName] of Object.entries({big:forms[0], phone:forms[1], "./options":"app/portal/services/big-match/options.ts",
    "@/lib/services/phone":"lib/services/phone.ts", "./berlin-slot":"lib/services/berlin-slot.ts",
    "@/lib/push/time":"lib/push/time.ts", "./rules":"lib/push/rules.ts"})) {
    add(name,ts.transpileModule(read(fileName),{fileName,compilerOptions:{
      module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022,
    }}).outputText);
  }
  add("@/lib/services/berlin-slot",'Object.assign(exports,require("./berlin-slot"))');
  add("@/lib/push/rules",'Object.assign(exports,require("./rules"))');
  add("next/navigation","exports.useRouter=()=>({refresh(){window.refreshes++}})");
  add("./actions",`exports.submitBigMatch=exports.submitPhoneRequest=async input=>{
    window.calls.push(input);return {ok:window.ok,error:"Anfrage abgelehnt."}
  }`);
  return `const reg={},cache={}; function req(k){if(cache[k])return cache[k];const e=cache[k]={};reg[k](e,req);return e}
    ${modules.join("\n")}
    window.calls=[];window.refreshes=0;window.ok=false;
    const h=req("react").createElement,root=req("client").createRoot(document.querySelector("main"));
    window.show=blocked=>root.render(h(req("react").Fragment,null,
      h(req("big").BigMatchForm,{blocked}),h(req("phone").PhoneForm,{channels:{},history:[]})));
    window.show(false);`;
}

test("Pflichtfelder, Tastaturfokus und Rückmeldung bei Big Match und Gesprächsanfrage", async t => {
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM || undefined});
  t.after(()=>browser.close());
  const page=await browser.newPage({serviceWorkers:"block"});
  page.setDefaultTimeout(4000);
  await page.route("**/*",route=>route.abort());
  await page.setContent("<main></main>");
  const css=await require("postcss")([require("tailwindcss")({content:forms.map(file=>({raw:read(file),extension:"tsx"})),
    theme:{extend:{colors:{champagne:"#C9A86A"}}}})]).process("@tailwind utilities;",{from:undefined});
  await page.addStyleTag({content:css.css});
  await page.addScriptTag({content:source()});
  const big=page.getByRole("form",{name:"Big Match anfragen"});
  const phone=page.getByRole("form",{name:/Wann dürfen/});
  await big.waitFor();
  const fields=page.locator("input,textarea,select");
  assert.equal(await fields.count(),13);
  assert.ok(await fields.evaluateAll(nodes=>nodes.every(el=>el.labels.length===1 && el.labels[0].htmlFor===el.id)));
  await page.keyboard.press("Tab");
  assert.equal(await big.getByLabel("Wunsch-Datum").evaluate(el=>el===document.activeElement && getComputedStyle(el).outlineWidth==="2px"),true);
  const send=big.getByRole("button");
  await send.click();
  assert.equal(await big.locator(":required:invalid").count(),2);
  assert.equal(await page.evaluate(()=>calls.length),0);
  await big.getByLabel(/Dein Level/).selectOption("Newcomer");
  await big.getByLabel(/Match-Art/).selectOption("Battle");
  await send.click();
  await big.getByRole("alert").waitFor();
  assert.equal(await big.getByLabel(/Match-Art/).inputValue(),"Battle");
  await page.evaluate(()=>window.ok=true);
  await send.click();
  await big.getByRole("status").filter({hasText:"gespeichert"}).waitFor();
  await page.evaluate(()=>window.show(true));
  await page.getByText(/Warteschlange voll/).waitFor();
  await page.getByRole("status").filter({hasText:"Big-Match-Anfrage wurde gespeichert"}).waitFor();

  const ask=phone.getByRole("button",{name:"Gespräch anfragen"});
  const status=phone.getByRole("status");
  assert.ok(await ask.isDisabled());
  assert.match(await status.innerText(),/Kontaktkanal/);
  const group=phone.getByRole("group",{name:/Kontaktkanal/});
  await group.getByRole("button",{name:"Telegram",pressed:false}).click();
  assert.equal(await group.getByRole("button",{pressed:true}).count(),1);
  assert.match(await status.innerText(),/erreichen/);
  await phone.getByLabel(/Erreichbar unter/).fill("@beispiel");
  assert.ok(await ask.isEnabled());
  await page.evaluate(()=>window.ok=false);
  await ask.click();
  await phone.getByRole("alert").waitFor();
  await page.evaluate(()=>window.ok=true);
  await ask.click();
  await status.filter({hasText:"gespeichert"}).waitFor();
  assert.equal(await phone.getByRole("alert").count(),0);
  assert.equal(await page.evaluate(()=>window.refreshes),2);
});
