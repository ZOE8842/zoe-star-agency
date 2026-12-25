// Nur lokale Module und simulierte Tabellen. Keine tatsächlichen Profile oder Benachrichtigungen.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const { renderToStaticMarkup } = require("react-dom/server");
function load(file, modules) {
  const fileName = path.join(__dirname, "../app/portal/admin/users",file);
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
const options=load("options.ts",{});
function setup(mode){
  const profile={id:"test",role:"creator",status:"inactive",manager_id:null};
  const manager={id:"manager",role:"manager",status:mode==="inactive"?"inactive":"active"};
  const writes=[];
  const supabase={from(table){
    assert.equal(table,"profiles");
    const filters={};let change;
    return {
      update(p){change=p;return this},
      eq(k,v){filters[k]=[v];return this},
      is(k,v){filters[k]=[v];return this},
      in(k,vs){filters[k]=vs;return this},
      select(){return this},
      async maybeSingle(){
        if(mode==="error")return {data:null,error:{message:"internal"}};
        const row=change?profile:manager;
        if(!Object.entries(filters).every(([k,vs])=>vs.includes(row[k])))return {data:null,error:null};
        if(change){Object.assign(row,change);writes.push(change)}
        return {data:{...row},error:null};
      },
    };
  }};
  const actions=load("[id]/actions.ts",{
    "next/cache":{revalidatePath(){}},
    "../options":options,
    "@/lib/supabase/auth-helpers":{requireAdmin:async()=>{if(mode==="deny")throw Error("denied");return {supabase}}},
  });
  return {writes,profile,...actions};
}
test("Statuswerte beider Oberflächen entsprechen dem Datenbankschema",async()=>{
  const sql=fs.readFileSync(path.join(__dirname,"../supabase/migrations/0001_initial_schema.sql"),"utf8");
  const values=sql.match(/create type user_status as enum \(([^)]+)\)/)[1];
  assert.deepEqual(options.STATUSES,values.split(",").map(v=>v.trim().replaceAll("'","")));
  const f=setup();
  for(const key of ["paused","suspended"])assert.ok((await f.updateUserStatus("test",key,"inactive")).error);
  assert.deepEqual(f.writes,[]);
  for(const key of ["active","pending","inactive"])assert.equal((await f.updateUserStatus("test",key,f.profile.status)).success,true);
});
test("Nur Adminaktionen mit passendem Ausgangsstand melden Erfolg",async()=>{
  for(const [op,next,old] of [["updateUserStatus","active","inactive"],["updateUserRole","admin","creator"],["updateUserManager","manager",null]]){
    const denied=setup("deny");
    await assert.rejects(denied[op]("test",next,old),/denied/);
    const f=setup();
    assert.ok((await f[op]("other",next,old)).error);
    const results=await Promise.all([f[op]("test",next,old),f[op]("test",next,old)]);
    assert.equal(results.filter(r=>r.success).length,1);
    assert.equal(f.writes.length,1);
    const failure=await setup("error")[op]("test",next,old);
    assert.ok(failure.error);assert.doesNotMatch(failure.error,/internal/);
  }
});
test("Betreuung prüft aktive Zuordnung und kann mit bestätigtem Stand entfernt werden",async()=>{
  assert.ok((await setup("inactive").updateUserManager("test","manager",null)).error);
  const f=setup();
  assert.ok((await f.updateUserManager("test","test",null)).error);
  assert.ok((await f.updateUserManager("test","manager",null)).success);
  assert.ok((await f.updateUserManager("test",null,"other")).error);
  assert.ok((await f.updateUserManager("test",null,"manager")).success);
});
test("Manager sehen keine Rollen- oder Statusauswahl, Admins sehen dieselben Werte im Detail und in der Liste",()=>{
  const react=require("react");
  const hook={useProfileChange:()=>({saving:false,error:null,save(){}})};
  const {UserRow}=load("UserRow.tsx",{react,"./options":options,"./useProfileChange":hook,"./[id]/actions":{},"next/link":{__esModule:true,default:({prefetch,...props})=>react.createElement("a",props)}});
  const {UserActions}=load("[id]/UserActions.tsx",{react,"../options":options,"../useProfileChange":hook,"./actions":{}});
  const user={...setup().profile,display_name:"Test",joined_at:"2026-01-01"};
  const render=isAdmin=>renderToStaticMarkup(react.createElement(UserRow,{user,isAdmin}));
  assert.doesNotMatch(render(false),/<select/);
  const admin=render(true);
  assert.equal((admin.match(/<select/g)||[]).length,2);
  const details=renderToStaticMarkup(react.createElement(UserActions,{currentRole:user.role,currentStatus:user.status,currentManagerId:null,availableManagers:[]}));
  for(const v of options.STATUSES){
    assert.ok(details.includes(">"+v+"</button>"));
    assert.ok(admin.includes(">"+v+"</option>"));
  }
});
test("Fehlgeschlagene oder unterbrochene Änderung überschreibt die Anzeige nicht",async()=>{
  const state=[];let refresh=0,commit=0;
  const {useProfileChange}=load("useProfileChange.ts",{
    react:{useRef:()=>({current:false}),useState(value){const pos=state.push(value)-1;return [value,x=>state[pos]=x]}},
    "next/navigation":{useRouter:()=>({refresh(){refresh++}})},
  });
  const {save}=useProfileChange();
  for(const fn of [async()=>({error:"Fehler"}),async()=>{throw Error("internal")}]){
    await save(fn,()=>commit++);
    assert.equal(state[0],false);assert.ok(state[1]);assert.equal(commit+refresh,0);
  }
  await save(async()=>({success:true}),()=>commit++);
  assert.equal(commit,1);assert.equal(refresh,1);
});
