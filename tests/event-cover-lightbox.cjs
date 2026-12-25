/* Offline mit lokalem Playwright und Chromium (optional CHROMIUM als ausführbare Datei). */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const { chromium } = require("playwright");

// Die echte Komponente und React lokal in den leeren Tab laden, ohne Entwicklungsserver.
function modules() {
  const sources = {};
  for (const [name, file] of Object.entries({
    react: "react", "react/jsx-runtime": "react-jsx-runtime", scheduler: "scheduler",
    "react-dom": "react-dom", "react-dom/client": "react-dom-client",
  })) {
    const dir = path.dirname(require.resolve(name));
    sources[name] = fs.readFileSync(path.join(dir, "cjs", file + ".production.js"), "utf8");
  }
  const fileName = path.join(__dirname, "../components/events/EventCoverLightbox.tsx");
  sources.lightbox = ts.transpileModule(fs.readFileSync(fileName, "utf8"), {
    fileName, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  return sources;
}

test("Eventbild: Name, Fokus, Tab, Rückgabe, Scrollschutz und Klickziele", async t => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(2500);
  await page.route("**/*", route => route.abort());
  await page.setContent('<body style="overflow: auto"><button id="outside">Davor</button><main></main><button>Danach</button></body>');
  await page.evaluate(sources => {
    const cache = {};
    function load(name) {
      if (!cache[name]) {
        cache[name] = {};
        new Function("exports", "require", sources[name])(cache[name], load);
      }
      return cache[name];
    }
    const root = load("react-dom/client").createRoot(document.querySelector("main"));
    const src = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"/>');
    const card = alt => load("react").createElement(load("lightbox").EventCoverLightbox, {src, alt, key: alt});
    root.render([card("Winterabend"), card(" ")]);
  }, modules());
  const triggers = page.getByRole("button", { name: "Bild groß öffnen" });
  const close = page.getByRole("button", { name: "Schließen" });
  const focused = button => button.evaluate(el => document.activeElement === el);
  for (const [index, action] of [[0, "Escape"], [1, "Enter"], [0, "button"], [1, "outside"]]) {
    const trigger = triggers.nth(index);
    await trigger.focus();
    await page.keyboard.press(index ? "Space" : "Enter");
    const modal = page.getByRole("dialog", { name: index ? "Eventbild in Vollansicht" : "Eventbild – Winterabend" });
    await modal.waitFor();
    assert.equal(await page.evaluate(() => document.body.style.overflow), "hidden");
    assert.ok(await focused(close));
    await page.locator("#outside").evaluate(el => el.focus());
    for (const key of ["Tab", "Shift+Tab"]) {
      await page.keyboard.press(key);
      assert.ok(await focused(close));
    }
    if (action === "button") await close.click();
    else if (action === "outside") {
      await modal.locator("img").click();
      assert.ok(await modal.isVisible());
      await modal.click({position: {x: 5, y: 5}});
    } else await page.keyboard.press(action);
    await modal.waitFor({state: "detached"});
    assert.ok(await focused(trigger));
    assert.equal(await page.evaluate(() => document.body.style.overflow), "auto");
  }
});
