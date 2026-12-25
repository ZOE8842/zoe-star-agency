// Der echte Submit-Handler mit lokalen Hooks und einer simulierten Sitzung.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const fileName = path.join(__dirname, "../app/portal/profile/ProfileForm.tsx");
const js = ts.transpileModule(fs.readFileSync(fileName, "utf8"), {
  fileName, compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
}).outputText;

function form(day = null, month = null, fields = {}) {
  const state = [], requests = [], writes = [];
  let index, tree, refreshes = 0;
  const hooks = {
    useState(initial) {
      const i = index++;
      if (!(i in state)) state[i] = initial;
      return [state[i], value => { state[i] = value; }];
    },
    useRef(initial) { return state[index++] ??= { current: initial }; },
  };
  const db = {
    auth: { async getUser() { requests.push("session"); return { data: { user: { id: "own" } } }; } },
    from(table) { requests.push(table); return this; },
    update(values) { writes.push(values); return this; },
    eq(field, id) { requests.push([field, id]); return this; },
    select(fields) { requests.push(fields); return this; },
    async single() { return { data: { id: "own" } }; },
  };
  const deps = {
    react: hooks, "react/jsx-runtime": require("react/jsx-runtime"),
    "next/navigation": { useRouter: () => ({ refresh() { refreshes++; } }) },
    "@/lib/supabase/client": { createClient: () => db },
  };
  const mod = {};
  new Function("exports", "require", js)(mod, k => deps[k]);
  function render() {
    index = 0;
    tree = mod.ProfileForm({ profile: { id: "own", display_name: " Test ", tiktok_username: "@probe",
      birthday_day: day, birthday_month: month, ...fields } }).props;
    const text = role => tree.children.find(c => c?.props?.role === role)?.props.children;
    return { error: text("alert"), success: text("status"), busy: tree["aria-busy"], refreshes,
      locked: tree.children.find(c => c.type === "fieldset").props.disabled };
  }
  render();
  return { db, render, requests, writes, edit: () => tree.onChange(),
    submit: async () => { await tree.onSubmit({ preventDefault() {} }); return render(); } };
}

test("Jeder Monat erlaubt seinen letzten Tag, einschließlich 29. Februar, und keinen weiteren", async () => {
  for (let month = 1; month <= 12; month++) {
    const last = new Date(Date.UTC(2000, month, 0)).getUTCDate();
    const ok = form(last, month);
    assert.equal((await ok.submit()).success, "Gespeichert.");
    assert.equal(ok.writes[0].birthday_day, last);
    assert.equal(ok.writes[0].birthday_month, month);
    const wrong = form(last + 1, month);
    assert.match((await wrong.submit()).error, /Geburtstag/);
    assert.deepEqual(wrong.requests, []);
  }
});

test("Halbe oder ungültige Geburtstage und leere Pflichtangaben stoppen vor der Anfrage", async () => {
  for (const args of [[1], [null, 1], [1, 13], [-1, 4], [1.5, 3], [null, null, {display_name:" "}],
    [null, null, {tiktok_username:"@ "}], [null, null, {whatsapp_number:"falsch"}]]) {
    const f = form(...args);
    const r = await f.submit();
    assert.ok(r.error && !r.success && !r.locked);
    assert.deepEqual(f.requests, []);
  }
});

test("Leerer Geburtstag wird gelöscht, keine Verwaltungsfelder, nur eigene bestätigte Zeile", async () => {
  const f = form();
  const r = await f.submit();
  assert.equal(r.refreshes, 1);
  assert.deepEqual(f.requests, ["session", "profiles", ["id", "own"], "id"]);
  assert.deepEqual(f.writes, [{ display_name:"Test", tiktok_username:"probe", country:"DE", language:"de",
    bio:null, telegram_username:null, whatsapp_number:null, instagram_username:null, birthday_day:null, birthday_month:null }]);
  f.edit();
  assert.equal(f.render().success, undefined);
});

test("Nach Kontowechsel oder abgelaufener Sitzung keine Änderung", async () => {
  for (const user of [null, {id:"other"}]) {
    const f = form();
    f.db.auth.getUser = async () => ({data:{user}});
    assert.match((await f.submit()).error, /Sitzung/);
    assert.deepEqual(f.writes, []);
  }
});

test("Fehlende Zeile, falsche ID, Datenbankfehler und Abbruch bleiben wiederholbar", async () => {
  for (const reply of [{data:null}, {data:{id:"other"}}, {error:{message:"intern"}, data:{id:"own"}},
    {error:{code:"23505", message:"intern"}}, null]) {
    const f = form(29, 2);
    const success = f.db.single;
    f.db.single = async () => { if (!reply) throw Error("intern"); return reply; };
    const r = await f.submit();
    assert.ok(r.error && !r.success && !r.busy && !r.locked && !r.refreshes);
    assert.doesNotMatch(r.error, /intern/);
    f.db.single = success;
    assert.equal((await f.submit()).success, "Gespeichert.");
  }
});

test("Schneller Doppelklick sendet nur einmal und sperrt die Eingabe bis zur Bestätigung", async () => {
  const f = form();
  const first = f.submit();
  assert.equal(f.render().locked, true);
  await Promise.all([first, f.submit()]);
  assert.equal(f.writes.length, 1);
  assert.equal(f.render().refreshes, 1);
});
