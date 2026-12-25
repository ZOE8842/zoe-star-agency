// Isolierte Gruppenverwaltung mit synthetischen Profilen.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const ts=require("typescript");
const root=path.join(__dirname,"../app/portal/admin/inbox/groups");
const {renderToStaticMarkup}=require("react-dom/server");
const rows=require("jiti")(__filename)(path.join(__dirname,"../lib/inbox/rows.ts"));
function compile(name){
  const fileName=path.join(root,name+".tsx");
  const {outputText}=ts.transpileModule(fs.readFileSync(fileName,"utf8"),{
    fileName,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},
  });
  const load=new Function("exports","require","process",outputText);
  return modules=>{
    const out={};
    load(out,k=>{assert.ok(k in modules,k);return modules[k]},{env:{}});
    return out;
  };
}
const edit=compile("[id]/page"),create=compile("new/page");
const common={"react/jsx-runtime":require("react/jsx-runtime"),"next/link":{__esModule:true,default:"a"},
  "next/navigation":{notFound(){throw Error("404")},useRouter:()=>({})},
  "@/components/PortalNav":{PortalNav:()=>null},"@/lib/inbox/rows":rows};
function fixture(fault=""){
  const sizes=[],forms=[];
  const profile=id=>({id,display_name:null,tiktok_username:"name"+id,role:"creator"});
  const sr={from(table){
    const filters={},order=[];
    const c={
      select(){return c},in(k,ids){filters[k]=ids;return c},eq(k,v){filters[k]=v;return c},order(k){order.push(k);return c},
      maybeSingle:async()=>fault==="load"?{error:{message:"internal"}}:
        {data:{id:"g",type:fault==="direct"?"dm":"group",title:"Beispiel",created_at:"2026-01-01"}},
      async range(a,b){
        if(fault===table)return {error:{message:"internal"}};
        if(table==="profiles"){
          assert.equal(filters.status,"active");
          assert.deepEqual(order,["display_name","id"]);
        }else{
          assert.equal(filters.conversation_id,"g");
          assert.deepEqual(order,["profile_id"]);
        }
        const count=table==="profiles"?1101:1001;
        const data=Array.from({length:Math.min(count,b+1)-a},(_,i)=>{
          const j=i+a;
          return table==="profiles"?profile("p"+j):{id:"m"+j,profile_id:(j<125?"old":"p")+j,role:j?"member":"owner"};
        });
        if(fault==="short" && a>0)data.pop();
        return {count,data};
      },
      then(done){
        sizes.push(filters.id.length);
        done(fault==="missing"?{data:[]}:{data:filters.id.map(profile)});
      },
    };
    return c;
  }};
  const modules={...common,
    "@supabase/supabase-js":{createClient:()=>sr},
    "@/lib/supabase/auth-helpers":{requireManagerOrAdmin:async()=>({supabase:sr,profile:{id:"p0",role:"manager"}})},
    "./MemberActions":{AddMemberButton:p=>{forms.push(p.candidates);return "ADD"},RemoveMemberButton:()=>"REMOVE"},
    "./CreateGroupForm":{CreateGroupForm:p=>{forms.push(p.members);return "CREATE"}},
  };
  return {sizes,forms,render:async(mode=edit)=>renderToStaticMarkup(await mode(modules).default({
    params:Promise.resolve({id:"g"}),searchParams:Promise.resolve({}),
  }))};
}
test("Neue Gruppe hat alle verfügbaren Profile außer dem eigenen, auch ohne Anzeigenamen",async()=>{
  const f=fixture();
  await f.render(create);
  assert.equal(f.forms[0].length,1100);
  assert.equal(f.forms[0].at(-1).label,"namep1100");
  assert.ok(!f.forms[0].some(p=>p.id==="p0"));
});
test("Gruppenverwaltung grenzt vorhandene Mitglieder ab und lädt inaktive Profile in Blöcken",async()=>{
  const f=fixture();
  const html=await f.render();
  assert.match(html,/Mitglieder · 1001/);
  assert.equal(f.forms[0].length,225);
  assert.equal((html.match(/REMOVE/g)||[]).length,1000);
  assert.deepEqual(f.sizes,[60,60,5]);
  assert.ok(!f.forms[0].some(p=>p.id==="p1000"));
});
test("Fehlende oder verkürzte Liste führt nicht zu falschen Aktionen",async()=>{
  for(const fault of ["conversation_members","short","missing","load"]){
    const html=await fixture(fault).render();
    assert.match(html,/nicht vollständig|nicht geladen/);
    assert.doesNotMatch(html,/ADD|REMOVE|Mitglieder · 0|internal/);
  }
  assert.doesNotMatch(await fixture("profiles").render(create),/CREATE/);
  assert.doesNotMatch(await fixture("profiles").render(),/ADD/);
  await assert.rejects(fixture("direct").render(),/404/);
});
for(const [file,fn,field,limit] of [["new/CreateGroupForm","CreateGroupForm","members",40],["[id]/MemberActions","AddMemberButton","candidates",20]]){
  test(fn+" erreicht weitere Treffer ohne Änderung an der Auswahl",()=>{
    let n=limit;
    const react={useTransition:()=>[false,()=>{}],useMemo:fn=>fn(),useState:initial=>{
      if(initial===false)return [true,()=>{}];
      if(initial===limit)return [n,inc=>{n=inc(n)}];
      return [initial,()=>{}];
    }};
    const mod=compile(file)({...common,react,"@/lib/inbox/conversations":{}});
    const options=Array.from({length:limit+1},(_,i)=>({id:String(i),label:"Profil-"+i+"!"}));
    const render=()=>mod[fn]({[field]:options,conversationId:"g"});
    const tree=render();
    assert.ok(!renderToStaticMarkup(tree).includes("Profil-"+limit+"!"));
    function find(node){
      if(Array.isArray(node))return node.map(find).find(Boolean);
      if(!node?.props)return null;
      if(node.type==="button"&&renderToStaticMarkup(node).includes("Mehr anzeigen"))return node;
      return find(node.props.children);
    }
    find(tree).props.onClick();
    assert.ok(renderToStaticMarkup(render()).includes("Profil-"+limit+"!"));
  });
}
