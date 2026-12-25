// Separat ausführen: node --test tests/content-fuenf-anfragen.db.cjs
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
const base = read("migrations/0009_creator_services.sql");
const ext = read("migrations/0014_content_helper.sql");
const up = read("entwurf/0094_content_fuenf_anfragen_ENTWURF.sql");
const down = read("entwurf/0094_content_fuenf_anfragen_rueckweg_ENTWURF.sql");
const a=randomUUID(), b=randomUUID();
const insert = (db,owner=a,state="submitted") => db.query(
  "insert into content_reviews(profile_id,status,kind,video_url) values ($1,$2,'profile','https://example.invalid') returning id",
  [owner,state]).then(r=>r.rows[0].id);

test("Fünf offene Content-Anfragen pro Profil", {timeout:110000},async t=>{
  const parent=resolve(process.cwd()), dir=mkdtempSync(join(parent,".pg-content-"));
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
      ${base.slice(base.indexOf("create table if not exists content_reviews"),base.indexOf("alter table content_reviews enable"))}
      ${ext.slice(ext.indexOf("alter table content_reviews"),ext.indexOf("-- 2) Storage"))}
      alter table content_reviews enable row level security;
      create policy own on content_reviews to authenticated using (profile_id='${a}'::uuid)
        with check (profile_id='${a}'::uuid);
      grant select,insert,update on content_reviews to authenticated;
    `);
    await first.query("set role authenticated");
    await second.query("set role authenticated");
    const n=async()=>Number((await root.query("select count(*) n from content_reviews where profile_id=$1 and status in ('submitted','queued','processing','in_review')",[a])).rows[0].n);
    async function seed(){
      await root.query("truncate content_reviews");
      for(const state of ["submitted","queued","processing","in_review"]) await insert(first,a,state);
    }
    await t.test("Ohne Vorlage werden zwei gleichzeitige Einreichungen zur fünften und sechsten",async()=>{
      await seed();await first.query("begin");await insert(first);await insert(second);
      await first.query("commit");assert.equal(await n(),6);
    });
    await root.query(up);await root.query(up);
    for (const commit of [true,false]){
      await t.test(commit?"Sechste Anfrage wird abgewiesen":"Nach Abbruch wird die wartende fünfte angenommen",async()=>{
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
        assert.equal(await pending,commit?"ZCR01":null);
        assert.equal(blocked,true);assert.equal(await n(),5);
      });
    }
    await t.test("Wiederöffnen zählt, Statuswechsel nicht, Abschluss gibt Platz frei",async()=>{
      const failed=await insert(first,a,"failed");
      const reopen=()=>first.query("update content_reviews set status='queued' where id=$1",[failed]);
      await assert.rejects(reopen(),{code:"ZCR01"});
      await first.query("update content_reviews set status='processing' where status='queued'");
      assert.equal(await n(),5);
      await first.query("update content_reviews set status='reviewed' where status='in_review'");
      await reopen();assert.equal(await n(),5);
    });
    await t.test("Fester Snapshot ohne Zusage, Rückweg erhält alle Einträge",async()=>{
      await first.query("begin isolation level repeatable read");
      await assert.rejects(insert(first),{code:"ZCR02"});await first.query("rollback");
      await root.query(down);await root.query(down);
      assert.equal(await n(),5);await insert(first);assert.equal(await n(),6);
    });
  }finally{
    await Promise.allSettled(clients.map(c=>c.end()));
    await pg.stop();
    assert.equal(dirname(resolve(dir)),parent);
    rmSync(dir,{recursive:true,force:true});
  }
});
