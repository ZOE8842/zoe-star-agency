// Isoliertes React mit Playwright. Keine Anmeldung und keine echten Schreibaktionen.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const pw = require("playwright");

function bundle(profile = false) {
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
  const files = profile ? [
    ["ui", "app/portal/admin/scouting/[secUid]/ProfileForm.tsx"],
    ["@/lib/recruiting/status", "lib/recruiting/status.ts"],
  ] : [["ui", "app/portal/admin/scouting/client.tsx"]];
  for (const [name, fileName] of files) {
    add(name, ts.transpileModule(fs.readFileSync(path.resolve(__dirname, "..", fileName), "utf8"), {
      fileName, compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 }
    }).outputText);
  }
  add("next/navigation", "exports.useRouter=()=>window.router");
  add(profile ? "../actions" : "./actions", "Object.assign(exports,window.actions)");
  return "const cache={},reg={};function req(k){if(cache[k])return cache[k];const e=cache[k]={};reg[k](e,req);return e;}\n"+
    sources.join("\n")+
    "\nconst h=req('react').createElement, ui=req('ui'),root=req('client').createRoot(document.querySelector('main'));"+
    (profile ? "window.show=(version,note)=>root.render(h(ui.default,{creatorId:'example',status:'review',version,note}));show(3,'Start');" :
      "root.render(h('div',null,h(ui.SeenButton,{id:5}),h(ui.WatchlistPanel,{items:[]})));");
}

test("Akte: Der Speicherhinweis gehört zur übermittelten Fassung", async t => {
  const browser = await pw.chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
  t.after(() => browser.close());
  for (const editDuringSave of [true, false]) await t.test(editDuringSave ? "Eingabe beim Speichern" : "Eingabe nach Bestätigung", async () => {
    const page = await browser.newPage({ serviceWorkers: "block" });
    page.setDefaultTimeout(2500);
    await page.route("**/*", route => route.abort());
    await page.setContent("<main></main>");
    await page.evaluate(() => {
      window.router = { refresh() {} };
      window.actions = { saveRecruitProfile: input => new Promise(resolve => {
        window.sent = input;
        window.finish = () => resolve({ ok: true, version: 4, message: "Gespeichert." });
      }) };
    });
    await page.addScriptTag({ content: bundle(true) });
    const note = page.locator("#akte-note");
    const save = page.getByRole("button", { name: "Speichern", exact: true });
    await note.fill("Erster Entwurf");
    await save.click();
    await page.waitForFunction(() => window.sent?.expectedVersion === 3);
    if (editDuringSave) await note.fill("Neue Notiz");
    await page.evaluate(() => window.finish());
    await page.getByText("Entwurf auf Version 4").waitFor();
    if (!editDuringSave) {
      assert.equal(await page.getByRole("status").innerText(), "Gespeichert.");
      await note.fill("Neue Notiz");
    }
    assert.equal(await page.evaluate(() => window.sent.note), "Erster Entwurf");
    assert.equal(await note.inputValue(), "Neue Notiz");
    assert.match(await page.getByRole("status").innerText(), /noch nicht gespeichert/);
    const take = page.getByRole("button", { name: "Aktuellen Stand übernehmen" });
    assert.equal(await take.count(), 0, "Kein Zurücksetzen auf die alte Version 3");
    await page.evaluate(() => window.show(5, "Andere Sitzung"));
    await take.waitFor();
    assert.equal(await note.inputValue(), "Neue Notiz");
    assert.equal(await save.isDisabled(), true);
    await take.click();
    assert.equal(await note.inputValue(), "Andere Sitzung");
    assert.equal(await save.isEnabled(), true);
    await page.close();
  });
});

test("Scouting: Speichern bei Abbruch und zwischenzeitlicher Eingabe", async t => {
  const browser = await pw.chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
  t.after(() => browser.close());
  const page = await browser.newPage({ serviceWorkers: "block", viewport: { width: 360, height: 750 } });
  page.setDefaultTimeout(2500);
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.route("**/*", route => route.abort());
  await page.setContent("<main></main>");
  await page.evaluate(() => {
    window.refreshes = 0;
    window.router = { refresh: () => window.refreshes++ };
    window.calls = [];
    window.actions = {
      markAlertSeen: async () => {
        if (!window.retry) throw Error("synthetic transport error");
        return { ok: true, message: "OK" };
      },
      addWatch: input => new Promise(resolve => {
        window.calls.push(input);
        window.finish = () => resolve({ ok: true, message: "Gespeichert" });
      }),
    };
  });
  await page.addScriptTag({ content: bundle() });
  const uid = page.locator("#watch-secuid");
  const label = page.locator("#watch-label");
  const add = page.getByRole("button", { name: "Hinzufügen" });
  await t.test("Eine späte Bestätigung löscht keinen neuen Entwurf", async () => {
    await uid.fill("example1");
    await label.fill("Erster");
    await add.click();
    await page.waitForFunction(() => window.calls.length === 1);
    await uid.fill("example2");
    await label.fill("Zweiter");
    await page.evaluate(() => window.finish());
    await page.getByText("Gespeichert").waitFor();
    assert.equal(await uid.inputValue(), "example2");
    assert.equal(await label.inputValue(), "Zweiter");
    await add.click();
    await page.waitForFunction(() => window.calls.length === 2);
    await page.evaluate(() => window.finish());
    await page.waitForFunction(() => document.querySelector("#watch-secuid").value === "");
    assert.equal(await label.inputValue(), "");
    assert.deepEqual(await page.evaluate(() => window.calls.map(c=>c.supporterId)), ["example1","example2"]);
  });
  await t.test("Gesehen bleibt nach einem Verbindungsfehler wiederholbar", async () => {
    const seen = page.getByRole("button", { name: "Gesehen", exact: true });
    const before = await page.evaluate(() => window.refreshes);
    await seen.click();
    await page.waitForFunction(() => window.refreshes > 0 && (document.body.innerText.includes("erneut") || !document.querySelector("main button")));
    assert.deepEqual(errors, []);
    assert.ok(await uid.isVisible());
    await page.evaluate(() => { window.retry = true; });
    await seen.click();
    await page.waitForFunction(n => window.refreshes >= n + 2, before);
    assert.doesNotMatch(await page.locator("main").innerText(), /erneut/);
  });
});
