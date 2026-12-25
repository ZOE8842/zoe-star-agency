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
const read=f=>readFileSync(join(__dirname,"../supabase/entwurf/0096_profil_selbstschutz"+f+"_ENTWURF.sql"),"utf8");
test("Profilverwaltung, eigene Daten und Rückweg",{timeout:90000},async()=>{
  const parent=resolve(process.cwd()),dir=mkdtempSync(join(parent,".pg-profil-"));
  const port=51000+Math.floor(Math.random()*3500),password=randomUUID();
  const pg=new Postgres({databaseDir:join(dir,"data"),user:"postgres",port,password,
    postgresFlags:["-h","127.0.0.1"],persistent:true,onLog:()=>{}});
  const c=new Client({host:"127.0.0.1",port,password,user:"postgres",database:"postgres",statement_timeout:5000});
  const me=randomUUID(),other=randomUUID();
  try{
    await pg.initialise();await pg.start();await c.connect();
    const q=s=>c.query(s);
    await q(`
      create role authenticated; create role anon; create role service_role;
      create schema auth; grant usage on schema auth to authenticated, service_role;
      create function auth.uid() returns uuid language sql stable as $$ select '${me}'::uuid $$;
      create table profiles(id uuid primary key, role text, status text, manager_id uuid,
        onboarding_completed boolean default false, onboarding_completed_at timestamptz, bio text);
      insert into profiles(id,role,status) values ('${me}','creator','pending'),('${other}','creator','pending');
      grant select,update on profiles to authenticated,service_role;
      alter table profiles enable row level security;
      create policy own on profiles to authenticated using (id=auth.uid()) with check(id=auth.uid());
      create policy server on profiles to service_role using(true);
      create function current_user_role() returns text language sql stable security definer as $$
        select role from profiles where id=auth.uid() $$;
      create policy staff on profiles to authenticated using(current_user_role()='admin');
    `);
    await q(read(""));await q("set role authenticated");
    const update=fields=>q(`update profiles set ${fields} where id='${me}'`);
    for(const field of ["role='admin'","status='active'",`manager_id='${other}'`,
      "onboarding_completed=true","onboarding_completed_at=now()","role='admin',status='active'"]){
      await assert.rejects(update(field),{code:"42501"});
    }
    await update("bio='Beispiel'");
    assert.equal((await q("select bio from profiles")).rows[0].bio,"Beispiel");
    await q("set role service_role");
    await update("onboarding_completed=true,onboarding_completed_at=now(),role='manager'");
    await q("set role authenticated");await assert.rejects(update("status='active'"),{code:"42501"});
    await q("set role service_role");await update("role='admin'");
    await q("set role authenticated");
    assert.equal((await q(`update profiles set status='active' where id='${other}'`)).rowCount,1);
    await update("role='creator'");
    await q("reset role");await q(read("_rueckweg"));await q("set role authenticated");
    assert.equal((await update("status='active'")).rowCount,1);
  }finally{
    await c.end();await pg.stop();
    assert.equal(dirname(resolve(dir)),parent);
    rmSync(dir,{recursive:true,force:true});
  }
});
