// Komplettcheck 97 S1: Seiten aus der App übernehmen deren Hell/Dunkel-Wahl (zoe.color.v1),
// ohne die Website-Einstellung zu ändern; beim Verlassen gilt wieder der vorherige Zustand.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");

function load(stored, startClass) {
  const { outputText } = ts.transpileModule(fs.readFileSync("components/zoe-ui/ZoeColorScope.tsx", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } });
  const cls = new Set(startClass ? [startClass] : []);
  const root = { classList: { contains: c => cls.has(c), toggle: (c, on) => { on ? cls.add(c) : cls.delete(c); } }, style: { colorScheme: startClass || "" } };
  const listeners = {}; let observerCb = null; let cleanup = null; const store = { "zoe.color.v1": stored };
  const window = { localStorage: { getItem: k => store[k] ?? null }, addEventListener: (k, f) => { listeners[k] = f; }, removeEventListener: (k) => { delete listeners[k]; } };
  class MO { constructor(cb) { observerCb = cb; } observe() {} disconnect() { observerCb = null; } }
  const exp = {};
  new Function("exports", "require", "document", "window", "MutationObserver", outputText)(exp,
    n => n === "react" ? { useLayoutEffect: f => { cleanup = f(); } } : {}, { documentElement: root }, window, MO);
  exp.ZoeColorScope();
  return { cls, root, store, listeners, next: () => observerCb && observerCb(), cleanup: () => cleanup && cleanup() };
}

test("S1: App hell (zoe.color.v1=white) macht die dunkel gestartete Seite hell", () => {
  const s = load("white", "dark");
  assert.ok(s.cls.has("light") && !s.cls.has("dark"));
  assert.equal(s.root.style.colorScheme, "light");
});
test("S1: ohne Eintrag gilt wie in der App hell; dunkel bleibt dunkel", () => {
  assert.ok(load(null, "dark").cls.has("light"));
  const d = load("black", "dark");
  assert.ok(d.cls.has("dark") && !d.cls.has("light"));
});
test("S1: next-themes setzt dunkel zurück -> App-Modus bleibt; Wechsel in der Leiste wirkt sofort", () => {
  const s = load("white", "dark");
  s.cls.delete("light"); s.cls.add("dark"); s.next();
  assert.ok(s.cls.has("light") && !s.cls.has("dark"));
  s.store["zoe.color.v1"] = "black"; s.listeners["zoe-color"]();
  assert.ok(s.cls.has("dark") && !s.cls.has("light"));
});
test("S1: beim Verlassen gilt wieder die Website-Einstellung (keine dauerhafte Änderung)", () => {
  const s = load("white", "dark");
  s.cleanup();
  assert.ok(s.cls.has("dark") && !s.cls.has("light"));
  assert.equal(s.root.style.colorScheme, "dark");
});
test("S1: alle Scouting-Routen bekommen die Übernahme über das Layout", () => {
  const src = fs.readFileSync("app/portal/admin/scouting/layout.tsx", "utf8");
  assert.match(src, /<ZoeColorScope \/>/);
  assert.doesNotMatch(fs.readFileSync("components/zoe-ui/ZoeColorScope.tsx", "utf8"), /setTheme|localStorage\.setItem/, "Website-Einstellung wird nicht geschrieben");
});

test("Codex-P2: beim Verlassen gilt der AKTUELLE Website-Modus (auch nach Wechsel in einem anderen Tab)", () => {
  const s = load("white", "dark");
  s.store["theme"] = "light"; // Website-Modus inzwischen hell
  s.cleanup();
  assert.ok(s.cls.has("light") && !s.cls.has("dark"));
});
test("Codex-P2: siteMode liest next-themes nur und löst system über die Gerätevorgabe auf", () => {
  const { outputText } = ts.transpileModule(fs.readFileSync("components/zoe-ui/ZoeColorScope.tsx", "utf8"),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } });
  const exp = {}; new Function("exports", "require", outputText)(exp, () => ({ useLayoutEffect() {} }));
  assert.equal(exp.siteMode(() => "system", () => true), "dark");
  assert.equal(exp.siteMode(() => "system", () => false), "light");
  assert.equal(exp.siteMode(() => null, () => false), "dark", "Website-Standard dunkel");
  assert.equal(exp.siteMode(() => { throw new Error("gesperrt"); }, () => false), "dark");
  // Codex-P3: frühes Skript setzt die Klasse vor React
  const cls = new Set(["dark"]); const root = { classList: { remove: (...c) => c.forEach(x => cls.delete(x)), add: c => cls.add(c) }, style: {} };
  new Function("localStorage", "document", exp.EARLY_SCRIPT)({ getItem: () => "white" }, { documentElement: root });
  assert.ok(cls.has("light") && !cls.has("dark"));
  assert.match(fs.readFileSync("app/portal/admin/scouting/layout.tsx", "utf8"), /<script dangerouslySetInnerHTML=\{\{ __html: EARLY_SCRIPT \}\} \/>/);
});
