// Reaktionen ohne Netzwerk, echte Benutzer oder Datenbank.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
function load(file, deps) {
  const fileName = path.join(__dirname, "..", file);
  const {outputText} = ts.transpileModule(fs.readFileSync(fileName, "utf8"), {
    fileName, compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}
  });
  const result = {};
  new Function("exports","require",outputText)(result,k => {
    if(k==="react/jsx-runtime") return require(k);
    assert.ok(k in deps, k);
    return deps[k];
  });
  return result;
}
function action(existing, fault) {
  const writes=[], refresh=[];
  const q={
    select(){return this},eq(){return this},
    maybeSingle:async()=>fault==="read"?{error:{message:"internal"}}:{data:existing?{id:"old"}:null},
    delete(opts){ writes.push("delete");assert.equal(opts.count,"exact");return this; },
    insert(row,opts){ writes.push("insert");assert.equal(opts.count,"exact");return this; },
    then(resolve){resolve({count:fault==="zero"?0:1,error:fault==="write"?{message:"internal"}:null})},
  };
  const db={auth:{getUser:async()=>({data:{user:{id:"me"}}})},from:()=>q};
  const {toggleReaction}=load("app/portal/inbox/actions.ts",{
    "next/cache":{revalidatePath:key=>refresh.push(key)},
    "@/lib/supabase/server":{createClient:async()=>db},
  });
  return {writes,refresh,run:()=>toggleReaction("message","👍")};
}
test("Fehlgeschlagener Reaktionsabgleich löst keinen Schreibversuch aus",async()=>{
  const a=action(false,"read");
  assert.equal((await a.run()).ok,false);
  assert.deepEqual(a.writes,[]);
  assert.deepEqual(a.refresh,[]);
});
for(const existing of [false,true]) test("Nur bestätigte Reaktionsänderung aktualisiert die Ansicht, vorhanden="+existing,async()=>{
  for(const fault of ["zero","write",""]){
    const a=action(existing,fault), result=await a.run();
    assert.equal(result.ok,!fault);
    assert.deepEqual(a.writes,[existing?"delete":"insert"]);
    assert.equal(a.refresh.length,fault?0:2);
    assert.doesNotMatch(result.error||"",/internal/);
  }
});
function view(toggleReaction){
  let index,task,states=[];
  const react={
    useState(value){const i=index++; if(!(i in states))states[i]=value;return [states[i],v=>states[i]=typeof v==="function"?v(states[i]):v]},
    useTransition:()=>[false,fn=>task=fn()],
  };
  const {ReactionBar}=load("components/inbox/ReactionBar.tsx",{
    react,"@/app/portal/inbox/actions":{toggleReaction}
  });
  function nodes(e){
    if(Array.isArray(e))return e.flatMap(nodes);
    if(!e?.props)return [];
    return [e,...nodes(e.props.children)];
  }
  return {render(count=2){
    index=0;
    return nodes(ReactionBar({messageId:"message",initialReactions:[{emoji:"👍",count,reacted_by_me:false}]}));
  },done:()=>task};
}
test("Ablehnung und Unterbrechung lassen Zähler und Auswahl unverändert",async()=>{
  for(const mode of ["failed","throw"]){
    const f=view(async()=>{if(mode==="throw")throw Error("internal");return {ok:false,error:"internal"}});
    f.render().find(e=>e.type==="button").props.onClick();
    await f.done();
    const nodes=f.render();
    assert.equal(nodes.find(e=>e.type==="button").props["aria-pressed"],false);
    assert.ok(nodes.some(e=>e.type==="span"&&e.props.children===2));
    assert.ok(nodes.some(e=>e.props.role==="alert"&&!String(e.props.children).includes("internal")));
    assert.ok(f.render(4).some(e=>e.type==="span"&&e.props.children===4));
  }
});
