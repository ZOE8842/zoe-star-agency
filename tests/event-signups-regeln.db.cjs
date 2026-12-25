// Separat starten: node --test tests/event-signups-regeln.db.cjs
// TEAMCHECK-2226 S3 / Vorlage 0099: Regeln für event_signups. Nur eine eigens gestartete lokale Postgres-Instanz,
// synthetische Profile und Events, echte Verbindungen je Rolle. Keine echte Anmeldung, keine Nachricht.
// Eingespielt: 0001 (Ausschnitt), 0002 (echte Policies für event_signups), 0012/0033/0035/0040 (Eventspalten),
// 0011/0041 (Chat-Tabellen), 0093 (Platzprüfung), 0098 (Chat-Abgleich), nachgebildete portal_pause_gate
// (RESTRICTIVE wie 0066), dann 0099. Jeder Teiltest setzt den Stand vorher zurück (offene Transaktionen, Pause,
// Fristspalte), damit ein Fehlschlag die folgenden nicht blockiert.
const test = require("node:test");
const assert = require("node:assert/strict");
const {createRequire} = require("node:module");
const {readFileSync, mkdtempSync, rmSync} = require("node:fs");
const {join, resolve} = require("node:path");
const {tmpdir} = require("node:os");
const {randomUUID} = require("node:crypto");
const {setTimeout: wait} = require("node:timers/promises");
const req = createRequire(resolve(process.env.ZOE_PGTEST || "C:/Projects/_pgtest", "package.json"));
const EmbeddedPostgres = req("embedded-postgres").default;
const {Client} = req("pg");
const read = f => readFileSync(join(__dirname, "../supabase", f), "utf8").replaceAll("\r", "");
const base = read("migrations/0001_initial_schema.sql");
const rls = read("migrations/0002_rls_policies.sql");
const platz = read("entwurf/0093_event_letzter_platz_ENTWURF.sql");
const inbox = read("migrations/0011_inbox_v1.sql");
const chatAtomar = read("entwurf/0098_event_chat_atomar_ENTWURF.sql");
const up = read("entwurf/0099_event_signups_regeln_ENTWURF.sql");
const down = read("entwurf/0099_event_signups_regeln_rueckweg_ENTWURF.sql");
const uuid = n => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const [admin, manager, c1, c2, c3, c4] = [1, 2, 3, 4, 5, 6].map(uuid);
const E = Object.fromEntries(["offen", "entwurf", "geschlossen", "archiv", "ohne_anmeldung", "tiktok", "auswahl",
  "zielgruppe", "begonnen", "voll", "speichern", "loeschen", "nullziel"].map((k, i) => [k, uuid(100 + i)]));
const NICHT_ERLAUBT = {code: "42501"};

test("Regeln für event_signups (Vorlage 0099)", {timeout: 150000}, async t => {
  const dir = mkdtempSync(join(tmpdir(), "pg-signupregeln-"));   // nie in die Arbeitskopie (Prüfer R1)
  const port = 51000 + Math.floor(Math.random() * 3500);
  const password = randomUUID();
  const pg = new EmbeddedPostgres({databaseDir: join(dir, "data"), user: "postgres", port, password,
    postgresFlags: ["-h", "127.0.0.1"], initdbFlags: ["--encoding=UTF8", "--locale=C"], persistent: true,
    onLog: () => {}});
  const clients = [];
  async function connect(uid) {
    const conn = new Client({host: "127.0.0.1", port, password, user: "postgres", database: "postgres",
      connectionTimeoutMillis: 5000, statement_timeout: 8000});
    await conn.connect();
    clients.push(conn);
    if (uid) {
      await conn.query("set role authenticated");
      await conn.query("select set_config('test.uid',$1,false)", [uid]);
    }
    return conn;
  }
  try {
    const deadline = new Promise((_, reject) => setTimeout(() => reject(Error("Postgres-Start")), 75000).unref());
    await Promise.race([(async () => { await pg.initialise(); await pg.start(); })(), deadline]);
    const root = await connect();
    const q = s => root.query(s);
    await q(`
      create role authenticated; create role anon; create role service_role bypassrls;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as
        $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
      grant usage on schema auth to authenticated; grant execute on function auth.uid() to authenticated;
      create table profiles(id uuid primary key, role text not null, status text not null default 'active',
        creator_category text, language text, manager_id uuid);
      ${base.slice(base.indexOf("create type event_category"), base.indexOf("create type slot_status"))}
      ${base.slice(base.indexOf("create table events ("), base.indexOf("-- SLOTS "))}
      ${read("migrations/0012_events_split.sql")}
      ${read("migrations/0033_event_visibility.sql")}
      ${read("migrations/0035_event_registration_optional.sql")}
      ${read("migrations/0040_event_targeting.sql")}
      ${inbox.slice(inbox.indexOf("create table if not exists conversations ("), inbox.indexOf("drop policy if exists conv_member_read"))}
      ${read("migrations/0041_event_chat.sql")}
      create function current_user_role() returns text language sql stable security definer set search_path = public as
        $$ select role from profiles where id = auth.uid() $$;
      grant execute on function current_user_role() to authenticated;
      ${rls.slice(rls.indexOf("-- EVENT_SIGNUPS"), rls.indexOf("-- SLOTS"))}
      -- portal_pause_gate wie 0066 (RESTRICTIVE, UND-verknüpft), hier über eine Testeinstellung schaltbar
      create function portal_access_ok() returns boolean language sql stable as
        $$ select coalesce(current_setting('test.pause', true), '') <> 'an' $$;
      grant execute on function portal_access_ok() to authenticated;
      create policy portal_pause_gate on event_signups as restrictive for all to authenticated
        using ((select portal_access_ok())) with check ((select portal_access_ok()));
      grant select, insert, update, delete on event_signups to authenticated;
      grant select on events, profiles, event_allowed_profiles to authenticated;
      insert into profiles(id, role, creator_category, language) values
        ('${admin}','admin',null,'de'), ('${manager}','manager',null,'de'),
        ('${c1}','creator','Musik','de'), ('${c2}','creator','Comedy','fr'), ('${c3}','creator','Musik','de'),
        ('${c4}','creator','Musik','de');
      insert into events(id,title,start_at,created_by,status,max_participants,requires_registration,source,
          visibility_mode,target_categories,target_languages) values
        ('${E.offen}','Offen',now()+interval '1 day','${admin}','open',null,true,'agency','all',null,null),
        ('${E.entwurf}','Entwurf',now()+interval '1 day','${admin}','draft',null,true,'agency','all',null,null),
        ('${E.geschlossen}','Zu',now()+interval '1 day','${admin}','closed',null,true,'agency','all',null,null),
        ('${E.archiv}','Archiv',now()+interval '1 day','${admin}','archived',null,true,'agency','all',null,null),
        ('${E.ohne_anmeldung}','Info',now()+interval '1 day','${admin}','open',null,false,'agency','all',null,null),
        ('${E.tiktok}','TikTok',now()+interval '1 day','${admin}','open',null,true,'tiktok','all',null,null),
        ('${E.auswahl}','Auswahl',now()+interval '1 day','${admin}','open',null,true,'agency','selected',null,null),
        ('${E.zielgruppe}','Ziel',now()+interval '1 day','${admin}','open',null,true,'agency','all','{Musik}','{de}'),
        ('${E.begonnen}','Läuft',now()-interval '1 hour','${admin}','open',null,true,'agency','all',null,null),
        ('${E.voll}','Voll',now()+interval '1 day','${admin}','open',1,true,'agency','all',null,null),
        ('${E.speichern}','Speichern',now()+interval '1 day','${admin}','open',null,true,'agency','all',null,null),
        ('${E.loeschen}','Löschen',now()+interval '1 day','${admin}','open',null,true,'agency','all',null,null),
        ('${E.nullziel}','NULL-Ziel',now()+interval '1 day','${admin}','open',null,true,'agency','all',
          array['Musik', null]::text[], array['de', null]::text[]);
      insert into event_allowed_profiles(event_id, profile_id) values ('${E.auswahl}','${c1}');
    `);
    await q(platz);
    await q(chatAtomar);
    await q("grant usage on schema public to service_role; grant select, insert, update on all tables in schema public to service_role");
    const anmelden = (conn, ev, who, status) => conn.query(
      status ? "insert into event_signups(event_id,creator_id,status) values($1,$2,$3)"
        : "insert into event_signups(event_id,creator_id) values($1,$2)", status ? [ev, who, status] : [ev, who]);
    const zeilen = async (ev, who) => (await root.query(
      "select status from event_signups where event_id=$1 and creator_id=$2", [ev, who])).rows.map(r => r.status);
    const belegt = async ev => Number((await root.query(
      "select count(*) n from event_signups where event_id=$1 and status in ('signed','confirmed')", [ev])).rows[0].n);
    const leeren = () => root.query("truncate event_signups");
    const k = {};
    for (const [name, id] of Object.entries({admin, manager, c1, c2, c3, c4})) k[name] = await connect(id);
    const server = await connect();
    await server.query("set role service_role");
    async function zuruecksetzen() {
      // Alle Testverbindungen (auch die in einzelnen Fällen geöffneten) zurücksetzen, nicht nur die Rollen
      for (const c of clients) await c.query("rollback").catch(() => {});
      for (const c of Object.values(k)) await c.query("select set_config('test.pause','',false)");
      await q("alter table events drop column if exists registration_deadline");
      await q(`update events set status='open' where id='${E.speichern}'`);
      await q("update profiles set status='active'");
      await q(`update profiles set creator_category='Musik', language='de' where id in ('${c1}','${c3}','${c4}')`);
      await q(`insert into events(id,title,start_at,created_by,status) values
        ('${E.loeschen}','Löschen',now()+interval '1 day','${admin}','open') on conflict (id) do nothing`);
      await q("truncate event_signups; delete from conversation_members; update events set chat_conversation_id=null; delete from conversations");
    }
    const fall = async (name, fn) => t.test(name, async () => { await zuruecksetzen(); await fn(); });

    await fall("Ausgangslage ohne 0099: die gemeldeten Lücken bestehen", async () => {
      await anmelden(k.c1, E.offen, c1, "confirmed");                 // direkt bestätigt angelegt
      await anmelden(k.c1, E.entwurf, c1);                            // Entwurf
      await anmelden(k.c2, E.auswahl, c2);                            // 'selected' ohne Freigabe
      await anmelden(k.c1, E.ohne_anmeldung, c1);                     // keine Anmeldung vorgesehen
      await anmelden(k.c1, E.begonnen, c1);
      assert.equal((await k.c1.query("delete from event_signups where event_id=$1 returning id", [E.begonnen])).rowCount, 1);
      await leeren();
    });

    await q(up); await q(up);                                          // mehrfach ausführbar

    await fall("INSERT nur 'signed'; direkt 'confirmed' oder andere Status abgewiesen", async () => {
      for (const s of ["confirmed", "rejected", "no_show"]) await assert.rejects(anmelden(k.c1, E.offen, c1, s), NICHT_ERLAUBT);
      await anmelden(k.c1, E.offen, c1, "signed");
      assert.deepEqual(await zeilen(E.offen, c1), ["signed"]);
      await leeren();
    });

    await fall("INSERT nur bei offenem Event mit Portal-Anmeldung", async () => {
      for (const ev of [E.entwurf, E.geschlossen, E.archiv, E.ohne_anmeldung, E.tiktok]) {
        await assert.rejects(anmelden(k.c1, ev, c1), NICHT_ERLAUBT, ev);
      }
      await anmelden(k.c1, E.offen, c1);
      await leeren();
    });

    await fall("'selected' nur mit Freigabe; Zielgruppe bindend; Staff ausgenommen", async () => {
      await assert.rejects(anmelden(k.c2, E.auswahl, c2), NICHT_ERLAUBT);
      await anmelden(k.c1, E.auswahl, c1);
      await assert.rejects(anmelden(k.c2, E.zielgruppe, c2), NICHT_ERLAUBT);   // Comedy/fr gegen Musik/de
      await root.query("update profiles set language='fr' where id=$1", [c3]);
      await assert.rejects(anmelden(k.c3, E.zielgruppe, c3), NICHT_ERLAUBT);   // Kategorie passt, Sprache nicht
      await root.query("update profiles set language='de' where id=$1", [c3]);
      await anmelden(k.c3, E.zielgruppe, c3);
      await anmelden(k.manager, E.auswahl, manager);                           // Staff ohne Freigabe
      await anmelden(k.manager, E.zielgruppe, manager);
      await leeren();
    });

    await fall("INSERT nur für sich selbst und nur vor dem Start", async () => {
      await assert.rejects(anmelden(k.c1, E.offen, c2), NICHT_ERLAUBT);
      await assert.rejects(anmelden(k.c1, E.begonnen, c1), NICHT_ERLAUBT);
      await leeren();
    });

    await fall("INSERT ohne eigene signed_at/note, nur mit aktivem Profil, NULL in der Zielgruppe ist kein Treffer", async () => {
      await assert.rejects(k.c1.query("insert into event_signups(event_id,creator_id,signed_at) values($1,$2,'2000-01-01')",
        [E.offen, c1]), NICHT_ERLAUBT);
      await assert.rejects(k.c1.query("insert into event_signups(event_id,creator_id,note) values($1,$2,'x')",
        [E.offen, c1]), NICHT_ERLAUBT);
      for (const zustand of ["pending", "inactive"]) {
        await root.query("update profiles set status=$2 where id=$1", [c4, zustand]);
        await assert.rejects(anmelden(k.c4, E.offen, c4), NICHT_ERLAUBT, zustand);
      }
      await root.query("update profiles set status='active' where id=$1", [c4]);
      await assert.rejects(anmelden(k.c2, E.nullziel, c2), NICHT_ERLAUBT);   // Comedy/fr gegen {Musik,NULL}/{de,NULL}
      // Sprache passt, Kategorie nicht: nur die Kategorieprüfung darf abweisen (NULL-Element zählt nicht als Treffer)
      await root.query("update profiles set creator_category='Comedy' where id=$1", [c4]);
      await assert.rejects(anmelden(k.c4, E.nullziel, c4), NICHT_ERLAUBT);
      await root.query("update profiles set creator_category='Musik', language='fr' where id=$1", [c4]);
      await assert.rejects(anmelden(k.c4, E.nullziel, c4), NICHT_ERLAUBT);   // Kategorie passt, Sprache nicht
      await root.query("update profiles set language='de' where id=$1", [c4]);
      await anmelden(k.c1, E.nullziel, c1);
    });

    await fall("Frist aus 0073, falls vorhanden: nach der Frist keine Anmeldung, Start bleibt Obergrenze", async () => {
      await q("alter table events add column registration_deadline timestamptz");
      await q(`update events set registration_deadline = now() - interval '1 minute' where id = '${E.offen}'`);
      await assert.rejects(anmelden(k.c1, E.offen, c1), NICHT_ERLAUBT);
      await q(`update events set registration_deadline = now() + interval '1 hour' where id = '${E.offen}'`);
      await anmelden(k.c1, E.offen, c1);
      await q(`update events set registration_deadline = now() + interval '2 days' where id = '${E.begonnen}'`);
      await assert.rejects(anmelden(k.c2, E.begonnen, c2), NICHT_ERLAUBT);
      await q("alter table events drop column registration_deadline");
      await leeren();
    });

    await fall("DELETE nur eigene, nur 'signed'/'confirmed', nur vor dem Start", async () => {
      await anmelden(k.c1, E.offen, c1);
      await anmelden(k.c2, E.offen, c2);
      await root.query(`insert into event_signups(event_id,creator_id,status) values
        ('${E.begonnen}','${c1}','signed'), ('${E.speichern}','${c1}','rejected')`);
      assert.equal((await k.c1.query("delete from event_signups where creator_id=$1 returning id", [c2])).rowCount, 0);
      assert.equal((await k.c1.query("delete from event_signups where event_id=$1 returning id", [E.begonnen])).rowCount, 0);
      assert.equal((await k.c1.query("delete from event_signups where event_id=$1 returning id", [E.speichern])).rowCount, 0);
      assert.deepEqual(await zeilen(E.speichern, c1), ["rejected"]);
      assert.equal((await k.c1.query("delete from event_signups where event_id=$1 returning id", [E.offen])).rowCount, 1);
      await leeren();
    });

    await fall("UPDATE und Bestätigung nur durch Admins; Belegung bleibt gleich (0093)", async () => {
      await anmelden(k.c1, E.voll, c1);
      await assert.rejects(anmelden(k.c2, E.voll, c2), {code: "ZEC01"});
      const bestaetigen = conn => conn.query(
        "update event_signups set status='confirmed' where event_id=$1 and creator_id=$2 and status='signed' returning id",
        [E.voll, c1]);
      assert.equal((await bestaetigen(k.c1)).rowCount, 0);
      assert.equal((await bestaetigen(k.manager)).rowCount, 0);
      assert.equal((await bestaetigen(k.admin)).rowCount, 1);
      assert.deepEqual(await zeilen(E.voll, c1), ["confirmed"]);
      assert.equal(await belegt(E.voll), 1);
      await leeren();
    });

    await fall("portal_pause_gate wirkt weiter: in der Pause keine Anmeldung und keine Abmeldung", async () => {
      await anmelden(k.c1, E.offen, c1);
      await k.c2.query("select set_config('test.pause','an',false)");
      await k.c1.query("select set_config('test.pause','an',false)");
      await assert.rejects(anmelden(k.c2, E.offen, c2), NICHT_ERLAUBT);
      assert.equal((await k.c1.query("delete from event_signups where creator_id=$1 returning id", [c1])).rowCount, 0);
      for (const c of [k.c1, k.c2]) await c.query("select set_config('test.pause','',false)");
      await leeren();
    });

    await fall("Verträglich mit 0092 und Statusleiste: Anmeldung wartet auf laufende Eventänderung und sieht deren Stand", async () => {
      for (const [neu, erwartet, mitSperre] of [["closed", NICHT_ERLAUBT, true], ["open", null, true],
        ["closed", NICHT_ERLAUBT, false], ["archived", NICHT_ERLAUBT, false]]) {
        const speichern = await connect();
        await speichern.query("begin");
        if (mitSperre) await speichern.query("select id from events where id=$1 for update", [E.speichern]);
        await speichern.query("update events set status=$2 where id=$1", [E.speichern, neu]);
        const anmeldung = anmelden(k.c4, E.speichern, c4).then(() => null, err => ({code: err.code}));
        let wartet = false;
        for (let i = 0; i < 80 && !wartet; i++) {
          const r = await root.query("select $1::integer = any(pg_blocking_pids($2::integer)) as b",
            [speichern.processID, k.c4.processID]);
          wartet = r.rows[0].b;
          if (!wartet) await wait(20);
        }
        await speichern.query("commit");
        assert.equal(wartet, true, "Anmeldung wartet auf die Eventsperre");
        assert.deepEqual(await anmeldung, erwartet, neu);
        await root.query("update events set status='open' where id=$1", [E.speichern]);
        await leeren();
      }
    });

    await fall("Verträglich mit 0093: zwei gleichzeitige Anmeldungen um den letzten Platz verklemmen nicht", async () => {
      await k.c1.query("begin");
      await anmelden(k.c1, E.voll, c1);
      const zweite = anmelden(k.c2, E.voll, c2).then(() => null, err => err.code);
      await wait(150);
      await k.c1.query("commit");
      assert.equal(await zweite, "ZEC01");
      assert.equal(await belegt(E.voll), 1);
      await leeren();
    });

    await fall("Chat: nach Abmeldung oder Rücknahme kein Mitglied mehr, erneuter Abgleich nimmt nicht wieder auf", async () => {
      const abgleich = async erwartet => (await server.query("select public.event_chat_atomar($1,$2,$3) r",
        [E.offen, admin, erwartet])).rows[0].r;
      const chat = (await abgleich(null)).conversation_id;
      const mitglied = async who => Number((await root.query(
        "select count(*) n from conversation_members where conversation_id=$1 and profile_id=$2", [chat, who])).rows[0].n);
      await anmelden(k.c1, E.offen, c1);
      await anmelden(k.c2, E.offen, c2);
      await anmelden(k.manager, E.offen, manager);
      const bestaetigen = who => k.admin.query(
        "update event_signups set status='confirmed' where event_id=$1 and creator_id=$2 and status='signed'", [E.offen, who]);
      for (const who of [c1, c2, manager]) await bestaetigen(who);
      await abgleich(chat);
      for (const who of [c1, c2, manager, admin]) assert.equal(await mitglied(who), 1, who);
      // Abmeldung durch den Creator selbst
      assert.equal((await k.c1.query("delete from event_signups where creator_id=$1 returning id", [c1])).rowCount, 1);
      assert.equal(await mitglied(c1), 0);
      // Rücknahme der Bestätigung durch einen Admin
      await k.admin.query("update event_signups set status='signed' where event_id=$1 and creator_id=$2", [E.offen, c2]);
      assert.equal(await mitglied(c2), 0);
      // Manager (Staff) bleibt auch nach eigener Abmeldung Mitglied, Admin ohnehin
      assert.equal((await k.manager.query("delete from event_signups where creator_id=$1 returning id", [manager])).rowCount, 1);
      assert.equal(await mitglied(manager), 1);
      // Erneuter Abgleich nimmt Abgemeldete und nicht mehr Bestätigte nicht wieder auf
      for (let i = 0; i < 2; i++) await abgleich(chat);
      assert.equal(await mitglied(c1), 0);
      assert.equal(await mitglied(c2), 0);
      assert.equal(await mitglied(admin), 1);
      // Unveränderte Bestätigung (confirmed -> confirmed) und andere Events lassen den Chat unberührt
      await bestaetigen(c2);
      await abgleich(chat);
      await k.admin.query("update event_signups set status='confirmed' where event_id=$1 and creator_id=$2", [E.offen, c2]);
      assert.equal(await mitglied(c2), 1);
    });

    await fall("Chat: Löschen und Verschieben durch Admins sowie Löschen des ganzen Events entziehen den Zugang", async () => {
      const abgleich = async (ev, erwartet) => (await server.query("select public.event_chat_atomar($1,$2,$3) r",
        [ev, admin, erwartet])).rows[0].r;
      const mitglied = async (chat, who) => Number((await root.query(
        "select count(*) n from conversation_members where conversation_id=$1 and profile_id=$2", [chat, who])).rows[0].n);
      const chatOffen = (await abgleich(E.offen, null)).conversation_id;
      const chatLoeschen = (await abgleich(E.loeschen, null)).conversation_id;
      for (const [ev, who, conn] of [[E.offen, c1, k.c1], [E.offen, c2, k.c2], [E.loeschen, c3, k.c3], [E.loeschen, manager, k.manager]]) {
        await anmelden(conn, ev, who);
        await k.admin.query("update event_signups set status='confirmed' where event_id=$1 and creator_id=$2", [ev, who]);
      }
      await abgleich(E.offen, chatOffen);
      await abgleich(E.loeschen, chatLoeschen);
      for (const [chat, who] of [[chatOffen, c1], [chatOffen, c2], [chatLoeschen, c3], [chatLoeschen, manager]]) {
        assert.equal(await mitglied(chat, who), 1);
      }
      // Admin löscht eine bestätigte Anmeldung (auch nach Beginn erlaubt)
      await k.admin.query("delete from event_signups where event_id=$1 and creator_id=$2", [E.offen, c1]);
      assert.equal(await mitglied(chatOffen, c1), 0);
      // Admin verschiebt eine bestätigte Anmeldung auf ein anderes Event
      await k.admin.query("update event_signups set event_id=$3 where event_id=$1 and creator_id=$2", [E.offen, c2, E.speichern]);
      assert.equal(await mitglied(chatOffen, c2), 0);
      // Ganzes Event hart gelöscht: Creator raus, Staff bleibt
      await root.query("delete from events where id=$1", [E.loeschen]);
      assert.equal(await mitglied(chatLoeschen, c3), 0);
      assert.equal(await mitglied(chatLoeschen, manager), 1);
      assert.equal(await mitglied(chatLoeschen, admin), 1);
      assert.deepEqual(await zeilen(E.loeschen, c3), []);
    });

    await fall("Chat: Widerruf wartet nicht auf eine gesperrte Eventzeile (kein Verklemmen mit Event-Löschen)", async () => {
      const chat = (await server.query("select public.event_chat_atomar($1,$2,$3) r", [E.loeschen, admin, null])).rows[0].r.conversation_id;
      await anmelden(k.c3, E.loeschen, c3);
      await k.admin.query("update event_signups set status='confirmed' where event_id=$1 and creator_id=$2", [E.loeschen, c3]);
      await server.query("select public.event_chat_atomar($1,$2,$3)", [E.loeschen, admin, chat]);
      // Ein laufendes Löschen hält die Eventzeile (wie DELETE/FOR UPDATE). Die Rücknahme durch einen Admin muss
      // trotzdem sofort durchlaufen; würde der Widerruf auf die Eventzeile warten, verklemmte er mit der Kaskade.
      const loescher = await connect();
      await loescher.query("begin");
      await loescher.query("select id from events where id=$1 for update", [E.loeschen]);
      await k.admin.query("set statement_timeout = 2000");
      try {
        await k.admin.query("update event_signups set status='signed' where event_id=$1 and creator_id=$2", [E.loeschen, c3]);
      } finally {
        await k.admin.query("set statement_timeout = 8000");
      }
      assert.equal(Number((await root.query(
        "select count(*) n from conversation_members where conversation_id=$1 and profile_id=$2", [chat, c3])).rows[0].n), 0);
      // Und das echte Löschen danach: Kaskade über die gerade zurückgenommene Anmeldung ohne Verklemmen.
      // Je Transaktion nur EINE Änderung der Zeile: Eine zweite Änderung derselben Zeile in derselben Transaktion
      // prüft Postgres den Fremdschlüssel erneut (KEY SHARE auf events) und verklemmt mit jedem Löschen des Events,
      // auch ganz ohne 0099. Das ist nicht Gegenstand dieses Tests.
      await k.admin.query("update event_signups set status='confirmed' where event_id=$1 and creator_id=$2", [E.loeschen, c3]);
      await k.admin.query("begin");
      await k.admin.query("update event_signups set status='signed' where event_id=$1 and creator_id=$2", [E.loeschen, c3]);
      // Das Löschen hält die Eventzeile schon und wartet in der Kaskade auf die Anmeldung des Admins.
      const loeschen = loescher.query("delete from events where id=$1", [E.loeschen]).then(() => null, e => e.code);
      await wait(200);
      await k.admin.query("commit");                                   // ohne 40P01: der Widerruf sperrt nicht
      assert.equal(await loeschen, null);
      await loescher.query("commit");
      assert.equal(Number((await root.query("select count(*) n from events where id=$1", [E.loeschen])).rows[0].n), 0);
      assert.equal(Number((await root.query(
        "select count(*) n from conversation_members where conversation_id=$1 and profile_id=$2", [chat, c3])).rows[0].n), 0);
    });

    await fall("Chat: gleichzeitige Abmeldung und Abgleich hinterlassen keine Mitgliedschaft", async () => {
      const chat = (await server.query("select public.event_chat_atomar($1,$2,$3) r", [E.offen, admin, null])).rows[0].r.conversation_id;
      await anmelden(k.c3, E.offen, c3);
      await k.admin.query("update event_signups set status='confirmed' where event_id=$1 and creator_id=$2", [E.offen, c3]);
      const abgleich = await connect();
      await abgleich.query("set role service_role");
      await abgleich.query("begin");
      await abgleich.query("select public.event_chat_atomar($1,$2,$3)", [E.offen, admin, chat]);
      const abmeldung = k.c3.query("delete from event_signups where creator_id=$1 returning id", [c3]);
      let wartet = false;
      for (let i = 0; i < 80 && !wartet; i++) {
        const r = await root.query("select $1::integer = any(pg_blocking_pids($2::integer)) as b",
          [abgleich.processID, k.c3.processID]);
        wartet = r.rows[0].b;
        if (!wartet) await wait(20);
      }
      await abgleich.query("commit");
      assert.equal(wartet, true, "Abmeldung wartet auf den Abgleich");
      assert.equal((await abmeldung).rowCount, 1);
      assert.equal(Number((await root.query(
        "select count(*) n from conversation_members where conversation_id=$1 and profile_id=$2", [chat, c3])).rows[0].n), 0);
    });

    await fall("Rückweg stellt die Policies aus 0002 wieder her, erneutes Einspielen wirkt wieder", async () => {
      await q(down); await q(down);
      await anmelden(k.c1, E.offen, c1, "confirmed");
      await leeren();
      await q(up);
      await assert.rejects(anmelden(k.c1, E.offen, c1, "confirmed"), NICHT_ERLAUBT);
      const pol = (await q("select count(*) n from pg_policies where tablename='event_signups'")).rows[0].n;
      assert.equal(Number(pol), 6);
      await q(down);
      const trig = (await q("select count(*) n from pg_trigger where tgname in ('event_chat_widerruf','event_chat_widerruf_event')")).rows[0].n;
      assert.equal(Number(trig), 0);
      const fn = (await q(`select count(*) n from pg_proc where proname in
        ('event_anmeldung_erlaubt','event_abmeldung_erlaubt','event_chat_widerruf','event_chat_widerruf_event')`)).rows[0].n;
      assert.equal(Number(fn), 0);
      await q(up);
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
