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
  const marks = node(), state = node();
  dialog.querySelector = k => {
    if (!dialog.innerHTML?.includes(k.slice(1,-1))) return null;
    return {"[data-supporter-body]":body,"[data-markings]":marks,"[data-markings-state]":state}[k] || null;
  };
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
  return { nodes, dialog, app, loads, result,
    html: () => dialog.innerHTML.includes("data-supporter-body") ? body.innerHTML :
      dialog.innerHTML.includes("data-markings") ? dialog.innerHTML+state.textContent+marks.innerHTML : dialog.innerHTML,
    open: (a = "alerts") => root.events.click({ target: { closest: s => s === "[data-a]" ? {dataset:{a},closest:()=>null} : null } }),
    expire(){ now += 181000; timers.find(([,ms]) => ms === 15000)[0](); },
    advance(ms){ now += ms; timers.find(([,n]) => n === 15000)[0](); },
    async update(changes) {
      app.refresh();
      if (changes === null) loads.at(-1).reject(Error("offline"));
      else loads.at(-1).resolve({ ...result, ...changes });
      await tick();
    },
  };
}
test("Offene Markierungen übernehmen Besuche, Ausfall und Erholung ohne zweite Abfrage",async()=>{
  const entry={supporter:"Probe_A",creatorsWithGift:0,gifts:0,visits:1};
  const ui=await mount({supportState:"ok",markings:[],supportDays:30});
  ui.open("watch");
  assert.match(ui.html(),/Keine Besuche/);
  assert.equal(ui.loads.length,1);
  await ui.update({markings:[entry]});
  assert.match(ui.html(),/Probe_A.*1× eingetreten/s);
  assert.doesNotMatch(ui.html(),/Keine Besuche/);
  await ui.update(null);
  assert.match(ui.html(),/Aktualisierung fehlgeschlagen/);
  assert.match(ui.html(),/Probe_A/);
  await ui.update({supportState:"missing"});
  assert.match(ui.html(),/Daten fehlen/);
  assert.doesNotMatch(ui.html(),/Probe_A|fehlgeschlagen/);
  await ui.update({markings:[{...entry,supporter:"Probe_B"}]});
  ui.expire();
  assert.match(ui.html(),/Stand veraltet/);
  assert.match(ui.html(),/Probe_B/);
  await ui.update({markings:[]});
  assert.doesNotMatch(ui.html(),/Probe_B|Stand veraltet/);
  assert.match(ui.html(),/scouting#supporter-watchlist/);
  assert.equal(ui.dialog.open,true);
  assert.equal(ui.loads.length,6);
});
test('Die 12-Minuten-Grenze gilt bei offenem Dialog, beim Öffnen und auf Heute je Markt',async()=>{
  const asOf=Date.parse('2027-01-02T03:41:30Z')
  const de={market:'DE',state:'ok',success:asOf-705000}
  const fr={...de,market:'FR',success:asOf}
  const alertState=Object.freeze({state:'aktiv',roomWs:'ok',gifts:1,visits:2})
  const data={euler:{asOf,markets:[de,fr]},alertState,supportState:'ok',alerts:[]}
  for(const start of ['live','today']){
    const ui=await mount(data,start)
    if(start==='live')ui.open()
    else assert.match(ui.nodes['#body'].innerHTML,/Alarme aktiv · Raum verbunden/)
    ui.advance(15000)
    if(start==='live')assert.match(ui.html(),/Raum verbunden/)
    ui.advance(15000)
    if(start==='today'){
      assert.match(ui.nodes['#body'].innerHTML,/Alarme aktiv · Erfassung prüfen/)
      ui.open()
    }
    assert.match(ui.html(),/DE.*Stand veraltet.*FR.*Erfolgreich.*Alarme aktiv.*2 Besuche/s)
    assert.doesNotMatch(ui.html(),/Raum verbunden|Aktuell keine/)
    assert.equal(ui.loads.length,1)
    await ui.update({euler:{asOf,markets:[{...de,success:asOf},fr]}})
    assert.match(ui.html(),/DE.*Erfolgreich.*Raum verbunden/s)
    assert.equal(ui.loads.length,2)
  }
})
test('Veralteter Erfassungsstand lässt bestätigte Treffer sichtbar und den anderen Markt unabhängig',async()=>{
  const asOf=Date.parse('2027-01-02T03:41:30Z')
  const de={market:'DE',state:'ok',success:asOf}
  const fr={...de,market:'FR',success:asOf-710000}
  const ui=await mount({euler:{asOf,markets:[de,fr]},alertState:{state:'aktiv',roomWs:'ok',gifts:1,visits:0}})
  ui.open()
  ui.advance(15000)
  assert.match(ui.html(),/DE.*Erfolgreich.*FR.*Stand veraltet.*Raum verbunden/s)
  await ui.update({euler:{asOf,markets:[{...de,success:fr.success},fr]}})
  ui.advance(15000)
  assert.match(ui.html(),/Erfassung unvollständig.*@probe_a\/live/s)
  assert.doesNotMatch(ui.html(),/Raum verbunden/)
})
test('Euler nennt beim Halt die Meldezeit und vermeidet eine zweite unbelegte Störung',async()=>{
  const asOf=Date.parse('2027-01-02T04:48:00Z')
  const de={market:'DE',state:'blocked',success:asOf-420000,issueAt:asOf-240000,issue:'halt'}
  const fr={...de,market:'FR',state:'unreachable',issue:'unconfirmed'}
  const ui=await mount({euler:{asOf,markets:[de,fr]}})
  ui.open()
  assert.match(ui.html(),/DE.*Halt gemeldet um 05:44.*FR.*Prüfung nicht bestätigt um 05:44/s)
  assert.doesNotMatch(ui.html(),/Störung um|nach einer Sperre/)
  ui.expire()
  assert.doesNotMatch(ui.html(),/Halt gemeldet um|Prüfung nicht bestätigt um/)
})
test('Euler im offenen Dialog trennt beide Märkte, Erholung und veraltete Daten',async()=>{
  const asOf=Date.parse('2027-01-02T03:41:30Z')
  const de={market:'DE',state:'ok',success:asOf,issueAt:asOf-360000,issue:'room',recovered:true}
  const fr={market:'FR',state:'unreachable',success:asOf-600000,issueAt:asOf,issue:'other'}
  const ui=await mount({euler:{asOf,markets:[fr,de]}})
  ui.open()
  assert.match(ui.html(),/DE.*Erfolgreich.*04:41.*Raum ohne Nachweis um 04:35.*danach wieder erfolgreich.*FR.*Unvollständig.*04:31/)
  await ui.update({euler:{asOf,markets:[de,{...fr,state:'blocked'}]}})
  assert.match(ui.html(),/FR.*Gesperrt/)
  ui.expire()
  assert.match(ui.html(),/DE.*Stand veraltet.*FR.*Stand veraltet/)
  assert.doesNotMatch(ui.html(),/Erfolgreich|wieder erfolgreich|Gesperrt/)
  await ui.update({euler:{asOf,markets:[de,de,{...fr,state:'<script>',issue:'<script>'}]}})
  assert.doesNotMatch(ui.html(),/<script>|Erfolgreich/)
  assert.match(ui.html(),/Stand unklar/)
})
for (const why of ["Zeitablauf", "Lesefehler", "Quelle"]) test("Offene Supporter-Hinweise nach " + why + " ohne alten LIVE-Link", async () => {
  const ui = await mount();
  ui.open();
  assert.match(ui.html(), /@probe_a\/live/);
  if (why === "Zeitablauf") ui.expire();
  else await ui.update(why === "Lesefehler" ? null : {feedOK:false});
  assert.equal(ui.dialog.open, true);
  // kein alter LIVE-Link; die gespeicherte Watchlist bleibt auch dann erreichbar (aaa9c72)
  assert.doesNotMatch(ui.html(), /@probe_a|tiktok\.com/);
  assert.match(ui.html(), /scouting#supporter-watchlist/);
  assert.match(ui.html(), /Stand veraltet/);
  await ui.update({ alerts: [{ ...alert, handle: "probe_b" }] });
  assert.match(ui.html(), /@probe_b\/live/);
  assert.doesNotMatch(ui.html(), /@probe_a/);
});
test("Bei Erfassungslücken bleiben bestätigte Treffer sichtbar, bis ihr aktueller Nachweis entfällt", async () => {
  for (const roomWs of ["unreachable","blocked","stale"]) {
    const alertState={state:"aktiv",roomWs,gifts:1,visits:0};
    const ui=await mount({alerts:[alert],supportState:"inactive",alertState});
    ui.open();
    assert.match(ui.html(),/1 abgeschlossenes Geschenk.*Erfassung unvollständig.*Treffer ansehen.*@probe_a\/live/s);
    assert.doesNotMatch(ui.html(),/Raum verbunden|0 Besuche|Aktuell keine/);
    await ui.update({alerts:null,alertState});
    assert.doesNotMatch(ui.html(),/@probe_a|Treffer ansehen|nicht geladen|Aktuell keine/);
    await ui.update({alerts:[alert],alertState,feedOK:false});
    assert.doesNotMatch(ui.html(),/@probe_a|Treffer ansehen/);
  }
});
test("Bei Raumwechsel bleibt der gespeicherte Stand ohne veralteten LIVE-Link sichtbar", async () => {
  const ui = await mount();
  ui.open();
  const alertState = { state: "aktiv", roomWs: "unreachable", gifts: 2, visits: 0 };
  await ui.update({ alerts: null, alertState, supportState: "inactive" });
  assert.match(ui.html(), /Alarme aktiv.*Euler.*Erfasst in den letzten 6 Std\. · 2 abgeschlossene Geschenke/s);
  assert.doesNotMatch(ui.html(), /0 Besuche|nicht geladen|@probe_a|Treffer ansehen/);
  await ui.update({ alerts: [alert], alertState: {...alertState,roomWs:"blocked",gifts:0,visits:1} });
  assert.match(ui.html(), /Erfassung gesperrt.*1 Besuch/s);
  assert.doesNotMatch(ui.html(), /0 abgeschlossene|Raum verbunden/);
  assert.match(ui.html(), /Erfassung unvollständig.*Treffer ansehen.*@probe_a\/live/s);
  await ui.update({ alerts: [], alertState: {...alertState,roomWs:"blocked",gifts:0,visits:1} });
  assert.doesNotMatch(ui.html(), /0 abgeschlossene|@probe_a|Treffer ansehen/);
  await ui.update({ alerts: null, alertState: {...alertState,state:"nicht_verbunden"} });
  assert.match(ui.html(), /nicht lesbar/);
  assert.doesNotMatch(ui.html(), /letzten 6 Std\.|Alarme aktiv/);
  await ui.update({ alerts: [alert], alertState: {...alertState,roomWs:"ok"}, supportState:"ok" });
  assert.match(ui.html(), /@probe_a\/live/);
});
test("Geöffneter Dialog übernimmt eine bestätigte leere Liste ohne zusätzliche Abfrage", async () => {
  const ui = await mount();
  ui.open();
  // "keine bestätigten Geschenke" nur mit verbundenem Raum, sonst wäre es eine falsche Null
  await ui.update({ alerts: [], alertState: { state: "aktiv", roomWs: "ok", gifts: 0, visits: 0 } });
  assert.equal(ui.loads.length, 2);
  assert.doesNotMatch(ui.html(), /@probe_a/);
  assert.match(ui.html(), /keine bestätigten Geschenke/);
  await ui.update({ alerts: [], alertState: undefined });
  assert.doesNotMatch(ui.html(), /keine bestätigten Geschenke/);
  assert.match(ui.html(), /Raumstatus fehlt/);
});

test("Punkt am Supporter-Symbol folgt bestätigten Hinweisen, nicht der Anzahl markierter Profile", async () => {
  const ui = await mount({ alerts: [] });
  assert.match(ui.nodes.header.innerHTML, /data-a="alerts" class="bell"/);
  await ui.update({ counts: { live: 3, watch: 0 }, alerts: [alert] });
  assert.match(ui.nodes.header.innerHTML, /data-a="alerts" class="bell dot"/);
  await ui.update({ alerts: null });
  assert.match(ui.nodes.header.innerHTML, /data-a="alerts" class="bell"/);
});
test("Supporter-Zugang ohne Signalpunkt bei veraltetem Stand oder ausgefallener Quelle", async () => {
  const ui = await mount();
  assert.match(ui.nodes.header.innerHTML, /data-a="alerts" class="bell dot"/);
  ui.expire();
  assert.match(ui.nodes.header.innerHTML, /data-a="alerts" class="bell"/);
  await ui.update({ feedOK: false });
  assert.match(ui.nodes.header.innerHTML, /data-a="alerts" class="bell"/);
  await ui.update({});
  assert.match(ui.nodes.header.innerHTML, /data-a="alerts" class="bell dot"/);
  await ui.update(null);
  assert.match(ui.nodes.header.innerHTML, /data-a="alerts" class="bell"/);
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

function dashboardNotices(text, unread = 2) {
  const extras = { state:"ok", data: { at:100000, applicants:[], notices: {
    total: 3, unread, items: [{ text, at: 100000, translated:false }],
  } } };
  return { heute: { extras, focus: [], indicators:{ state:"none", items:[] } } };
}
test("Glocke aus dem Scouting öffnet die Nachrichten mit einem Klick", async () => {
  const ui = await mount();
  ui.open("bell");
  assert.equal(ui.loads.length, 2);
  ui.loads[1].resolve({ ...ui.result, ...dashboardNotices("Text <neu>") });
  await tick();
  assert.equal(ui.dialog.open, true);
  assert.match(ui.dialog.innerHTML, /Text &lt;neu&gt;/);
  assert.equal(ui.loads.length, 2);
});
test("Glocke im Dashboard zeigt den Lesefehler statt dieselbe Seite neu zu laden", async () => {
  const ui = await mount({ heute: { extras: {state:"failed", reason:"Quelle <offline>"}, focus:[] } }, "today");
  ui.open("bell");
  assert.equal(ui.loads.length, 1);
  assert.match(ui.dialog.innerHTML, /Nicht lesbar · Quelle &lt;offline&gt;/);
});
test("Glocke ohne Dashboarddaten nennt die fehlende Quelle statt eines Leerstands", async () => {
  const ui = await mount({}, "today");
  ui.open("bell");
  assert.equal(ui.loads.length, 1);
  assert.match(ui.dialog.innerHTML, /nicht verfügbar/);
  assert.doesNotMatch(ui.dialog.innerHTML, /Keine Benachrichtigungen/);
});
test("Marktwechsel verwirft den ausstehenden Glockenklick", async () => {
  const ui = await mount();
  ui.open("bell");
  ui.open("market-FR");
  ui.loads[2].resolve({ ...ui.result, ...dashboardNotices("Antwort FR") });
  await tick();
  ui.loads[1].resolve({ ...ui.result, ...dashboardNotices("Antwort DE") });
  await tick();
  assert.ok(!ui.dialog.open);
  assert.doesNotMatch(ui.nodes["#body"].innerHTML, /Antwort DE/);
});
test("Glocke verdrängt keinen inzwischen geöffneten Dialog", async () => {
  const ui = await mount();
  ui.open("bell");
  ui.open("more");
  ui.loads[1].resolve({ ...ui.result, ...dashboardNotices("Text neu") });
  await tick();
  assert.match(ui.dialog.innerHTML, /Menü/);
  assert.doesNotMatch(ui.dialog.innerHTML, /Text neu/);
});

for (const action of ["bell", "notices"]) test("Backstage-Dialog aktualisiert Text, Anzahl und Fehler über " + action, async () => {
  const ui = await mount(dashboardNotices("Vorher"), "today");
  ui.open(action);
  assert.match(ui.dialog.innerHTML, /Vorher/);
  await ui.update(dashboardNotices("Danach", 0));
  assert.equal(ui.dialog.open, true);
  assert.match(ui.dialog.innerHTML, /Danach/);
  assert.match(ui.dialog.innerHTML, /0 ungelesen/);
  assert.doesNotMatch(ui.dialog.innerHTML, /Vorher/);
  await ui.update({ heute: { extras: {state:"failed",reason:"Quelle <offline>"},focus:[] } });
  assert.match(ui.dialog.innerHTML, /Quelle &lt;offline&gt;/);
  assert.doesNotMatch(ui.dialog.innerHTML, /Danach/);
  assert.equal(ui.loads.length, 3);
});
test("Backstage-Dialog: alte Zahlen beim Abruffehler gekennzeichnet, danach wieder aktuell", async () => {
  const ui = await mount(dashboardNotices("Vorher"), "today");
  ui.open("bell");
  await ui.update(null);
  assert.match(ui.dialog.innerHTML, /Letzter bekannter Stand/);
  assert.match(ui.nodes.header.innerHTML, /Letzter bekannter Stand/);
  await ui.update(dashboardNotices("Danach"));
  assert.doesNotMatch(ui.dialog.innerHTML, /Letzter bekannter Stand/);
  assert.doesNotMatch(ui.nodes.header.innerHTML, /Letzter bekannter Stand/);
});
test("Dialog Achtung Creator folgt dem Abruf und dem Quellstatus", async () => {
  const data = dashboardNotices("Beispiel");
  data.heute.extras.data.abnormal = {total: 15, expiring: 11, decrease: 3, audience: 1};
  const ui = await mount(data, "today");
  ui.open("abnormal");
  assert.match(ui.dialog.innerHTML, />11</);
  const next = dashboardNotices("Beispiel");
  next.heute.extras.data.abnormal = {total: 7, expiring: 3, decrease: 3, audience: 1};
  await ui.update(next);
  assert.doesNotMatch(ui.dialog.innerHTML, />11</);
  await ui.update({ heute: {extras:{ state:"failed",reason:"Quelle <offline>" },focus:[]} });
  assert.match(ui.dialog.innerHTML, /Quelle &lt;offline&gt;/);
});
test("Veralteter Feed: gespeicherte Treffer nur im Dialog und ohne LIVE-Link",async()=>{
 const ui=await mount({feedOK:false,alerts:null,alertHistory:[{handle:"probe_b",at:100000}],alertState:{state:"aktiv"}},"today")
 ui.open()
 assert.match(ui.html(),/Stand veraltet.*Frühere Treffer \(24 Std\.\).*@probe_b/s)
 assert.doesNotMatch(ui.html(),/tiktok\.com|Alarme aktiv|Treffer ansehen|keine bestätigten|freie LIVE|scharf/i)
 assert.match(ui.nodes.header.innerHTML,/data-a="alerts" class="bell"/)
 assert.match(ui.nodes["#body"].innerHTML,/Stand veraltet · Scout-Feed nicht bestätigt · Frühere Treffer ansehen/)
 assert.match(ui.html(),/Zeit unbekannt/)
 assert.match(ui.html(),/Absender nicht verfügbar/)
 await ui.update({alertHistory:[{handle:"probe_b",at:100000,supporter:"A&B <Probe>"}]})
 assert.match(ui.html(),/Geschenk von A&amp;B &lt;Probe&gt;/)
 assert.doesNotMatch(ui.html(),/tiktok\.com|<Probe>/)
 assert.match(ui.html(),/Öffnet die Scouting-Verwaltung/)
 await ui.update({feedLastSuccessAt:60000})
 assert.match(ui.html(),/Letzter erfolgreicher Scout-Feed · DE · 01\.01\..*01:01 Uhr Berliner Zeit/)
 await ui.update({feedLastSuccessAt:999999})
 assert.match(ui.html(),/Zeit unbekannt/)
 await ui.update({feedOK:false,alerts:null,alertState:{state:"nicht_scharf"}})
 assert.doesNotMatch(ui.html(),/@probe_b|keine bestätigten/)
 await ui.update({feedOK:true,alerts:[alert],alertHistory:undefined})
 assert.match(ui.html(),/@probe_a\/live/)
 assert.doesNotMatch(ui.html(),/@probe_b/)
})

test("Alarmverlauf nutzt Serverzeit trotz abweichender Geräteuhr", async () => {
 const t=Date.parse('2026-12-26T12:00:00Z')
 const ui=await mount({feedOK:false,alerts:null,alertState:{state:"aktiv"},alertHistoryAt:t,
   alertHistory:[{handle:"gestern",at:t-86400001},{handle:"jetzt",at:t-1000},{handle:"morgen",at:t+1}]},"today")
 ui.open()
 assert.match(ui.html(),/@jetzt/)
 assert.doesNotMatch(ui.html(),/@gestern|@morgen/)
})
test("Alarmverlauf meldet Lesefehler und begrenzte Abdeckung ohne falsche Entwarnung", async () => {
 const ui=await mount({feedOK:false,alerts:null,alertState:{state:"aktiv"},alertHistoryState:"failed"},"today")
 ui.open()
 assert.match(ui.html(),/Frühere Treffer sind derzeit nicht lesbar/)
 assert.doesNotMatch(ui.html(),/keine bestätigten|tiktok\.com/i)
 await ui.update({alertHistoryState:"partial",alertHistory:[{handle:"probe_b",at:100000}]})
 assert.match(ui.html(),/Weitere frühere Treffer können fehlen/)
 assert.match(ui.html(),/@probe_b/)
 await ui.update({alertHistoryState:"ok",alertHistory:undefined})
 assert.doesNotMatch(ui.html(),/nicht lesbar|können fehlen|@probe_b/)
})

test("Veraltete Daten bedeuten keine Entwarnung, mit und ohne gespeicherten Treffer", async () => {
  for (const history of [[], [{handle:"probe_b", at:100000}]]) {
    const ui = await mount({feedOK:false, alerts:null, alertState:{state:"aktiv"},
      alertHistory:history, feedLastSuccessAt:60000}, "today");
    ui.open();
    assert.match(ui.html(), /Neue Alarme lassen sich derzeit nicht zuverlässig prüfen/);
    assert.match(ui.html(), /Letzter erfolgreicher Scout-Feed/);
    assert.doesNotMatch(ui.html(), /keine neuen Alarme|veraltet seit|tiktok[.]com|keine bestätigten/i);
    assert.equal(ui.html().includes("@probe_b"), history.length > 0);
    await ui.update({feedOK:true, alerts:[], alertState:{state:"aktiv", roomWs:"ok", visits:0, gifts:0}});
    assert.doesNotMatch(ui.html(), /nicht zuverlässig prüfen|@probe_b/);
    assert.match(ui.html(), /Aktuell keine bestätigten Geschenke/);
  }
});

// Paket 101 I2: "Stand veraltet" nennt die Ursache, nichts wird ausgeblendet
test("Paket 101 I2: Feed älter als 11 Min., Browser ohne Abruf und fehlgeschlagene Aktualisierung getrennt benannt", async () => {
  const feed = await mount({feedOK:false,feedState:"stale",alerts:null,alertState:{state:"aktiv"}}, "today");
  feed.open();
  assert.match(feed.html(), /<strong>Stand veraltet<\/strong> · Scout-Feed älter als 11 Min\./);
  assert.doesNotMatch(feed.html(), /Browser seit|Aktualisierung fehlgeschlagen/);
  assert.match(feed.html(), /Neue Alarme lassen sich derzeit nicht zuverlässig prüfen/);
  assert.match(feed.html(), /scouting#supporter-watchlist/);
  const browser = await mount();
  browser.open();
  browser.expire();
  assert.match(browser.html(), /Stand veraltet<\/strong> · Browser seit über 3 Min\. ohne erfolgreichen Abruf/);
  assert.doesNotMatch(browser.html(), /Scout-Feed älter|Aktualisierung fehlgeschlagen|@probe_a/);
  assert.match(browser.nodes["#stale"].innerHTML, /Stand veraltet · Browser seit über 3 Min\. ohne erfolgreichen Abruf · zuletzt/);
  const failed = await mount();
  failed.open();
  await failed.update(null);
  assert.match(failed.html(), /Stand veraltet<\/strong> · Aktualisierung fehlgeschlagen/);
  assert.doesNotMatch(failed.html(), /Scout-Feed älter|Browser seit|@probe_a/);
  assert.match(failed.nodes["#stale"].innerHTML, /Aktualisierung fehlgeschlagen · Stand/);
});
test("Paket 101 I2: mehrere Ursachen gleichzeitig werden alle genannt", async () => {
  const ui = await mount();
  ui.open();
  await ui.update({feedOK:false,feedState:"stale"});
  ui.expire();
  assert.match(ui.html(), /Stand veraltet<\/strong> · Scout-Feed älter als 11 Min\. · Browser seit über 3 Min\. ohne erfolgreichen Abruf/);
});
test("Paket 101 L2: neue Supporter-Hinweise auch im zugänglichen Namen des Kopf-Knopfs", async () => {
  const hit = await mount();
  assert.match(hit.nodes.header.innerHTML, /data-a="alerts" class="bell dot" title="Supporter-Hinweise · neue Treffer" aria-label="Supporter-Hinweise · neue Treffer"/);
  const none = await mount({alerts:[]});
  assert.match(none.nodes.header.innerHTML, /data-a="alerts" class="bell" title="Supporter-Hinweise" aria-label="Supporter-Hinweise"/);
});
test("Paket 101: Server sendet den Feed-Zustand mit, Fokusrahmen der Zeilen nach innen", () => {
  const server = fs.readFileSync(path.join(__dirname, "../lib/zoe-ui/server.ts"), "utf8").replace(/\r/g, "");
  assert.match(server, /feedOK: feedState === "ok" && hides\.ready,\n\s*feedState,\n/);
  const css = fs.readFileSync(path.join(__dirname, "../vendor/zoe-ui/src/theme.css"), "utf8");
  assert.match(css, /\[data-zoe-theme\] \.rows>:focus-visible\{outline-offset:-3px;border-radius:15px\}/);
});

test("Codex p101: Filterausfall bei aktuellem Feed nicht dem Feed zugeschrieben, andere Feed-Zustände benannt, Zeitangabe bleibt wahr", async () => {
  const filter = await mount({feedOK:false,feedState:"ok",alerts:null});
  filter.open();
  assert.match(filter.html(), /Stand veraltet<\/strong> · Persönlicher Filter nicht verfügbar/);
  assert.doesNotMatch(filter.html(), /Scout-Feed (älter|nicht)/);
  for (const fs of ["not_connected","blocked","unreachable","outside_window"]) {
    const ui = await mount({feedOK:false,feedState:fs,alerts:null});
    ui.open();
    assert.match(ui.html(), /Stand veraltet<\/strong> · Scout-Feed nicht verfügbar</, fs);
  }
  const late = await mount();
  late.open();
  for (let i = 0; i < 5; i++) late.expire();          // 15 Min. ohne Erfolg
  assert.match(late.html(), /Browser seit über 3 Min\. ohne erfolgreichen Abruf/);
});

test("Alarm-Einstellung und Erfassung getrennt, kein aktueller Schaltzustand aus dem Browsercache",async()=>{
  for (const feedState of ["unreachable","stale"]) {
    const alertState={state:"aktiv",roomWs:"stale",gifts:0,visits:0};
    const ui=await mount({feedOK:false,feedState,alertState,alerts:null});
    ui.open();
    assert.match(ui.html(),/Alarme eingeschaltet/);
    assert.match(ui.html(),/nicht zuverlässig prüfen/);
    assert.doesNotMatch(ui.html(),/Raum verbunden|Alarme aktiv|Aktuell keine/);
    await ui.update(null);
    assert.doesNotMatch(ui.html(),/Alarme eingeschaltet/);
    await ui.update({alertState:{...alertState,state:"nicht_verbunden"}});
    assert.doesNotMatch(ui.html(),/Alarme eingeschaltet/);
    await ui.update({alertState});
    assert.match(ui.html(),/Alarme eingeschaltet/);
    ui.expire();
    assert.doesNotMatch(ui.html(),/Alarme eingeschaltet/);
  }
});
