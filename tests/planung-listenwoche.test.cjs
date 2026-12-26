// Rundenwechsel mit festem Berliner Datum und nachgebildeter Wochenliste.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const ts = require("typescript");
const root = path.resolve(__dirname, "..");
const load = require("jiti")(__filename, { alias: { "@": root } });
const read = f => fs.readFileSync(path.join(root,"app/portal/admin/planung",f),"utf8");
const { outputText } = ts.transpileModule(read("push-actions.ts"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
});
const week = "2026-12-30";
const now = Date.parse("2026-12-26T00:00:00+01:00");
class Clock extends Date {
  constructor(...args) { super(...(args.length ? args : [now])); }
  static now() { return now; }
}
const data = { today:"2026-12-26", groups:[{market:"DE",current:true,ids:["11111"]}],
  people:[{market:"DE",id:"11111",active:true,handle:"beispiel"}] };
function fixture(snapshot = {}, access = true, roster = recent) {
  const calls = [], mod = {};
  const sb = { async rpc(name, args) {
    calls.push({name,args});
    return { data: { ok:true, campaign_id:"runde", rows: name === "push_admin_roster" ? 1 : [], campaign:roster, ...roster } };
  }};
  const deps = {
    "@/lib/supabase/auth-helpers": { requireAdmin: async () => ({ supabase:sb }) },
    "@/lib/live/access-once": { hasLiveAccess: async () => access },
    "@/lib/planung/snapshot": { readSnapshotFile: async () => ({ kind:"ok", data, rosterAt:new Date(now).toISOString(), ...snapshot }) },
    "@supabase/supabase-js": { createClient: () => sb },
    "@/lib/push/yang": { buildYang: () => { calls.push({name:"buildYang"}); return {items:[],text:""}; } },
  };
  for (const key of ["push/roster","push/time","push/admin","planung/core","push/dates","push/rules"]) {
    deps["@/lib/"+key] = load(path.join(root,"lib",key+".ts"));
  }
  new Function("exports","require","process","Date",outputText)(mod,k => deps[k] ?? {},
    {env:{ZOE_PUSH_ORIGIN:"https://example.invalid",NEXT_PUBLIC_SUPABASE_URL:"https://example.invalid",SUPABASE_SERVICE_ROLE_KEY:"test"}}, Clock);
  return { mod, calls };
}
for (const name of ["syncWeekRosterAction","yangExportAction","foldVersandPlanAction"]) {
  test(name + " lehnt eine überholte Ansicht vor Zugriff auf die neue Runde ab", async () => {
    for (const displayed of ["2026-12-23",undefined]) {
      const f = fixture();
      assert.equal((await f.mod[name](displayed)).ok,false);
      assert.deepEqual(f.calls,[]);
    }
  });
  test(name + " verwendet die angezeigte aktuelle Runde", async () => {
    const f = fixture();
    const result = await f.mod[name](week);
    assert.equal(result.ok,true);
    if (name === "syncWeekRosterAction") assert.deepEqual(result.eligible,[{creatorId:"11111",handle:"beispiel"}]);
    assert.equal(f.calls[0].args.p_week_start, week);
    const denied = fixture({},false);
    assert.equal((await denied.mod[name](week)).ok,false);
    assert.deepEqual(denied.calls,[]);
  });
}
test("Fremde Dateiwoche, fehlende, alte oder zukünftige Abgleichzeit legen keine Runde an", async () => {
  for (const snap of [{data:{...data,today:"2026-12-25"}},{rosterAt:null},{rosterAt:new Date(now+1).toISOString()},
    {rosterAt:new Date(now-48*3600000-1).toISOString()}]) {
    const f = fixture(snap);
    assert.equal((await f.mod.syncWeekRosterAction(week)).ok,false);
    assert.deepEqual(f.calls,[]);
  }
});
test("Ein fehlendes Profil darf keinen vollständigen Abgleich auslösen", async () => {
  const f = fixture({data:{...data,people:[]}});
  const result = await f.mod.syncWeekRosterAction(week);
  assert.equal(result.ok,true);
  assert.equal(f.calls.at(-1).args.p_complete,false);
  assert.ok(result.problems.length);
  assert.deepEqual(result.eligible,[]);
});

const recent = {roster_complete:true,roster_synced_at:new Date(now).toISOString()};
const unsafeRosters = [
  {...recent,roster_complete:false}, {...recent,roster_complete:"true"},
  {roster_complete:true}, {...recent,roster_synced_at:null}, {...recent,roster_synced_at:"unbekannt"},
  {...recent,roster_synced_at:new Date(now+1).toISOString()},
  {...recent,roster_synced_at:new Date(now-48*3600000-1).toISOString()}
];
test("Yang erzeugt bei lückenhaftem oder veraltetem Stand keine Liste", async () => {
  for (const roster of unsafeRosters) {
    const f = fixture({},true,roster);
    assert.equal((await f.mod.yangExportAction(week)).ok,false);
    assert.deepEqual(f.calls.map(c=>c.name),["push_admin_week"]);
  }
  const f = fixture({},true,{...recent,roster_synced_at:new Date(now-48*3600000).toISOString()});
  assert.equal((await f.mod.yangExportAction(week)).ok,true);
  assert.equal(f.calls.at(-1).name,"buildYang");
});

test("Linkfolge und Fold-Vorschau stoppen bei ungültigem Abgleich vor jeder Änderung", async () => {
  for (const roster of unsafeRosters) {
    for (const invoke of [
      m => m.createLinksAction([],week),
      m => m.createLinksAction(["11111"],week),
      m => m.foldVersandPlanAction(week),
      m => m.foldVersandAction(["11111"],"SENDEN 1",week),
    ]) {
      const f=fixture({},true,roster);
      const result=await invoke(f.mod);
      assert.equal(result.ok,false);
      assert.match(result.message,/Wochenliste/);
      assert.ok(f.calls.every(c=>["push_admin_week","push_device_plan","push_send_stand"].includes(c.name)));
    }
  }
});
test("Bei genau 48 Stunden bleibt die Vorschau erreichbar und nach Ablauf die Nachsicht", async () => {
  const valid=fixture({},true,{...recent,roster_synced_at:new Date(now-48*3600000).toISOString()});
  assert.equal((await valid.mod.foldVersandPlanAction(week)).ok,true);
  const old=fixture({},true,unsafeRosters.at(-1));
  assert.equal((await old.mod.deviceKlaerenAction(true)).ok,true);
  assert.deepEqual(old.calls.map(c=>c.name),["push_device_plan"]);
});

test("Archiv liest genau eine ältere Mittwochsrunde ohne Schreib- oder Sendeaktion", async () => {
  const entry = {creator_id:"11111",handle:"eins",device_status:"unklar",order_offen:false,origin:"gruppe"};
  const rows = [entry,{...entry,creator_id:"22222",origin:"test"},{...entry,creator_id:"33333",order_offen:true},
    {...entry,creator_id:"44444",device_status:"zugestellt"}];
  const f = fixture({},true,{roster_complete:false,roster_synced_at:null,rows});
  const result = await f.mod.deviceArchiveAction("2026-12-16");
  assert.equal(result.ok,true);
  assert.equal(result.week,"2026-12-16");
  assert.deepEqual(result.entries,[{handle:"eins",status:"unklar"}]);
  assert.deepEqual(f.calls,[{name:"push_device_plan",args:{p_market:"DE",p_week_start:"2026-12-16"}}]);
  assert.equal((await f.mod.deviceResolveAction("11111","zugestellt","2026-12-16",true)).ok,false);
  assert.equal(f.calls.length,1);
});
test("Archiv weist aktuelle, vorige, künftige und ungültige Wochen vor dem Lesen ab", async () => {
  const f = fixture();
  for (const date of ["2026-12-23",week,"2027-01-06","2026-12-15","2026-02-31",null,{}, "2026-12-16T00:00Z"]) {
    assert.equal((await f.mod.deviceArchiveAction(date)).ok,false);
  }
  assert.deepEqual(f.calls,[]);
  const denied=fixture({},false);
  assert.equal((await denied.mod.deviceArchiveAction("2026-12-16")).ok,false);
  assert.deepEqual(denied.calls,[]);
});
test("Archiv trennt fehlende Runde und unvollständige Quelle von belegter leerer Liste", async () => {
  for (const payload of [{ok:false},{rows:[{device_status:"unklar"}]},{rows:null}]) {
    const f=fixture({},true,payload);
    assert.equal((await f.mod.deviceArchiveAction("2025-12-31")).ok,false);
  }
  const f=fixture();
  const result=await f.mod.deviceArchiveAction("2025-12-31");
  assert.equal(result.ok,true);
  assert.deepEqual(result.entries,[]);
});
test("0102: Fold-Aufträge mit gemischten Schlüsseln (Ziffern-ID und @handle) werden angelegt", async () => {
  const zeile = (creator_id, handle) => ({creator_id, handle, eligible:true, origin:"gruppe", submitted:false,
    link_manual:false, order_offen:false, device_status:null});
  const rows = [zeile("7300000000000000001","eins"), zeile("@julien.473","julien.473")];
  for (const auswahl of [["7300000000000000001","@julien.473"], ["@julien.473","7300000000000000001"]]) {
    const f = fixture({}, true, {...recent, rows});
    const result = await f.mod.foldVersandAction(auswahl, "SENDEN 2", week);
    assert.equal(result.ok, true, JSON.stringify(result));
    const req = f.calls.find(c => c.name === "push_send_request");
    assert.deepEqual([...req.args.p_creator_ids].sort(), ["7300000000000000001","@julien.473"].sort());
    assert.equal(req.args.p_bestaetigung, "SENDEN 2");
  }
});
