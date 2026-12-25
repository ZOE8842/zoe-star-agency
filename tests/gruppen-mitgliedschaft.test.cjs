// Nur lokale Doppelfunktionen. Keine Anmeldung, keine echte Gruppe und kein Versand.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const ts=require("typescript");
const {outputText}=ts.transpileModule(fs.readFileSync(path.join(__dirname,"../lib/inbox/conversations.ts"),"utf8"),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
});
const id=n=>"aa000000-0000-4000-8000-"+String(n).padStart(12,"0");
const me=id(1), other=id(2);
function setup(fault=""){
  const writes=[],audits=[],sizes=[],errors=[];
  function check(v,msg){if(!v)errors.push(msg)}
  const sb={from(table){
    const filters={};
    let op="read",payload;
    const c={
      select(){return c},eq(k,v){filters[k]=v;return c},neq(k,v){filters["not_"+k]=v;return c},
      is(k,v){filters[k]=v;return c},in(k,ids){filters[k]=ids;return c},
      insert(rows,opts){op="insert";payload=rows;if(table==="conversation_members")check(opts?.count==="exact","count");return c},
      delete(opts){op="delete";check(opts?.count==="exact","count");return c},
      single(){return c},maybeSingle(){return c},then(done){done(run())},
    };
    function run(){
      if(op!=="read")writes.push([table,op,payload]);
      if(table==="profiles"){
        check(filters.status==="active" && filters.role.includes("creator"),"active");
        sizes.push(filters.id.length);
        return {count:fault==="inactive"?0:filters.id.length};
      }
      if(table==="conversations"){
        if(op==="read")return {data:{type:fault==="dm"?"dm":"group"}};
        if(op==="insert")return {data:{id:"g"}};
        check(filters.id==="g" && filters.created_by===me && filters.last_message_at===null,"cleanup");
        return {count:1};
      }
      check(table==="conversation_members","table");
      if(op==="delete"){
        check(filters.conversation_id==="g" && filters.profile_id===other && filters.not_role==="owner","owner");
        return {count:fault==="empty"?0:1};
      }
      if(op==="read")return {count:fault==="rollback"?0:2};
      if(fault==="duplicate")return {error:{code:"23505"}};
      if(fault==="rollback"||fault==="uncertain")return {error:{message:"offline"}};
      return {count:fault==="empty"?0:Array.isArray(payload)?payload.length:1};
    }
    return c;
  }};
  const modules={
    "next/cache":{revalidatePath(){}},
    "@/lib/supabase/server":{createClient:async()=>({
      auth:{getUser:async()=>({data:{user:{id:me}}})},
      from:()=>({select(){return this},eq(){return this},single:async()=>({data:{role:fault==="denied"?"creator":"admin"}})}),
    })},
    "@supabase/supabase-js":{createClient:()=>sb},
    "@/lib/audit/log":{writeAudit:async({action})=>audits.push(action)},
  };
  const mod={};
  new Function("exports","require","process",outputText)(mod,k=>modules[k],{env:{},});
  return {writes,audits,sizes,errors,create:memberIds=>mod.createGroupConversation({type:"group",title:"Beispiel",memberIds}),
    add:()=>mod.addConversationMember("g",other),remove:()=>mod.removeConversationMember("g",other)};
}
test("Große Auswahl prüft aktive Profile in Blöcken und zählt ohne Zeilenlimit",async()=>{
  const f=setup();
  const ids=Array.from({length:1050},(_,i)=>id(i+2));
  assert.equal((await f.create([...ids,other.toUpperCase(),me])).ok,true);
  assert.ok(Math.max(...f.sizes)<=60);
  assert.equal(f.writes[1][2].length,1051);
  assert.deepEqual(f.writes[1][2].filter(r=>r.role==="owner").map(r=>r.profile_id),[me]);
  assert.deepEqual(f.errors,[]);
});
test("Ungültige, inaktive oder unzulässige Auswahl erzeugt keine Gruppe",async()=>{
  for(const [fault,ids] of [["inactive",[other]],["",[me.toUpperCase()]],["",["unbekannt"]]]){
    const f=setup(fault);
    assert.equal((await f.create(ids)).ok,false);
    assert.equal(f.writes.length,0);
  }
});
test("Nur eine nachweislich leere neue Gruppe wird zurückgenommen",async()=>{
  for(const fault of ["rollback","uncertain"]){
    const f=setup(fault);
    assert.equal((await f.create([other])).ok,false);
    assert.equal(f.writes.length,fault==="rollback"?3:2);
    assert.deepEqual(f.audits,[]);
    assert.deepEqual(f.errors,[]);
  }
});
test("Keine Mitgliederänderung bei fehlender Rolle oder Direktnachricht",async()=>{
  for(const fault of ["denied","dm"]){
    const f=setup(fault);
    assert.equal((await f.add()).ok,false);
    assert.equal((await f.remove()).ok,false);
    assert.deepEqual(f.writes,[]);
  }
});
test("Duplikat und fehlender Treffer geben keine Erfolgsquittung",async()=>{
  for(const fault of ["empty","duplicate","inactive"]){
    const f=setup(fault);
    assert.equal((await f.add()).ok,false);
    if(fault==="empty")assert.equal((await f.remove()).ok,false);
    assert.deepEqual(f.audits,[]);
    assert.deepEqual(f.errors,[]);
  }
});
test("Bestätigte Änderung mit Ausschluss der Besitzerrolle",async()=>{
  const f=setup();
  assert.ok((await f.add()).ok);
  assert.ok((await f.remove()).ok);
  assert.deepEqual(f.audits,["conversation.member.add","conversation.member.remove"]);
  assert.deepEqual(f.errors,[]);
});
