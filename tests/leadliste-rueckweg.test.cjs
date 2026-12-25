// Quelltest: Fehler auf einer Folgeseite, ohne Browserzugriff auf echte Leads.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const src = fs.readFileSync(path.resolve(__dirname, "../vendor/zoe-ui/src/ui.js"), "utf8");
const part = (a, b) => src.slice(src.indexOf(a), src.indexOf(b, src.indexOf(a)));
const functions = part("function stopLeadRead(", "const TT=")
  + part("function leadSearchInvalid(", "function leadDetail(")
  + "\nfunction click(a){" + part("if(a==='leads-retry'", "if(a==='lead'&&") + "}";
async function scenario(page, mode) {
  const box = { innerHTML: "" }, requests = [];
  let timeout;
  const ctx = vm.createContext({
    leadQ: { market: "FR", search: "anna", page }, market: "FR", leadToken: 0,
    disposed: false, leadTimer: null, leadLimit: null, leadCtl: null, QUERY_LIMIT_MS: 30000,
    dialog: { open: true, className: "u7-leads", querySelector: () => box },
    btn: (a, label) => "[" + a + "]" + label, icon: a => "[" + a + "]",
    esc: String, ic: () => "", fmt: String, AbortController,
    setTimeout(cb) { timeout = cb; }, clearTimeout() {},
    api: { async leads({ page, market, search }) {
      requests.push([market, search, page]);
      if (requests.length === 1) {
        if (mode === "timeout") return new Promise(() => {});
        throw Error("offline");
      }
      return { items: [{ handle: "anna" }], page, total: 101, pageSize: 50 };
    } },
  });
  const result = vm.runInContext(functions + "\nloadLeads()", ctx);
  if (mode === "timeout") timeout();
  else await result;
  return { box, requests, click: a => ctx.click(a) };
}
for (const mode of ["error", "timeout"]) test("Lead-Folgeseite: Rückweg nach " + mode, async () => {
  const s = await scenario(2, mode);
  assert.match(s.box.innerHTML, /leads-retry/);
  assert.match(s.box.innerHTML, /leads-prev/);
  assert.doesNotMatch(s.box.innerHTML, /leads-next|Keine Treffer/);
  assert.equal(s.requests.length, 1);
  await s.click("leads-prev");
  assert.deepEqual(s.requests, [["FR", "anna", 2], ["FR", "anna", 1]]);
  assert.match(s.box.innerHTML, /@anna/);
  assert.doesNotMatch(s.box.innerHTML, /leads-retry/);
});
test("Lead-Startseite: nur erneuter Versuch, keine negative Seite", async () => {
  const s = await scenario(0, "error");
  assert.doesNotMatch(s.box.innerHTML, /leads-prev/);
  assert.match(s.box.innerHTML, /leads-retry/);
  await s.click("leads-retry");
  assert.deepEqual(s.requests, [["FR", "anna", 0], ["FR", "anna", 0]]);
});
