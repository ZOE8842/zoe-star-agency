const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const {createClient} = require("@supabase/supabase-js");
const root = path.join(__dirname, "..");
const load = require("jiti")(__filename);
const {inviteWindow} = load(path.join(root,"lib/invite-status.ts"));
const {knownCount} = load(path.join(root,"app/portal/admin/messages/overview.ts"));
const src=fs.readFileSync(path.join(root,"app/portal/admin/page.tsx"),"utf8");
const start=src.indexOf("  const recentFrom =");
const end=src.indexOf("  const recentTickets =",start);
assert.ok(start>0 && end>start);
const logic = ts.transpileModule("async function check(supabase,isAdmin,profile,now,knownCount,inviteWindow){"+
  src.slice(start,end)+"return {recentBadge,invitesFailed,signupsFailed,totalUsers,activeCreators,upcomingEvents,openItems}}",
  {compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
const check=new Function(logic+";return check")();
const stamp = new Date("2026-01-03T11:00:00Z");
async function run(admin,fault) {
  const calls=[];
  const supabase=createClient("https://local.invalid","fixture",{
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
    global:{fetch:async(url,init)=>{
      const u=new URL(url);
      const table=u.pathname.split("/").pop();
      const head=init.method==="HEAD";
      assert.ok(head||init.method==="GET");
      calls.push({table,head,q:u.searchParams});
      if(fault===table || fault==="counts" && head)return new Response(null,{status:400});
      return new Response(head ? null : '[{"id":"fixture"}]',{headers:{"content-range":"*/0","content-type":"application/json"}});
    }},
  });
  const result=await check(supabase,admin,{id:"manager-1"},stamp,knownCount,inviteWindow);
  return {calls,...result};
}
test("Vorschau begrenzt beide Listen auf sieben Tage und Creator auf die passende Rolle",async()=>{
  const {calls,recentBadge}=await run(true);
  assert.equal(recentBadge,2);
  for(const [table,date] of [["profiles","joined_at"],["invites","created_at"]]){
    const {q}=calls.find(c=>c.table===table && !c.head);
    assert.deepEqual(q.getAll(date),["gte.2025-12-27T11:00:00.000Z","lte.2026-01-03T11:00:00.000Z"]);
    assert.equal(q.get("order"),date+".desc,id.asc");
    assert.equal(q.get("limit"),"5");
    if(table==="profiles")assert.equal(q.get("role"),"eq.creator");
  }
});
test("Manager sehen nur ihre Creator und laden keine Einladungen oder Tickets",async()=>{
  const {calls,recentBadge}=await run(false);
  assert.equal(recentBadge,1);
  assert.equal(calls.some(c=>["invites","support_tickets"].includes(c.table)),false);
  for(const c of calls.filter(c=>c.table==="profiles"))assert.equal(c.q.get("manager_id"),"eq.manager-1");
});
test("Keine unvollständige Vorschauzahl und kein falscher Nullstand",async()=>{
  for(const table of ["profiles","invites"]){
    const r=await run(true,table);
    assert.equal(r.recentBadge,null);
    assert.equal(r.signupsFailed,table==="profiles");
    assert.equal(r.invitesFailed,table==="invites");
  }
  const ok=await run(true);
  const failed=await run(true,"counts");
  for(const key of ["totalUsers","activeCreators","upcomingEvents","openItems"]){
    assert.equal(ok[key],0);
    assert.equal(failed[key],null);
  }
  assert.match(src,/signupsFailed \? \(\s*<p role="status">/);
  assert.match(src,/invitesFailed \? \(\s*<p role="status">/);
});
