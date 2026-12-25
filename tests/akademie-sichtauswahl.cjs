// Isolierte Akademietabelle mit React. Keine Serveraktionen und kein Versand.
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
  for (const [name, fileName] of [
    ["ui","components/planung/AkademieTabelle.tsx"],
    ["@/lib/akademie/tabelle","lib/akademie/tabelle.ts"],
    ["@/lib/akademie/senden","lib/akademie/senden.ts"],
  ]) {
    add(name, ts.transpileModule(fs.readFileSync(path.resolve(__dirname, "..", fileName), "utf8"), {
      fileName, compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 }
    }).outputText);
  }
  add("./AkademieTabelle.module.css", "exports.default={}");
  add("@/app/portal/admin/akademie/actions", "exports.schulungSendenAction=()=>{throw Error('unerwarteter Aufruf')}");
  return "const cache={},reg={};function req(k){if(cache[k])return cache[k];const e=cache[k]={};reg[k](e,req);return e;}\n"+
    sources.join("\n")+
    "\nreq('client').createRoot(document.querySelector('main')).render(req('react').createElement(req('ui').AkademieTabelle,window.props));";
}

test("Akademie: Vorauswahl, Suche und sichtbare Empfaenger", async t => {
  const browser = await pw.chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
  t.after(() => browser.close());
  const page = await browser.newPage({ serviceWorkers: "block", viewport: {width: 360, height: 800} });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.setDefaultTimeout(2500);
  await page.route("**/*", route => route.abort());
  await page.setContent("<main></main>");
  await page.evaluate(() => {
    const row = (market, handle) => ({ key: market+":"+handle, market, handle, gruppe:"Test", done:0, total:1,
      doneIds:[], next:"A1", nextTitle:"Einleitung", zustand:"faellig", lang:market, auswaehlbar:true, hinweis:"" });
    window.props = { rows:[row("DE","alpha"),row("FR","beta"),row("FR","gamma")], initialMarket:"FR",
      stand:"Test", versand:{verbunden:true, belegt:[], auftraege:[]}, sendenMoeglich:true };
  });
  await page.addScriptTag({ content: bundle() });
  const search = page.getByRole("searchbox");
  await search.waitFor();
  assert.deepEqual(errors, []);
  const all = page.getByRole("button", { name: /heute fälligen/i });
  const checked = page.locator("tbody input:checked");
  await all.click();
  assert.equal(await checked.count(), 2);
  assert.doesNotMatch(await page.locator("tbody").innerText(), /alpha/);
  await search.fill("beta");
  assert.match(await all.innerText(), /\(1\)/);
  await all.click();
  await page.getByRole("button", { name: "Senden (1)", exact: true }).click();
  const dialog = page.getByRole("dialog");
  assert.match(await dialog.innerText(), /beta/);
  assert.doesNotMatch(await dialog.innerText(), /alpha|gamma/);
  await dialog.getByRole("button", { name: "Abbrechen" }).click();
  await search.fill("");
  assert.equal(await checked.count(), 1);
  await search.fill("gamma");
  await search.fill("");
  assert.equal(await checked.count(), 0);
  await all.click();
  await page.getByRole("combobox", { name: "Markt", exact: true }).selectOption("DE");
  assert.equal(await checked.count(), 0);
  assert.match(await page.locator("tbody").innerText(), /alpha/);
  assert.doesNotMatch(await page.locator("tbody").innerText(), /beta|gamma/);
  assert.deepEqual(errors, []);
});

test("Akademie Nr. 58: Marktgröße, leerer Markt und erfolglose Suche", async t => {
  const browser = await pw.chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
  t.after(() => browser.close());
  const page = await browser.newPage({ serviceWorkers: "block", viewport: {width: 360, height: 800} });
  page.setDefaultTimeout(3000);
  await page.route("**/*", route => route.abort());
  await page.setContent("<main></main>");
  await page.evaluate(() => {
    window.props = {
      rows: ["alpha", "gamma"].map(handle => ({
        key: "DE:" + handle, market: "DE", handle, gruppe: "Test", done: 0, total: 1,
        doneIds: [], next: "A1", nextTitle: "Einleitung", zustand: "faellig", lang: "DE",
        auswaehlbar: true, hinweis: ""
      })),
      initialMarket: "FR", stand: "Test", versand: { verbunden: false }, sendenMoeglich: false
    };
  });
  await page.addScriptTag({ content: bundle() });
  const count = page.locator("p[aria-live=polite]");
  const market = page.getByRole("combobox", { name: "Markt", exact: true });
  const search = page.getByRole("searchbox");
  assert.match(await count.innerText(), /^0 von 0 /);
  await page.getByText("Für diesen Markt sind keine Streamer vorhanden.", { exact: true }).waitFor();
  await search.fill("alpha");
  await page.getByText("Für diesen Markt sind keine Streamer vorhanden.", { exact: true }).waitFor();
  await market.selectOption("DE");
  await page.getByText(/^1 von 2 Streamern/).waitFor();
  await search.fill("nichts");
  await page.getByText(/Kein Streamer passt zu „nichts“/).waitFor();
  assert.match(await count.innerText(), /^0 von 2 /);
  await market.selectOption("alle");
  await search.fill("");
  await page.getByText(/^2 von 2 Streamern/).waitFor();
});
