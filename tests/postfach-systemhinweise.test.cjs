// Systemhinweise mit isolierten Daten und simulierter Sichtbarkeit.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const ts=require("typescript");
const {renderToStaticMarkup}=require("react-dom/server");
function compile(file) {
  const fileName=path.join(__dirname,"../components/inbox",file+".tsx");
  const {outputText}=ts.transpileModule(fs.readFileSync(fileName,"utf8"),{
    fileName,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},
  });
  const execute=new Function("exports","require","document","window","ResizeObserver",outputText);
  return (modules,doc)=>{
    const out={};
    execute(out,k=>{if(k==="react/jsx-runtime")return require(k);assert.ok(k in modules,k);return modules[k]},doc,doc?.view,doc?.observer);
    return out;
  };
}
const list=compile("SystemNotificationsList");
const mark=compile("ReadDisplayedNotices");
async function render(page=1,fault=""){
  const flags=[],filters=[];
  const supabase={from(table){
    assert.equal(table,"notifications");
    const q={select(cols,opts){assert.equal(opts.count,"exact");return q},
      eq(k,v){filters.push([k,v]);return q},order(k){filters.push(k);return q},
      range(a,b){
        assert.deepEqual(filters,[["user_id","me"],"created_at","id"]);
        assert.equal(a,(page-1)*15);
        assert.equal(b,a+14);
        if(fault==="db")return {error:{}};
        if(fault==="gone")return {error:{code:"PGRST103"},status:416};
        const count=fault==="empty"?0:21;
        const data=Array.from({length:Math.min(count,b+1)-a},(_,i)=>({
          id:"id"+(a+i),title:"Test-"+(a+i)+"!",status:i===0?"read":"unread",type:"event",
          created_at:"2026-01-01",bundle_count:1,
          body:fault==="lang"?"Text "+"x".repeat(140)+"\nEnde des Hinweises":null,
          link:fault==="lang" && i===1?"/portal/profile":null,
        }));
        if(fault==="short")data.pop();
        return {count,data};
      }};
    return q;
  }};
  const mod=list({
    "next/link":{__esModule:true,default:({prefetch,...props})=>{assert.equal(prefetch,false);return require("react").createElement("a",props)}},
    "./ReadDisplayedNotices":{ReadDisplayedNotices:({entries})=>{flags.push(...entries);return null}},
  });
  const html=renderToStaticMarkup(await mod.SystemNotificationsList({supabase,userId:"me",page}));
  return {html,flags};
}
test("Nur ungelesene Einträge der angezeigten Seite werden zum Abgleich übergeben",async()=>{
  const first=await render();
  assert.equal(first.flags.length,14);
  assert.equal(first.html.match(/data-unread-notice=/g).length,14);
  assert.doesNotMatch(first.html,/data-unread-notice="id0"/);
  assert.match(first.html,/data-unread-notice="id1"/);
  assert.deepEqual(first.flags[0],{id:"id1",bundle_count:1});
  assert.match(first.html,/tab=system&amp;seite=2/);
  assert.doesNotMatch(first.html,/Test-15!/);
  const last=await render(2);
  assert.equal(last.flags.length,5);
  assert.match(last.html,/Test-20!/);
  assert.doesNotMatch(last.html,/Weiter/);
});
test("Bei leeren, fehlenden oder unvollständigen Seiten keine Lesemarkierung",async()=>{
  for(const fault of ["db","empty","short","gone"]){
    const r=await render(fault==="gone"?3:1,fault);
    assert.deepEqual(r.flags,[]);
    assert.match(r.html,fault==="empty"?/Keine Systemhinweise/:fault==="gone"?/Zur ersten Seite/:/nicht vollständig/);
  }
});
function effect(fault=""){
  let listener,cleanup;
  const calls=[],updates=[],refreshes=[];
  const doc={visibilityState:"hidden",addEventListener:(k,fn)=>{listener=fn},removeEventListener:()=>{listener=null}};
  const positions={a:[100,100],b:[300,100]};
  const rows=Object.keys(positions).map(id=>({
    dataset:{unreadNotice:id},
    getBoundingClientRect(){
      const [top,height]=positions[id];
      return {top,bottom:top+height,height,width:200,left:10,right:210};
    }
  }));
  const anchor={parentElement:{querySelectorAll:()=>rows}};
  const events=new Map();
  doc.querySelector=()=>({getBoundingClientRect:()=>({bottom:80})});
  doc.observer=class {observe(){} disconnect(){}};
  doc.view={innerHeight:500,innerWidth:640,requestAnimationFrame:setImmediate,cancelAnimationFrame:clearImmediate,
    addEventListener:(k,fn)=>events.set(k,fn), removeEventListener:k=>events.delete(k)};
  const mod=mark({
    react:{useRef:v=>({current:v??anchor}),useEffect:fn=>{cleanup=fn()},useState:()=>[false,v=>updates.push(v)]},
    "next/navigation":{useRouter:()=>({refresh:()=>refreshes.push(1)})},
    "@/lib/supabase/client":{createClient:()=>({from:table=>{
      const filters={table};
      const q={
        update(data,opts){filters.action=data.status;filters.count=opts.count;return q},
        eq(k,v){filters[k]=v;return q},
        select(){filters.action="verify";return q},
        in(k,ids){
          calls.push({...filters,[k]:ids});
          if(filters.action==="verify")return {count:fault==="conflict"?1:0};
          if(fault==="db")return {error:{}};
          return {count:fault?0:ids.length};
        },
      };
      return q;
    }})},
  },doc);
  mod.ReadDisplayedNotices({userId:"me",entries:[{id:"a",bundle_count:1},{id:"b",bundle_count:3}]});
  return {calls,updates,refreshes,positions,scroll:()=>events.get("scroll")?.(),
    hide:()=>{doc.visibilityState="hidden";listener?.()},show:()=>{doc.visibilityState="visible";listener?.()},close:()=>cleanup()};
}
const flush=()=>new Promise(resolve=>setImmediate(resolve));
test("Verdeckter Tab und verworfener Render bewirken keine Änderung",async()=>{
  const f=effect();await flush();
  assert.equal(f.calls.length,0);
  f.close();f.show();await flush();
  assert.equal(f.calls.length,0);
});
test("Nur einmal lesen und geänderte Bündel sowie fremde Hinweise ausschließen",async()=>{
  const f=effect();f.show();f.show();await flush();
  assert.equal(f.calls.length,2);
  assert.deepEqual(f.calls[1],{table:"notifications",action:"read",count:"exact",status:"unread",user_id:"me",bundle_count:3,id:["b"]});
  assert.equal(f.refreshes.length,1);
});
test("Fehlende Bestätigung ergibt Warnung ohne Aktualisierungsschleife",async()=>{
  const f=effect("conflict");f.show();await flush();
  assert.equal(f.updates.at(-1),true);
  assert.equal(f.refreshes.length,0);
});

test("Systemhinweise bleiben mit und ohne Ziel vollständig lesbar",async()=>{
  const {html}=await render(1,"lang");
  assert.doesNotMatch(html,/line-clamp/);
  assert.match(html,/whitespace-pre-wrap/);
  assert.match(html,/href="\/portal\/profile"/);
  assert.equal(html.match(/Ende des Hinweises/g).length,15);
});

test("Nur sichtbarer Text zählt, auch bei feststehender Kopfzeile und Tabwechsel",async()=>{
  const f=effect();
  f.positions.a=[40,100];
  f.positions.b=[700,100];
  f.show();await flush();
  assert.equal(f.calls.length,0);
  f.positions.a=[90,100];f.scroll();await flush();
  assert.deepEqual(f.calls.map(c=>c.id),[["a"]]);
  f.positions.b=[120,100];f.scroll();f.hide();await flush();
  f.positions.b=[700,100];f.show();await flush();
  assert.equal(f.calls.length,1);
  f.positions.b=[110,100];f.scroll();await flush();
  assert.deepEqual(f.calls.map(c=>c.id),[["a"],["b"]]);
  f.close();
});
test("Langer Hinweis erst nach Sichtung aller Abschnitte, auch bei Sprung über die Mitte",async()=>{
  const f=effect();
  f.positions.a=[90,1000];f.positions.b=[1500,100];
  f.show();await flush();
  f.hide();f.positions.a=[-260,1000];f.scroll();await flush();
  f.positions.a=[-510,1000];f.show();await flush();
  assert.equal(f.calls.length,0);
  f.positions.a=[-260,1000];f.scroll();await flush();
  assert.deepEqual(f.calls.map(c=>c.id),[["a"]]);
  f.scroll();await flush();
  assert.equal(f.calls.length,1);
  f.close();
});
test("Bestätigung in anderem Tab ist gültig, Fehler erzeugen keine Wiederholungsschleife",async()=>{
  const f=effect("other");f.show();await flush();
  assert.equal(f.refreshes.length,1);
  assert.equal(f.updates.at(-1),false);
  f.close();
  const g=effect("db");g.show();await flush();g.scroll();await flush();
  assert.equal(g.calls.length,1);
  assert.equal(g.updates.at(-1),true);
  assert.equal(g.refreshes.length,0);
  g.close();
});
