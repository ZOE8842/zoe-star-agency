// Isolierte Renderprüfung, alle Abfragen und Komponenten mit Aktionen sind lokal ersetzt.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const ts=require("typescript");
const { renderToStaticMarkup }=require("react-dom/server");
const root=path.join(__dirname,"..");
const load=require("jiti")(__filename);
const filters=load(path.join(root,"app/portal/admin/events/filter.ts"));
const audience=load(path.join(root,"app/portal/admin/events/audience.ts"));
const matching=load(path.join(root,"lib/event-audience.ts"));
const event={id:"e",title:"Testtermin",source:"agency",category:"live",status:"open",start_at:"2032-04-04T20:00:00Z",
  end_at:"2032-04-04T21:00:00Z",visibility_mode:"selected",target_categories:["Comedy"],target_languages:["de"]};
function fixture({profile={},allowed=true,fault="",status="open",n=1}={}){
  const calls=[];
  const creator={id:"c",role:"creator",creator_category:"Comedy",language:"de",...profile};
  const item={...event,status};
  const supabase={from(table){
    const select={};
    const query={
      select(fields,opts){
        if(table==="profiles"){
          assert.ok(fields.includes("creator_category"));assert.ok(!fields.split(", ").includes("category"));
          assert.equal(opts.count,"exact");
        }
        return this;
      },
      eq(k,v){select[k]=v;return this},in(){return this},order(){return this},or(){return this},
      gte(){return this},lt(){return this},limit(){return this},
      async range(a,b){
        if(table==="events")return {data:[item],count:1,error:null};
        calls.push([table,a,b]);
        if(table==="profiles")assert.deepEqual(select,{role:"creator",status:"active"});
        else {assert.equal(table,"event_allowed_profiles");assert.equal(select.event_id,"e")}
        if(fault===table)return {error:{message:"internal"},data:null,count:null};
        const data=Array.from({length:Math.min(b+1,n)-a},(_,i)=>{
          const id=String(fault==="duplicate"&&a>0?0:a+i);
          return table==="profiles"?{id,display_name:"Test"+id,language:"fr",creator_category:"Musik"}:{profile_id:id};
        });
        if(fault==="short")data.pop();
        return {data,count:fault==="changed"&&a>0?n+1:n,error:null};
      },
      async maybeSingle(){
        if(table==="events")return {data:item};
        if(table==="event_allowed_profiles")return {data:allowed?{event_id:"e"}:null};
        return {data:null};
      },
      then(done){
        const data=table==="events"?[item]:table==="event_allowed_profiles"&&allowed?[{event_id:"e"}]:[];
        done({data,error:null,count:data.length});
      },
    };
    return query;
  }};
  const forms=[];
  const auth=async()=>({supabase,profile:creator});
  const form={EventForm:p=>{forms.push(p);return "FORM"}};
  const modules={
    "react/jsx-runtime":require("react/jsx-runtime"),
    "next/link":{__esModule:true,default:"a"},
    "next/navigation":{notFound(){throw Error("404")}},
    "@/lib/supabase/auth-helpers":{getAuthedProfile:auth,requireManagerOrAdmin:auth},
    "@/components/PortalNav":{PortalNav:()=>null},"@/lib/event-audience":matching,
    "./filter":filters,"../filter":filters,"./audience":audience,"../audience":audience,"./EventForm":form,"../EventForm":form,
    "./SignupButtons":{SignupButtons:()=>null},"@/components/events/EventCoverLightbox":{EventCoverLightbox:()=>null},
    "./EventChatActions":{EventChatActions:()=>null},"./DeleteEventButton":{DeleteEventButton:()=>null},"./StatusActions":{StatusActions:()=>null},
  };
  async function render(admin=false,detail=false){
    const fileName=path.join(root,"app/portal",admin?"admin":"","events",detail?"[id]":"","page.tsx");
    const {outputText}=ts.transpileModule(fs.readFileSync(fileName,"utf8"),{
      fileName,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},
    });
    const page={};
    new Function("exports","require",outputText)(page,k=>{assert.ok(k in modules,k);return modules[k]});
    return renderToStaticMarkup(await page.default({params:Promise.resolve({id:"e"}),searchParams:Promise.resolve({})}));
  }
  return {calls,render,forms,supabase};
}
test("Neue und bearbeitete Termine laden aktive Creator, vorhandene Auswahlen und alle Seiten",async()=>{
  const f=fixture({profile:{role:"admin"},n:1001});
  await f.render(true,false);await f.render(true,true);
  assert.equal(f.forms[0].creators.length,1001);
  assert.deepEqual(f.forms[0].availableCategories,["Musik"]);
  assert.deepEqual(f.forms[1].availableCategories,["Comedy","Musik"]);
  assert.deepEqual(f.forms[1].availableLanguages,["de","fr"]);
  assert.equal(f.forms[1].initial.allowed_profile_ids.length,1001);
  assert.equal(f.forms[1].initial.category,"live");
});
test("Bei unvollständiger Zielgruppe kann der gespeicherte Empfängerkreis nicht überschrieben werden",async()=>{
  for(const fault of ["profiles","event_allowed_profiles","short","duplicate","changed"]){
    const f=fixture({profile:{role:"admin"},fault,n:501});
    const html=await f.render(true,true);
    assert.match(html,/nicht vollständig/);assert.doesNotMatch(html,/internal|FORM/);
  }
  assert.match(await fixture({n:0}).render(true),/FORM/);
});
test("Kategorie aus dem Onboarding, Sprache und Auswahl gelten gemeinsam in Liste und Detail",async()=>{
  const f=fixture();
  assert.match(await f.render(),/Testtermin/);
  assert.match(await f.render(false,true),/Testtermin/);
  for(const input of [{profile:{language:"fr"}},{profile:{creator_category:null,category:"Comedy"}},{allowed:false}]){
    const denied=fixture(input);
    assert.doesNotMatch(await denied.render(),/Testtermin/);
    await assert.rejects(denied.render(false,true),/404/);
  }
});
test("Team sieht veröffentlichte Termine, Manager können keine Entwürfe im Creator-Detail öffnen",async()=>{
  const options={profile:{role:"manager",creator_category:null},allowed:false};
  const f=fixture(options);
  assert.match(await f.render(),/Testtermin/);
  assert.match(await f.render(false,true),/Testtermin/);
  await assert.rejects(fixture({...options,status:"draft"}).render(false,true),/404/);
});

async function list(tab, items, page="1", fault="") {
  const calls=[];
  const supabase=require("@supabase/supabase-js").createClient("https://local.invalid","fixture",{
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
    global:{fetch:async(url,init)=>{
      assert.equal(init.method,"GET");
      const u=new URL(url);
      const table=u.pathname.split("/").pop();
      calls.push({table,q:u.searchParams});
      if(table===fault)return Response.json({message:"internal"},{status:400});
      if(table==="events")return Response.json(items);
      return Response.json([]);
    }},
  });
  const fileName=path.join(root,"app/portal/events/page.tsx");
  const {outputText}=ts.transpileModule(fs.readFileSync(fileName,"utf8"),{
    fileName,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},
  });
  const modules={
    "react/jsx-runtime":require("react/jsx-runtime"),
    "next/link":{__esModule:true,default:"a"},
    "@/lib/supabase/auth-helpers":{getAuthedProfile:async()=>({supabase,profile:{id:"test",role:"creator",creator_category:"Comedy",language:"de"}})},
    "@/components/PortalNav":{PortalNav:()=>null},"@/lib/event-audience":matching,
  };
  const mod={};new Function("exports","require",outputText)(mod,k=>modules[k]);
  const html=renderToStaticMarkup(await mod.default({searchParams:Promise.resolve({tab,seite:page})}));
  return {html,calls,q:calls[0].q};
}
test("Offene Termine ohne Enddatum werden in beiden Quellen berücksichtigt, archivierte bleiben im Archiv",async()=>{
  for(const tab of ["agency","tiktok"]){
    const {q,html}=await list(tab,[{...event,source:tab,visibility_mode:"all",end_at:null}]);
    assert.match(html,/Testtermin/);
    assert.equal(q.get("status"),"in.(open,closed)");
    assert.match(q.getAll("or")[0],/^\(end_at.is.null,end_at.gte\./);
    if(tab==="agency")assert.equal(q.getAll("or")[1],"(source.eq.agency,source.is.null)");
    else assert.equal(q.get("source"),"eq.tiktok");
  }
  const {q,html}=await list("past",[{...event,source:"tiktok",registration_url:"https://local.invalid",status:"archived",visibility_mode:"all",end_at:null}]);
  assert.match(q.get("or"),/^\(status.eq.archived,end_at.lt\./);
  assert.doesNotMatch(html,/Auf TikTok teilnehmen/);
});
test("Nach 40 ausgefilterten Events bleibt die nächste Seite ohne Offenlegung der Einträge erreichbar",async()=>{
  const {html,q}=await list("agency",Array.from({length:41},(_,i)=>({...event,id:String(i)})));
  assert.equal(q.get("order"),"start_at.asc,id.asc");assert.equal(q.get("limit"),"41");
  assert.doesNotMatch(html,/Testtermin|Aktuell keine Agency/);
  assert.match(html,/tab=agency&amp;seite=2/);
  const next=await list("agency",[{...event,visibility_mode:"all"}],"2");
  assert.equal(next.q.get("offset"),"40");
  assert.match(next.html,/Testtermin/);
  assert.doesNotMatch(next.html,/Weiter/);
});
test("Fehlende Eventdaten und Anmeldungen werden nicht als leere Ergebnisse angezeigt",async()=>{
  for(const table of ["events","event_allowed_profiles"]){
    const {html}=await list("agency",[event],"1",table);
    assert.match(html,/nicht vollständig/);assert.doesNotMatch(html,/Testtermin|internal|Aktuell keine Agency/);
  }
  const {html}=await list("agency",[{...event,visibility_mode:"all"}],"1","event_signups");
  assert.match(html,/Anmeldestand konnte nicht/);
  assert.doesNotMatch(html,/Anmelden/);
});

async function adminList(params,mode="ok"){
  const queries=[];
  const supabase=require("@supabase/supabase-js").createClient("https://local.invalid","fixture",{
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
    global:{fetch:async(url,init)=>{
      assert.equal(init.method,"GET");
      const u=new URL(url);
      if(u.pathname.endsWith("/profiles"))return Response.json([],{headers:{"content-range":"*/0"}});
      queries.push(u.searchParams);
      if(mode==="range")return Response.json({code:"PGRST103"},{status:416});
      if(mode==="error")return Response.json({message:"internal"},{status:400});
      const offset=Number(u.searchParams.get("offset"));
      const n=Math.max(0,Math.min(80,161-offset))-(mode==="short"?1:0);
      return Response.json(Array.from({length:n},(_,i)=>({...event,id:String(offset+i)})),{headers:{"content-range":"*/161"}});
    }},
  });
  const fileName=path.join(root,"app/portal/admin/events/page.tsx");
  const {outputText}=ts.transpileModule(fs.readFileSync(fileName,"utf8"),{
    fileName,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},
  });
  const modules={
    "react/jsx-runtime":require("react/jsx-runtime"),
    "next/link":{__esModule:true,default:"a"},
    "@/lib/supabase/auth-helpers":{requireManagerOrAdmin:async()=>({supabase,profile:{id:"test",role:"admin"}})},
    "@/components/PortalNav":{PortalNav:()=>null},"./filter":filters,"./audience":audience,"./EventForm":{EventForm:()=>null},
  };
  const mod={};new Function("exports","require",outputText)(mod,k=>modules[k]);
  const html=renderToStaticMarkup(await mod.default({searchParams:Promise.resolve(params)}));
  return {html,q:queries[0]};
}
test("Die Admin-Kachel öffnet exakt künftige offene Termine und die Liste reicht über 80 hinaus",async()=>{
  const text=fs.readFileSync(path.join(root,"app/portal/admin/page.tsx"),"utf8");
  assert.match(text,/value=\{upcomingEvents\} href="\/portal\/admin\/events\?status=offen"/);
  const {q,html}=await adminList({status:"offen",seite:"2"});
  assert.equal(q.get("status"),"eq.open");
  assert.match(q.get("start_at"),/^gte\./);
  assert.equal(q.get("order"),"start_at.asc,id.asc");
  assert.equal(q.get("offset"),"80");assert.equal(q.get("limit"),"80");
  assert.match(html,/events\/80\?status=offen&amp;seite=2/);
  assert.match(html,/status=offen&amp;seite=3/);
  assert.match(html,/161 insgesamt/);
  const all=await adminList({seite:"3"});
  assert.equal(all.q.has("status"),false);assert.equal(all.q.get("order"),"start_at.desc,id.asc");
  assert.doesNotMatch(all.html,/Weiter/);
  assert.equal(filters.eventFilter({status:["offen"],seite:"99e"}).search(1),"");
});
test("Admin-Eventliste unterscheidet Fehler, Teilantwort und entfallene Folgeseite",async()=>{
  for(const mode of ["error","short"]){
    const {html}=await adminList({},mode);
    assert.match(html,/nicht vollständig/);assert.doesNotMatch(html,/Testtermin|internal|Keine Events/);
  }
  const {html}=await adminList({status:"offen",seite:"4"},"range");
  assert.match(html,/Keine Events auf dieser Seite/);
  assert.match(html,/events\?status=offen">Zur ersten Seite/);
});
