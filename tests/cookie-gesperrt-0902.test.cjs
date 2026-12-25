// Nr. 37 (KLASSIKSPEICHER-0902): gesperrter Cookie-Zugriff (Sandbox-iframe, Browser-Richtlinie) darf keine
// Folgeschritte abreißen. Jede Stelle wird mit einem document.cookie geprüft, dessen Getter und Setter werfen.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");

// Gesperrter Zugriff: Lesen und Schreiben werfen wie in einem Sandbox-iframe
const blocked = () => ({
  get cookie() { throw new Error("SecurityError: cookies gesperrt"); },
  set cookie(_) { throw new Error("SecurityError: cookies gesperrt"); },
  documentElement: { getAttribute: () => "de" },
});
// Normaler Speicher (zum Vergleich: Verhalten bleibt gleich)
const jar = (initial = "") => {
  const store = new Map(initial.split(/;\s*/).filter(Boolean).map(kv => kv.split("=")));
  return {
    get cookie() { return [...store].map(([k, v]) => k + "=" + v).join("; "); },
    set cookie(v) { const [kv] = v.split(";"); const [k, val] = kv.split("="); store.set(k.trim(), val); },
    documentElement: { getAttribute: () => "de" },
  };
};
// Lesen erlaubt, Schreiben wirft (Codex-P3: Schreib-catch eigens prüfen)
const writeBlocked = () => ({ get cookie() { return ""; }, set cookie(_) { throw new Error("SecurityError"); }, documentElement: { getAttribute: () => "de" } });
// Speicher, der Schreiben still ignoriert (Cookies aus, ohne Ausnahme)
const ignoring = () => ({ get cookie() { return ""; }, set cookie(_) {}, documentElement: { getAttribute: () => "de" } });

// Lädt eine TSX-Datei mit einfachen Ersatzmodulen; Hooks laufen sofort.
function load(file, { doc, mods = {}, pathname = "/x", fetchCalls = [], listeners = [] } = {}) {
  const { outputText } = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  });
  const noop = new Proxy(function () {}, { get: (_t, k) => (k === "__esModule" ? false : noop), apply: () => undefined });
  const react = {
    useEffect: fn => { fn(); }, useMemo: fn => fn(), useCallback: fn => fn, useRef: v => ({ current: v ?? null }),
    useState: v => [typeof v === "function" ? v() : v, x => { react.states.push(x); react.sets.push({ init: v, x }); }], states: [], sets: [],
  };
  const base = {
    react,
    "react/jsx-runtime": { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }), Fragment: "F" },
    "next/navigation": { usePathname: () => pathname, useRouter: () => ({ refresh() {} }) },
  };
  const req = name => (name in mods ? mods[name] : name in base ? base[name] : noop);
  const window = {
    location: { protocol: "https:", search: "" },
    addEventListener: (k) => listeners.push(k), removeEventListener() {}, dispatchEvent() {},
  };
  const fetch = (...a) => { fetchCalls.push(a); return Promise.resolve({}); };
  const exp = {};
  new Function("exports", "require", "document", "window", "fetch", "localStorage", outputText)(
    exp, req, doc, window, fetch, { getItem: () => null, setItem() {} });
  return { exp, react };
}

// --- ZoeAdmin und ScoutPanel: rememberMarket ---------------------------------------------------
for (const [file, render] of [
  ["components/zoe-ui/ZoeAdmin.tsx", e => e.ZoeAdmin({ start: "today", market: "DE" })],
  ["components/scout/ScoutPanel.tsx", e => e.ScoutPanel({ queryAction: async () => ({}), market: "DE" })],
]) {
  test(`Nr. 37: ${file} merkt das Land auch bei gesperrtem Cookie für die Login-Seite`, () => {
    const regions = [];
    const brand = { regionCookie: (m) => "zoe_admin_region=" + m + "; path=/portal/admin", rememberRegion: m => regions.push(m) };
    const { exp } = load(file, { doc: blocked(), mods: { "@/lib/zoe-ui/brand": brand } });
    const el = render(exp);
    assert.equal(typeof el.props.onMarket, "function");
    assert.doesNotThrow(() => el.props.onMarket("FR"));
    assert.deepEqual(regions, ["FR"], "rememberRegion läuft trotz Schreibfehler");
  });
  test(`Nr. 37: ${file} schreibt das Cookie wie bisher, wenn es erlaubt ist`, () => {
    const regions = [], doc = jar();
    const brand = { regionCookie: (m) => "zoe_admin_region=" + m + "; path=/portal/admin", rememberRegion: m => regions.push(m) };
    const { exp } = load(file, { doc, mods: { "@/lib/zoe-ui/brand": brand } });
    render(exp).props.onMarket("FR");
    assert.match(doc.cookie, /zoe_admin_region=FR/);
    assert.deepEqual(regions, ["FR"]);
  });
}

// Ersatzmodule und Woche für PlanungStart (nur Anzeige, keine Logik)
const DAYS = ["Mo","Di","Mi","Do","Fr","Sa","So"];
const planMods = { "./guide": { guide: { DE: { days: DAYS, tips: [], prepare: [] }, FR: { days: DAYS, tips: [], prepare: [] } } },
  "./PushFields": { dateLabel: () => "01.01.2027", emptyWeek: () => [], PushFields: () => null } };
const WEEK = { start: "2027-01-04", dates: ["a","b","c","d","e"], sunday: "s", deadline: "d", closed: false };

// --- PlanungStart: Listener auch bei gesperrtem Cookie, Land dann unbekannt ----------------------
test("Nr. 37: PlanungStart meldet den zoe-color-Listener auch bei gesperrtem Cookie an, Land bleibt unbekannt", () => {
  const listeners = [];
  const { exp, react } = load("components/planung/PlanungStart.tsx", {
    doc: blocked(), listeners, mods: planMods,
  });
  assert.doesNotThrow(() => exp.PlanungStart({ week: WEEK, issue: "ready" }));
  assert.ok(listeners.includes("zoe-color"), "Listener angemeldet");
  // MARKT-0806: ein nicht lesbares Cookie gilt nie als Wahl (weder FR noch DE)
  // fr ist der einzige Zustand mit Startwert null
  assert.ok(!react.sets.some(s => s.init === null), "kein geratenes Land");
});
test("Nr. 37: PlanungStart liest FR wie bisher, wenn das Cookie lesbar ist", () => {
  const { exp, react } = load("components/planung/PlanungStart.tsx", {
    doc: jar("zoe_admin_region=FR"), mods: planMods,
  });
  exp.PlanungStart({ week: WEEK, issue: "ready" });
  assert.ok(react.sets.some(s => s.init === null && s.x === true));
});

// --- Analytics: ohne Cookie keine erfundene Sitzung, also kein Tracking ---------------------------
for (const [file, render, pathname] of [
  ["components/analytics/PortalAnalyticsTracker.tsx", e => e.PortalAnalyticsTracker({}), "/portal/x"],
  ["components/analytics/PublicAnalyticsTracker.tsx", e => e.PublicAnalyticsTracker(), "/agency"],
]) {
  test(`Nr. 37: ${file} sendet bei gesperrtem Cookie nichts und wirft nicht`, () => {
    const fetchCalls = [];
    const { exp } = load(file, { doc: blocked(), fetchCalls, pathname });
    assert.doesNotThrow(() => render(exp));
    assert.equal(fetchCalls.length, 0, "lieber kein Tracking als eine Sitzung pro Aufruf");
  });
  test(`Nr. 37: ${file} sendet nichts, wenn nur das Schreiben gesperrt ist`, () => {
    const fetchCalls = [];
    const { exp } = load(file, { doc: writeBlocked(), fetchCalls, pathname });
    assert.doesNotThrow(() => render(exp));
    assert.equal(fetchCalls.length, 0);
  });
  test(`Nr. 37: ${file} sendet nichts, wenn das Cookie still nicht gespeichert wird`, () => {
    const fetchCalls = [];
    const { exp } = load(file, { doc: ignoring(), fetchCalls, pathname });
    render(exp); render(exp);
    assert.equal(fetchCalls.length, 0, "keine neue Sitzungs-ID bei jedem Aufruf");
  });
  test(`Nr. 37: ${file} nutzt dieselbe Sitzung bei erlaubtem Cookie`, () => {
    const fetchCalls = [], doc = jar();
    const { exp } = load(file, { doc, fetchCalls, pathname });
    render(exp); render(exp);
    const ids = fetchCalls.map(([, o]) => JSON.parse(o.body).session_id);
    assert.ok(ids.length >= 2 && ids[0] && ids.every(i => i === ids[0]));
    assert.match(doc.cookie, new RegExp("zoe_session_id=" + ids[0]));
  });
}

// --- LanguageSwitch: Lesefehler gilt als kein Cookie, Rückfall html lang ---------------------------
test("Nr. 37: LanguageSwitch wirft bei gesperrtem Cookie nicht und fällt auf html lang zurück", () => {
  const mods = { "@/lib/i18n/config": { AVAILABLE_LOCALES: ["de", "fr"], LOCALES: ["de", "fr"], LOCALE_LABELS: {}, LOCALE_SHORT: {}, DEFAULT_LOCALE: "de" } };
  const doc = blocked(); doc.documentElement = { getAttribute: () => "fr" };
  const { exp, react } = load("components/LanguageSwitch.tsx", { doc, mods });
  const el = exp.LanguageSwitch({});
  assert.doesNotThrow(() => el.type(el.props));
  assert.ok(react.states.includes("fr"));
});
