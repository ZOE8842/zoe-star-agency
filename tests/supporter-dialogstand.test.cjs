// Quelltest ohne Netz, Raumstart, echte Nutzer oder Änderung am öffentlichen Bundle.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const read = f => fs.readFileSync(path.join(__dirname, "../vendor/zoe-ui/src", f + ".js"), "utf8");
const source = ["icons", "brand", "live-links", "creator-detail", "ui", "supporter", "meine-creator"].map(read).join("\n");
const tick = () => new Promise(resolve => setImmediate(resolve));
const alert = { creatorId: "a1", handle: "probe_a", supporter: "Test", giftName: "Rose", count: 2, at: 100000 };
async function mount(flags = {}, start = "live") {
  const nodes = {}, timers = [], loads = [];
  let now = 120000;
  function node() {
    return { after(){}, classList: { toggle(){}, remove(){} }, dataset: {}, events: {},
      querySelector: k => nodes[k] ??= node(), querySelectorAll: () => [], contains: () => true,
      addEventListener(k,f){this.events[k] = f;}, removeEventListener(){}, setAttribute(k,v){this[k] = v;},
      showModal(){this.open = true;}, close(){this.open = false;} };
  }
  const root = node(), dialog = nodes.dialog = node();
  const body = node();
  dialog.querySelector = k => k === "[data-supporter-body]" && dialog.innerHTML?.includes("data-supporter-body") ? body : null;
  const store = {getItem: () => null, setItem(){}};
  const window = { addEventListener(){}, removeEventListener(){}, dispatchEvent(){}, scrollTo(){},
    sessionStorage: store, localStorage: store, location: {} };
  const ctx = { window, AbortController, Event, setInterval: (f,ms) => timers.push([f,ms]),
    setTimeout: () => 1, clearInterval(){}, clearTimeout(){}, Date: class extends Date {static now(){return now;}} };
  vm.runInNewContext('(()=>{"use strict";const styles="";\n' + source + "\n})();",ctx);
  const api = { decide(){ throw Error("Keine Aktion erlaubt"); }, query: () => new Promise((resolve,reject) => loads.push({ resolve,reject })) };
  const app = window.ZoeUI.mount({ shadowRoot: root }, api, { start, market: "DE" });
  const result = { total: 0, items: [], summary: { asOf: "12:00" }, feedOK: true,
    counts: { live: 3, own: 0, watch: 1, pruefung: 4 }, alerts: [alert], ...flags };
  loads[0].resolve(result);
  await tick();
  return { nodes, dialog, app, loads,
    html: () => dialog.innerHTML.includes("data-supporter-body") ? body.innerHTML : dialog.innerHTML,
    open: () => root.events.click({ target: { closest: s => s === "[data-a]" ? {dataset:{a:"alerts"},closest:()=>null} : null } }),
    expire(){ now += 181000; timers.find(([,ms]) => ms === 15000)[0](); },
    async update(changes) {
      app.refresh();
      if (changes === null) loads.at(-1).reject(Error("offline"));
      else loads.at(-1).resolve({ ...result, ...changes });
      await tick();
    },
  };
}
for (const why of ["Zeitablauf", "Lesefehler", "Quelle"]) test("Offene Supporter-Hinweise nach " + why + " ohne alten LIVE-Link", async () => {
  const ui = await mount();
  ui.open();
  assert.match(ui.html(), /@probe_a\/live/);
  if (why === "Zeitablauf") ui.expire();
  else await ui.update(why === "Lesefehler" ? null : {feedOK:false});
  assert.equal(ui.dialog.open, true);
  assert.doesNotMatch(ui.html(), /@probe_a|href=/);
  assert.match(ui.html(), /Stand veraltet/);
  await ui.update({ alerts: [{ ...alert, handle: "probe_b" }] });
  assert.match(ui.html(), /@probe_b\/live/);
  assert.doesNotMatch(ui.html(), /@probe_a/);
});
test("Geöffneter Dialog übernimmt eine bestätigte leere Liste ohne zusätzliche Abfrage", async () => {
  const ui = await mount();
  ui.open();
  await ui.update({ alerts: [] });
  assert.equal(ui.loads.length, 2);
  assert.doesNotMatch(ui.html(), /@probe_a/);
  assert.match(ui.html(), /keine bestätigten Geschenke/);
});

test("Supporter-Symbol folgt bestätigten Hinweisen, nicht der Anzahl markierter Profile", async () => {
  const ui = await mount({ alerts: [] });
  assert.doesNotMatch(ui.nodes.header.innerHTML, /data-a="alerts"/);
  await ui.update({ counts: { live: 3, watch: 0 }, alerts: [alert] });
  assert.match(ui.nodes.header.innerHTML, /data-a="alerts"/);
  await ui.update({ alerts: null });
  assert.doesNotMatch(ui.nodes.header.innerHTML, /data-a="alerts"/);
});
test("Kein aktives Supporter-Symbol bei veraltetem Stand oder ausgefallener Quelle", async () => {
  const ui = await mount();
  assert.match(ui.nodes.header.innerHTML, /data-a="alerts"/);
  ui.expire();
  assert.doesNotMatch(ui.nodes.header.innerHTML, /data-a="alerts"/);
  await ui.update({ feedOK: false });
  assert.doesNotMatch(ui.nodes.header.innerHTML, /data-a="alerts"/);
  await ui.update({});
  assert.match(ui.nodes.header.innerHTML, /data-a="alerts"/);
  await ui.update(null);
  assert.doesNotMatch(ui.nodes.header.innerHTML, /data-a="alerts"/);
  assert.match(ui.nodes.header.innerHTML, /data-a="bell"/);
});

for (const why of ["Zeitablauf", "Lesefehler", "Quelle"]) test("LIVE-Zähler nach " + why + " ausblenden und wiederherstellen", async () => {
  const ui = await mount();
  assert.match(ui.nodes.aside.innerHTML, /LIVE-Scouting<b class="num">3/);
  assert.match(ui.nodes["#body"].innerHTML, /4 für dich noch ungeprüft/);
  if (why === "Zeitablauf") ui.expire();
  else await ui.update(why === "Lesefehler" ? null : {feedOK:false});
  assert.match(ui.nodes["#results"].innerHTML, /Aktuelle LIVE-Daten fehlen/);
  assert.doesNotMatch(ui.nodes.aside.innerHTML, /LIVE-Scouting<b/);
  assert.doesNotMatch(ui.nodes["#top"].innerHTML, /noch ungeprüft/);
  assert.doesNotMatch(ui.nodes['[data-a="watch"]'].innerHTML, /<b>1/);
  await ui.update({});
  assert.match(ui.nodes.aside.innerHTML, /LIVE-Scouting<b class="num">3/);
  assert.match(ui.nodes["#top"].innerHTML, /4 für dich noch ungeprüft/);
  assert.match(ui.nodes['[data-a="watch"]'].innerHTML, /<b>1/);
});

const own = { id: "own1", handle: "team_probe", market: "DE", own: true, live: true, minutes: 25, diamonds: 30 };
for (const why of ["Zeitablauf", "Lesefehler", "Teamquelle"]) test("Jetzt LIVE: kein positives Team-Signal nach " + why, async () => {
  const ui = await mount({ items: [own], total: 1, counts: { own: 1 }, teamOK: true }, "today");
  const live = () => ui.nodes["#body"].innerHTML.split('id="u7-live"')[1].split('</section>')[0];
  assert.match(live(), /@team_probe/);
  assert.match(live(), /<i class="red"><\/i>LIVE/);
  assert.doesNotMatch(live(), /Agentur ·/);
  if (why === "Zeitablauf") ui.expire();
  else await ui.update(why === "Lesefehler" ? null : {teamOK:false});
  assert.match(live(), /LIVE unklar/);
  assert.doesNotMatch(live(), /<i class="red">| · seit /);
  await ui.update({feedOK:false, teamOK:true});
  assert.match(live(), /<i class="red"><\/i>LIVE/);
});
