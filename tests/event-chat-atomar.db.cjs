// Nur lokales PostgreSQL und synthetische Gruppen. Keine echte Anmeldung oder Nachricht.
const test=require("node:test");
const assert=require("node:assert/strict");
const {createRequire}=require("node:module");
const {readFileSync,mkdtempSync,rmSync}=require("node:fs");
const {join,resolve,dirname}=require("node:path");
const {randomUUID}=require("node:crypto");
const {setTimeout:wait}=require("node:timers/promises");
const req=createRequire(resolve(process.env.ZOE_PGTEST || "C:/Projects/_pgtest","package.json"));
const Postgres=req("embedded-postgres").default;
const {Client}=req("pg");
const read=f=>readFileSync(join(__dirname,"../supabase",f),"utf8").replaceAll("\r","");
const initial=read("migrations/0011_inbox_v1.sql");
const up=read("entwurf/0098_event_chat_atomar_ENTWURF.sql");
const down=read("entwurf/0098_event_chat_atomar_rueckweg_ENTWURF.sql");
const admin=randomUUID(),manager=randomUUID(),inactive=randomUUID(),creator=randomUUID(),extra=randomUUID(),event=randomUUID();
const call=(db,expected=null,actor=admin,id=event)=>db.query(
  "select public.event_chat_atomar($1,$2,$3) as result",[id,actor,expected]).then(r=>r.rows[0].result);
test("Event-Chat als eine Transaktion",{timeout:90000},async t=>{
  const parent=resolve(process.cwd()),dir=mkdtempSync(join(parent,".pg-eventchat-"));
  const port=51000+Math.floor(Math.random()*3500),password=randomUUID();
  const pg=new Postgres({databaseDir:join(dir,"data"),user:"postgres",port,password,
    postgresFlags:["-h","127.0.0.1"],persistent:true,onLog:()=>{}});
  const clients=[];
  async function connect(){
    const db=new Client({host:"127.0.0.1",port,password,user:"postgres",database:"postgres",statement_timeout:8000});
    await db.connect();clients.push(db);return db;
  }
  try{
    await pg.initialise();await pg.start();
    const root=await connect(),first=await connect(),second=await connect();
    const q=s=>root.query(s);
    await q(`
      create role anon;create role authenticated;create role service_role bypassrls;
      create table profiles(id uuid primary key,role text,status text);
      create table events(id uuid primary key,title text not null);
      create table event_signups(event_id uuid references events(id),creator_id uuid references profiles(id),
        status text,unique(event_id,creator_id));
      ${initial.slice(initial.indexOf("create table if not exists conversations ("),initial.indexOf("drop policy if exists conv_member_read"))}
      ${read("migrations/0041_event_chat.sql")}
      grant select,insert,update on all tables in schema public to service_role;
      insert into profiles values ('${admin}','admin','active'),('${manager}','manager','active'),
        ('${inactive}','admin','inactive'),('${creator}','creator','active'),('${extra}','creator','active');
      insert into events(id,title) values ('${event}',repeat('Titel',100));
      insert into event_signups values ('${event}','${creator}','confirmed'),('${event}','${extra}','signed'),
        ('${event}','${manager}','confirmed');
      with more as (insert into profiles select gen_random_uuid(),'creator','active' from generate_series(1,1001) returning id)
        insert into event_signups select '${event}',id,'confirmed' from more;
    `);
    await q(up);await q(up);
    const count=async table=>(await q("select count(*)::int as n from "+table)).rows[0].n;
    const link=async()=>(await q("select chat_conversation_id as c from events")).rows[0].c;
    await t.test("Nur über den Server und für einen aktiven Admin",async()=>{
      for(const role of ["anon","authenticated"]){
        await first.query("set role "+role);await assert.rejects(call(first),{code:"42501"});
      }
      await first.query("set role service_role");await second.query("set role service_role");
      for(const actor of [inactive,creator,manager,null])await assert.rejects(call(first,null,actor),{code:"42501"});
      assert.equal((await call(first,null,admin,randomUUID())).status,"conflict");
      assert.equal(await count("conversations"),0);
    });
    await t.test("Unterbrochene Mitgliedsliste hinterlässt weder Gruppe noch Link",async()=>{
      await q(`create function skip_one() returns trigger language plpgsql as $$
        begin if new.profile_id='${manager}' then return null; end if;return new;end;$$;
        create trigger skip_one before insert on conversation_members for each row execute function skip_one();`);
      await assert.rejects(call(first),/event_chat_incomplete/);
      assert.equal(await link(),null);assert.equal(await count("conversations"),0);
      assert.equal(await count("conversation_members"),0);
      await q("drop trigger skip_one on conversation_members");
    });
    await t.test("Abbruch vor dem Commit rollt alle drei Schritte zurück",async()=>{
      await first.query("begin");assert.equal((await call(first)).added,1004);
      await first.query("rollback");
      assert.equal(await count("conversations"),0);assert.equal(await link(),null);
      assert.equal(await count("conversation_members"),0);
    });
    let chat;
    await t.test("Konkurrierende Anlage wartet und erzeugt nur eine Gruppe",async()=>{
      await first.query("begin");const result=await call(first);
      const pending=call(second).then(v=>v,e=>({error:e.message}));
      let blocked=false;
      for(let i=0;i<80;i++){
        const r=await root.query("select $1::integer=any(pg_blocking_pids($2::integer)) as blocked",
          [first.processID,second.processID]);
        if(r.rows[0].blocked){blocked=true;break;}
        await wait(20);
      }
      await first.query("commit");
      assert.equal((await pending).status,"conflict");assert.equal(blocked,true);
      chat=await link();assert.equal(result.conversation_id,chat);
      assert.equal(result.added,1004);assert.equal(result.created,true);
      assert.equal(await count("conversations"),1);assert.equal(await count("conversation_members"),1004);
      const owner=await q("select profile_id from conversation_members where role='owner'");
      assert.deepEqual(owner.rows,[{profile_id:admin}]);
      assert.equal((await q("select length(title) as n from conversations")).rows[0].n,120);
      assert.equal((await q(`select * from conversation_members where profile_id in ('${extra}','${inactive}')`)).rowCount,0);
    });
    await t.test("Abgleich erhält Altmitglieder und Lesestand, ergänzt nur fehlende Mitglieder",async()=>{
      await q(`delete from conversation_members where profile_id='${admin}';
        update conversation_members set last_read_at='2025-01-01T10:00:00Z' where profile_id='${creator}';
        update event_signups set status='confirmed' where creator_id='${extra}';
        update event_signups set status='cancelled' where creator_id='${creator}';`);
      assert.equal((await call(first,randomUUID())).status,"conflict");
      assert.equal((await call(first,chat)).added,2);
      assert.equal((await call(second,chat)).added,0);
      assert.equal(await count("conversation_members"),1005);
      assert.equal((await q(`select role from conversation_members where profile_id='${admin}'`)).rows[0].role,"owner");
      assert.equal((await q(`select * from conversation_members where profile_id='${creator}' and last_read_at='2025-01-01T10:00:00Z'`)).rowCount,1);
      await q("update conversations set type='channel'");
      assert.equal((await call(first,chat)).status,"conflict");
    });
    await t.test("Rückweg erhält den vollständigen Bestand",async()=>{
      await q(down);await q(down);
      await assert.rejects(call(first),{code:"42883"});
      assert.equal(await link(),chat);assert.equal(await count("conversation_members"),1005);
    });
  }finally{
    await Promise.allSettled(clients.map(c=>c.end()));
    await pg.stop();
    assert.equal(dirname(resolve(dir)),parent);
    rmSync(dir,{recursive:true,force:true});
  }
});
