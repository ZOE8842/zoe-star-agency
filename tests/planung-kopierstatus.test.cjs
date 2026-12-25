// Bedienablauf der Push-Runde mit simulierten Aktionen und lokaler Zwischenablage.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const source = fs.readFileSync(path.resolve(__dirname, "../app/portal/admin/planung/PushRunde.tsx"), "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: {
  jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
}});
function fixture() {
  const state = [], mod = {}, clipboard = [];
  let pos, version = 0;
  const react = { useState(initial) {
    const i = pos++;
    if (i === state.length) state.push(initial);
    return [state[i], value => state[i] = typeof value === "function" ? value(state[i]) : value];
  }};
  let refreshed = 0;
  const actions = {
    syncWeekRosterAction: async () => ({ok:true, rows:1, removed:1, problems:[], eligible:[]}),
    foldVersandPlanAction: async () => ({ok:true, week:"2026-12-23", offen:[{creatorId:"10001",handle:"beispiel"}], stand:{}}),
    createLinksAction: async () => ({ ok: true, links: [
      { creatorId:"10001", handle:"beispiel", language:"DE", message:"Version " + ++version }
    ] }),
    yangExportAction: async () => ({ ok:true, items:[], skipped:{}, campaignId:"runde", text:"Liste " + ++version }),
  };
  const jsx = (type, props) => ({ type, props });
  const deps = { react, "next/navigation": {useRouter:() => ({refresh:() => refreshed++})}, "react/jsx-runtime": { jsx, jsxs:jsx }, "./push-actions":actions };
  new Function("exports", "require", "navigator", "confirm", outputText)(
    mod, key => deps[key], {clipboard:{writeText:async text => clipboard.push(text)}}, () => true
  );
  function buttons(node) {
    if (Array.isArray(node)) return node.flatMap(buttons);
    if (!node?.props) return [];
    return node.type === "button" ? [node.props] : buttons(node.props.children);
  }
  function button(label) {
    pos = 0;
    const tree = mod.PushRunde({ week:"2026-12-23", connected:true, canSync:true });
    return buttons(tree).find(b => [b.children].flat().join("").trim() === label);
  }
  return { button, clipboard, actions, refreshes:() => refreshed };
}
test("Ein neuer persönlicher Link verliert den alten Kopierhinweis", async () => {
  const { button, clipboard } = fixture();
  await button("Persönliche Links erstellen").onClick();
  await button("Nachricht kopieren").onClick();
  assert.ok(button("Kopiert"));
  await button("Neu ausstellen").onClick();
  assert.ok(button("Nachricht kopieren"));
  await button("Nachricht kopieren").onClick();
  assert.deepEqual(clipboard, ["Version 1","Version 2"]);
});
test("Eine neue Yang-Liste erhält erst nach eigenem Kopieren den Hinweis", async () => {
  const { button, clipboard } = fixture();
  await button("Liste für Yang").onClick();
  await button("Text kopieren").onClick();
  assert.ok(button("Kopiert (noch nicht als gesendet markiert)"));
  await button("Liste für Yang").onClick();
  assert.ok(button("Text kopieren"));
  assert.deepEqual(clipboard, ["Liste 1"]);
});

test("Nach einem Fehler bleiben alte Vorschauen nicht mehr ausführbar", async () => {
  for (const [label,action,decision] of [
    ["Liste für Yang","yangExportAction","Text kopieren"],
    ["Persönliche Links per Fold senden …","foldVersandPlanAction","1 Sendeaufträge anlegen"]
  ]) {
    for (const throws of [false,true]) {
      const {button,actions} = fixture();
      await button(label).onClick();
      assert.ok(button(decision));
      actions[action] = async () => {
        if (throws) throw Error("offline");
        return {ok:false,message:"Fehler"};
      };
      await button(label).onClick();
      assert.equal(button(decision),undefined);
    }
  }
});
test("Neue Wochenliste verwirft veraltete Vorschauen und entfernte Links", async () => {
  const {button,refreshes} = fixture();
  for (const label of ["Persönliche Links erstellen","Liste für Yang","Persönliche Links per Fold senden …","Wochenliste übernehmen"]) {
    await button(label).onClick();
  }
  for (const label of ["Nachricht kopieren","Text kopieren","1 Sendeaufträge anlegen"]) assert.equal(button(label),undefined);
  assert.equal(refreshes(),1);
});
test("Unveränderter persönlicher Einmallink bleibt nach dem Abgleich erreichbar", async () => {
  const {button,actions} = fixture();
  actions.syncWeekRosterAction = async () => ({ok:true,rows:1,removed:0,problems:[],eligible:[{creatorId:"10001",handle:"beispiel"}]});
  await button("Persönliche Links erstellen").onClick();
  await button("Wochenliste übernehmen").onClick();
  assert.ok(button("Nachricht kopieren"));
});
