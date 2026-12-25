const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const root = path.join(__dirname, "..");
const ts = require("typescript");
const loader = require("jiti")(__filename);
const files = loader(path.join(root, "lib/services/content-file.ts"));
const image = "me/00000000-0000-4000-8000-000000000001.jpg";
function localModule(file, deps) {
  const fileName = path.join(root, file);
  const { outputText } = ts.transpileModule(require("node:fs").readFileSync(fileName, "utf8"), {
    fileName, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const out = {};
  const modules = { "@/lib/services/content-file": files, ...deps };
  new Function("exports", "require", outputText)(out, k => { assert.ok(k in modules, k); return modules[k]; });
  return out;
}
function fakeDb(fetch) {
  return require("@supabase/supabase-js").createClient("https://local.invalid", "fixture", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch },
  });
}
module.exports = { files, image, test, assert, localModule, fakeDb, loader, root, path };
