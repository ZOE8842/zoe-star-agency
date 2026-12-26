// B11 (TEAMCHECK-2240): Löschknopf des Events im echten Browser (lokales Chromium, ohne Netz oder Anmeldung).
// Prüft Doppelklick auf derselben Stelle, wiederholtes Enter, Tab + Enter innerhalb der Sperrzeit und den Fokus.
// Separat starten: node --test tests/event-loeschen.cjs (Playwright über NODE_PATH, Chromium über CHROMIUM).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const pw = require("playwright");

function bundle() {
  const sources = [];
  const add = (name, js) => sources.push("reg[" + JSON.stringify(name) + "]=function(exports,require){\n" + js + "\n};");
  for (const [name, pkg, file] of [
    ["react", "react", "react"], ["react/jsx-runtime", "react", "react-jsx-runtime"],
    ["react-dom", "react-dom", "react-dom"], ["client", "react-dom", "react-dom-client"],
    ["scheduler", "scheduler", "scheduler"],
  ]) {
    const dir = path.dirname(require.resolve(pkg + "/package.json"));
    add(name, fs.readFileSync(path.join(dir, "cjs", file + ".production.js"), "utf8"));
  }
  const fileName = "app/portal/admin/events/[id]/DeleteEventButton.tsx";
  add("knopf", ts.transpileModule(fs.readFileSync(path.resolve(__dirname, "..", fileName), "utf8"), {
    fileName, compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  }).outputText);
  add("next/navigation", "exports.useRouter=()=>window.router");
  add("../actions", "exports.adminDeleteEvent=(...a)=>window.loeschen(...a)");
  return "const cache={},reg={};function req(k){if(cache[k])return cache[k];const e=cache[k]={};reg[k](e,req);return e;}\n" +
    sources.join("\n") + "\nconst root=req('client').createRoot(document.querySelector('main'));" +
    "root.render(req('react').createElement(req('knopf').DeleteEventButton,{eventId:'e1',title:'Sommerfest',returnTo:'/zurueck'}));";
}

test("Löschen: Doppelklick, wiederholtes Enter und schnelles Tab + Enter löschen nie", async t => {
  const engine = process.env.ZOE_ENGINE === "webkit" ? "webkit" : "chromium";
  const browser = await pw[engine].launch(engine === "chromium" ? { executablePath: process.env.CHROMIUM || undefined } : {});
  t.after(() => browser.close());
  const page = await browser.newPage({ serviceWorkers: "block", viewport: { width: 320, height: 640 } });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.route("**/*", route => route.fulfill({ contentType: "text/html", body: "<main></main>" }));
  await page.goto("https://event.example.test/");
  await page.evaluate(() => {
    window.aufrufe = []; window.wege = [];
    window.router = { push: r => window.wege.push(r), refresh() {} };
    window.loeschen = async id => { window.aufrufe.push(id); return { ok: true }; };
  });
  await page.addScriptTag({ content: bundle() });
  const start = page.getByRole("button", { name: "Event löschen" });
  const endgueltig = page.getByRole("button", { name: "Endgültig löschen" });
  const abbrechen = page.getByRole("button", { name: "Abbrechen" });
  const aufrufe = () => page.evaluate(() => window.aufrufe.length);

  // 1) Doppelklick auf dieselbe Stelle
  const box = await start.boundingBox();
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
  await endgueltig.waitFor();
  assert.equal(await aufrufe(), 0);
  // Der zweite Klick trifft den Fragetext (kein Knopf); der Browser nimmt dabei den Fokus weg, gelöscht wird nichts
  assert.equal(await endgueltig.getAttribute("aria-disabled"), "true");
  await abbrechen.click();
  await start.waitFor();
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Event löschen");
  // Einfacher Klick: Fokus auf dem sicheren Knopf „Abbrechen“
  await start.click();
  await endgueltig.waitFor();
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Abbrechen");
  await abbrechen.click();
  await start.waitFor();

  // 2) Enter mehrfach schnell hintereinander auf „Event löschen“
  await start.focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press("Enter", { delay: 10 });
  assert.equal(await aufrufe(), 0);

  // 3) Rückfrage offen, sofort Tab + Enter auf „Endgültig löschen“ (innerhalb der Sperrzeit)
  if (!(await endgueltig.count())) { await start.focus(); await page.keyboard.press("Enter"); }
  await endgueltig.waitFor();
  await abbrechen.focus();
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Endgültig löschen");
  await page.keyboard.press("Enter");
  assert.equal(await aufrufe(), 0);

  // 4) Nach der Sperrzeit löscht ein bewusster Klick genau einmal und navigiert zurück
  await page.waitForFunction(() => [...document.querySelectorAll("button")]
    .find(b => b.textContent === "Endgültig löschen")?.getAttribute("aria-disabled") === "false");
  await endgueltig.click();
  await page.waitForFunction(() => window.wege.length === 1);
  assert.equal(await aufrufe(), 1);
  assert.deepEqual(await page.evaluate(() => window.wege), ["/zurueck"]);
  assert.deepEqual(errors, []);
});
