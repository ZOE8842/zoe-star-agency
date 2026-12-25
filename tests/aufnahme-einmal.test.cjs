// Nur lokale Module und simulierte Tabellen. Keine tatsächlichen Profile oder Benachrichtigungen.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const { renderToStaticMarkup } = require("react-dom/server");
function load(file, modules) {
  const fileName = path.join(__dirname, "../app/portal/admin/pending",file);
  const {outputText}=ts.transpileModule(fs.readFileSync(fileName,"utf8"),{
    fileName,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},
  });
  const result={};
  new Function("exports","require",outputText)(result,k=>{
    if(k==="react/jsx-runtime")return require(k);
    assert.ok(k in modules,k);
    return modules[k];
  });
  return result;
}
function setup(fields={},mode="ok"){
  const row={id:"test",role:"creator",status:"pending",onboarding_completed:true,display_name:"Test",...fields};
  const calls=[];
  const supabase={from(table){
    assert.equal(table,"profiles");
    const filters={};
    let patch;
    return {
      update(p){patch=p;return this},
      eq(k,v){filters[k]=v;return this},
      select(){return this},
      async maybeSingle(){
        if(mode==="error")return {data:null,error:{message:"internal"}};
        if(!Object.entries(filters).every(([k,v])=>row[k]===v))return {data:null,error:null};
        Object.assign(row,patch);calls.push(row.status);
        return {data:{...row},error:null};
      },
    };
  }};
  const actions=load("actions.ts",{
    "next/cache":{revalidatePath(){}},
    "@/lib/supabase/auth-helpers":{requireAdmin:async()=>{if(mode==="deny")throw Error("denied");return {supabase,profile:{role:"admin"}}}},
    "@/lib/notifications/admin-inbox":{adminInbox:actor=>async notice=>{
      assert.equal(actor.role,"admin");assert.equal(notice.user_id,row.id);
      calls.push("inbox");return {ok:mode!=="inbox" && mode!=="both"};
    }},
    "@/lib/notifications/inbox":{
      pushActivityFeed:async()=>{calls.push("feed");if(mode==="both"||mode==="feed")throw Error("internal");return {ok:true}},
    },
  });
  return {calls,row,approve:actions.approvePendingCreator,reject:actions.rejectPendingCreator};
}
test("Doppelte und gegensätzliche Entscheidungen ändern das Profil genau einmal",async()=>{
  for(const [first,second] of [["approve","approve"],["reject","approve"],["approve","reject"],["reject","reject"]]){
    const f=setup();
    const results=await Promise.all([f[first]("test"),f[second]("test")]);
    assert.deepEqual(results.map(r=>r.ok),[true,false]);
    assert.deepEqual(f.calls,first==="approve"?["active","inbox","feed"]:["inactive"]);
  }
});
test("Unvollständige, fremde und bereits bearbeitete Anträge bleiben unberührt",async()=>{
  for(const op of ["approve","reject"]){
    for(const fields of [{onboarding_completed:false},{role:"manager"},{id:"other"},{status:"inactive"},{status:"active"}]){
      const f=setup(fields);
      assert.equal((await f[op]("test")).ok,false);
      assert.deepEqual(f.calls,[]);
    }
    const blocked=setup({},"deny");
    await assert.rejects(blocked[op]("test"),/denied/);
    const failed=setup({},"error");
    const result=await failed[op]("test");
    assert.equal(result.ok,false);assert.doesNotMatch(result.error,/internal/);
    assert.deepEqual(failed.calls,[]);
  }
});
test("Ladefehler zeigen keine leere Liste oder Freigabeknöpfe, fehlerhafte Ziele bringen die Liste nicht zu Fall",async()=>{
  async function render(data,error){
    const query={select(){return this},eq(){return this},async order(){return {data,error}}};
    const screen=load("page.tsx",{
      "next/link":{__esModule:true,default:"a"},
      "@/lib/supabase/auth-helpers":{requireAdmin:async()=>({supabase:{from:()=>query},profile:{id:"admin"}})},
      "@/components/admin/PageHead":{PageHead:({section})=>"Admin › "+section},/* B3: Seitenkopf */
      "@/components/PortalNav":{PortalNav:()=>null},"./ApproveButtons":{ApprovalFeedback:({children})=>children,ApproveButtons:()=>"BUTTONS"},
    });
    return renderToStaticMarkup(await screen.default());
  }
  const rows=[{id:"test",metadata:{goals:"not-an-array"},joined_at:"2026-01-01"}];
  const failed=await render(rows,{message:"internal"});
  assert.match(failed,/nicht geladen/);
  assert.doesNotMatch(failed,/BUTTONS|Keine pending|internal/);
  assert.match(await render(rows,null),/BUTTONS/);
  assert.match(await render([],null),/Keine pending/);
});
test("Doppelklick und Verbindungsfehler blockieren keine weitere Bedienung",async()=>{
  let state=[],attempts=0,fail;
  const {ApproveButtons}=load("ApproveButtons.tsx",{
    react:{createContext:()=>({}),useContext:()=>()=>{},useRef:()=>({current:false}),useState(value){const pos=state.push(value)-1;return [value,x=>state[pos]=x]}},
    "next/navigation":{useRouter:()=>({refresh(){}})},
    "./actions":{approvePendingCreator:()=>{attempts++;return new Promise((ok,reject)=>{fail=reject})},rejectPendingCreator:()=>{attempts++}},
  });
  const [yes,no]=ApproveButtons({profileId:"test"}).props.children;
  const pending=yes.props.onClick();await no.props.onClick();
  assert.equal(attempts,1);
  fail(Error("internal"));await pending;
  assert.equal(state[0],null);assert.match(state[1],/neu laden/);
  const second=yes.props.onClick();assert.equal(attempts,2);fail(Error("internal"));await second;
});

test("Fehlende Inbox- oder Feedbestätigung lässt die Aufnahme bestehen und erlaubt keine Wiederholung",async()=>{
  for(const mode of ["inbox","feed","both"]){
    const f=setup({},mode);
    const r=await f.approve("test");
    assert.equal(r.ok,true);
    assert.equal(f.row.status,"active");
    assert.equal(r.warning.includes("Posteingang"),mode!=="feed");
    assert.equal(r.warning.includes("Aktivitätsfeed"),mode!=="inbox");
    assert.doesNotMatch(r.warning,/internal/);
    assert.equal((await f.approve("test")).ok,false);
    assert.deepEqual(f.calls,["active","inbox","feed"]);
  }
  assert.equal((await setup().approve("test")).warning,undefined);
  assert.equal((await setup().reject("test")).warning,undefined);
});
test("Der Hinweis wird an den bleibenden Elternbereich gemeldet, bevor die Liste neu lädt",async()=>{
  const calls=[];
  const {ApproveButtons}=load("ApproveButtons.tsx",{
    react:{createContext:()=>({}),useContext:()=>warning=>calls.push(warning),useRef:()=>({current:false}),useState:v=>[v,()=>{}]},
    "next/navigation":{useRouter:()=>({refresh(){calls.push("refresh")}})},
    "./actions":{approvePendingCreator:async()=>({ok:true,warning:"Hinweis"})},
  });
  await ApproveButtons({profileId:"test"}).props.children[0].props.onClick();
  assert.deepEqual(calls,["Hinweis","refresh"]);
});
