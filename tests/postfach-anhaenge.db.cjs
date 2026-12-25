// Nur temporäres PostgreSQL mit synthetischen Konten, ohne externe Verbindung.
const test=require("node:test");
const assert=require("node:assert/strict");
const {createRequire}=require("node:module");
const {readFileSync,mkdtempSync,rmSync}=require("node:fs");
const {join,resolve,dirname}=require("node:path");
const {randomUUID}=require("node:crypto");
const req=createRequire(resolve(process.env.ZOE_PGTEST || "C:/Projects/_pgtest","package.json"));
const Postgres=req("embedded-postgres").default;
const {Client}=req("pg");
const read=f=>readFileSync(join(__dirname,"../supabase/entwurf/0095_postfach_anhaenge"+f+"_ENTWURF.sql"),"utf8");
test("Zusatzregeln für Speicher und Nachricht, einschließlich Rückweg",{timeout:90000},async()=>{
  const parent=resolve(process.cwd()),dir=mkdtempSync(join(parent,".pg-postfach-"));
  const port=51000+Math.floor(Math.random()*3500),password=randomUUID();
  const pg=new Postgres({databaseDir:join(dir,"data"),user:"postgres",port,password,
    postgresFlags:["-h","127.0.0.1"],persistent:true,onLog:()=>{}});
  const c=new Client({host:"127.0.0.1",port,password,user:"postgres",database:"postgres",statement_timeout:5000});
  const me=randomUUID(),other=randomUUID();
  try{
    await pg.initialise();await pg.start();await c.connect();
    const q=s=>c.query(s);
    await q(`
      create role authenticated;
      create schema storage; create schema auth;
      create function auth.uid() returns uuid language sql stable as $$ select '${me}'::uuid $$;
      create function storage.foldername(text) returns text[] language sql immutable as $$ select string_to_array($1,'/') $$;
      create table storage.objects(bucket_id text,name text);
      create table public.messages(sender_id uuid,attachments text[]);
      insert into storage.objects values ('message-attachments','${me}/a'),
        ('message-attachments','${other}/b'),('other','${other}/c');
      alter table storage.objects enable row level security;
      alter table public.messages enable row level security;
      grant usage on schema storage,auth to authenticated;
      grant select on storage.objects to authenticated;
      grant insert on public.messages to authenticated;
      create policy staff_read on storage.objects for select to authenticated using(true);
      create policy staff_send on public.messages for insert to authenticated with check(true);
    `);
    const names=async()=>(await q("select name from storage.objects")).rows.map(r=>r.name).sort();
    await q("set role authenticated");assert.equal((await names()).length,3);await q("reset role");
    await q(read(""));await q("set role authenticated");
    assert.deepEqual(await names(),[me+"/a",other+"/c"].sort());
    await q(`insert into public.messages values ('${me}',array['x']),(null,'{}')`);
    const denied=`insert into public.messages values ('${other}',array['x'])`;
    await assert.rejects(q(denied),{code:"42501"});
    await assert.rejects(q("insert into public.messages values (null,array['x'])"),{code:"42501"});
    await q("reset role");await q(read("_rueckweg"));await q("set role authenticated");
    assert.equal((await names()).length,3);await q(denied);
  }finally{
    await c.end();await pg.stop();
    assert.equal(dirname(resolve(dir)),parent);
    rmSync(dir,{recursive:true,force:true});
  }
});
