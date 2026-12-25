// Scout-Modus der gemeinsamen Oberflaeche (SCOUTRECHTE-0538, Vorgabe 9): nur LIVE-Scouting, Meine
// Auswahl, Ausgeblendet; kein Dashboard, keine eigenen Creator, keine Push-Planung, keine Supporter-
// Hinweise. Das Bundle wird hier im Speicher aus vendor/zoe-ui/src gebaut (gleiche Verkettung wie
// build.cjs), public/zoe-ui/zoe.js bleibt unberuehrt (Bundle und Cache baut 00).
// Aufruf: node --test tests/scout-modus.test.cjs
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm")
const dir = path.join(__dirname, "..", "vendor", "zoe-ui", "src")
const read = (f) => fs.readFileSync(path.join(dir, f), "utf8").replace(/\r\n/g, "\n")
const css = ["ui.css", "supporter.css", "design-1.1.css", "dashboard-1.4.css", "dashboard-u7.css", "creator-detail.css", "meine-creator.css", "theme.css"].map(read).join("\n")
const BUNDLE = '(()=>{\n"use strict";\n' + read("icons.js") + read("brand.js") + read("live-links.js") + "const styles=" + JSON.stringify(css) + ";\n" +
  read("creator-detail.js") + "\n" + read("ui.js") + "\n" + read("supporter.js") + "\n" + read("meine-creator.js") + "\n})();\n"
const tick = () => new Promise((r) => setImmediate(r))

function mount(opts) {
  const nodes = {}, loads = [], store = new Map(), path = []
  const localStorage = {getItem: (k) => store.get(k), setItem: (k, v) => store.set(k, v)}
  const win = {addEventListener() {}, removeEventListener() {}, dispatchEvent() {}, scrollTo() {}, sessionStorage: localStorage, location: {assign: (s) => path.push(s), pathname: "/portal/scout", hash: ""}}
  function node() { return {after() {}, classList: {toggle() {}, remove() {}}, dataset: {}, events: {}, querySelector: (k) => nodes[k] ??= node(), querySelectorAll: () => [], contains: () => true, addEventListener(k, f) { this.events[k] = f }, removeEventListener() {}, setAttribute(k, v) { this[k] = v }, showModal() { this.open = true }, close() { this.open = false }} }
  const root = node()
  const ctx = {window: win, localStorage, AbortController, Event, setInterval: () => 1, setTimeout: () => 1, clearInterval() {}, clearTimeout() {}, console}
  vm.runInNewContext(BUNDLE, ctx)
  const app = win.ZoeUI.mount({shadowRoot: root}, {query: (q) => new Promise((resolve, reject) => loads.push({...q, resolve, reject})), decide() { throw Error("test") }}, {market: "DE", ...opts})
  const click = (a) => root.events.click({target: {closest: (s) => s === "[data-a]" ? {dataset: {a}, closest: () => null} : null}})
  const resolve = async () => { loads.at(-1).resolve({counts: {live: 1, own: 0, master: 1, watch: 3, mine: 0, hidden: 0, off: 0}, total: 0, items: [], summary: {asOf: "10:00"}, feedOK: true}); await tick() }
  return {app, click, nodes, loads, resolve, path}
}

test("Scout-Modus: Seitenleiste nur mit den drei Scout-Ansichten, keine Glocke", async () => {
  const {app, nodes, resolve, loads} = mount({start: "today", scout: true})
  assert.equal(loads.at(-1).view, "live")                      // Start "today" wird zu "live"
  await resolve()
  const aside = nodes.aside.innerHTML
  for (const v of ["live", "mine", "hidden"]) assert.match(aside, new RegExp(`data-a="go-${v}"|data-v="${v}"|${v}`))
  assert.doesNotMatch(aside, /Dashboard|Meine Creator|Push-Planung|Deaktiviert/)
  assert.match(aside, /Scout/)
  assert.doesNotMatch(nodes.header.innerHTML, /data-a="bell"|data-a="alerts"/)
  assert.doesNotMatch(nodes["#body"].innerHTML + nodes.header.innerHTML, /data-a="watch"/)
  app.destroy()
})

test("Scout-Modus: Menue und Ansichtswechsel bleiben in den Scout-Ansichten", async () => {
  const {app, click, nodes, resolve, loads} = mount({start: "live", scout: true})
  await resolve()
  click("more")
  assert.doesNotMatch(nodes.dialog.innerHTML, /go-today|go-own|go-push|go-off|Finanzen/)
  assert.match(nodes.dialog.innerHTML, /go-mine/)
  click("close")
  for (const v of ["today", "own", "push", "off", "master"]) {
    const before = loads.length
    click("go-" + v)
    if (loads.length > before) { assert.equal(loads.at(-1).view, "live", v); await resolve() }
  }
  click("go-mine"); assert.equal(loads.at(-1).view, "mine"); await resolve()
  click("go-hidden"); assert.equal(loads.at(-1).view, "hidden")
  app.destroy()
})

test("Admin-Modus unveraendert: Dashboard, Meine Creator und Deaktiviert vorhanden", async () => {
  const {app, nodes, resolve} = mount({start: "live"})
  await resolve()
  assert.match(nodes.aside.innerHTML, /Dashboard/)
  assert.match(nodes.aside.innerHTML, /Meine Creator/)
  assert.match(nodes.aside.innerHTML, /Deaktiviert/)
  app.destroy()
})

test("Scout-Seite und Aktionen pruefen requireScout und nutzen nur den Scout-Lesepfad", () => {
  const src = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8")
  const actions = src("app/portal/scout/actions.ts")
  assert.equal((actions.match(/await requireScout\(\)/g) || []).length, 2)        // jede Aktion prueft erneut
  assert.doesNotMatch(actions, /\.from\(|requireAdmin|portal_is_allowed_admin|SERVICE_ROLE|zoeQueryData|loadLiveData/)
  assert.match(actions, /view: z\.enum\(SCOUT_VIEWS\)/)                           // nur Scout-Ansichten
  assert.match(actions, /const room = p\?\.eligible === "free" \? p\.videoKey : undefined;/)   // Raum nie aus dem Browser
  const page = src("app/portal/scout/page.tsx")
  assert.match(page, /await requireScout\(\)/)
  const shell = src("components/zoe-ui/ZoeScout.tsx")
  assert.doesNotMatch(shell, /zoeQuery|zoeDecide|zoeAdminGlobal|links=|leads/)
  assert.match(shell, /<ZoeOverlay adapter=\{adapter\} start="live" market=\{market\} scout \/>/)
})

test("Pruefer-Runde: kein Gruen fuer eigene Ausblendung, Admin-Cookie im Scout-Modus ignoriert, MFA-Neustart", () => {
  const src = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8")
  assert.match(src("app/portal/scout/actions.ts"), /if \(state === "mine" && p\?\.hidden === true\) return/)
  assert.match(src("vendor/zoe-ui/src/ui.js"), /if\(!api\.demo&&!SCOUT\)\{/)
  const f = src("app/portal/profile/security/zweiter-faktor/ZweiterFaktorForm.tsx")
  assert.ok(f.indexOf("unenroll") > 0 && f.indexOf("unenroll") < f.indexOf("mfa.enroll("))
})
