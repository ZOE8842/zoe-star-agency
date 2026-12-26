// Separat ausführen: node --test tests/push-handle-0102.db.cjs   (echtes Postgres über embedded-postgres, Muster wie match-zwei-anfragen.db.cjs)
// 0102 (Aura/05, 26.12.2026): bestehende Schlüssel bleiben gültig, „@handle“ ist zulässig, ungültige Formen werden
// abgelehnt, Entwurf und Rückweg je zweimal ausführbar, keine Datenänderung.
const test = require("node:test");
const assert = require("node:assert/strict");
const {createRequire} = require("node:module");
const {readFileSync, mkdtempSync, rmSync} = require("node:fs");
const {join, resolve} = require("node:path");
const {randomUUID} = require("node:crypto");
const req = createRequire(resolve(process.env.ZOE_PGTEST || "C:/Projects/_pgtest", "package.json"));
const Postgres = req("embedded-postgres").default;
const {Client} = req("pg");
const read = f => readFileSync(join(__dirname, "../supabase", f), "utf8").replaceAll("\r", "");
const UP = read("entwurf/0102_push_empfaenger_handle_ENTWURF.sql");
const DOWN = read("entwurf/0102_push_empfaenger_handle_rueckweg_ENTWURF.sql");

test("0102 push_empfaenger_handle in echtem Postgres", {timeout: 150000}, async t => {
  const dir = mkdtempSync(join(resolve(process.cwd()), ".pg-0102-"));
  const port = 51000 + Math.floor(Math.random() * 3500), password = randomUUID();
  const pg = new Postgres({databaseDir: join(dir, "data"), user: "postgres", port, password,
    postgresFlags: ["-h", "127.0.0.1"], initdbFlags: ["--encoding=UTF8", "--locale=C"], persistent: true, onLog: () => {}});
  let db;
  try {
    const deadline = new Promise((_, reject) => setTimeout(() => reject(Error("Postgres-Start")), 75000).unref());
    await Promise.race([(async () => { await pg.initialise(); await pg.start(); })(), deadline]);
    db = new Client({host: "127.0.0.1", port, password, user: "postgres", database: "postgres", statement_timeout: 15000});
    await db.connect();
    await db.query(`create role anon; create role authenticated; create role service_role; create schema auth;
      create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
      create function public.portal_is_allowed_admin() returns boolean language sql stable as $$ select false $$;`);
    await db.query(read("migrations/0070_push_planung.sql"));
    await db.query(read("migrations/0077_push_geraeteversand.sql"));
    await db.query(read("migrations/0086_push_send_orders.sql"));
    // Bestand wie Runde 23.12.: nur Ziffern-Schlüssel, ein Auftrag
    await db.query(`insert into public.push_campaigns (market, week_start, deadline) values ('DE','2026-12-23','2026-12-20T23:00:00Z');`);
    const camp = (await db.query("select id from public.push_campaigns")).rows[0].id;
    await db.query(`insert into public.push_recipients (campaign_id, creator_id, handle, origin, eligible, synced_at)
      values ($1,'7300000000000000001','probe_a','gruppe',true,now()), ($1,'7300000000000000002','probe.b','gruppe',true,now())`, [camp]);
    await db.query(`insert into public.push_send_orders (campaign_id, creator_id, handle, created_by, status)
      values ($1,'7300000000000000001','probe_a',gen_random_uuid(),'erledigt')`, [camp]).catch(async () => {
      await db.query(`insert into public.push_send_orders (campaign_id, creator_id, handle, created_by)
        values ($1,'7300000000000000001','probe_a',gen_random_uuid())`, [camp]);
    });
    const stand = async () => JSON.stringify((await db.query(
      `select (select jsonb_agg(to_jsonb(r) order by creator_id) from public.push_recipients r) a,
              (select jsonb_agg(to_jsonb(o) - 'updated_at' order by id) from public.push_send_orders o) b`)).rows[0]);
    const vorher = await stand();

    await t.test("Entwurf zweimal ausführbar, keine Datenänderung", async () => {
      await db.query(UP); await db.query(UP);
      assert.equal(await stand(), vorher);
    });
    const ins = (k, h) => db.query(`insert into public.push_recipients (campaign_id, creator_id, handle, origin, eligible, synced_at)
      values ($1,$2,$3,'gruppe',true,now())`, [camp, k, h]);
    await t.test("@handle zulässig, ungültige Formen abgelehnt", async () => {
      await db.query("begin");
      await ins("@julien.473", "julien.473");
      for (const [k, h] of [["@anders", "probe.c"], ["@Probe.d", "Probe.d"], ["probe.e", "probe.e"], ["@", "x"],
                            ["@a b", "a b"], ["7300000000000000009", "probe_a"]]) {
        await db.query("savepoint s");
        await assert.rejects(ins(k, h), undefined, k);
        await db.query("rollback to savepoint s");
      }
      await db.query("rollback");
      assert.equal(await stand(), vorher);
    });
    await t.test("Rückweg zweimal ausführbar ohne @-Daten, stellt Ziffernregel her, keine Datenänderung", async () => {
      await db.query(DOWN); await db.query(DOWN);
      assert.equal(await stand(), vorher);
      await assert.rejects(ins("@julien.473", "julien.473"));
      const def = (await db.query(`select pg_get_constraintdef(oid) d from pg_constraint where conname='push_recipients_creator_id_check'`)).rows[0].d;
      assert.doesNotMatch(def, /@/);
      assert.equal((await db.query(`select count(*)::int n from pg_indexes where indexname='push_recipients_campaign_handle_uq'`)).rows[0].n, 0);
    });
    await t.test("Rückweg bricht mit @-Daten ab und ändert nichts", async () => {
      await db.query(UP);
      await ins("@julien.473", "julien.473");
      await assert.rejects(db.query(DOWN), /0102-Rückweg abgebrochen/);
      await db.query("rollback");
      assert.equal((await db.query(`select count(*)::int n from public.push_recipients where creator_id='@julien.473'`)).rows[0].n, 1);
    });
  } finally {
    await db?.end().catch(() => {});
    await pg.stop().catch(() => {});
    rmSync(dir, {recursive: true, force: true});
  }
});
