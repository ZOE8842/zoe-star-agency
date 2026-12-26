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
// B12: gemeinsame deutsche Bezeichnungen (Kategorie, Quelle, Status, Teilnahme)
const labels=load(path.join(root,"app/portal/events/labels.ts"));
const labelModule={"./labels":labels,"../labels":labels,"../../events/labels":labels};
const event={id:"e",title:"Testtermin",source:"agency",category:"live",status:"open",start_at:"2032-04-04T20:00:00Z",
  end_at:"2032-04-04T21:00:00Z",visibility_mode:"selected",target_categories:["Comedy"],target_languages:["de"]};
function fixture({profile={},allowed=true,fault="",status="open",n=1,chat=null,member=false,params={},max=null,belegt}={}){
  const calls=[];
  const creator={id:"c",role:"creator",creator_category:"Comedy",language:"de",...profile};
  const item={...event,status,chat_conversation_id:chat,max_participants:max,requires_registration:true};
  const buttons=[];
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
        // A2: Teilnehmerliste der Admin-Eventseite (eigener Test in event-bestaetigung*); hier ohne Einträge
        if(table==="event_signups")return {data:[],count:0,error:null};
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
        if(fault==="eventRead" && table==="events")return {data:null,error:{message:"internal"}};
        if(table==="events")return {data:item};
        if(table==="event_allowed_profiles")return {data:allowed?{event_id:"e"}:null};
        if(table==="conversation_members"){
          assert.deepEqual(select,{profile_id:creator.id,conversation_id:chat});
          return {data:member?{id:"cm"}:null,error:fault==="membership"?{message:"internal"}:null};
        }
        return {data:null};
      },
      then(done){
        if(table==="event_signups" && fault==="count")return done({error:{message:"internal"},count:null});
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
    "./SignupButtons":{SignupButtons:p=>{buttons.push(p);return null}},"@/components/events/EventCoverLightbox":{EventCoverLightbox:()=>null},
    "./EventChatActions":{EventChatActions:()=>"CHATADMIN"},"./DeleteEventButton":{DeleteEventButton:p=>p.returnTo},"./StatusActions":{StatusActions:()=>null},
    "./SignupConfirmList":{SignupConfirmList:()=>"TEILNEHMER"},
    // A14: Detailseite zählt „voll“ serverseitig; hier ohne Platzgrenze, die Zählung darf nicht laufen
    "@supabase/supabase-js":{createClient:()=>{
      calls.push("voll");                                  // jede Zählung wird vermerkt, auch die unerwartete
      if(belegt===undefined)throw Error("Zählung ohne Platzgrenze");
      return {from(table){
        assert.equal(table,"event_signups");
        return {select(f,o){assert.equal(f,"id");assert.deepEqual(o,{count:"exact",head:true});return this},
          eq(k,v){assert.deepEqual([k,v],["event_id","e"]);return this},
          async in(k,v){assert.deepEqual(v,["signed","confirmed"]);
            return belegt===null?{count:null,error:{message:"internal"}}:{count:belegt,error:null}}};
      }};
    }},
    ...labelModule,
  };
  async function render(admin=false,detail=false){
    const fileName=path.join(root,"app/portal",admin?"admin":"","events",detail?"[id]":"","page.tsx");
    const {outputText}=ts.transpileModule(fs.readFileSync(fileName,"utf8"),{
      fileName,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},
    });
    const page={};
    new Function("exports","require",outputText)(page,k=>{assert.ok(k in modules,k);return modules[k]});
    return renderToStaticMarkup(await page.default({params:Promise.resolve({id:"e"}),searchParams:Promise.resolve(params)}));
  }
  return {calls,render,forms,supabase,buttons};
}
test("A14: Creator sieht „voll“ vor dem Klick, ohne Teilnehmerzahl; unbekannter Stand sperrt nicht",async()=>{
  const voll=fixture({max:2,belegt:2});
  const html=await voll.render(false,true);
  assert.equal(voll.buttons[0].disabled,true);assert.equal(voll.buttons[0].disabledReason,"Event ist voll.");
  assert.match(html,/Max\. 2 Plätze · voll/);assert.doesNotMatch(html,/2 \/ 2/);
  assert.deepEqual(voll.calls.filter(c=>c==="voll"),["voll"]);
  for(const belegt of [1,null]){
    const f=fixture({max:2,belegt});await f.render(false,true);
    assert.equal(f.buttons[0].disabled,false);assert.equal(f.buttons[0].disabledReason,undefined);
  }
  // Ohne Platzgrenze keine Zählung (Fixture wirft sonst)
  const frei=fixture();await frei.render(false,true);assert.equal(frei.buttons[0].disabled,false);
  assert.ok(!frei.calls.includes("voll"));
  // Admins kennen die Zahl aus der eigenen Abfrage: keine Service-Zählung
  const admin=fixture({profile:{role:"admin"},max:2,belegt:2});await admin.render(false,true);
  assert.ok(!admin.calls.includes("voll"));
});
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

async function list(tab, items, page="1", fault="", signups=[]) {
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
      if(table==="event_signups")return Response.json(signups);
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
    "@/components/PortalNav":{PortalNav:()=>null},"@/lib/event-audience":matching,...labelModule,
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
test("A14/B12: Liste benennt den Teilnahmestatus wie das Detail und sagt den aktiven Bereich an",async()=>{
  const ev={...event,visibility_mode:"all"};
  for(const [status,text] of [["signed","Angemeldet"],["confirmed","Bestätigt"],["rejected","Abgelehnt"],["no_show","Nicht erschienen"]]){
    const {html}=await list("agency",[ev],"1","",[{event_id:"e",status}]);
    assert.match(html,new RegExp(">"+text+"<"),status);
    assert.doesNotMatch(html,/no_show|rejected/);
    assert.doesNotMatch(html,/>Anmelden</);                 // keine erneute Anmeldung anbieten
  }
  const {html}=await list("tiktok",[{...ev,source:"tiktok"}]);
  assert.match(html,/<nav aria-label="Eventbereiche"/);
  assert.match(html,/aria-current="page"[^>]*>TikTok-Events</);
  assert.equal((html.match(/aria-current="page"/g)||[]).length,1);
  assert.match(html,/LIVE/);assert.doesNotMatch(html,/· <!-- -->live/);   // Kategorie als deutscher Text
});
test("Nach 40 ausgefilterten Events bleibt die nächste Seite ohne Offenlegung der Einträge erreichbar",async()=>{
  const {html,q}=await list("agency",Array.from({length:41},(_,i)=>({...event,id:String(i)})));
  assert.equal(q.get("order"),"start_at.asc,id.asc");assert.equal(q.get("limit"),"41");
  assert.doesNotMatch(html,/Testtermin|Aktuell keine Agentur/);
  assert.match(html,/tab=agency&amp;seite=2/);
  const next=await list("agency",[{...event,visibility_mode:"all"}],"2");
  assert.equal(next.q.get("offset"),"40");
  assert.match(next.html,/Testtermin/);
  assert.doesNotMatch(next.html,/Weiter/);
});
test("Fehlende Eventdaten und Anmeldungen werden nicht als leere Ergebnisse angezeigt",async()=>{
  for(const table of ["events","event_allowed_profiles"]){
    const {html}=await list("agency",[event],"1",table);
    assert.match(html,/nicht vollständig/);assert.doesNotMatch(html,/Testtermin|internal|Aktuell keine Agentur/);
  }
  const {html}=await list("agency",[{...event,visibility_mode:"all"}],"1","event_signups");
  assert.match(html,/Anmeldestand konnte nicht/);
  assert.doesNotMatch(html,/Anmelden/);
});

async function adminList(params,mode="ok",examples){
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
      if(examples)return Response.json(examples,{headers:{"content-range":"*/"+examples.length}});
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
    ...labelModule,
  };
  const mod={};
  const fixed=class extends Date {
    constructor(...args){super(...(args.length?args:["2026-12-26T00:00:00Z"]))}
  };
  new Function("exports","require","Date",outputText)(mod,k=>modules[k],examples?fixed:Date);
  const html=renderToStaticMarkup(await mod.default({searchParams:Promise.resolve(params)}));
  return {html,q:queries[0]};
}
test("Nur das ZOE-Menü kennzeichnet abgelaufene LIVE-Termine trotz gespeichertem Offen",async()=>{
  const past=Array.from({length:5},(_,i)=>({...event,id:"past"+i,status:"open",category:"live",
    start_at:"2026-12-25T22:00:00Z",end_at:"2026-12-25T23:30:00Z"}));
  const {html}=await adminList({ansicht:"zoe"},"ok",past);
  assert.equal((html.match(/>Abgelaufen</g)||[]).length,5);
  assert.equal((html.match(/Gespeicherter Status „Offen“/g)||[]).length,5);
  assert.match(html,/Kategorie LIVE/);
  assert.match(html,/Ende 26.12.2026, 00:30/);
  assert.doesNotMatch(html,/>Offen</);
  assert.ok(html.includes('href="/portal/admin/events/past0?ansicht=zoe"'));
  for(const params of [{},{ansicht:"klassisch"},{ansicht:["zoe","klassisch"]}]){
    const classic=await adminList(params,"ok",past);
    assert.doesNotMatch(classic.html,/Abgelaufen|Kategorie LIVE|Gespeicherter Status|ansicht=zoe/);
    assert.equal((classic.html.match(/>Offen</g)||[]).length,5);
  }
});
test("ZOE erfindet kein Ende und behält die bisherige Zeitgrenze, Filter und Rückwege",async()=>{
  for(const end_at of [null,"ungültig","2026-12-26T00:00:00Z","2026-12-26T00:00:01Z"]){
    const {html}=await adminList({ansicht:"zoe"},"ok",[{...event,id:"sample",status:"open",
      start_at:"2026-12-25T22:00:00Z",end_at}]);
    assert.doesNotMatch(html,/Abgelaufen|Invalid Date/);
    if(!Number.isFinite(Date.parse(end_at)))assert.match(html,/Beginn liegt zurück.*Ende unbekannt/);
    else assert.match(html,/>Offen</);
  }
  const params={ansicht:"zoe",status:"offen",seite:"2"};
  const {html,q}=await adminList(params);
  assert.equal(q.get("status"),"eq.open");
  assert.match(q.get("start_at"),/^gte\./);
  assert.ok(html.includes("events/80?ansicht=zoe&amp;status=offen&amp;seite=2"));
  assert.ok(html.includes("events?ansicht=zoe&amp;status=offen&amp;seite=3"));
  assert.ok(html.includes('href="/portal/admin/events?ansicht=zoe"'));
  const detail=await fixture({profile:{role:"admin"},params}).render(true,true);
  assert.ok(detail.includes("events?ansicht=zoe&amp;status=offen&amp;seite=2"));
});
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

test("Manager sehen nur ihren Anmeldeumfang und keine unbenutzbaren Adminaktionen",async()=>{
  const profile={role:"manager"};
  const html=await fixture({profile,status:"draft"}).render(true,true);
  assert.match(html,/für dich sichtbare Anmeldungen/);
  assert.doesNotMatch(html,/Vorschau|CHATADMIN|Anmeldungen insgesamt/);
  assert.doesNotMatch(html,/TEILNEHMER|Teilnahme/);        // A2: Bestätigung nur für Admins
  const open=await fixture({profile,chat:"gruppe",member:true}).render(true,true);
  assert.match(open,/Vorschau/);
  assert.match(open,/href="\/portal\/inbox\/group\/gruppe"/);
  assert.doesNotMatch(open,/CHATADMIN/);
});
test("Event-Links für Manager nur mit bestätigter Mitgliedschaft in beiden Ansichten",async()=>{
  const opts={profile:{role:"manager"},chat:"gruppe"};
  for(const adminView of [false,true]){
    const absent=await fixture(opts).render(adminView,true);
    assert.doesNotMatch(absent,/inbox\/group\/gruppe/);
    if(adminView)assert.match(absent,/noch kein Mitglied/);
    const failed=await fixture({...opts,member:true,fault:"membership"}).render(adminView,true);
    assert.match(failed,/nicht geprüft werden/);assert.doesNotMatch(failed,/internal|inbox\/group\/gruppe/);
    assert.match(await fixture({...opts,member:true}).render(adminView,true),/inbox\/group\/gruppe/);
  }
});
test("Admins behalten Vorschau und Chat, Rückweg nach Löschen behält Filter",async()=>{
  const html=await fixture({profile:{role:"admin"},status:"draft",params:{status:"offen",seite:"3"}}).render(true,true);
  assert.match(html,/0 Anmeldungen insgesamt/);
  assert.match(html,/TEILNEHMER/);                         // A2: Teilnehmerliste mit Bestätigung für Admins
  assert.match(html,/fügt niemanden automatisch dem Chat hinzu/);
  assert.match(html,/CHATADMIN/);
  assert.match(html,/Vorschau/);
  assert.match(html,/\/portal\/admin\/events\?status=offen&amp;seite=3/);
});
test("Ladefehler im Editor sind weder 404 noch echte Null",async()=>{
  const profile={role:"admin"};
  const html=await fixture({profile,fault:"eventRead"}).render(true,true);
  assert.match(html,/nicht geladen/);
  assert.doesNotMatch(html,/FORM|CHATADMIN|internal/);
  assert.match(await fixture({profile,fault:"count"}).render(true,true),/Anmeldezahl nicht verfügbar/);
});

// Aktionen als isolierte Aufrufe ohne Browser, Navigation oder Serverzugriff.
async function control(name, props, fail=true) {
  const fileName=path.join(root,"app/portal/admin/events/[id]",name+".tsx");
  const {outputText}=ts.transpileModule(fs.readFileSync(fileName,"utf8"),{
    fileName,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},
  });
  const errors=[],routes=[];
  let pending;
  const action=async()=>{if(fail)throw Error("offline");return {ok:true}};
  const modules={
    "react/jsx-runtime":require("react/jsx-runtime"),
    "react":{useState:initial=>[initial===false?true:initial,v=>{if(typeof v==="string")errors.push(v)}],
      useTransition:()=>[false,fn=>{pending=fn()}],useRef:()=>({current:null}),useEffect(){}},
    "next/navigation":{useRouter:()=>({push:path=>routes.push(path),refresh(){}})},
    "../actions":{adminDeleteEvent:action,adminSetEventStatus:action},
  };
  const out={};
  new Function("exports","require",outputText)(out,k=>modules[k]);
  const tree=out[name](props);
  // B11: Löschen läuft über die getrennte Rückfrage; dort den Knopf „Endgültig löschen“ wählen
  const knoepfe=[];
  (function sammle(n){
    if(Array.isArray(n))return n.forEach(sammle);
    if(!n||typeof n!=="object"||!n.props)return;
    if(n.type==="button")knoepfe.push(n);
    sammle(n.props.children);
  })(tree);
  const btn=name==="StatusActions"?tree.props.children[0].props.children.find(b=>!b.props.disabled)
    :knoepfe.find(b=>[].concat(b.props.children).join("").includes("Endgültig löschen"));
  btn.props.onClick();
  await pending;
  return {errors,routes};
}
test("Status und bestätigtes Löschen fangen Abbrüche ab und navigieren nur nach Erfolg",async()=>{
  const props={eventId:"e",title:"Test",current:"open",returnTo:"/portal/admin/events?status=offen&seite=3"};
  for(const name of ["DeleteEventButton","StatusActions"]){
    const r=await control(name,props);
    assert.deepEqual(r.routes,[]);
    assert.match(r.errors[0],/nicht bestätigt/);
  }
  assert.deepEqual((await control("DeleteEventButton",props,false)).routes,[props.returnTo]);
});
