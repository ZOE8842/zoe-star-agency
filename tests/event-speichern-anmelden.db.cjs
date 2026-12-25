// Separat starten: node --test tests/event-speichern-anmelden.db.cjs
// Zusammenspiel 0092 (event_save_atomar, FOR UPDATE auf events) und Vorlage letzter Platz
// (Trigger mit FOR NO KEY UPDATE auf events) in einer eigens gestarteten lokalen Instanz.
// Keine Verbindung zu Supabase, nichts wird eingespielt.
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
const read = f => readFileSync(join(__dirname, "../supabase", f), "utf8").replaceAll("\r", "");
const base = read("migrations/0001_initial_schema.sql");
const m0092 = read("entwurf/0092_event_speichern_atomar_ENTWURF.sql");
const platz = read("entwurf/0093_event_letzter_platz_ENTWURF.sql");
const uuid = n => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const [admin, a, b, ev] = [100, 1, 2, 900].map(uuid);

const payload = max => JSON.stringify({
  title: "Event", description: null, category: "live", source: "agency", start_at: "2027-01-02T18:00",
  end_at: null, max_participants: max, prize_description: null, registration_url: null, rules: null,
  cover_image_url: null, status: "open", visibility_mode: "all", requires_registration: true,
  target_categories: null, target_languages: null,
});

test("0092 Speichern und Anmeldung mit Platzgrenze laufen nacheinander", {timeout: 120000}, async t => {
  const parent = resolve(process.cwd());
  const dir = mkdtempSync(join(parent, ".pg-speichern-anmelden-"));
  const port = 51000 + Math.floor(Math.random() * 3500);
  const password = randomUUID();
  const pg = new EmbeddedPostgres({databaseDir: join(dir, "data"), user: "postgres",
    port, password, postgresFlags: ["-h", "127.0.0.1"], persistent: true, onLog: () => {}});
  const clients = [];
  async function connect(uid) {
    const conn = new Client({host: "127.0.0.1", port, password, user: "postgres", database: "postgres",
      connectionTimeoutMillis: 5000, statement_timeout: 15000});
    await conn.connect();
    clients.push(conn);
    await conn.query("set timezone = 'UTC'");
    if (uid) {
      await conn.query("select set_config('test.uid',$1,false)", [uid]);
      await conn.query("set role authenticated");
    }
    return conn;
  }
  // Wartet der zweite Teilnehmer wirklich auf den ersten?
  async function blockiert(root, wer, durch) {
    for (let i = 0; i < 100; i++) {
      const r = await root.query("select $1::integer = any(pg_blocking_pids($2::integer)) as b", [durch.processID, wer.processID]);
      if (r.rows[0].b) return true;
      await wait(20);
    }
    return false;
  }
  const save = (c, version, max) => c.query(
    "select public.event_save_atomar($1,$2,'open','all','{}'::uuid[],$3::jsonb,'{}'::uuid[]) r",
    [ev, version, payload(max)]).then(x => x.rows[0].r);
  const anmelden = (c, who) => c.query("insert into event_signups(event_id,creator_id) values($1,$2)", [ev, who]);
  try {
    const frist = new Promise((_, nein) => setTimeout(() => nein(Error("Postgres-Start")), 75000).unref());
    await Promise.race([(async () => { await pg.initialise(); await pg.start(); })(), frist]);
    const root = await connect();
    await root.query(`
      create role authenticated; create role anon;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as
        $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
      grant usage on schema auth to authenticated; grant execute on function auth.uid() to authenticated;
      create table profiles(id uuid primary key, role text not null, status text not null default 'active');
      create function public.portal_access_ok() returns boolean language sql stable as $$ select true $$;
      ${base.slice(base.indexOf("create type event_category"), base.indexOf("create type slot_status"))}
      ${base.slice(base.indexOf("create table events ("), base.indexOf("-- SLOTS "))}
      alter table events add column source text default 'agency', add column registration_url text,
        add column prize_description text, add column rules text,
        add column visibility_mode text default 'all' check (visibility_mode in ('all','selected')),
        add column requires_registration boolean not null default true,
        add column target_categories text[], add column target_languages text[];
      create table event_allowed_profiles(id uuid primary key default gen_random_uuid(),
        event_id uuid not null references events(id) on delete cascade,
        profile_id uuid not null references profiles(id) on delete cascade, unique(event_id, profile_id));
      alter table event_allowed_profiles enable row level security;
      insert into profiles values ('${admin}','admin','active'),('${a}','creator','active'),('${b}','creator','active');
      insert into events(id,title,start_at,created_by,max_participants,status)
        values ('${ev}','Event',now(),'${admin}',2,'open');
      grant usage on schema public to authenticated;
      alter table event_signups enable row level security;
      grant select,insert,delete on event_signups to authenticated;
      create policy own on event_signups for all to authenticated
        using (creator_id=current_setting('test.uid')::uuid)
        with check (creator_id=current_setting('test.uid')::uuid);
    `);
    await root.query(m0092);
    await root.query(platz);
    const adm = await connect(admin), x = await connect(a), y = await connect(b);
    const belegt = async () => Number((await root.query(
      "select count(*) n from event_signups where event_id=$1 and status in ('signed','confirmed')", [ev])).rows[0].n);

    await t.test("Speichern mit kleinerer Platzzahl hält die Sperre, Anmeldung wartet und sieht die neue Grenze", async () => {
      await root.query("truncate event_signups");
      await anmelden(x, a);                       // 1 von 2 belegt
      await adm.query("begin");
      assert.equal((await save(adm, 0, 1)).ok, true);   // Grenze auf 1, noch nicht bestätigt
      const zweite = anmelden(y, b).then(() => null, e => e.code);
      assert.equal(await blockiert(root, y, adm), true, "Anmeldung wartet auf das Speichern");
      await adm.query("commit");
      assert.equal(await zweite, "ZEC01", "nach dem Speichern ist das Event mit 1 Platz voll");
      assert.equal(await belegt(), 1);
    });

    await t.test("Laufende Anmeldung hält die Sperre, Speichern wartet und läuft danach ohne Verklemmung", async () => {
      await root.query("truncate event_signups");
      await root.query("update events set max_participants = 2 where id = $1", [ev]);
      const stand = Number((await root.query("select bearbeitungsstand from events where id=$1", [ev])).rows[0].bearbeitungsstand);
      await x.query("begin");
      await anmelden(x, a);
      const speichern = save(adm, stand, 2).then(r => r, e => ({fehler: e.code}));
      assert.equal(await blockiert(root, adm, x), true, "Speichern wartet auf die Anmeldung");
      await x.query("commit");
      const r = await speichern;
      assert.equal(r.ok, true, JSON.stringify(r));
      assert.equal(await belegt(), 1);
    });

    await t.test("Abgebrochene Anmeldung gibt die Sperre frei, Speichern läuft danach", async () => {
      await root.query("truncate event_signups");
      const stand = Number((await root.query("select bearbeitungsstand from events where id=$1", [ev])).rows[0].bearbeitungsstand);
      await y.query("begin");
      await anmelden(y, b);
      const speichern = save(adm, stand, 3).then(r => r, e => ({fehler: e.code}));
      assert.equal(await blockiert(root, adm, y), true);
      await y.query("rollback");
      assert.equal((await speichern).ok, true);
      assert.equal(await belegt(), 0);
    });
  } finally {
    await Promise.allSettled(clients.map(client => client.end()));
    await pg.stop();
    assert.equal(dirname(resolve(dir)), parent);
    rmSync(dir, {recursive: true, force: true});
  }
});
