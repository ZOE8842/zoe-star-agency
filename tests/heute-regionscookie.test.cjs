const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const path = "app/portal/admin/heute/RegionMemory.tsx";
const { outputText } = ts.transpileModule(fs.readFileSync(path, "utf8"), {
  fileName: path, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
});
function render(region, document) {
  const mod = {};
  new Function("exports","require","document",outputText)(mod, () => ({useEffect: fn => fn()}), document);
  return mod.RegionMemory({ region });
}

test("Heute bleibt bei gesperrtem Regionscookie benutzbar", () => {
  let attempts = 0;
  const blocked = {set cookie(_) { attempts++; throw new Error("gesperrt"); }};
  assert.equal(render("FR", blocked), null);
  assert.equal(attempts, 1);
});
test("Heute merkt sich nur den gewaehlten Markt im Adminpfad", () => {
  const writes = [];
  const doc = {set cookie(value) { writes.push(value); }};
  for (const region of ["FR", "DE"]) render(region, doc);
  assert.deepEqual(writes, ["FR","DE"].map(m =>
    "zoe_admin_region=" + m + "; path=/portal/admin; max-age=31536000; samesite=lax; secure"));
});
