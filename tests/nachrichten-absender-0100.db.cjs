// Separat starten: node --test tests/nachrichten-absender-0100.db.cjs
// ENTWURF 0100 (Absenderschutz messages) in einer temporären lokalen Postgres-17-Instanz.
// Policy-Stand vor 0100 wortgleich aus Produktion (25.12., lesend). Keine Verbindung zu Supabase.
const test = require("node:test");
const assert = require("node:assert/strict");
const {createRequire} = require("node:module");
const {readFileSync, mkdtempSync, rmSync} = require("node:fs");
const {join, resolve, dirname} = require("node:path");
const {randomUUID} = require("node:crypto");
const req = createRequire(resolve(process.env.ZOE_PGTEST || "C:/Projects/_pgtest", "package.json"));
const Postgres = req("embedded-postgres").default;
const {Client} = req("pg");
const read = f => readFileSync(join(__dirname, "../supabase/entwurf/0100_nachrichten_absender" + f + "_ENTWURF.sql"), "utf8").replaceAll("\r", "");

test("0100 Absender = eigene Sitzung, nur aktive Teamkonten, Rückweg", {timeout: 90000}, async t => {
  const parent = resolve(process.cwd()), dir = mkdtempSync(join(parent, ".pg-absender-"));
  const port = 51000 + Math.floor(Math.random() * 3500), password = randomUUID();
  const pg = new Postgres({databaseDir: join(dir, "data"), user: "postgres", port, password,
    postgresFlags: ["-h", "127.0.0.1"], persistent: true, onLog: () => {}});
  const c = new Client({host: "127.0.0.1", port, password, user: "postgres", database: "postgres", statement_timeout: 5000});
  const [admin, manager, alt, creator, fremd, wartet, altAdmin] = [1, 2, 3, 4, 5, 6, 7].map(() => randomUUID());
  try {
    await pg.initialise(); await pg.start(); await c.connect();
    const q = (s, p) => c.query(s, p);
    await q(`
      create role authenticated; create role anon; create role service_role bypassrls;
      create schema auth; grant usage on schema auth to authenticated, service_role;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
      grant execute on function auth.uid() to authenticated;
      create type user_role as enum ('admin','manager','creator');
      create type user_status as enum ('active','inactive','pending');
      create table profiles(id uuid primary key, role user_role not null, status user_status not null);
      insert into profiles values ('${admin}','admin','active'),('${manager}','manager','active'),
        ('${alt}','manager','inactive'),('${creator}','creator','active'),('${fremd}','creator','active'),
        ('${wartet}','manager','pending'),('${altAdmin}','admin','inactive');
      create function public.current_user_role() returns user_role language sql stable security definer
        set search_path = public as $$ select role from profiles where id = auth.uid() $$;
      grant execute on function public.current_user_role() to authenticated;
      create table messages(id uuid primary key default gen_random_uuid(), sender_id uuid not null references profiles(id),
        recipient_id uuid, subject text not null, body text not null);
      grant usage on schema public to authenticated, service_role;
      grant select, insert on messages, profiles to authenticated, service_role;
      alter table messages enable row level security;
      create policy "manager admin sends messages" on public.messages for insert
        with check (public.current_user_role() = any (array['manager'::public.user_role, 'admin'::public.user_role]));
      create policy lesen on messages for select using (true);
      -- wie Produktion: Profil-RLS und restriktives Pausen-Gate (hier über Sitzungsvariable schaltbar)
      alter table profiles enable row level security;
      create policy eigenes on profiles for select using (id = auth.uid());
      create function public.portal_access_ok() returns boolean language sql stable as
        $$ select coalesce(current_setting('test.pause', true), '') <> '1' $$;
      grant execute on function public.portal_access_ok() to authenticated;
      create policy portal_pause_gate on messages as restrictive for all to authenticated
        using ((select public.portal_access_ok())) with check ((select public.portal_access_ok()));
    `);
    async function sende(uid, sender, rolle = "authenticated") {
      await q(`select set_config('test.uid', $1, false)`, [uid ?? ""]);
      await q("set role " + rolle);
      try {
        return await q("insert into messages(sender_id, recipient_id, subject, body) values ($1, $2, 'Betreff', 'Text')", [sender, fremd]);
      } finally { await q("reset role"); }
    }
    const abgelehnt = {code: "42501"};

    await t.test("Vor 0100 (Produktion): Manager kann unter fremdem Absender schreiben", async () => {
      assert.equal((await sende(manager, admin)).rowCount, 1);
      assert.equal((await sende(alt, alt)).rowCount, 1, "auch inaktives Teamkonto darf");
    });

    await t.test("Mit 0100: nur eigener Absender und aktives Teamkonto", async () => {
      await q(read("")); await q(read(""));  // idempotent
      await assert.rejects(sende(manager, admin), abgelehnt);
      await assert.rejects(sende(admin, manager), abgelehnt);
      await assert.rejects(sende(alt, alt), abgelehnt);
      await assert.rejects(sende(creator, creator), abgelehnt);
      await assert.rejects(sende(null, manager), abgelehnt);
      await assert.rejects(sende(wartet, wartet), abgelehnt, "ausstehendes Teamkonto");
      await assert.rejects(sende(altAdmin, altAdmin), abgelehnt, "inaktiver Admin");
      assert.equal((await sende(manager, manager)).rowCount, 1);
      assert.equal((await sende(admin, admin)).rowCount, 1);
    });

    await t.test("Pausen-Gate bleibt zusätzlich wirksam", async () => {
      await q("select set_config('test.pause','1',false)");
      try { await assert.rejects(sende(admin, admin), abgelehnt); } finally { await q("select set_config('test.pause','',false)"); }
      assert.equal((await sende(admin, admin)).rowCount, 1);
    });

    await t.test("service_role (Serveraktionen) bleibt unberührt", async () => {
      assert.equal((await sende(null, creator, "service_role")).rowCount, 1);
    });

    await t.test("Rückweg stellt den bisherigen Stand wieder her, zweimal ausführbar", async () => {
      await q(read("_rueckweg")); await q(read("_rueckweg"));
      assert.equal((await sende(manager, admin)).rowCount, 1);
      assert.equal((await sende(alt, alt)).rowCount, 1, "inaktives Teamkonto wie vor 0100");
      const p = await q("select count(*)::int n from pg_policies where tablename='messages' and policyname='manager admin sends messages'");
      assert.equal(p.rows[0].n, 1);
    });
  } finally {
    await c.end(); await pg.stop();
    assert.equal(dirname(resolve(dir)), parent);
    rmSync(dir, {recursive: true, force: true});
  }
});
