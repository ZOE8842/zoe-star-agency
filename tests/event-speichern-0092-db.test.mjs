// ENTWURF 0092 Fassung 3 (event_save_atomar, event_create_atomar) in einer ISOLIERTEN lokalen
// Postgres-17-Instanz. Keine Verbindung zu Supabase, nichts wird eingespielt. Echte
// Gleichzeitigkeit über mehrere Verbindungen, damit Sperren wirklich geprüft werden.
// Voraussetzung: embedded-postgres + pg unter ZOE_PGTEST (Standard C:/Projects/_pgtest).
// Fehlt die Umgebung, schlägt der Test fehl (kein stilles Überspringen), außer ZOE_PGTEST_OPTIONAL=1.
// Aufruf: node --test tests/event-speichern-0092-db.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync, mkdtempSync, rmSync, existsSync} from 'node:fs'
import {createRequire} from 'node:module'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

const PGTEST = process.env.ZOE_PGTEST || 'C:/Projects/_pgtest'
const vorhanden = existsSync(join(PGTEST, 'node_modules', 'embedded-postgres'))
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const M = read('supabase/entwurf/0092_event_speichern_atomar_ENTWURF.sql')
const BACK = read('supabase/entwurf/0092_event_speichern_atomar_rueckweg_ENTWURF.sql')
// Policies wie in Produktion (0033), damit der Wegfall des direkten Schreibrechts echt geprüft wird
const P0033 = read('supabase/migrations/0033_event_visibility.sql')
  .split('\n').filter(l => !/^\s*(alter table events|add column|check \(visibility|create index if not exists events_)/.test(l)).join('\n')

const id = (n) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
const ADMIN = id(100), MANAGER = id(101), CREATOR = id(102), INAKTIV = id(103)
const [A, B, C] = [id(1), id(2), id(3)]
const EVENT = id(900)

// Bestand wie in Produktion (betroffene Spalten, Typen, source-Check), auth.uid() über Sitzungsvariable
const BASE = `
  create role anon; create role authenticated;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
  create type user_status as enum ('active', 'inactive', 'pending');
  create type event_category as enum ('live', 'battle', 'ranking', 'special', 'announcement');
  create type event_status as enum ('draft', 'open', 'closed', 'archived');
  create table profiles (id uuid primary key, role text not null, status user_status not null default 'pending');
  create table portal_settings (admin_only boolean not null default false);
  insert into portal_settings values (false);
  create function public.portal_is_allowed_admin() returns boolean language sql stable security definer as
    $$ select auth.uid() = '${ADMIN}'::uuid $$;
  create function public.portal_access_ok() returns boolean language sql stable security definer
    set search_path = pg_catalog, public as
    $$ select not coalesce((select s.admin_only from public.portal_settings s), false) or public.portal_is_allowed_admin() $$;
  create table events (
    id uuid primary key default gen_random_uuid(), title text not null, description text,
    category event_category not null default 'live', start_at timestamptz not null, end_at timestamptz,
    max_participants int, status event_status not null default 'draft', cover_image_url text,
    created_by uuid references profiles(id),
    source text default 'agency' check (source in ('tiktok','agency')), registration_url text,
    prize_description text, rules text,
    visibility_mode text default 'all' check (visibility_mode in ('all', 'selected')),
    requires_registration boolean not null default true, target_categories text[], target_languages text[]);
  grant usage on schema public, auth to authenticated, anon;
  grant select, insert, update, delete on all tables in schema public to authenticated;
  grant execute on function auth.uid() to authenticated, anon;
  ${P0033}
  grant select, insert, update, delete on event_allowed_profiles to authenticated;
  -- Testhilfe: erzwungener Fehler NACH dem Inhalts-Update (beim Einfügen der Auswahl)
  create function test_fehler() returns trigger language plpgsql as $$
  begin if current_setting('test.fehler', true) = '1' then raise exception 'erzwungener Fehler'; end if; return new; end $$;
  create trigger test_fehler before insert on event_allowed_profiles for each row execute function test_fehler();
`
const SEED = `
  truncate event_allowed_profiles, events, profiles cascade;
  update portal_settings set admin_only = false;
  insert into profiles values ('${ADMIN}', 'admin', 'active'), ('${MANAGER}', 'manager', 'active'),
    ('${CREATOR}', 'creator', 'active'), ('${INAKTIV}', 'creator', 'inactive'),
    ('${A}', 'creator', 'active'), ('${B}', 'creator', 'active'), ('${C}', 'creator', 'active');
  insert into events (id, title, start_at, status, visibility_mode) values ('${EVENT}', 'alt', '2027-01-01T10:00Z', 'open', 'selected');
  insert into event_allowed_profiles (event_id, profile_id) values ('${EVENT}', '${A}');
`
const payload = (title, extra = {}) => ({
  title, description: null, category: 'live', source: 'agency', start_at: '2027-01-02T18:00',
  end_at: null, max_participants: 10, prize_description: null, registration_url: null, rules: null,
  cover_image_url: null, status: 'open', visibility_mode: 'selected', requires_registration: false,
  target_categories: ['a'], target_languages: null, ...extra,
})

let pg, Client, port, dir
// Zeitzone wie Supabase (UTC); Sitzungen der Web-App laufen als Rolle authenticated.
async function client(uid, rolle = 'authenticated') {
  const c = new Client({host: '127.0.0.1', port, user: 'postgres', password: 'test', database: 'postgres'})
  await c.connect()
  await c.query(`set timezone = 'UTC'`)
  if (uid) await c.query(`select set_config('test.uid', $1, false)`, [uid])
  if (rolle) await c.query('set role ' + rolle)
  return c
}
const save = (c, version, ids, wanted, title, extra) => c.query(
  'select public.event_save_atomar($1, $2, $3, $4, $5::uuid[], $6::jsonb, $7::uuid[]) r',
  [EVENT, version, 'open', 'selected', ids, JSON.stringify(payload(title, extra)), wanted]).then(x => x.rows[0].r)
const create = (c, wanted, title, extra) => c.query(
  'select public.event_create_atomar($1::jsonb, $2::uuid[]) r', [JSON.stringify(payload(title, extra)), wanted]).then(x => x.rows[0].r)
async function stand(c, ev = EVENT) {
  const e = await c.query(`select title, visibility_mode, requires_registration, start_at, target_categories, bearbeitungsstand, created_by from events where id = $1`, [ev])
  const m = await c.query(`select profile_id from event_allowed_profiles where event_id = $1 order by 1`, [ev])
  return {...e.rows[0], auswahl: m.rows.map(r => r.profile_id)}
}
const warte = (ms) => new Promise(r => setTimeout(r, ms))

test('0092 Fassung 3 in isolierter Postgres-17-Instanz', async (t) => {
  if (!vorhanden) {
    if (process.env.ZOE_PGTEST_OPTIONAL === '1') return t.skip('embedded-postgres fehlt (ZOE_PGTEST_OPTIONAL=1)')
    assert.fail('embedded-postgres fehlt unter ' + PGTEST + ' – Test nicht still überspringen')
  }
  const req = createRequire(join(PGTEST, 'package.json'))
  const EmbeddedPostgres = req('embedded-postgres').default
  Client = req('pg').Client
  dir = mkdtempSync(join(tmpdir(), 'pg0092-'))
  port = 55000 + Math.floor(Math.random() * 3000)
  pg = new EmbeddedPostgres({databaseDir: join(dir, 'data'), user: 'postgres', password: 'test', port, persistent: false})
  let root
  try {
    // Start mit Zeitgrenze: Unter Last der Gesamtsuite blieb der Start einmal hängen (25.12.).
    // Dann lieber klar scheitern als die Suite blockieren.
    const frist = (ms, was) => new Promise((_, nein) => setTimeout(() => nein(new Error(was + ' > ' + ms + ' ms')), ms).unref())
    await Promise.race([(async () => { await pg.initialise(); await pg.start() })(), frist(90000, 'Postgres-Start')])
    root = await client(null, null)
    await root.query(BASE)
    await root.query(M)
    await root.query(M) // idempotent

    await t.test('Rechte: nur authenticated führt die beiden RPCs aus, Hilfsfunktionen nicht', async () => {
      const r = await root.query(`select
        has_function_privilege('anon', 'public.event_save_atomar(uuid,bigint,text,text,uuid[],jsonb,uuid[])', 'execute') a,
        has_function_privilege('authenticated', 'public.event_save_atomar(uuid,bigint,text,text,uuid[],jsonb,uuid[])', 'execute') b,
        has_function_privilege('authenticated', 'public.event_create_atomar(jsonb,uuid[])', 'execute') c,
        has_function_privilege('anon', 'public.event_create_atomar(jsonb,uuid[])', 'execute') d,
        has_function_privilege('authenticated', 'public.event_neue_profile_ok(uuid[])', 'execute') e,
        has_function_privilege('authenticated', 'public.event_darf_speichern()', 'execute') f`)
      assert.deepEqual(r.rows[0], {a: false, b: true, c: true, d: false, e: false, f: false})
    })

    await t.test('Direktes Schreiben der Auswahl durch Admin abgelehnt, Lesen erlaubt', async () => {
      await root.query(SEED)
      const c = await client(ADMIN)
      await assert.rejects(c.query(`insert into event_allowed_profiles (event_id, profile_id) values ($1, $2)`, [EVENT, B]),
        /row-level security/)
      const del = await c.query(`delete from event_allowed_profiles where event_id = $1`, [EVENT])
      assert.equal(del.rowCount, 0)
      const sel = await c.query(`select profile_id from event_allowed_profiles where event_id = $1`, [EVENT])
      assert.equal(sel.rowCount, 1)
      await c.end()
    })

    await t.test('Creator, ohne Anmeldung und während Portalpause (Manager) abgelehnt', async () => {
      await root.query(SEED)
      for (const uid of [CREATOR, null]) {
        const c = await client(uid)
        assert.deepEqual(await save(c, 0, [A], [A, B], 'x'), {ok: false, grund: 'keine_berechtigung'})
        assert.deepEqual(await create(c, [A], 'x'), {ok: false, grund: 'keine_berechtigung'})
        await c.end()
      }
      await root.query('update portal_settings set admin_only = true')
      const m = await client(MANAGER)
      assert.equal((await save(m, 0, [A], [A, B], 'x')).grund, 'keine_berechtigung')
      assert.equal((await create(m, [A], 'x')).grund, 'keine_berechtigung')
      await m.end()
      const a = await client(ADMIN)
      assert.equal((await save(a, 0, [A], [A, B], 'x')).ok, true, 'freigegebener Admin darf in der Pause')
      await a.end()
      assert.deepEqual((await stand(root)).auswahl, [A, B])
    })

    await t.test('Normale Speicherung setzt Inhalt, Auswahl und Bearbeitungsstand exakt', async () => {
      await root.query(SEED)
      const c = await client(MANAGER)
      const r = await save(c, 0, [A], [C, B, B], 'neu')
      assert.equal(r.ok, true)
      assert.equal(r.bearbeitungsstand, 1)
      const s = await stand(root)
      assert.equal(s.title, 'neu')
      assert.equal(s.requires_registration, false)
      assert.deepEqual(s.target_categories, ['a'])
      assert.equal(new Date(s.start_at).toISOString(), '2027-01-02T18:00:00.000Z')
      assert.deepEqual(s.auswahl, [B, C], 'A entzogen, B und C freigegeben, doppelt nur einmal')
      assert.equal(Number(s.bearbeitungsstand), 1)
      await c.end()
    })

    await t.test('Veralteter Ausgangsstand (Auswahl oder Bearbeitungsstand): Konflikt, nichts geschrieben', async () => {
      await root.query(SEED)
      const c = await client(ADMIN)
      assert.deepEqual(await save(c, 0, [A, B], [A, C], 'x'), {ok: false, grund: 'konflikt'})
      assert.equal((await save(c, 0, [A], [A], 'erste')).ok, true)
      // Gleiche Auswahl, aber veraltetes Formular (Stand 0): verlorene Änderung wird verhindert
      assert.deepEqual(await save(c, 0, [A], [A], 'veraltet'), {ok: false, grund: 'konflikt'})
      const s = await stand(root)
      assert.deepEqual([s.title, s.auswahl, Number(s.bearbeitungsstand)], ['erste', [A], 1])
      await c.end()
    })

    await t.test('Bearbeitungsstand erfasst jeden Schreibweg (Trigger), Status und Handsetzen nicht', async () => {
      await root.query(SEED)
      const c = await client(ADMIN)
      // Direktes Titel-Update in einer Admin-Sitzung erhöht den Stand
      await c.query(`update events set title = 'direkt' where id = $1`, [EVENT])
      assert.equal(Number((await stand(root)).bearbeitungsstand), 1)
      // Altes Formular (Stand 0) darf den direkten Titel nicht überschreiben
      assert.deepEqual(await save(c, 0, [A], [A], 'veraltet'), {ok: false, grund: 'konflikt'})
      // Statusleiste: kein neuer Stand
      await c.query(`update events set status = 'closed' where id = $1`, [EVENT])
      await c.query(`update events set status = 'open' where id = $1`, [EVENT])
      assert.equal(Number((await stand(root)).bearbeitungsstand), 1)
      // Von Hand setzen ist wirkungslos
      await c.query(`update events set bearbeitungsstand = 0 where id = $1`, [EVENT])
      await root.query(`update events set bearbeitungsstand = 99 where id = $1`, [EVENT])
      assert.equal(Number((await stand(root)).bearbeitungsstand), 1)
      // Speichern mit Stand 1 klappt; zweimal derselbe Inhalt behält den Stand
      const r1 = await save(c, 1, [A], [A], 'gleich')
      assert.deepEqual([r1.ok, r1.bearbeitungsstand], [true, 2])
      const r2 = await save(c, 2, [A], [A], 'gleich')
      assert.deepEqual([r2.ok, r2.bearbeitungsstand], [true, 2])
      // Neue Events beginnen bei 0, auch wenn ein Wert mitgegeben wird
      const n = await root.query(`insert into events (title, start_at, bearbeitungsstand) values ('neu', now(), 7) returning bearbeitungsstand`)
      assert.equal(Number(n.rows[0].bearbeitungsstand), 0)
      await c.end()
    })

    await t.test('Inaktiver, unbekannter oder Nicht-Creator wird nicht neu freigegeben', async () => {
      await root.query(SEED)
      const c = await client(ADMIN)
      assert.equal((await save(c, 0, [A], [A, INAKTIV], 'x')).grund, 'auswahl_ungueltig')
      assert.equal((await save(c, 0, [A], [A, id(777)], 'x')).grund, 'auswahl_ungueltig')
      assert.equal((await save(c, 0, [A], [ADMIN], 'x')).grund, 'auswahl_ungueltig')
      assert.equal((await create(c, [B, INAKTIV], 'neu')).grund, 'auswahl_ungueltig')
      assert.deepEqual((await stand(root)).auswahl, [A])
      assert.equal((await root.query(`select count(*)::int n from events`)).rows[0].n, 1, 'nichts angelegt')
      await c.end()
    })

    await t.test('Wechsel zu "alle" entzieht sämtliche Einzelfreigaben', async () => {
      await root.query(SEED)
      const c = await client(ADMIN)
      assert.equal((await save(c, 0, [A], [B], 'offen', {visibility_mode: 'all'})).ok, true)
      const s = await stand(root)
      assert.deepEqual([s.visibility_mode, s.auswahl], ['all', []])
      await c.end()
    })

    await t.test('Erzwungener Fehler nach dem Inhalts-Update: vollständiger Rollback', async () => {
      await root.query(SEED)
      const c = await client(ADMIN)
      await c.query(`select set_config('test.fehler', '1', false)`)
      await assert.rejects(save(c, 0, [A], [A, B], 'darf nicht bleiben'), /erzwungener Fehler/)
      await assert.rejects(create(c, [B], 'darf nicht entstehen'), /erzwungener Fehler/)
      const s = await stand(root)
      assert.deepEqual([s.title, s.auswahl, Number(s.bearbeitungsstand)], ['alt', [A], 0])
      assert.equal((await root.query(`select count(*)::int n from events`)).rows[0].n, 1)
      await c.end()
    })

    await t.test('Anlegen: Event und Auswahl gemeinsam, Ersteller ist die Sitzung', async () => {
      await root.query(SEED)
      const c = await client(MANAGER)
      const r = await create(c, [C, B, C], 'neues Event')
      assert.equal(r.ok, true)
      assert.equal(r.bearbeitungsstand, 0)
      const s = await stand(root, r.id)
      assert.deepEqual([s.title, s.auswahl, s.created_by, Number(s.bearbeitungsstand)], ['neues Event', [B, C], MANAGER, 0])
      await assert.rejects(create(c, [], 'falsche Quelle', {source: 'fremd', visibility_mode: 'all'}), /events_source_check|check constraint/)
      await c.end()
    })

    await t.test('Gleichzeitig (zwei Verbindungen): zweite Speicherung wartet und erhält Konflikt', async () => {
      // Codex-Fälle 25.12.: verschiedener/gleicher Inhalt, engere/weitere/gleiche Auswahl
      for (const [w1, w2, t1, t2] of [[[A, B], [A, C], 'fuer A+B', 'fuer A+C'], [[A, B], [A], 'X', 'X'],
                                       [[A, B], [A, C], 'X', 'X'], [[A], [A], 'Titel neu', 'Titel alt']]) {
        await root.query(SEED)
        const s1 = await client(ADMIN), s2 = await client(MANAGER)
        await s1.query('begin')
        assert.equal((await save(s1, 0, [A], w1, t1)).ok, true)
        let fertig = false
        const p2 = save(s2, 0, [A], w2, t2).then(r => { fertig = true; return r })
        await warte(300)
        assert.equal(fertig, false, 's2 muss auf die Sperre warten')
        await s1.query('commit')
        assert.deepEqual(await p2, {ok: false, grund: 'konflikt'})
        const s = await stand(root)
        assert.deepEqual([s.title, s.auswahl], [t1, w1], 'Stand der ersten Speicherung bleibt vollständig')
        await s1.end(); await s2.end()
      }
    })

    await t.test('Statusänderung eines neu gewählten Profils wartet auf das Speichern', async () => {
      await root.query(SEED)
      const s1 = await client(ADMIN)
      const other = await client(null, null)
      await s1.query('begin')
      assert.equal((await save(s1, 0, [A], [A, B], 'mit B')).ok, true)
      let fertig = false
      const p = other.query(`update profiles set status = 'inactive' where id = $1`, [B]).then(() => { fertig = true })
      await warte(300)
      assert.equal(fertig, false, 'Profiländerung muss auf die Speicherung warten (FOR SHARE)')
      await s1.query('commit')
      await p
      await s1.end(); await other.end()
    })

    await t.test('Anlegen gegen Bearbeiten: neue Events sind erst nach Abschluss sichtbar', async () => {
      await root.query(SEED)
      const s1 = await client(ADMIN), s2 = await client(MANAGER)
      await s1.query('begin')
      const r = await create(s1, [B], 'nur B')
      assert.equal(r.ok, true)
      // Vor dem Commit kennt die zweite Sitzung das Event nicht und kann es nicht bearbeiten
      const vorher = await s2.query('select public.event_save_atomar($1, 0, $2, $3, $4::uuid[], $5::jsonb, $6::uuid[]) r',
        [r.id, 'open', 'selected', [B], JSON.stringify(payload('fuer C')), [C]])
      assert.deepEqual(vorher.rows[0].r, {ok: false, grund: 'nicht_gefunden'})
      await s1.query('commit')
      const s = await stand(root, r.id)
      assert.deepEqual([s.title, s.auswahl], ['nur B', [B]])
      await s1.end(); await s2.end()
    })

    await t.test('Rückweg: Funktionen weg, Policy wie 0033, Daten bleiben, zweimal ausführbar', async () => {
      await root.query(SEED)
      await root.query(BACK)
      await root.query(BACK)
      const f = await root.query(`select count(*)::int n from pg_proc where proname in
        ('event_save_atomar','event_create_atomar','event_neue_profile_ok','event_darf_speichern','event_auswahl',
         'event_bearbeitungsstand','event_bearbeitungsstand_neu')`)
      assert.equal(f.rows[0].n, 0)
      const tr = await root.query(`select count(*)::int n from pg_trigger where tgname like 'events_bearbeitungsstand%'`)
      assert.equal(tr.rows[0].n, 0)
      const pol = await root.query(`select policyname, cmd from pg_policies where tablename = 'event_allowed_profiles' order by 1`)
      assert.deepEqual(pol.rows.map(r => r.policyname + ':' + r.cmd), ['eap_admin_all:ALL', 'eap_own_read:SELECT'])
      const col = await root.query(`select count(*)::int n from information_schema.columns where table_name = 'events' and column_name = 'bearbeitungsstand'`)
      assert.equal(col.rows[0].n, 0)
      assert.deepEqual((await stand2(root)).auswahl, [A])
      // erneut einspielbar nach Rückweg
      await root.query(M)
    })
  } finally {
    await root?.end().catch(() => {})
    await Promise.race([pg.stop().catch(() => {}), new Promise(r => setTimeout(r, 15000).unref())])
    rmSync(dir, {recursive: true, force: true})
  }
})

// Stand ohne Bearbeitungsstand (nach dem Rückweg)
async function stand2(c) {
  const m = await c.query(`select profile_id from event_allowed_profiles where event_id = $1 order by 1`, [EVENT])
  return {auswahl: m.rows.map(r => r.profile_id)}
}
