// Reine Renderprüfung. Kein Netz, keine echte Sitzung und keine Datenbank.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const { renderToStaticMarkup } = require("react-dom/server");
const admin = path.join(__dirname, "..", "app/portal/admin");
const fileName = path.join(admin, "notifications-queue/page.tsx");
const { outputText } = ts.transpileModule(fs.readFileSync(fileName, "utf8"), {
  fileName, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
});

function fixture({ deny = false, fault = "", empty = false } = {}) {
  const calls = [];
  const data = empty ? [] : ["queued", "failed", "sent"].flatMap(status =>
    Array.from({length: 226}, (_, i) => ({
      id: status + "-" + String(i).padStart(3,"0"), status, type:"showcase_approved",
      priority:1, error_message:"internal-error", profile_id:"test", body: status + "-Text-" + i, created_at:"2020-01-01T10:00:00Z",
    })));
  const supabase = { from(table) {
    calls.push(table);
    if (table === "profiles") return {select:()=>({in:async()=>({data:[{id:"test",display_name:"Testprofil"}],error:null})})};
    assert.equal(table, "platform_notifications");
    let rows = data, opts = {};
    return {
      select(_, options) { opts = options || {}; return this; },
      eq(field,value) { assert.equal(field,"status"); rows = rows.filter(r=>r.status===value);return this; },
      gte(field,since) { calls.push(["since",field]); rows = rows.filter(r=>r[field]>=since);return this; },
      order(field,options) { calls.push([field,options.ascending]);return this; },
      limit(size) { calls.push(["limit",size]);rows=rows.slice(0,size);return this; },
      range(lo,hi) {
        assert.equal(opts.count,"exact");
        calls.push(["range",lo,hi]);
        if (fault==="range") return {status:416, data:null, count:null, error:{code:"PGRST103"}};
        if (fault==="read") return { data:null,error:{message:"internal"},count:null };
        return { data:rows.slice(lo,hi+1-Number(fault==="short")),error:null,count:rows.length };
      },
      then(resolve) { resolve({data:opts.head ? null : rows,count:rows.length,error:null}); }
    };
  }};
  const modules = {
    "@/lib/push/time":require("jiti")(__filename)(path.join(admin,"../../../lib/push/time.ts")),
    "react/jsx-runtime":require("react/jsx-runtime"),
    // B3: gemeinsamer Seitenkopf "Admin › Bereich"
    "@/components/admin/PageHead":{PageHead:({section})=>require("react").createElement("nav",{"aria-label":"Pfad"},"Admin › "+section)},
    "@/lib/supabase/auth-helpers":{requireAdmin:async()=>{
      if (deny) throw Error("redirect");
      return {supabase,profile:{id:"admin"}};
    }},
    "@/components/PortalNav":{PortalNav:()=>null},
    "./RowActions":{RowActions:()=>{throw Error("Keine Aktionen im Lesemodus");}},
  };
  const page = {};
  new Function("exports","require",outputText)(page, id=>{ assert.ok(id in modules,id);return modules[id]; });
  return { calls, render:async params=>renderToStaticMarkup(await page.default({searchParams:Promise.resolve(params)})) };
}

test("DM-Kacheln öffnen den gezählten Status",()=>{
  const src = fs.readFileSync(path.join(admin, "page.tsx"), "utf8");
  assert.match(src,/notifications-queue\?status=queued" label="Nachrichten-Warteschlange" count=\{ops\.dm_queue\}/);
  assert.match(src,/notifications-queue\?status=failed" label="DM-Fail" count=\{ops\.dm_failed\}/);
});

for (const status of ["queued","failed"]) test("DM-Filter " + status + " erreicht auch alte Einträge nach Nummer 200", async()=>{
  const f = fixture();
  const html = await f.render({status,seite:"9"});
  assert.ok(html.includes(status+"-Text-200") && html.includes(status+"-Text-224"));
  assert.doesNotMatch(html,/-Text-225|sent-Text-|internal-error/);
  assert.ok(html.includes("status="+status+"&amp;seite=8") && html.includes("status="+status+"&amp;seite=10"));
  assert.deepEqual(f.calls,["platform_notifications",["priority",true],["created_at",false],["id",true],["range",200,224],"profiles"]);
  const last = await fixture().render({status,seite:"10"});
  assert.ok(last.includes(status+"-Text-225"));
  assert.doesNotMatch(last,/Weiter/);
});

test("DM-Filter prüft Adminzugriff und lehnt ungültige Filter ohne Abfrage ab",async()=>{
  const blocked = fixture({deny:true});
  await assert.rejects(blocked.render({status:"queued"}),/redirect/);
  assert.deepEqual(blocked.calls,[]);
  for (const params of [{status:"sent"},{status:["queued","failed"]},{status:""},{seite:"1"}]) {
    const f=fixture();
    assert.match(await f.render(params),/ungültig/);
    assert.deepEqual(f.calls,[]);
  }
  for(const seite of ["-1","1.5","9".repeat(90),["1","2"]]) {
    const f=fixture();
    await f.render({status:"failed",seite});
    assert.deepEqual(f.calls[4],["range",0,24]);
  }
});

test("DM-Filter trennt Lesefehler, Teilantwort und leere Seite",async()=>{
  for (const fault of ["read","short"]) {
    const html = await fixture({fault}).render({status:"queued"});
    assert.match(html,/nicht vollständig geladen/);
    assert.doesNotMatch(html,/internal|Keine Nachrichten|queued-Text/);
  }
  assert.match(await fixture({empty:true}).render({status:"queued"}),/Keine Nachrichten/);
});

test("DM-Standardansicht behält 24-Stunden-Fenster und 200er-Limit",async()=>{
  const f=fixture();
  assert.match(await f.render({}),/Keine Events in den letzten 24 h/);
  assert.deepEqual(f.calls.slice(0,5),["platform_notifications",["since","created_at"],["priority",true],["created_at",false],["limit",200]]);
});

// Die Standardansicht darf bei aktiven Showcases nur lesen.
async function standard(mode="ok", stamp="2026-12-25T23:15:00Z"){
  const row={id:"one",profile_id:"owner",type:"showcase_approved",status:"queued",sent_at:null,created_at:stamp,body:"Test"};
  const current={...row};
  const calls=[],counts=[],shown=[];
  const supabase={from(table){
    if (table==="profiles")return {select:()=>({in:async()=>({data:[]})})};
    if (table==="showcase_creators")return {select:()=>({in:async()=>({
      data:[{profile_id:"owner",is_approved:true,is_featured:true}],
      error:mode==="showcase"?{message:"internal"}:null,
    })})};
    assert.equal(table,"platform_notifications");
    let head=false;
    const where={};
    return {
      select(fields,opts){head=!!opts?.head;return this},
      order(){return this},limit(){return this},
      in(k,v){where[k]=v;return this},is(k,v){where[k]=v;return this},
      eq(k,v){where[k]=v;return this},gte(k,v){where[k]=v;return this},
      update(){calls.push("update");assert.fail("Kein Update beim Laden");},
      then(done){
        if(head){
          counts.push(where);
          return done(mode==="read"?{count:0,error:{message:"internal"}}:
            {count:where.status==="queued"?Number(current.status==="queued"):0,error:null});
        }
        return done(mode==="read"?{error:{message:"internal"},data:[row]}:{data:[row],error:null});
      },
    };
  }};
  const modules={
    "@/lib/push/time":require("jiti")(__filename)(path.join(admin,"../../../lib/push/time.ts")),
    "react/jsx-runtime":require("react/jsx-runtime"),
    // B3: gemeinsamer Seitenkopf "Admin › Bereich"
    "@/components/admin/PageHead":{PageHead:({section})=>require("react").createElement("nav",{"aria-label":"Pfad"},"Admin › "+section)},
    "@/lib/supabase/auth-helpers":{requireAdmin:async()=>({supabase,profile:{id:"admin"}})},
    "@/components/PortalNav":{PortalNav:()=>null},
    "./RowActions":{RowActions:({status,showcase})=>{shown.push([status,showcase]);return null}},
  };
  const page={};
  new Function("exports","require","Date",outputText)(page,k=>modules[k],class extends Date {
    constructor(...args){super(...(args.length?args:[stamp]))}
  });
  const html=renderToStaticMarkup(await page.default({searchParams:Promise.resolve({})}));
  return {html,calls,counts,shown,current};
}
test("Showcase bleibt beim Laden und Aktualisieren wartend, nur Hinweis und manuelle Aktion",async()=>{
  for(let i=0;i<2;i++){
    const {html,calls,counts,shown,current}=await standard();
    assert.deepEqual(calls,[]);
    assert.deepEqual(shown,[["queued","live"]]);
    assert.match(html,/Wartet/);
    assert.match(html,/kann noch versendet werden/);
    assert.doesNotMatch(html,/Uebersprungen/);
    assert.equal(current.status,"queued");
    assert.equal(counts.filter(c=>c.status==="queued").length,1);
    assert.match(html,/Wartend<\/p><p[^>]*>1<\/p>/);  // B3: deutsche Beschriftung
  }
});
test("Lesefehler führen zu keinem Abgleich und keinem vorgetäuschten Nullstand",async()=>{
  const failed=await standard("read");
  assert.deepEqual(failed.calls,[]);
  assert.doesNotMatch(failed.html,/Keine Events|internal/);
  assert.match(failed.html,/Nachrichten konnten nicht geladen/);
  assert.equal((failed.html.match(/Anzahl unbekannt/g)||[]).length,4);
  const partial=await standard("showcase");
  assert.deepEqual(partial.calls,[]);
  assert.deepEqual(partial.shown,[["queued","unknown"]]);
  assert.match(partial.html,/Showcase-Status konnte nicht geprüft/);
});
test("Heute gesendet zählt nach Versandzeit, Tagesgrenze Berlin im Sommer und Winter",async()=>{
  for(const [stamp,midnight] of [["2026-12-25T23:15:00Z","2026-12-25T23:00:00.000Z"],["2026-07-25T22:15:00Z","2026-07-25T22:00:00.000Z"]]){
    const {counts}=await standard("ok",stamp);
    assert.deepEqual(counts.find(q=>q.status==="sent"),{status:"sent",sent_at:midnight});
    assert.deepEqual(counts[0],{created_at:midnight});
  }
});

test("Entfallene letzte DM-Seite bietet Rückweg im selben Lesefilter",async()=>{
  for (const status of ["failed","queued"]) {
    const f=fixture({fault:"range"});
    const html=await f.render({status,seite:"11"});
    assert.match(html,/Keine Nachrichten auf dieser Seite/);
    assert.ok(html.includes('href="/portal/admin/notifications-queue?status='+status+'&amp;seite=1"'));
    assert.doesNotMatch(html,/nicht vollständig|Weiter/);
    assert.equal(f.calls.length,5);
    assert.match(await fixture({fault:"range"}).render({status}),/nicht vollständig/);
  }
});
