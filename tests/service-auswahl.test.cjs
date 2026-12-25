// Nur lokale Formularereignisse, keine echten Anträge, Uploads oder Navigation.
const { test, assert, loader, root, path, files } = require("./content-fixtures.cjs");
const ts = require("typescript");
function setup(folder, name) {
  const values = [], calls = [], focused = [], routes = [];
  let i, result = { ok: false, error: "Fehler" };
  const react = {
    useState(initial) {
      const index = i++;
      if (!(index in values)) values[index] = typeof initial === "function" ? initial() : initial;
      return [values[index], value => { values[index] = typeof value === "function" ? value(values[index]) : value; }];
    },
    useRef(initial) { return values[i++] ??= { current: initial }; },
    useEffect(fn) { fn(); },
    useMemo(fn) { return fn(); },
  };
  const save = async input => { calls.push(input); return result; };
  const modules = {
    react, "react/jsx-runtime": require("react/jsx-runtime"),
    "next/navigation": { useRouter: () => ({ refresh() {}, push: url => routes.push(url) }) },
    "./actions": { submitAbsence: save, submitPushRequest: save },
    "../actions": { submitContent: save },
    "@/lib/push/time": { berlinDate: () => "2026-12-28" },
    "@/lib/services/content-file": files,
    "@/lib/services/week": loader(path.join(root, "lib/services/week.ts")),
    "@/lib/services/absence": loader(path.join(root, "lib/services/absence.ts")),
  };
  const fileName = path.join(root, "app/portal/services", folder, name + ".tsx");
  const { outputText } = ts.transpileModule(require("node:fs").readFileSync(fileName, "utf8"), {
    fileName, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const api = {};
  new Function("exports", "require", "document", "fetch", outputText)(
    api, key => { assert.ok(key in modules, key); return modules[key]; },
    { getElementById: id => ({ focus() { focused.push(id); } }) }, () => assert.fail("Kein Netzwerkzugriff"),
  );
  function nodes(el) {
    if (Array.isArray(el)) return el.flatMap(nodes);
    return el?.props ? [el, ...nodes(el.props.children)] : [];
  }
  function view() {
    i = 0;
    const all = nodes(api[name]({ history: [], weekKey: "2026-12-28", weekDays: [] }));
    const byId = id => all.find(x => x.props.id === id);
    const form = all.find(x => x.type === "form");
    const submit = all.find(x => x.props.type === "submit");
    assert.match(form.props.className, /focus-visible/);
    const inputs = all.filter(x => ["input", "select", "textarea"].includes(x.type));
    assert.equal(new Set(inputs.map(x => x.props.id)).size, inputs.length);
    for (const input of inputs) assert.ok(input.props.id && all.some(x => x.type === "label" && x.props.htmlFor === input.props.id));
    const status = byId(submit.props["aria-describedby"]);
    assert.equal(status.props.role, "status");
    const choices = all.filter(x => "aria-pressed" in x.props);
    if (choices.length) assert.ok(all.some(x => x.type === "legend"));
    return { all, choices, byId, hint: status.props.children, blocked: submit.props.disabled,
      change: (id, value) => byId(id).props.onChange({ target: { value } }),
      submit: async () => { await form.props.onSubmit({ preventDefault() {} }); await Promise.resolve(); },
      alert: all.find(x => x.props.role === "alert")?.props.children };
  }
  return { view, calls, focused, routes, succeed() { result = { ok: true, id: "local" }; } };
}
test("Sonstiges erfordert eine Nachricht mit Inhalt, Zeitraum und Speicherrückmeldung stimmen", async () => {
  const f = setup("live-absence", "AbsenceForm");
  assert.match(f.view().hint, /Grund/);
  f.view().choices.at(-1).props.onClick();
  assert.ok(f.view().choices.at(-1).props["aria-pressed"]);
  assert.ok(f.view().byId("absence-note").props.required);
  f.view().change("absence-note", "   ");
  assert.match(f.view().hint, /Sonstiges/);
  await f.view().submit();
  f.view().change("absence-note", "Beispiel");
  f.view().change("absence-end", "2026-12-27");
  assert.ok(f.view().blocked);
  await f.view().submit();
  assert.equal(f.calls.length, 0);
  f.view().change("absence-end", "2026-12-29");
  await f.view().submit();
  assert.equal(f.view().alert, "Fehler");
  f.succeed();
  await f.view().submit();
  assert.match(f.view().hint, /vermerkt/);
});
test("Wunschzeiten haben eindeutige Felder, Fokus folgt der Zeile, ungültige Zeiten bleiben lokal", async () => {
  const f = setup("tiktok-push", "PushForm");
  assert.match(f.view().hint, /Tag 1/);
  f.view().change("push-day-1", "2026-12-28");
  f.view().all.find(x => x.type === "button" && x.props.type === "button").props.onClick();
  assert.match(f.view().hint, /Tag 2/);
  assert.deepEqual(f.focused, ["push-day-2"]);
  f.view().change("push-day-2", "2027-01-03");
  assert.match(f.view().hint, /Sonntag/);
  await f.view().submit();
  assert.equal(f.calls.length, 0);
  f.view().change("push-time-2", "17:00");
  assert.equal(f.view().blocked, false);
  f.view().all.find(x => x.props["aria-label"] === "Tag 2 entfernen").props.onClick();
  await f.view().submit();
  assert.equal(f.focused.at(-1), "push-day-1");
  assert.equal(f.view().alert, "Fehler");
  f.succeed();
  await f.view().submit();
  assert.match(f.view().hint, /eingereicht/);
});
test("Inhaltsart und Pflichtangaben sind erkennbar, nur ein bestätigter Versand", async () => {
  const f = setup("content-helper/new", "SubmitForm");
  assert.ok(f.view().choices[0].props["aria-pressed"]);
  f.view().choices[2].props.onClick();
  assert.ok(f.view().choices[2].props["aria-pressed"]);
  assert.match(f.view().hint, /Datei/);
  assert.ok(f.view().blocked);
  f.view().choices[0].props.onClick();
  f.view().change("content-url", "   ");
  assert.match(f.view().hint, /Link/);
  await f.view().submit();
  assert.equal(f.calls.length, 0);
  f.view().change("content-url", "https://example.invalid/video");
  await f.view().submit();
  assert.equal(f.view().alert, "Fehler");
  f.succeed();
  await f.view().submit();
  assert.match(f.view().hint, /Eingereicht/);
  await f.view().submit();
  assert.equal(f.calls.length, 2);
  assert.deepEqual(f.routes, ["/portal/services/content-helper/local"]);
});
