// Separat starten: node --test tests/index-0101.db.cjs
// ENTWURF 0101 (Index live_room_metrics (market, measured_at, id)) mit Planvergleich in einer
// temporären lokalen Postgres-17-Instanz. Synthetische Daten in Produktionsgröße (~150.000 Zeilen,
// 2 Märkte, 30 Tage) plus dichtes 2-h-Fenster (über 1.000 DE-Treffer, auch verspätet eingetroffene
// Messwerte mit hoher id und älterer Messzeit). Keine Verbindung zu Supabase.
const test = require("node:test");
const assert = require("node:assert/strict");
const {createRequire} = require("node:module");
const {readFileSync, mkdtempSync, rmSync} = require("node:fs");
const {join, resolve, dirname} = require("node:path");
const {randomUUID} = require("node:crypto");
const req = createRequire(resolve(process.env.ZOE_PGTEST || "C:/Projects/_pgtest", "package.json"));
const Postgres = req("embedded-postgres").default;
const {Client} = req("pg");
const read = f => readFileSync(join(__dirname, "../supabase/entwurf/0101_live_room_metrics_markt_zeit_index" + f + "_ENTWURF.sql"), "utf8").replaceAll("\r", "");
const IDX = "live_room_metrics_market_measured_at_id_idx";
const SPALTEN = "id,market,room_id,measured_at,source,viewers_now,viewers_total,likes_total,diamonds_session";

// Abfrage wie lib/scout/project-bindings.ts (readKeyset), mit fester Zeitgrenze $1
const SEITE = `select ${SPALTEN} from public.live_room_metrics
  where market = 'DE' and measured_at >= $1 and id > $2 order by id limit 1000`;
function auswerten(plan) {
  const root = plan[0].Plan, indizes = new Set();
  (function walk(n) { if (n["Index Name"]) indizes.add(n["Index Name"]); (n.Plans || []).forEach(walk); })(root);
  return {indizes: [...indizes], puffer: (root["Shared Hit Blocks"] ?? 0) + (root["Shared Read Blocks"] ?? 0),
    zeilen: root["Actual Rows"], ms: plan[0]["Execution Time"]};
}
// Datei in die zwei vorgesehenen Einzelanweisungen teilen (Index, Nachprüfung)
const teile = () => read("").split(/\n(?=do \$\$)/);

test("0101 Index Markt/Messzeit: Planvergleich, volle Seitenfolge gleich, Prüfung, Rückweg", {timeout: 240000}, async t => {
  const parent = resolve(process.cwd()), dir = mkdtempSync(join(parent, ".pg-index-0101-"));
  const port = 51000 + Math.floor(Math.random() * 3500), password = randomUUID();
  const pg = new Postgres({databaseDir: join(dir, "data"), user: "postgres", port, password,
    postgresFlags: ["-h", "127.0.0.1"], persistent: true, onLog: () => {}});
  const c = new Client({host: "127.0.0.1", port, password, user: "postgres", database: "postgres", statement_timeout: 120000});
  try {
    await pg.initialise(); await pg.start(); await c.connect();
    const q = (s, p) => c.query(s, p);
    await q(`
      create table public.live_room_metrics (
        id bigint generated always as identity primary key, market text not null, room_id text not null,
        measured_at timestamptz not null, source text not null, viewers_now integer, viewers_total integer,
        likes_total bigint, diamonds_session bigint, created_at timestamptz not null default now(),
        unique (market, room_id, source, measured_at));
      insert into public.live_room_metrics (market, room_id, measured_at, source, viewers_now, viewers_total, likes_total, diamonds_session)
      select case when g % 2 = 0 then 'DE' else 'FR' end, 'r' || (g % 900),
             now() - (interval '30 days') * ((150000 - g)::float / 150000), 'scout_feed', g % 500, g % 900, g, g % 1000
      from generate_series(1, 150000) g;
      insert into public.live_room_metrics (market, room_id, measured_at, source, viewers_now, viewers_total, likes_total, diamonds_session)
      select case when g % 2 = 0 then 'DE' else 'FR' end, 'w' || g, now() - interval '110 minutes' * random(), 'room_ws', g, g, g, g
      from generate_series(1, 3000) g;
      insert into public.live_room_metrics (market, room_id, measured_at, source, viewers_now, viewers_total, likes_total, diamonds_session)
      select 'DE', 'spaet' || g, now() - interval '119 minutes' - (g % 2) * interval '2 minutes', 'backstage', 1, 1, 1, 1
      from generate_series(1, 200) g;
      analyze public.live_room_metrics;`);
    const grenze = (await q("select now() - interval '2 hours' as g")).rows[0].g;
    // komplette Seitenfolge wie readKeyset: Cursor aus dem letzten Treffer der Vorseite
    async function folge() {
      const zeilen = []; let cursor = 0, seiten = 0;
      for (;;) {
        const r = (await q(SEITE, [grenze, cursor])).rows;
        if (!r.length) break;
        zeilen.push(...r); cursor = r[r.length - 1].id; seiten++;
      }
      return {zeilen: JSON.stringify(zeilen), anzahl: zeilen.length, seiten, liste: zeilen};
    }
    const plan = async cursor => auswerten((await q("explain (analyze, buffers, format json) " + SEITE, [grenze, cursor])).rows[0]["QUERY PLAN"]);

    const vorher = await folge(), planVorher = await plan(0);
    t.diagnostic(`vorher: ${vorher.anzahl} Treffer in ${vorher.seiten} Seiten, Plan ${JSON.stringify(planVorher)}`);

    await t.test("Ausgangslage: über 1.000 Treffer, mehrere Seiten, alter Index im Plan", async () => {
      assert.ok(vorher.anzahl > 1000 && vorher.seiten >= 2, `${vorher.anzahl} Treffer, ${vorher.seiten} Seiten`);
      assert.ok(!planVorher.indizes.includes(IDX));
    });

    for (const teil of teile()) await q(teil);   // wie vorgesehen einzeln nacheinander
    for (const teil of teile()) await q(teil);   // zweiter Lauf: if not exists, Nachprüfung grün
    await q("analyze public.live_room_metrics");
    const nachher = await folge(), planNachher = await plan(0), planMitte = await plan(vorher.liste[999].id);
    t.diagnostic(`nachher: Plan ${JSON.stringify(planNachher)}, Folgeseite ${JSON.stringify(planMitte)}`);

    await t.test("Mit 0101: neuer Index im Plan, deutlich weniger Puffer", async () => {
      assert.ok(planNachher.indizes.includes(IDX), JSON.stringify(planNachher.indizes));
      assert.ok(planNachher.puffer * 3 < planVorher.puffer, `Puffer ${planNachher.puffer} gegen ${planVorher.puffer}`);
      // Folgeseite: Planer darf den günstigsten Weg wählen (hinter dem Cursor oft Primärschlüssel), muss aber billig bleiben
      assert.ok(planMitte.puffer * 3 < planVorher.puffer, `Folgeseite ${planMitte.puffer} gegen ${planVorher.puffer}`);
    });

    await t.test("Volle Seitenfolge (alle Spalten, verspätete Messwerte) unverändert", async () => {
      assert.equal(nachher.anzahl, vorher.anzahl);
      assert.equal(nachher.seiten, vorher.seiten);
      assert.equal(nachher.zeilen, vorher.zeilen);
    });

    await t.test("Ungültiger Rest wird von der Nachprüfung erkannt", async () => {
      await q(`update pg_index set indisvalid = false where indexrelid = '${IDX}'::regclass`);
      const [index, pruefung] = teile();
      await q(index);   // if not exists überspringt den ungültigen Rest
      await assert.rejects(q(pruefung), /ungueltig/);
      await q(`update pg_index set indisvalid = true where indexrelid = '${IDX}'::regclass`);
    });

    await t.test("Rückweg entfernt nur den Index, zweimal ausführbar, Daten unverändert", async () => {
      await q(read("_rueckweg")); await q(read("_rueckweg"));
      const n = await q(`select count(*)::int n from pg_indexes where tablename='live_room_metrics'`);
      assert.equal(n.rows[0].n, 2);
      assert.equal((await folge()).zeilen, vorher.zeilen);
    });
  } finally {
    await c.end(); await pg.stop();
    assert.equal(dirname(resolve(dir)), parent);
    rmSync(dir, {recursive: true, force: true});
  }
});
