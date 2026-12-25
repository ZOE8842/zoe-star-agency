// node --test tests/profil-labels.cjs • Browser ohne Netz und ohne echte Sitzung
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const { chromium } = require("playwright");

const fileName = path.resolve(__dirname, "../app/portal/profile/ProfileForm.tsx");
const raw = fs.readFileSync(fileName, "utf8");

function script() {
  const sources = {};
  for (const [module, file] of Object.entries({
    react: "react", "react/jsx-runtime": "react-jsx-runtime", scheduler: "scheduler",
    "react-dom": "react-dom", "react-dom/client": "react-dom-client",
  })) {
    const dir = path.dirname(require.resolve(module.split("/")[0] + "/package.json"));
    sources[module] = fs.readFileSync(path.join(dir, "cjs", file + ".production.js"), "utf8");
  }
  sources.profile = ts.transpileModule(raw, { fileName, compilerOptions: {
    module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022,
  }}).outputText;
  return `
    const cache = {
      "next/navigation": { useRouter: () => ({refresh(){}}) },
      "@/lib/supabase/client": { createClient() { window.calls++; throw Error("offline"); } },
    };
    window.calls = 0;
    const sources = ${JSON.stringify(sources)};
    function load(key) {
      if (cache[key]) return cache[key];
      const out = cache[key] = {};
      new Function("exports", "require", sources[key])(out, load);
      return out;
    }
    const profile = { id:"test", display_name:"Probe", tiktok_username:"probe" };
    load("react-dom/client").createRoot(document.querySelector("main")).render(
      load("react").createElement(load("profile").ProfileForm, { profile })
    );
  `;
}

test("Profil bei 320 px – zehn Labels, Tastaturfolge, Fokus und lesbare Fehler", async t => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 320, height: 640 }, serviceWorkers: "block" });
  page.setDefaultTimeout(4000);
  await page.route("**/*", route => route.abort());
  await page.setContent("<main></main>");
  const config = require("tailwindcss/loadConfig")(path.resolve(__dirname, "../tailwind.config.ts"));
  const css = await require("postcss")([require("tailwindcss")({
    ...config, content: [{ raw, extension: "tsx" }],
  })]).process(fs.readFileSync(path.resolve(__dirname, "../styles/globals.css"), "utf8"), { from: undefined });
  await page.addStyleTag({ content: css.css });
  await page.addScriptTag({ content: script() });
  const form = page.getByRole("form", { name: "Profil bearbeiten" });
  await form.waitFor();
  const names = ["Anzeigename (Pflichtfeld)", "TikTok-Name (Pflichtfeld)", "Land", "Sprache",
    "Bio (optional, max 300 Zeichen)", "Telegram-Username", "WhatsApp-Nummer", "Instagram-Username",
    "Geburtstag – Tag", "Geburtstag – Monat"];
  const fields = form.locator("input, textarea, select");
  assert.deepEqual(await fields.evaluateAll(nodes => nodes.map(el =>
    el.id && el.labels.length === 1 && el.labels[0].htmlFor === el.id && el.labels[0].control === el
      ? el.labels[0].innerText : null)), names);
  const send = form.getByRole("button", { name: /Profil speichern/i });
  for (const control of [...names.map(name => form.getByLabel(name, { exact: true })), send]) {
    await page.keyboard.press("Tab");
    assert.ok(await control.evaluate(el => el === document.activeElement));
    await page.waitForFunction(el => getComputedStyle(el).outlineWidth === "2px", await control.elementHandle());
  }
  async function checkError(control, message) {
    await send.press("Enter");
    await form.getByRole("alert").waitFor({ state: "attached" });
    assert.ok(await control.evaluate(el => el === document.activeElement && el.getAttribute("aria-invalid") === "true"));
    const hint = await control.evaluate(el => document.getElementById(el.getAttribute("aria-describedby")).innerText);
    assert.match(hint, message);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
    assert.equal(await page.evaluate(() => window.calls), 0);
  }
  const phone = form.getByLabel("WhatsApp-Nummer");
  await phone.fill("x");
  await checkError(phone, /WhatsApp/);
  await phone.fill("");
  const day = form.getByLabel("Geburtstag – Tag");
  const month = form.getByLabel("Geburtstag – Monat");
  await day.selectOption("30");
  await checkError(month, /Tag und Monat/);
  await month.selectOption("2");
  await checkError(day, /Geburtstag/);
  await day.selectOption("29");
  assert.equal(await form.locator('[aria-invalid="true"]').count(), 0);
  await send.press("Enter");
  const error = form.getByRole("alert");
  await error.waitFor();
  assert.match(await error.innerText(), /Speichern nicht bestätigt/);
  assert.ok(await error.evaluate(el => el === document.activeElement));
  for (const [theme, ink] of [["dark", "rgb(244, 241, 231)"], ["light", "rgb(10, 10, 10)"]]) {
    await page.evaluate(value => { document.documentElement.className = value; }, theme);
    assert.equal(await error.evaluate(el => getComputedStyle(el).color), ink);
    assert.equal(await error.evaluate(el => getComputedStyle(el).outlineColor), ink);
  }
  assert.equal(await page.evaluate(() => window.calls), 1);
});
