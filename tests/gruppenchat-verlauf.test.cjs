// Gruppenverlauf isoliert prüfen. Keine echten Chats, Lese- oder Versandvorgänge.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const ts=require("typescript");
const {renderToStaticMarkup}=require("react-dom/server");
function compile(src) {
  const fileName=path.join(__dirname,"..",src);
  const {outputText}=ts.transpileModule(fs.readFileSync(fileName,"utf8"),{
    fileName,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},
  });
  const execute=new Function("exports","require","process",outputText);
  return modules=>{
    const out={};
    execute(out,k=>{assert.ok(k in modules,k);return modules[k]},{env:{}});
    return out;
  };
}
const page=compile("app/portal/inbox/group/[id]/page.tsx");
const actions=compile("lib/inbox/conversations.ts");
const reply=compile("app/portal/inbox/group/[id]/GroupReplyForm.tsx");
const time=i=>new Date(Date.UTC(2025,0,1,0,i)).toISOString();
function fixture({fault="",n=230,staff=false,member=true,large=false}={}){
  const marks=[],calls=[],sizes=[],problems=[];
  const profile={id:"me",role:staff==="manager"?"manager":staff?"admin":"creator"};
  const sr={from(table){
    const filters={},order=[];
    const chain={
      select(){return chain;},eq(k,v){filters[k]=v;return chain;},
      order(k,opts){order.push([k,opts?.ascending]);return chain;},
      not(){return chain;},
      in(k,ids){filters[k]=ids;return chain;},
      async maybeSingle(){
        if(fault==="lookup-"+table)return {error:{message:"internal"}};
        if(fault==="throw-"+table)throw Error("internal");
        if(fault==="missing-group" && table==="conversations")return {data:null};
        if(table==="conversation_members")return {data:member?{id:"cm"}:null};
        if(table==="conversations")return {data:{id:"g",type:"group",title:"Beispiel"}};
        throw Error(table);
      },
      async range(a,b){
        calls.push([table,a,b]);
        if(fault===table)return {error:{message:"internal"}};
        if(table==="messages"){
          assert.equal(filters.conversation_id,"g");
          assert.deepEqual(order,[["sent_at",false],["id",false]]);
          if(fault==="416")return {error:{code:"PGRST103"},status:416};
          const rows=Array.from({length:n},(_,i)=>({id:"id"+(n-i),body:"M-"+(n-i)+"!",sender_id:"p",sent_at:time(n-i),requires_ack:i===0}));
          const data=rows.slice(a,b+1);
          if(fault==="short")data.pop();
          return {data,count:n};
        }
        if(table==="conversation_members"){
          assert.equal(filters.conversation_id,"g");
          const rows=Array.from({length:large?1001:1},(_,i)=>({profile_id:"p"+i,role:"member"}));
          return {data:rows.slice(a,b+1),count:rows.length};
        }
        if(table==="message_reads"){
          if(!staff)assert.equal(filters.reader_id,"me");
          const rows=Array.from({length:large&&staff?1100:1},(_,i)=>({message_id:filters.message_id[0],reader_id:i?"r"+i:"me"}));
          return {data:rows.slice(a,b+1),count:rows.length};
        }
        throw Error(table);
      },
      then(done){
        if(table!=="profiles")problems.push(table);
        sizes.push(filters.id.length);
        done(fault==="profiles"?{error:{}}:{data:filters.id.map(id=>({id,role:"creator"}))});
      },
    };
    return chain;
  }};
  const mod=page({
    "@/lib/inbox/rows":require("jiti")(__filename)(path.join(__dirname,"../lib/inbox/rows.ts")),
    "react/jsx-runtime":require("react/jsx-runtime"),
    "next/link":{__esModule:true,default:({prefetch,...props})=>require("react").createElement("a",props)},
    "next/navigation":{notFound(){throw Error("404")}},
    "@supabase/supabase-js":{createClient:()=>sr},
    "@/lib/supabase/auth-helpers":{getAuthedProfile:async()=>({profile})},
    "@/components/PortalNav":{PortalNav:()=>null},
    "@/lib/inbox/conversations":{markConversationRead:async(...args)=>{marks.push(args);if(fault==="read-throw")throw Error("internal");return {ok:fault!=="read-failed"}}},
    "@/lib/inbox/profile-labels":{loadProfileLabels:async()=>new Map(),formatPartnerLabel:()=>""},
    "./GroupReplyForm":{GroupReplyForm:p=>p.viewingHistory?"history":"current"},
    "@/components/inbox/GroupMembersDisclosure":{GroupMembersDisclosure:p=>"members="+p.members.length},
    "@/components/inbox/GroupAckButton":{GroupAckButton:p=>"ack="+p.ackCount+"-"+p.acknowledged},
  });
  return {marks,calls,sizes,problems,render:async seite=>renderToStaticMarkup(await mod.default({
    params:Promise.resolve({id:"g"}),searchParams:Promise.resolve({seite}),
  }))};
}
test("230 Nachrichten in stabiler Reihenfolge, erste Seite zeigt die neuesten 50",async()=>{
  const f=fixture(),html=await f.render();
  assert.ok(html.indexOf("M-181!")>=0 && html.indexOf("M-181!")<html.indexOf("M-230!"));
  assert.doesNotMatch(html,/M-180!/);
  assert.match(html,/seite=2/);
  assert.match(html,/ack=1-true/);
  assert.deepEqual(f.marks,[["g",time(230)]]);
  const all=[html];
  for(let n=2;n<=5;n++)all.push(await f.render(String(n)));
  const ids=all.join("").match(/M-\d+!/g);
  assert.equal(ids.length,230);
  assert.equal(new Set(ids).size,230);
  assert.equal(f.marks.length,1);
  assert.match(all[2],/Neuere Nachrichten/);
  assert.match(all[4],/Neueste Nachrichten/);
  assert.doesNotMatch(all[4],/Ältere Nachrichten/);
});
for(const fault of ["short","messages","416"]){
  test("Keine falsche Leermeldung oder Lesemarkierung bei "+fault,async()=>{
    const f=fixture({fault}),html=await f.render(fault==="416"?"9":"1");
    assert.doesNotMatch(html,/Noch keine Nachrichten|internal|M-\d+!/);
    assert.match(html,/nicht vollständig|keine Nachrichten mehr/);
    assert.equal(f.marks.length,0);
  });
}
test("Leerer Verlauf, fehlende Mitgliedschaft und reine Teamansicht",async()=>{
  const f=fixture({n:0});
  assert.match(await f.render(),/Noch keine Nachrichten/);
  assert.equal(f.marks.length,0);
  const denied=fixture({member:false});
  await assert.rejects(denied.render(),/404/);
  assert.equal(denied.calls.length,0);
  const outside=fixture({staff:"manager",member:false});
  await assert.rejects(outside.render(),/404/);
  assert.equal(outside.calls.length,0);
  assert.match(await fixture({staff:"manager"}).render(),/M-230!/);
  const staff=fixture({staff:true,member:false});
  await staff.render();
  assert.equal(staff.marks.length,0);
});
test("Große Mitglieder- und Bestätigungslisten ohne abgeschnittene Zahlen",async()=>{
  const f=fixture({large:true,staff:true});
  const html=await f.render();
  assert.match(html,/members=1001/);
  assert.match(html,/ack=1100-true/);
  assert.ok(Math.max(...f.sizes)<=60);
  assert.deepEqual(f.problems,[]);
  for(const fault of ["profiles","message_reads","conversation_members"]){
    const result=await fixture({fault}).render();
    assert.match(result,/nicht vollständig/);
    assert.doesNotMatch(result,/members=0|ack=0|internal/);
  }
});
test("Lesestand nur für den aktuellen Nutzer bis zur sichtbaren Nachricht, niemals rückwärts",async()=>{
  const seen=[];
  const chain={
    update(data){seen.push(data);return chain},
    eq(k,v){seen.push([k,v]);return chain},
    or(text){seen.push(text);return {error:{}}},
  };
  const mod=actions({
    "next/cache":{revalidatePath(){}},
    "@/lib/supabase/server":{createClient:async()=>({auth:{getUser:async()=>({data:{user:{id:"me"}}})}})},
    "@supabase/supabase-js":{createClient:()=>({from:()=>chain})},
    "@/lib/audit/log":{},
  });
  assert.equal((await mod.markConversationRead("g","x")).ok,false);
  assert.equal((await mod.markConversationRead("g","2099-01-01")).ok,false);
  assert.equal(seen.length,0);
  assert.equal((await mod.markConversationRead("g",time(230))).ok,false);
  assert.deepEqual(seen,[{last_read_at:time(230)},["conversation_id","g"],["profile_id","me"],
    "last_read_at.is.null,last_read_at.lt."+time(230)]);
});
test("Antwort aus dem Verlauf kehrt nur nach Erfolg zur neuesten Seite zurück",async()=>{
  for(const success of [true,false]){
    const routes=[],changes=[];
    let promise;
    const mod=reply({
      "react/jsx-runtime":require("react/jsx-runtime"),
      react:{useState:v=>[v===""?"Beispiel":v,x=>changes.push(x)],useTransition:()=>[false,fn=>{promise=fn()}]},
      "next/navigation":{useRouter:()=>({replace:v=>routes.push(v)})},
      "@/lib/inbox/conversations":{sendToConversation:async()=>{if(success)return {ok:true};throw Error("offline")}},
    });
    mod.GroupReplyForm({conversationId:"g",viewingHistory:true}).props.onSubmit({preventDefault(){}});
    await promise;
    assert.deepEqual(routes,success?["/portal/inbox/group/g"]:[]);
    if(!success){assert.ok(!changes.includes(""));assert.match(changes.at(-1),/nicht bestätigt/);}
  }
});

function delivery(fault="",role="creator"){
  const writes=[],updates=[],invalidations=[];
  const from=table=>{
    const f={};
    const q={
      select(){return q},eq(k,v){f[k]=v;return q},
      single:async()=>({data:table==="profiles"?{role}:fault==="insert"?null:{id:"sent"}}),
      maybeSingle:async()=>({data:table==="conversations"?{type:["channel","dm"].includes(fault)?fault:"group"}:fault==="outside"?null:{role:"member"}}),
      insert(data){writes.push(data);return q},
      update(data){f.data=data;return q},
      or(condition){
        updates.push({table,f,condition});
        if(fault==="transport")throw Error("offline");
        return {error:table===fault?{}:null};
      },
    };
    return q;
  };
  const mod=actions({
    "next/cache":{revalidatePath:path=>{invalidations.push(path);if(fault==="cache")throw Error("reload")}},
    "@/lib/supabase/server":{createClient:async()=>({auth:{getUser:async()=>({data:{user:{id:"me"}}})},from})},
    "@supabase/supabase-js":{createClient:()=>({from})},
    "@/lib/audit/log":{},
  });
  return {writes,updates,invalidations,mod,submit:()=>mod.sendToConversation({conversationId:"g",body:"Lokales Beispiel",requires_ack:true})};
}
test("Manager brauchen Mitgliedschaft zum Senden und Verwalten",async()=>{
  const f=delivery("outside","manager");
  for(const result of [await f.submit(),await f.mod.addConversationMember("g","me"),await f.mod.removeConversationMember("g","other")]){
    assert.equal(result.ok,false);
    assert.match(result.error,/Kein Zugriff/);
  }
  assert.deepEqual(f.writes,[]);
  assert.deepEqual(f.updates,[]);
  assert.equal((await delivery("channel","manager").submit()).ok,true);
});
test("Zeitstempel für Gruppe und Absender dürfen nur vorwärts laufen",async()=>{
  const f=delivery();
  const r=await f.submit();
  assert.equal(r.ok,true);
  assert.equal(r.warning,undefined);
  assert.equal(f.writes[0].requires_ack,false);
  assert.equal(f.updates.length,2);
  for(const {table,f:filters,condition} of f.updates){
    const key=table==="conversations"?"last_message_at":"last_read_at";
    assert.equal(filters.data[key],f.writes[0].sent_at);
    assert.equal(condition,key+".is.null,"+key+".lt."+f.writes[0].sent_at);
    if(table==="conversation_members"){
      assert.equal(filters.profile_id,"me");
      assert.equal(filters.conversation_id,"g");
    }else assert.equal(filters.id,"g");
  }
  assert.ok(f.invalidations.includes("/portal/admin/inbox/groups"));
});
test("Nacharbeit nach bestätigtem Versand löst keine zweite Einfügung aus",async()=>{
  for(const fault of ["conversations","conversation_members","transport","cache"]){
    const f=delivery(fault);
    const r=await f.submit();
    assert.equal(r.ok,true);
    assert.equal(r.id,"sent");
    assert.match(r.warning,/gespeichert/);
    assert.equal(f.writes.length,1);
  }
});
test("Ohne Bestätigung kein Zeitstempel und kein Gruppeneintrag für Direktnachrichten oder fremden Channel",async()=>{
  for(const fault of ["channel","dm","insert"]){
    const f=delivery(fault);
    assert.equal((await f.submit()).ok,false);
    assert.equal(f.updates.length,0);
    assert.equal(f.writes.length,fault==="insert"?1:0);
  }
});

test("Gruppendetail trennt Lesefehler von fehlender Gruppe oder Mitgliedschaft",async()=>{
  for (const table of ["conversation_members","conversations"]) for (const prefix of ["lookup-","throw-"]) {
    const f=fixture({fault:prefix+table});
    const html=await f.render("2");
    assert.match(html,/role="alert"/);
    assert.match(html,/href="\/portal\/inbox\?tab=groups"/);
    assert.match(html,/href="\/portal\/inbox\/group\/g\?seite=2"/);
    assert.doesNotMatch(html,/internal|M-230|Beispiel/);
    assert.deepEqual(f.calls,[]);
    assert.deepEqual(f.marks,[]);
  }
  await assert.rejects(fixture({fault:"missing-group"}).render(),/404/);
});
test("Nicht bestätigter Gruppenlesestand lässt den Verlauf sichtbar",async()=>{
  for (const fault of ["read-throw","read-failed",""]) {
    const f=fixture({fault});
    const html=await f.render();
    assert.match(html,/M-230!/);
    assert.equal(html.includes("Lesestand konnte nicht bestätigt werden"),!!fault);
    assert.doesNotMatch(html,/internal/);
    assert.doesNotMatch(await f.render("2"),/Lesestand konnte nicht/);
    assert.equal(f.marks.length,1);
  }
});
