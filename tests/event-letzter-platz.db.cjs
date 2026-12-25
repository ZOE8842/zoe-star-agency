// Separat starten: node --test tests/event-letzter-platz.db.cjs
// Zwei Creator-Verbindungen, ausschließlich in einer eigens gestarteten lokalen Instanz.
const test = require("node:test");
const assert = require("node:assert/strict");
const {createRequire} = require("node:module");
const {readFileSync, mkdtempSync, rmSync} = require("node:fs");
const {join, resolve, dirname} = require("node:path");
const {randomUUID} = require("node:crypto");
const {setTimeout: wait} = require("node:timers/promises");
const req = createRequire(resolve(process.env.ZOE_PGTEST || "C:/Projects/_pgtest", "package.json"));
const EmbeddedPostgres = req("embedded-postgres").default;
const {Client} = req("pg");
const read = f => readFileSync(join(__dirname,"../supabase",f),"utf8").replaceAll("\r","");
const base = read("migrations/0001_initial_schema.sql");
const up = read("entwurf/0093_event_letzter_platz_ENTWURF.sql");
const down = read("entwurf/0093_event_letzter_platz_rueckweg_ENTWURF.sql");
const uuid = n => "00000000-0000-4000-8000-" + String(n).padStart(12,"0");
const [a,b,c,one,two] = [1,2,3,10,20].map(uuid);

test("Kapazität bei paralleler Anmeldung", {timeout: 110000}, async t => {
  const parent = resolve(process.cwd());
  const dir = mkdtempSync(join(parent,".pg-platz-"));
  const port = 51000 + Math.floor(Math.random()*3500);
  const password = randomUUID();
  const pg = new EmbeddedPostgres({databaseDir:join(dir,"data"),user:"postgres",
    port,password,postgresFlags:["-h","127.0.0.1"],persistent:true,onLog:()=>{}});
  const clients = [];
  async function connect(uid) {
    const conn = new Client({host:"127.0.0.1",port,password,user:"postgres",database:"postgres",
      connectionTimeoutMillis:5000,statement_timeout:8000});
    await conn.connect();
    clients.push(conn);
    if(uid) {
      await conn.query("set role authenticated");
      await conn.query("select set_config('test.uid',$1,false)",[uid]);
    }
    return conn;
  }
  const add = (conn,who,event=one) => conn.query(
    "insert into event_signups(event_id,creator_id) values($1,$2)",[event,who]);
  const full = {code:"ZEC01"};
  try {
    const deadline = new Promise((_,reject)=>setTimeout(()=>reject(Error("Postgres-Start")),75000).unref());
    await Promise.race([(async()=>{await pg.initialise();await pg.start()})(),deadline]);
    const root = await connect();
    await root.query(`
      create role authenticated; create role anon;
      create table profiles(id uuid primary key);
      ${base.slice(base.indexOf("create type event_category"), base.indexOf("create type slot_status"))}
      ${base.slice(base.indexOf("create table events ("), base.indexOf("-- SLOTS "))}
      insert into profiles values ('${a}'),('${b}'),('${c}');
      insert into events(id,title,start_at,created_by,max_participants)
        values ('${one}','Eins',now(),'${a}',1), ('${two}','Zwei',now(),'${a}',null);
      alter table event_signups enable row level security;
      grant select,insert,delete on event_signups to authenticated;
      create policy own on event_signups for all to authenticated
        using (creator_id=current_setting('test.uid')::uuid)
        with check (creator_id=current_setting('test.uid')::uuid);
    `);
    const x=await connect(a), y=await connect(b);
    const occupied=async()=>Number((await root.query(
      "select count(*) n from event_signups where event_id=$1 and status in ('signed','confirmed')",[one])).rows[0].n);
    await t.test("Ausgangslage ohne Vorlage erlaubt zwei Plätze bei Limit eins",async()=>{
      await x.query("begin"); await add(x,a); await add(y,b); await x.query("commit");
      assert.equal(await occupied(),2);
      await root.query("truncate event_signups");
    });
    await root.query(up); await root.query(up);
    for (const commit of [true,false]) {
      await t.test(commit ? "Zweite Anmeldung wartet und verliert den letzten Platz" :
          "Rollback gibt den Platz für die wartende Anmeldung frei",async()=>{
        await root.query("truncate event_signups");
        await x.query("begin"); await add(x,a);
        const second=add(y,b).then(()=>null,err=>err.code);
        let waiting=false;
        for(let i=0;i<80;i++){
          const locks=await root.query("select $1::integer=any(pg_blocking_pids($2::integer)) as blocked",
            [x.processID,y.processID]);
          if(locks.rows[0].blocked){waiting=true;break;}
          await wait(20);
        }
        await x.query(commit ? "commit" : "rollback");
        assert.equal(await second,commit?"ZEC01":null);
        assert.equal(waiting,true);
        assert.equal(await occupied(),1);
        assert.equal((await y.query("select id from event_signups")).rowCount,commit?0:1);
      });
    }
    await t.test("Bestätigung, Abmeldung und Statuswechsel",async()=>{
      await root.query("update event_signups set status='confirmed'");
      await root.query("insert into event_signups(event_id,creator_id,status) values($1,$2,'rejected')",[one,c]);
      await assert.rejects(root.query("update event_signups set status='signed' where creator_id=$1",[c]),full);
      await y.query("delete from event_signups where creator_id=$1",[b]);
      await root.query("update event_signups set status='signed' where creator_id=$1",[c]);
      assert.equal(await occupied(),1);
    });
    await t.test("Unbegrenzt, Verschieben, Sammelanmeldung und eigene Rechte",async()=>{
      await add(x,a,two); await add(y,b,two);
      await assert.rejects(root.query("update event_signups set event_id=$1 where creator_id=$2",[one,a]),full);
      await root.query("truncate event_signups");
      await assert.rejects(add(x,b),{code:"42501"});
      await assert.rejects(root.query("insert into event_signups(event_id,creator_id) values ($1,$2),($1,$3)",[one,a,b]),full);
      assert.equal(await occupied(),0);
    });
    await t.test("Auch beim nachträglichen Begrenzen bleiben zugesagte Plätze erhalten",async()=>{
      const limit=n=>root.query("update events set max_participants=$2 where id=$1",[two,n]);
      await add(x,a,two);
      await add(y,b,two);
      await root.query("update event_signups set status='confirmed' where creator_id=$1",[a]);
      await assert.rejects(limit(1),{code:"ZEC03"});
      await limit(2);
      await limit(null);
      await root.query("truncate event_signups");
    });
    await t.test("Senkung wartet auf die Anmeldung und berücksichtigt deren Commit oder Abbruch",async()=>{
      const admin=await connect();
      const limit=n=>admin.query("update events set max_participants=$2 where id=$1",[one,n]);
      await limit(2);
      await add(x,a);
      for (const commit of [true,false]) {
        await y.query("begin");
        await add(y,b);
        const change=limit(1).then(()=>null,e=>e.code);
        let waiting=false;
        try {
          for(let i=0;i<80;i++){
            const r=await root.query("select $1::integer=any(pg_blocking_pids($2::integer)) as blocked",
              [y.processID,admin.processID]);
            if(r.rows[0].blocked){waiting=true;break;}
            await wait(20);
          }
        } finally { await y.query(commit?"commit":"rollback"); }
        assert.equal(await change,commit?"ZEC03":null);
        assert.equal(waiting,true);
        const row=(await root.query("select max_participants from events where id=$1",[one])).rows[0];
        assert.equal(row.max_participants,commit?2:1);
        assert.equal(await occupied(),row.max_participants);
        if(commit) await y.query("delete from event_signups where creator_id=$1",[b]);
      }
      await root.query("truncate event_signups");
    });
    await t.test("Kein blindes Zulassen unter festem Snapshot, Rückweg erhält Anmeldungen",async()=>{
      await x.query("begin isolation level repeatable read");
      await assert.rejects(add(x,a),{code:"ZEC02"});
      await x.query("rollback");
      await add(x,a);
      await root.query(down);await root.query(down);
      assert.equal(await occupied(),1);
      await add(y,b);assert.equal(await occupied(),2);
    });
  } finally {
    await Promise.allSettled(clients.map(client=>client.end()));
    await pg.stop();
    assert.equal(dirname(resolve(dir)),parent);
    rmSync(dir,{recursive:true,force:true});
  }
});
