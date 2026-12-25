// Separat starten: node --test tests/event-bestaetigung.db.cjs
// A2 (AUFTEILUNG-2212): ausdrückliche Bestätigung einer Event-Anmeldung durch einen Admin.
// Ausschließlich eine eigens gestartete lokale Postgres-Instanz mit synthetischen Profilen. Keine echte Anmeldung,
// keine Nachricht, kein Zugriff auf Supabase. Eingespielt werden die Vorlagen 0093 (Platzprüfung) und 0098 (Chat).
// Die Bestätigung nutzt hier genau die Bedingung der Serveraktion confirmEventSignup:
//   update event_signups set status='confirmed' where id=$1 and event_id=$2 and status='signed'
const test = require("node:test");
const assert = require("node:assert/strict");
const {createRequire} = require("node:module");
const {readFileSync, mkdtempSync, rmSync} = require("node:fs");
const {join, resolve} = require("node:path");
const {randomUUID} = require("node:crypto");
const req = createRequire(resolve(process.env.ZOE_PGTEST || "C:/Projects/_pgtest", "package.json"));
const EmbeddedPostgres = req("embedded-postgres").default;
const {Client} = req("pg");
const read = f => readFileSync(join(__dirname, "../supabase", f), "utf8").replaceAll("\r", "");
const base = read("migrations/0001_initial_schema.sql");
const inbox = read("migrations/0011_inbox_v1.sql");
const platz = read("entwurf/0093_event_letzter_platz_ENTWURF.sql");
const chat = read("entwurf/0098_event_chat_atomar_ENTWURF.sql");
const uuid = n => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const [admin, manager, c1, c2, c3, c4, voll, frei] = [1, 2, 3, 4, 5, 6, 10, 20].map(uuid);
const BESTAETIGEN = "update event_signups set status='confirmed' where id=$1 and event_id=$2 and status='signed' " +
  "returning id, status";

test("Event-Anmeldung ausdrücklich bestätigen", {timeout: 110000}, async t => {
  const dir = mkdtempSync(join(resolve(process.cwd()), ".pg-bestaetigung-"));
  const port = 51000 + Math.floor(Math.random() * 3500);
  const password = randomUUID();
  const pg = new EmbeddedPostgres({databaseDir: join(dir, "data"), user: "postgres", port, password,
    postgresFlags: ["-h", "127.0.0.1"], persistent: true, onLog: () => {}});
  const clients = [];
  async function connect(uid, role = "authenticated") {
    const conn = new Client({host: "127.0.0.1", port, password, user: "postgres", database: "postgres",
      connectionTimeoutMillis: 5000, statement_timeout: 8000});
    await conn.connect();
    clients.push(conn);
    if (uid) {
      await conn.query("set role " + role);
      await conn.query("select set_config('test.uid',$1,false)", [uid]);
    }
    return conn;
  }
  try {
    const deadline = new Promise((_, reject) => setTimeout(() => reject(Error("Postgres-Start")), 75000).unref());
    await Promise.race([(async () => { await pg.initialise(); await pg.start(); })(), deadline]);
    const root = await connect();
    await root.query(`
      create role authenticated; create role anon; create role service_role bypassrls;
      create table profiles(id uuid primary key, role text not null, status text not null);
      ${base.slice(base.indexOf("create type event_category"), base.indexOf("create type slot_status"))}
      ${base.slice(base.indexOf("create table events ("), base.indexOf("-- SLOTS "))}
      ${inbox.slice(inbox.indexOf("create table if not exists conversations ("), inbox.indexOf("drop policy if exists conv_member_read"))}
      ${read("migrations/0041_event_chat.sql")}
      insert into profiles values ('${admin}','admin','active'),('${manager}','manager','active'),
        ('${c1}','creator','active'),('${c2}','creator','active'),('${c3}','creator','active'),('${c4}','creator','active');
      insert into events(id,title,start_at,created_by,max_participants)
        values ('${voll}','Voll',now(),'${admin}',1), ('${frei}','Frei',now(),'${admin}',null);
      -- RLS wie 0002: nur Admins dürfen ändern; Creator lesen, legen an und löschen nur eigene Anmeldungen.
      create function current_user_role() returns text language sql stable as
        $$ select role from profiles where id = nullif(current_setting('test.uid', true), '')::uuid $$;
      grant execute on function current_user_role() to authenticated;
      grant select on profiles to authenticated;
      alter table event_signups enable row level security;
      grant select, insert, update, delete on event_signups to authenticated;
      create policy "admin sees all signups" on event_signups for all to authenticated
        using (current_user_role() = 'admin') with check (current_user_role() = 'admin');
      create policy "creator sees own signups" on event_signups for select to authenticated
        using (creator_id = current_setting('test.uid')::uuid);
      create policy "creator inserts own signup" on event_signups for insert to authenticated
        with check (creator_id = current_setting('test.uid')::uuid);
      create policy "creator deletes own signup" on event_signups for delete to authenticated
        using (creator_id = current_setting('test.uid')::uuid);
      grant select, insert, update on all tables in schema public to service_role;
      grant usage on schema public to service_role;
    `);
    await root.query(platz);
    await root.query(chat);
    const sid = async (event, who) => (await root.query(
      "select id from event_signups where event_id=$1 and creator_id=$2", [event, who])).rows[0]?.id;
    const belegt = async event => Number((await root.query(
      "select count(*) n from event_signups where event_id=$1 and status in ('signed','confirmed')", [event])).rows[0].n);
    const mitglied = async (chatId, who) => Number((await root.query(
      "select count(*) n from conversation_members where conversation_id=$1 and profile_id=$2", [chatId, who])).rows[0].n);
    const status = async id => (await root.query("select status from event_signups where id=$1", [id])).rows[0]?.status;

    // Ausgangslage über die echten Wege: Creator melden sich selbst an (Platzprüfung aus 0093 aktiv).
    for (const [who, ev] of [[c1, voll], [c2, frei], [c3, frei], [c4, frei]]) {
      const conn = await connect(who);
      await conn.query("insert into event_signups(event_id,creator_id) values($1,$2)", [ev, who]);
    }
    await assert.rejects((await connect(c2)).query(
      "insert into event_signups(event_id,creator_id) values($1,$2)", [voll, c2]), {code: "ZEC01"});
    await root.query("update event_signups set status='rejected' where creator_id=$1", [c4]);
    const adminDb = await connect(admin);
    const server = await connect(admin, "service_role");

    // Chat vor der Bestätigung anlegen: nur das Team, die bloße Anmeldung führt nicht in den Chat.
    const angelegt = (await server.query("select public.event_chat_atomar($1,$2,$3) r", [voll, admin, null])).rows[0].r;
    assert.equal(angelegt.status, "ok");
    const chatId = angelegt.conversation_id;
    assert.equal(await mitglied(chatId, c1), 0);

    await t.test("Bestätigung bei vollem Event belegt keinen weiteren Platz und tritt dem Chat nicht bei", async () => {
      const id = await sid(voll, c1);
      assert.equal(await belegt(voll), 1);
      const r = await adminDb.query(BESTAETIGEN, [id, voll]);
      assert.deepEqual(r.rows.map(x => x.status), ["confirmed"]);
      assert.equal(await belegt(voll), 1);
      assert.equal(await mitglied(chatId, c1), 0);
    });

    await t.test("Doppelklick ändert nichts und erzeugt keinen zweiten Eintrag", async () => {
      const id = await sid(voll, c1);
      const r = await adminDb.query(BESTAETIGEN, [id, voll]);
      assert.equal(r.rowCount, 0);
      assert.equal(await status(id), "confirmed");
      assert.equal(Number((await root.query("select count(*) n from event_signups where creator_id=$1", [c1])).rows[0].n), 1);
      assert.equal(await belegt(voll), 1);
    });

    await t.test("Zwischenzeitliche Absage oder Ablehnung wird nicht überschrieben", async () => {
      const abgesagt = await sid(frei, c3);
      await (await connect(c3)).query("delete from event_signups where id=$1", [abgesagt]);
      assert.equal((await adminDb.query(BESTAETIGEN, [abgesagt, frei])).rowCount, 0);
      assert.equal(await status(abgesagt), undefined);
      const abgelehnt = await sid(frei, c4);
      assert.equal((await adminDb.query(BESTAETIGEN, [abgelehnt, frei])).rowCount, 0);
      assert.equal(await status(abgelehnt), "rejected");
    });

    await t.test("Falsches Event in der Anfrage bestätigt nichts", async () => {
      const id = await sid(frei, c2);
      assert.equal((await adminDb.query(BESTAETIGEN, [id, voll])).rowCount, 0);
      assert.equal(await status(id), "signed");
    });

    await t.test("Nur Admins: Creator und Manager können nicht bestätigen", async () => {
      const id = await sid(frei, c2);
      assert.equal((await (await connect(c2)).query(BESTAETIGEN, [id, frei])).rowCount, 0);
      assert.equal((await (await connect(manager)).query(BESTAETIGEN, [id, frei])).rowCount, 0);
      assert.equal(await status(id), "signed");
    });

    await t.test("Erst der bewusste Abgleich nimmt Bestätigte auf, zweimal ergibt genau eine Mitgliedschaft", async () => {
      for (let i = 0; i < 2; i++) {
        const r = (await server.query("select public.event_chat_atomar($1,$2,$3) r", [voll, admin, chatId])).rows[0].r;
        assert.equal(r.status, "ok");
        assert.equal(r.added, i === 0 ? 1 : 0);
      }
      assert.equal(await mitglied(chatId, c1), 1);
      assert.equal(await belegt(voll), 1);
      for (const who of [c2, c3, c4]) assert.equal(await mitglied(chatId, who), 0);
    });
  } finally {
    // Codex/Prüfer R2: embedded-postgres wartet in stop() unter Windows ohne Zeitgrenze auf das Prozessende.
    // Jeder Schritt hat deshalb eine Zeitgrenze; ein Hänger wird gemeldet statt den Lauf festzuhalten.
    const begrenzt = (p, ms, was) => Promise.race([p.then(() => true, () => true),
      new Promise(r => setTimeout(() => r(false), ms).unref())]).then(ok => {
      if (!ok) console.error(`Aufräumen: ${was} nach ${ms} ms nicht beendet`);
      return ok;
    });
    await Promise.all(clients.map(conn => begrenzt(conn.end(), 5000, "Verbindung")));
    if (await begrenzt(pg.stop(), 15000, "Postgres-Stopp")) {
      rmSync(dir, {recursive: true, force: true, maxRetries: 5, retryDelay: 200});
    } else {
      console.error("Aufräumen: Datenordner bleibt stehen, Postgres läuft evtl. noch: " + dir);
    }
  }
});
