// Separat starten: node --test tests/profil-selbstschutz-live-trigger.db.cjs
// Nachweis für die Bauleitung (NACHARBEIT-2218, Punkt 1c): Verträglichkeit von 0096 mit dem
// nur in Produktion vorhandenen Trigger prevent_self_role_escalation_trg (Funktionstext
// lesend aus Produktion übernommen, 25.12.2026). Nur temporäres PostgreSQL, synthetische Konten.
const test = require("node:test");
const assert = require("node:assert/strict");
const {createRequire} = require("node:module");
const {readFileSync, mkdtempSync, rmSync} = require("node:fs");
const {join, resolve, dirname} = require("node:path");
const {randomUUID} = require("node:crypto");
const req = createRequire(resolve(process.env.ZOE_PGTEST || "C:/Projects/_pgtest", "package.json"));
const Postgres = req("embedded-postgres").default;
const {Client} = req("pg");
const read = f => readFileSync(join(__dirname, "../supabase/entwurf/0096_profil_selbstschutz" + f + "_ENTWURF.sql"), "utf8").replaceAll("\r", "");

// Wortgleich aus Produktion (pg_get_functiondef), nur zur Nachbildung im Test
const LIVE_TRIGGER = `
CREATE OR REPLACE FUNCTION public.prevent_self_role_escalation()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog', 'public'
AS $function$
begin
  if auth.uid() is null then return new; end if;
  if auth.uid() = old.id and new.role is distinct from old.role then
    raise exception 'role darf vom Profil-Owner nicht geaendert werden' using errcode = '42501';
  end if;
  return new;
end$function$;
CREATE TRIGGER prevent_self_role_escalation_trg BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION prevent_self_role_escalation();`;

test("0096 zusammen mit dem Produktions-Trigger und Rückweg", {timeout: 90000}, async t => {
  const parent = resolve(process.cwd()), dir = mkdtempSync(join(parent, ".pg-profil-live-"));
  const port = 51000 + Math.floor(Math.random() * 3500), password = randomUUID();
  const pg = new Postgres({databaseDir: join(dir, "data"), user: "postgres", port, password,
    postgresFlags: ["-h", "127.0.0.1"], persistent: true, onLog: () => {}});
  const c = new Client({host: "127.0.0.1", port, password, user: "postgres", database: "postgres", statement_timeout: 5000});
  const me = randomUUID(), other = randomUUID();
  try {
    await pg.initialise(); await pg.start(); await c.connect();
    const q = s => c.query(s);
    await q(`
      create role authenticated; create role anon; create role service_role;
      create schema auth; grant usage on schema auth to authenticated, service_role;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
      create table profiles(id uuid primary key, role text, status text, manager_id uuid,
        onboarding_completed boolean default false, onboarding_completed_at timestamptz, bio text);
      insert into profiles(id,role,status) values ('${me}','creator','pending'),('${other}','creator','pending');
      grant select,update on profiles to authenticated,service_role;
      alter table profiles enable row level security;
      create policy own on profiles to authenticated using (id=auth.uid()) with check(id=auth.uid());
      create policy server on profiles to service_role using(true);
      ${LIVE_TRIGGER}
    `);
    await q(`select set_config('test.uid','${me}',false)`);
    const alsCreator = async sql => { await q("set role authenticated"); try { return await q(sql); } finally { await q("reset role"); } };
    const upd = f => alsCreator(`update profiles set ${f} where id='${me}'`);
    const wert = async f => (await q(`select ${f} v from profiles where id='${me}'`)).rows[0].v;

    await t.test("Heute (nur Produktions-Trigger): Rolle geschützt, Status nicht", async () => {
      await assert.rejects(upd("role='admin'"), {code: "42501"});
      assert.equal((await upd("status='active'")).rowCount, 1, "Lücke: eigener Status änderbar");
      await q(`update profiles set status='pending' where id='${me}'`);
    });

    await t.test("Mit 0096: Rolle, Status, Manager und Onboarding geschützt, Bio frei", async () => {
      await q(read(""));
      for (const f of ["role='admin'", "status='active'", `manager_id='${other}'`, "onboarding_completed=true", "onboarding_completed_at=now()"]) {
        await assert.rejects(upd(f), {code: "42501"}, f);
      }
      assert.equal((await upd("bio='frei'")).rowCount, 1);
      assert.equal(await wert("status"), "pending");
      assert.equal(await wert("role"), "creator");
      // Serverseitig (service_role, Onboarding-Aktion) weiterhin möglich
      await q("set role service_role");
      await q(`update profiles set onboarding_completed=true, onboarding_completed_at=now() where id='${me}'`);
      await q("reset role");
      assert.equal(await wert("onboarding_completed"), true);
    });

    await t.test("0096 ein zweites Mal: Fehler ohne Teilzustand, beide Trigger einmal vorhanden", async () => {
      await assert.rejects(q(read("")));
      await q("rollback").catch(() => {});
      const tr = await q("select tgname from pg_trigger where tgrelid='profiles'::regclass and not tgisinternal order by 1");
      assert.deepEqual(tr.rows.map(r => r.tgname), ["prevent_self_role_escalation_trg", "zoe_profil_selbstschutz"]);
    });

    await t.test("Rückweg 0096: nur eigene Objekte entfernt, Rollenschutz bleibt", async () => {
      await q(read("_rueckweg")); await q(read("_rueckweg"));
      const tr = await q("select tgname from pg_trigger where tgrelid='profiles'::regclass and not tgisinternal order by 1");
      assert.deepEqual(tr.rows.map(r => r.tgname), ["prevent_self_role_escalation_trg"]);
      await assert.rejects(upd("role='admin'"), {code: "42501"});
      assert.equal((await upd("status='active'")).rowCount, 1, "nach Rückweg wieder wie heute");
    });
  } finally {
    await c.end(); await pg.stop();
    assert.equal(dirname(resolve(dir)), parent);
    rmSync(dir, {recursive: true, force: true});
  }
});
