// Separat ausführen: node --test tests/match-zwei-anfragen.db.cjs
const test = require("node:test");
const assert = require("node:assert/strict");
const {createRequire} = require("node:module");
const {readFileSync,mkdtempSync,rmSync} = require("node:fs");
const {join,resolve,dirname} = require("node:path");
const {randomUUID} = require("node:crypto");
const {setTimeout: wait} = require("node:timers/promises");
const req = createRequire(resolve(process.env.ZOE_PGTEST || "C:/Projects/_pgtest","package.json"));
const Postgres = req("embedded-postgres").default;
const {Client} = req("pg");
const read = f => readFileSync(join(__dirname,"../supabase",f),"utf8").replaceAll("\r","");
const base = read("migrations/0019_big_match_align.sql");
const up = read("entwurf/0097_match_zwei_anfragen_ENTWURF.sql");
const down = read("entwurf/0097_match_zwei_anfragen_rueckweg_ENTWURF.sql");
const a=randomUUID(), b=randomUUID();
const insert = (db,owner=a,state="requested") => db.query(
  "insert into match_requests(profile_id,status,own_level,match_type) values ($1,$2,'Newcomer','Battle') returning id",
  [owner,state]).then(r=>r.rows[0].id);

test("Zwei offene Match-Anfragen pro Profil", {timeout:110000},async t=>{
  const parent=resolve(process.cwd()), dir=mkdtempSync(join(parent,".pg-match-"));
  const port=51000+Math.floor(Math.random()*3500), password=randomUUID();
  const pg=new Postgres({databaseDir:join(dir,"data"),user:"postgres",port,password,
    postgresFlags:["-h","127.0.0.1"],persistent:true,onLog:()=>{}});
  const clients=[];
  async function connect(){
    const c=new Client({host:"127.0.0.1",port,password,user:"postgres",database:"postgres",
      statement_timeout:8000,connectionTimeoutMillis:5000});
    await c.connect(); clients.push(c); return c;
  }
  try{
    const deadline=new Promise((_,reject)=>setTimeout(()=>reject(Error("Postgres-Start")),75000).unref());
    await Promise.race([(async()=>{await pg.initialise();await pg.start()})(),deadline]);
    const root=await connect(), first=await connect(), second=await connect();
    await root.query(`
      create role anon; create role authenticated;
      create table profiles(id uuid primary key);
      insert into profiles values ('${a}'),('${b}');
      ${base.slice(base.indexOf("create table match_requests"),base.indexOf("alter table match_requests enable"))}
      alter table match_requests enable row level security;
      create policy own on match_requests to authenticated using (profile_id='${a}'::uuid)
        with check (profile_id='${a}'::uuid);
      grant select,insert,update on match_requests to authenticated;
    `);
    await first.query("set role authenticated");
    await second.query("set role authenticated");
    const n=async()=>Number((await root.query("select count(*) n from match_requests where profile_id=$1 and status in ('requested','in_review','partner_found')",[a])).rows[0].n);
    async function seed(){
      await root.query("truncate match_requests");
      await insert(first,a,"in_review");
    }
    await t.test("Ohne Vorlage werden zwei gleichzeitige Einreichungen zur zweiten und dritten",async()=>{
      await seed();await first.query("begin");await insert(first);await insert(second);
      await first.query("commit");assert.equal(await n(),3);
    });
    await root.query(up);await root.query(up);
    for (const commit of [true,false]){
      await t.test(commit?"Dritte Anfrage wird abgewiesen":"Nach Abbruch wird die wartende zweite angenommen",async()=>{
        await seed();
        await first.query("begin");await insert(first);
        const pending=insert(second).then(()=>null,e=>e.code);
        let blocked=false;
        for(let i=0;i<80;i++){
          const r=await root.query("select $1::integer=any(pg_blocking_pids($2::integer)) as blocked",
            [first.processID,second.processID]);
          if(r.rows[0].blocked){blocked=true;break;}
          await wait(20);
        }
        await insert(root,b);
        await first.query(commit?"commit":"rollback");
        assert.equal(await pending,commit?"ZMR01":null);
        assert.equal(blocked,true);assert.equal(await n(),2);
      });
    }
    await t.test("Wiederöffnen zählt, Statuswechsel nicht, Abschluss gibt Platz frei",async()=>{
      const failed=await insert(first,a,"rejected");
      const reopen=()=>first.query("update match_requests set status='requested' where id=$1",[failed]);
      await assert.rejects(reopen(),{code:"ZMR01"});
      await first.query("update match_requests set status='partner_found' where status='requested'");
      assert.equal(await n(),2);
      await first.query("update match_requests set status='scheduled' where status='in_review'");
      await reopen();assert.equal(await n(),2);
    });
    await t.test("Fester Snapshot ohne Zusage, Rückweg erhält alle Einträge",async()=>{
      await first.query("begin isolation level repeatable read");
      await assert.rejects(insert(first),{code:"ZMR02"});await first.query("rollback");
      await root.query(down);await root.query(down);
      assert.equal(await n(),2);await insert(first);assert.equal(await n(),3);
    });
  }finally{
    await Promise.allSettled(clients.map(c=>c.end()));
    await pg.stop();
    assert.equal(dirname(resolve(dir)),parent);
    rmSync(dir,{recursive:true,force:true});
  }
});
