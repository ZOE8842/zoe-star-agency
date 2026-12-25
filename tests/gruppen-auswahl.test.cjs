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
const paging=require("jiti")(__filename)(path.join(root,"paging.ts"));
const common={"../paging":paging,"./paging":paging,"react/jsx-runtime":require("react/jsx-runtime"),"next/link":{__esModule:true,default:"a"},
  "next/navigation":{notFound(){throw Error("404")},useRouter:()=>({})},
  "@/components/PortalNav":{PortalNav:()=>null},"@/lib/inbox/rows":rows};
function fixture(fault=""){
  const sizes=[],forms=[];
  const profile=id=>({id,display_name:null,tiktok_username:"name"+id,role:"creator"});
  const sr={from(table){
    const filters={},order=[];
    const c={
      select(){return c},in(k,ids){filters[k]=ids;return c},eq(k,v){filters[k]=v;return c},order(k){order.push(k);return c},
      maybeSingle:async()=>table==="conversation_members"?
        {data:fault!=="outside" && filters.profile_id==="p0" && filters.conversation_id==="g"?{id:"cm"}:null}:
        fault==="load"?{error:{message:"internal"}}:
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
  return {sizes,forms,render:async(mode=edit,seite)=>renderToStaticMarkup(await mode(modules).default({
    params:Promise.resolve({id:"g"}),searchParams:Promise.resolve({seite}),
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
  await assert.rejects(fixture("outside").render(),/404/);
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
const overview=compile("page");
async function groupList(seite,fault="",count=102){
  const orders=[];
  const query={
    select(cols,opts){assert.equal(opts.count,"exact");return this},
    in(key,values){assert.equal(key,"type");assert.deepEqual(values,["group","channel","event"]);return this},
    order(key){orders.push(key);return this},
    async range(a,b){
      assert.deepEqual(orders,["last_message_at","created_at","id"]);
      assert.equal(b-a,49);
      if(fault==="416")return {status:416,error:{code:"PGRST103"}};
      if(fault==="db")return {error:{message:"internal"}};
      const data=Array.from({length:Math.min(count,b+1)-a},(_,i)=>({id:"g"+(i+a),title:"Test-"+(i+a)+"!",type:"group"}));
      if(fault==="short")data.pop();
      return {data,count};
    }
  };
  const page=overview({...common,"@/lib/supabase/auth-helpers":{requireManagerOrAdmin:async()=>({
    supabase:{from:t=>{assert.equal(t,"conversations");return query}},profile:{role:"manager"},
  })}});
  return renderToStaticMarkup(await page.default({searchParams:Promise.resolve({seite})}));
}
test("Gruppenliste zeigt erste, mittlere und letzte Seite mit stabilem Rückweg",async()=>{
  const first=await groupList(["3"]);
  assert.match(first,/Test-0!/);
  assert.doesNotMatch(first,/Test-50!/);
  const second=await groupList("2");
  assert.match(second,/groups\/g50\?seite=2/);
  assert.match(second,/Seite 2 von 3/);
  assert.match(second,/groups\?seite=3/);
  const third=await groupList("3");
  assert.match(third,/Test-101!/);
  assert.doesNotMatch(third,/Weiter/);
  assert.match(await fixture("load").render(edit,"3"),/groups\?seite=3/);
  assert.match(await fixture().render(edit,"2"),/groups\?seite=2/);
});
test("Gruppenliste trennt fehlgeschlagene oder unvollständige Abfrage und leere Seite",async()=>{
  for(const fault of ["short","db"]){
    const html=await groupList("2",fault);
    assert.match(html,/nicht vollständig/);
    assert.doesNotMatch(html,/Noch keine Gruppen|Test-50|internal/);
  }
  for(const fault of ["416",""]){
    const html=await groupList("4",fault);
    assert.match(html,/Zur ersten Seite/);
    assert.doesNotMatch(html,/Noch keine Gruppen|nicht vollständig/);
  }
  assert.match(await groupList("1","",0),/Noch keine Gruppen/);
});
