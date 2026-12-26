// node --test tests/supporter-watchlist-sprung.cjs · rein lokale Navigation und synthetische Layouts
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const { chromium } = require("playwright");

const read = file => fs.readFileSync(path.resolve(__dirname, "..", file), "utf8");
const scouting = read("app/portal/admin/scouting/page.tsx");
const link = read("vendor/zoe-ui/src/supporter.js").match(/href="([^"]+#supporter-watchlist)"/)[1];
const heading = scouting.match(/<section id="supporter-watchlist"[^]*?<h2[^>]*>([^<]+)<\/h2>/)[1];
test("Supporter-Verwaltung führt direkt zurück ins ZOE-Dashboard", () => {
  const section = scouting.split('id="supporter-watchlist"')[1].split("</section>")[0];
  assert.match(section, /<a href=\{ZOE_START\}[^>]*>[^]*?Zum ZOE-Dashboard[^]*?<\/a>/);
  assert.match(read("lib/zoe-ui/entry.ts"), /ZOE_START = "\/portal\/admin\/zoe\/heute"/);
});

const { outputText } = ts.transpileModule(read("app/portal/admin/scouting/WatchlistJump.tsx"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});

// Die Seite und die Überschrift treffen erst nach der nativen Fragmentnavigation ein.
async function mount(page) {
  await page.evaluate(({ heading, outputText }) => {
    document.querySelector("main").insertAdjacentHTML("beforeend",
      '<section id="supporter-watchlist"><h2></h2><input></section>');
    document.querySelector("h2").textContent = heading;
    const mod = {};
    new Function("exports", "require", outputText)(mod, () => ({
      useEffect(effect) { window.unmount = effect(); },
    }));
    mod.WatchlistJump();
  }, { heading, outputText });
}

const settle = page => page.evaluate(() => new Promise(resolve =>
  requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))));

async function visibleTitle(page) {
  await settle(page);
  const position = await page.evaluate(() => {
    const header = document.querySelector("header").getBoundingClientRect();
    const title = document.querySelector("h2").getBoundingClientRect();
    return { top: title.top, bottom: title.bottom, header: header.bottom, height: innerHeight };
  });
  assert.ok(position.top >= position.header + 4 && position.top < position.header + 48 &&
    position.bottom < position.height, JSON.stringify(position));
}

test("Gespeicherte Supporter – Direkteinstieg, ZOE-Link, mobile Kopfzeile und eigenes Scrollen", async t => {
  assert.match(scouting, /<WatchlistJump\s*\/>/);
  assert.match(read("components/PortalNav.tsx"), /<header className="[^"]*sticky top-0/);
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 320, height: 740 }, serviceWorkers: "block" });
  page.setDefaultTimeout(3000);
  const origin = "https://zoe.invalid";
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin || !route.request().isNavigationRequest()) return route.abort();
    return route.fulfill({ contentType: "text/html", body: url.pathname === "/"
      ? '<a href="' + link + '">Gespeicherte Supporter öffnen</a>'
      : `<!doctype html><style>
        body,h2{margin:0} header{position:sticky;top:0;height:112px;background:black;z-index:10}
        @media(max-width:400px){header{height:166px}}
        #treffer{height:1300px} section{height:1400px;padding:12px;scroll-margin-top:96px}
        </style><header class="sticky"></header><main><div id="treffer"></div></main>` });
  });
  await page.goto(origin);
  await page.goto(origin + link);
  assert.equal(await page.evaluate(() => scrollY), 0);
  await mount(page);
  await visibleTitle(page);
  // Erster Einstieg im selben Tab. Die Kopfzeile verdeckt nachträglich die
  // Überschrift, obwohl weder Kopfzeile noch main ihre Abmessungen ändern.
  await page.evaluate(() => {
    document.documentElement.style.overflowAnchor = "none";
    document.querySelector("header").style.height = "79px";
    document.querySelector("h2").style.lineHeight = "20px";
  });
  await visibleTitle(page);
  const uncovered = () => {
    const title = document.querySelector("h2");
    const box = title.getBoundingClientRect();
    return [1, box.height / 2, box.height - 1].every(dy =>
      document.elementFromPoint(box.left + 5, box.top + dy) === title);
  };
  const fullHeight = await page.evaluate(() => document.documentElement.scrollHeight);
  await page.evaluate(() => {
    document.querySelector("#treffer").style.height = "1259px";
    document.querySelector("section").style.height = "1441px";
  });
  assert.equal(await page.evaluate(() => document.documentElement.scrollHeight), fullHeight);
  await page.waitForFunction(uncovered);
  await visibleTitle(page);
  const restoredTop = await page.evaluate(() => {
    window.scrollBy(0, 41);
    return document.querySelector("h2").getBoundingClientRect().top;
  });
  assert.ok(Math.abs(restoredTop - 62) < 1, "Scroll-Restore muss den Titel unter den Kopf schieben");
  await page.waitForFunction(uncovered);
  await visibleTitle(page);
  await page.evaluate(() => {
    document.querySelector("header").style.height = "";
    window.scrollTo(0, 0);
    window.dispatchEvent(new Event("load"));
  });
  await visibleTitle(page);
  await page.setViewportSize({ width: 1152, height: 768 });
  await visibleTitle(page);
  await page.setViewportSize({ width: 320, height: 640 });
  await visibleTitle(page);
  await page.evaluate(() => {
    document.querySelector("header").style.height = "205px";
    document.querySelector("#treffer").style.height = "1650px";
    window.scrollTo(0, 0);
  });
  await visibleTitle(page);
  await page.keyboard.press("Home");
  await page.waitForFunction(() => scrollY === 0);
  await page.evaluate(() => { document.querySelector("header").style.height = "143px"; });
  await settle(page);
  assert.equal(await page.evaluate(() => scrollY), 0, "Eigenes Scrollen beibehalten");
  await page.evaluate(() => { location.hash = "treffer"; });
  await settle(page);
  assert.ok(await page.evaluate(() => scrollY < 400));
  await page.evaluate(() => { location.hash = "supporter-watchlist"; });
  await visibleTitle(page);
  await page.evaluate(() => {
    window.unmount();
    window.scrollTo(0, 0);
    window.dispatchEvent(new Event("resize"));
  });
  await settle(page);
  assert.equal(await page.evaluate(() => scrollY), 0);

  await page.goto(origin + "/portal/admin/scouting");
  await mount(page);
  await settle(page);
  assert.equal(await page.evaluate(() => scrollY), 0, "Ohne Zielfragment kein Sprung");
  await page.goto(origin);
  await page.getByRole("link").click();
  await page.waitForURL(origin + link);
  await mount(page);
  await visibleTitle(page);
  // Auch ohne Bedienung darf der Anker nach dem Einstieg nicht dauerhaft einrasten.
  await page.waitForTimeout(2600);
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    window.dispatchEvent(new Event("resize"));
  });
  await settle(page);
  assert.equal(await page.evaluate(() => scrollY), 0);
});
