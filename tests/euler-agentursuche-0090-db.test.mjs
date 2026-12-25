// 0090 · Euler-Agentursuche · ENTWURF-Abnahme in ISOLIERTER Testdatenbank (PGlite). Nichts gegen eine echte DB,
// kein Euler-Abruf. Aufruf: node --test tests/euler-agentursuche-0090-db.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')
const M90 = read('supabase/entwurf/0090_euler_agentursuche_ENTWURF.sql')
const BACK90 = read('supabase/entwurf/0090_rueckweg_ENTWURF.sql')
const ADMIN = '11111111-1111-4111-8111-111111111111'
const ADMIN_FR = '33333333-3333-4333-8333-333333333333'
const FREMD = '22222222-2222-4222-8222-222222222222'
const ERG = [{agency_id: '5', name: 'Agentur A'}]

async function db() {
  const pg = new PGlite()
  await pg.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    grant usage on schema auth to authenticated, anon, service_role;
    create table public.profiles (id uuid primary key, role text);
    create table public.portal_settings (admin_ids uuid[], admin_only boolean);
    insert into public.profiles values ('${ADMIN}', 'admin'), ('${ADMIN_FR}', 'admin'), ('${FREMD}', 'viewer');
    insert into public.portal_settings values (array['${ADMIN}'::uuid, '${ADMIN_FR}'::uuid], true);
    create function public.portal_is_allowed_admin() returns boolean language sql stable security definer as $$
      select exists (select 1 from public.portal_settings s join public.profiles p on p.id = auth.uid() where p.role = 'admin' and p.id = any (s.admin_ids)) $$;
  `)
  await pg.exec(M90)
  await pg.exec(`grant usage on schema public to authenticated, anon, service_role;
    insert into public.euler_agentursuche_berechtigung values ('${ADMIN}', 'DE'), ('${ADMIN_FR}', 'FR');`)
  return pg
}
async function als(pg, rolle, uid, sql, params = []) {
  await pg.exec(`select set_config('test.uid', '${uid ?? ''}', false); set role ${rolle};`)
  try { return await pg.query(sql, params) } finally { await pg.exec('reset role') }
}
const r0 = (x) => x.rows[0].r
const anfragen = (pg, q, bereich = 'DE', uid = ADMIN) =>
  als(pg, 'authenticated', uid, `select public.euler_agentursuche_anfragen($1, $2) r`, [q, bereich]).then(r0)
const ansicht = (pg, id, uid = ADMIN) => als(pg, 'authenticated', uid, `select public.euler_agentursuche_ansicht($1::uuid) r`, [id]).then(r0)
const offen = (pg, limit = 3) => als(pg, 'service_role', null, `select public.euler_agentursuche_offen($1) r`, [limit]).then(r0)
const uebernahme = (pg, id) => als(pg, 'service_role', null, `select public.euler_agentursuche_uebernahme($1::uuid) r`, [id]).then(r0)
const ergebnis = (pg, id, token, status, {grund = null, treffer = null, has_more = null, messzeit = null} = {}) =>
  als(pg, 'service_role', null, `select public.euler_agentursuche_ergebnis($1::uuid, $2::uuid, $3, $4, $5::jsonb, $6, $7::timestamptz) r`,
      [id, token, status, grund, treffer === null ? null : JSON.stringify(treffer), has_more, messzeit]).then(r0)
const jetzt = async (pg) => (await pg.query(`select now() t`)).rows[0].t
const ADMIN_FELDER = ['angefragt_at', 'bereich', 'grund', 'has_more', 'hinweis', 'id', 'messzeit', 'status', 'treffer']

async function fertig(pg, q = 'ZOE STAR', status = 'ok', extra = {}) {
  const a = (await anfragen(pg, q)).auftrag
  const t = (await uebernahme(pg, a.id)).token
  const opts = status === 'ok' ? {treffer: ERG, has_more: false, messzeit: await jetzt(pg), ...extra}
    : status === 'leer' ? {treffer: [], has_more: false, messzeit: await jetzt(pg), ...extra} : extra
  assert.equal((await ergebnis(pg, a.id, t, status, opts)).code, 200)
  return {a, t}
}

test('0090: Rolle und Markt serverseitig, kein direkter Tabellenzugriff', async () => {
  const pg = await db()
  assert.equal((await anfragen(pg, 'ZOE STAR', 'DE', FREMD)).reason, 'forbidden')
  assert.equal((await anfragen(pg, 'ZOE STAR', 'DE', ADMIN_FR)).reason, 'forbidden')  // Admin, aber ohne DE
  assert.equal((await anfragen(pg, 'ZOE STAR', 'DE', null)).reason, 'forbidden')
  await assert.rejects(als(pg, 'authenticated', ADMIN, `select * from public.euler_agentursuche`))
  await assert.rejects(als(pg, 'service_role', null, `select * from public.euler_agentursuche`))
  await assert.rejects(als(pg, 'anon', null, `select public.euler_agentursuche_anfragen('ZOE STAR', 'DE')`))
  await assert.rejects(als(pg, 'authenticated', ADMIN, `select public.euler_agentursuche_offen(3)`))  // nur service_role
  await assert.rejects(als(pg, 'service_role', null, `select public.euler_agentursuche_anfragen('ZOE STAR', 'DE')`))
})

test('0090: Admin-Antwort nur feste Felder, auch direkt nach dem Anlegen, ohne Token', async () => {
  const pg = await db()
  const r = await anfragen(pg, 'ZOE STAR')
  assert.equal(r.ok, true)
  assert.deepEqual(Object.keys(r.auftrag).sort(), ADMIN_FELDER)
  assert.deepEqual(r.auftrag.treffer, [])
  const t = (await uebernahme(pg, r.auftrag.id)).token
  const v = (await ansicht(pg, r.auftrag.id)).auftrag
  assert.deepEqual(Object.keys(v).sort(), ADMIN_FELDER)
  assert.ok(!JSON.stringify(v).includes(t))
  assert.equal((await ansicht(pg, r.auftrag.id, ADMIN_FR)).reason, 'forbidden')
})

test('0090: hoechstens drei pro Lauf, auch bei groesserem Limit; hoechstens drei in Arbeit', async () => {
  const pg = await db()
  for (const q of ['suche1', 'suche2', 'suche3', 'suche4']) await anfragen(pg, q)
  assert.equal((await offen(pg, 50)).count, 3)
  assert.equal((await offen(pg, -1)).count, 0)
  const ids = (await offen(pg)).items.map((x) => x.id)
  for (const id of ids) assert.equal((await uebernahme(pg, id)).code, 200)
  const vierte = (await pg.query(`select id from public.euler_agentursuche where status = 'offen'`)).rows[0].id
  assert.equal((await uebernahme(pg, vierte)).code, 409)
})

test('0090: 409 bei unzulaessigem Grund, uebernahme_frist nur vom Server', async () => {
  const pg = await db()
  const a = (await anfragen(pg, 'ZOE STAR')).auftrag
  const t = (await uebernahme(pg, a.id)).token
  assert.equal((await ergebnis(pg, a.id, t, 'gesperrt', {grund: 'erfunden'})).code, 409)
  assert.equal((await ergebnis(pg, a.id, t, 'unklar', {grund: 'uebernahme_frist'})).code, 409)
  assert.equal((await ergebnis(pg, a.id, t, 'ok', {grund: 'halt', treffer: ERG, has_more: false})).code, 409)
  assert.equal((await ergebnis(pg, a.id, t, 'fehler', {grund: null})).code, 409)
  assert.equal((await ansicht(pg, a.id)).auftrag.status, 'in_arbeit')
  assert.equal((await ergebnis(pg, a.id, t, 'gesperrt', {grund: 'halt'})).code, 200)
})

test('0090: Treffer nur Agentur-ID und Name, ohne Treffer leere Liste', async () => {
  const pg = await db()
  const a = (await anfragen(pg, 'ZOE STAR')).auftrag
  const t = (await uebernahme(pg, a.id)).token
  for (const schlecht of [[{agency_id: '5', name: 'A', contact: 'x'}], [{agency_id: '5a', name: 'A'}],
    [{agency_id: '5', name: ' '}], [{agency_id: '5', name: 'A\nB'}], Array.from({length: 26}, (_, i) => ({agency_id: String(i + 1), name: 'A'}))]) {
    assert.equal((await ergebnis(pg, a.id, t, 'ok', {treffer: schlecht, has_more: false})).code, 409)
  }
  assert.equal((await ergebnis(pg, a.id, t, 'leer', {treffer: [{agency_id: '5', name: 'A'}], has_more: false})).code, 409)
  assert.equal((await ergebnis(pg, a.id, t, 'unklar', {grund: 'ausgang_unklar'})).code, 200)
  assert.deepEqual((await ansicht(pg, a.id)).auftrag.treffer, [])
})

test('0090: Uebernahmefrist -> unklar/uebernahme_frist, spaetes Ergebnis einmal, altes Token aendert neuen nicht', async () => {
  const pg = await db()
  const alt = (await anfragen(pg, 'ZOE STAR')).auftrag
  const tAlt = (await uebernahme(pg, alt.id)).token
  await pg.query(`update public.euler_agentursuche set uebernommen_at = now() - interval '4 minutes' where id = $1`, [alt.id])
  const v = (await ansicht(pg, alt.id)).auftrag
  assert.equal(v.status, 'unklar'); assert.equal(v.grund, 'uebernahme_frist')
  const neu = (await anfragen(pg, 'ZOE STAR')).auftrag
  assert.notEqual(neu.id, alt.id)
  const tNeu = (await uebernahme(pg, neu.id)).token
  assert.notEqual(tNeu, tAlt)
  assert.equal((await ergebnis(pg, neu.id, tAlt, 'ok', {treffer: ERG, has_more: false})).code, 409)
  assert.equal((await ansicht(pg, neu.id)).auftrag.status, 'in_arbeit')
  assert.equal((await ergebnis(pg, alt.id, tAlt, 'ok', {treffer: ERG, has_more: false, messzeit: await jetzt(pg)})).code, 200)
  assert.equal((await ergebnis(pg, alt.id, tAlt, 'leer', {treffer: [], has_more: false})).code, 409)  // nur einmal
})

test('0090: Wiederverwendung nur ok/leer mit gueltiger Messzeit unter 24 h, selber Bereich', async () => {
  const pg = await db()
  const {a} = await fertig(pg)
  const w = await anfragen(pg, ' zoe star ')
  assert.equal(w.wiederverwendet, true); assert.equal(w.auftrag.id, a.id)
  await pg.query(`update public.euler_agentursuche set messzeit = now() - interval '24 hours' where id = $1`, [a.id])
  assert.notEqual((await anfragen(pg, 'ZOE STAR')).auftrag.id, a.id)
  const pg2 = await db()
  const b = (await anfragen(pg2, 'ZOE STAR')).auftrag
  const tb = (await uebernahme(pg2, b.id)).token
  assert.equal((await ergebnis(pg2, b.id, tb, 'ok', {treffer: ERG, has_more: false, messzeit: null})).code, 200)  // ohne Messzeit
  assert.notEqual((await anfragen(pg2, 'ZOE STAR')).auftrag.id, b.id)
  const pg3 = await db()
  const {a: c} = await fertig(pg3, 'ZOE STAR', 'unklar', {grund: 'ausgang_unklar'})
  assert.notEqual((await anfragen(pg3, 'ZOE STAR')).auftrag.id, c.id)
})

test('0090: Messzeit und Eingang getrennt, ungueltige Messzeit wird nicht gespeichert', async () => {
  const pg = await db()
  const a = (await anfragen(pg, 'ZOE STAR')).auftrag
  const t = (await uebernahme(pg, a.id)).token
  const zukunft = new Date(Date.now() + 3600_000).toISOString()
  assert.equal((await ergebnis(pg, a.id, t, 'ok', {treffer: ERG, has_more: false, messzeit: zukunft})).code, 200)
  const row = (await pg.query(`select messzeit, eingang_at from public.euler_agentursuche where id = $1`, [a.id])).rows[0]
  assert.equal(row.messzeit, null); assert.notEqual(row.eingang_at, null)
})

test('0090: Loeschung bei jeder Operation ab genau 30 Tagen (Grenztest)', async () => {
  const pg = await db()
  const {a} = await fertig(pg)
  await pg.query(`update public.euler_agentursuche set angefragt_at = now() - interval '30 days' + interval '2 seconds', messzeit = null where id = $1`, [a.id])
  assert.equal((await ansicht(pg, a.id)).ok, true)  // knapp unter 30 Tagen bleibt
  await pg.query(`update public.euler_agentursuche set angefragt_at = now() - interval '30 days' where id = $1`, [a.id])
  assert.equal((await ansicht(pg, a.id)).reason, 'not_found')  // ab 30 Tagen weg
})

test('0090: zeitgesteuerter Loeschlauf ohne Zugriff, mit Vorlauf, Ueberwachung', async () => {
  const pg = await db()
  const {a} = await fertig(pg)
  const loesch = () => als(pg, 'service_role', null, `select public.euler_agentursuche_loeschlauf() r`).then(r0)
  await pg.query(`update public.euler_agentursuche set angefragt_at = now() - interval '29 days 11 hours' + interval '2 seconds' where id = $1`, [a.id])
  assert.equal((await loesch()).geloescht, 0)
  await pg.query(`update public.euler_agentursuche set angefragt_at = now() - interval '29 days 11 hours' where id = $1`, [a.id])
  assert.equal((await loesch()).geloescht, 1)  // vor der 30-Tage-Grenze, ohne Admin-Zugriff
  const ue = () => als(pg, 'authenticated', ADMIN, `select public.euler_agentursuche_loeschlauf_ueberfaellig() r`).then(r0)
  assert.equal((await ue()).ueberfaellig, false)
  await pg.query(`update public.euler_agentursuche_loeschlauf set letzter_lauf = now() - interval '12 hours 1 second'`)
  assert.equal((await ue()).ueberfaellig, true)
  await assert.rejects(als(pg, 'authenticated', ADMIN, `select public.euler_agentursuche_loeschlauf()`))
})

test('0090: Rueckweg entfernt alles', async () => {
  const pg = await db()
  await fertig(pg)
  await pg.exec(BACK90)
  const n = (await pg.query(`select count(*)::int n from pg_proc where proname like 'euler%agentursuche%' or proname like 'euler\\_\\_%'`)).rows[0].n
  assert.equal(n, 0)
  const t = (await pg.query(`select count(*)::int n from pg_tables where tablename like 'euler_agentursuche%'`)).rows[0].n
  assert.equal(t, 0)
})

test('0090: Warnung bei ueberfaelligem Loeschlauf in den Admin-Antworten, Auftragsfelder unveraendert', async () => {
  const pg = await db()
  await als(pg, 'service_role', null, `select public.euler_agentursuche_loeschlauf()`)
  let r = await anfragen(pg, 'ZOE STAR')
  assert.equal(r.warnung, null)
  assert.deepEqual(Object.keys(r.auftrag).sort(), ADMIN_FELDER)
  await pg.query(`update public.euler_agentursuche_loeschlauf set letzter_lauf = now() - interval '12 hours 1 second'`)
  assert.equal((await ansicht(pg, r.auftrag.id)).warnung, 'loeschlauf_ueberfaellig')
  r = await anfragen(pg, 'ZOE STAR')
  assert.equal(r.warnung, 'loeschlauf_ueberfaellig')
  assert.deepEqual(Object.keys(r.auftrag).sort(), ADMIN_FELDER)
})

test('0090: doppelte agency_id in der Trefferliste wird abgelehnt (409)', async () => {
  const pg = await db()
  const a = (await anfragen(pg, 'ZOE STAR')).auftrag
  const t = (await uebernahme(pg, a.id)).token
  assert.equal((await ergebnis(pg, a.id, t, 'ok', {treffer: [{agency_id: '5', name: 'A'}, {agency_id: '5', name: 'B'}], has_more: false})).code, 409)
  assert.equal((await ergebnis(pg, a.id, t, 'ok', {treffer: [{agency_id: '5', name: 'A'}, {agency_id: '6', name: 'B'}], has_more: false})).code, 200)
})

test('0090: Zugangszustand melden und in den Admin-Antworten anzeigen', async () => {
  const pg = await db()
  const melden = (z, g, t) => als(pg, 'service_role', null, `select public.euler_agentursuche_zugang_melden($1, $2, $3::timestamptz) r`, [z, g, t]).then(r0)
  let r = await anfragen(pg, 'ZOE STAR')
  assert.equal(r.zugang, null)
  assert.equal((await melden('halt', 'zugang_abgelehnt', await jetzt(pg))).code, 200)
  r = await ansicht(pg, r.auftrag.id)
  assert.equal(r.zugang.zugang, 'halt'); assert.equal(r.zugang.grund, 'zugang_abgelehnt')
  assert.deepEqual(Object.keys(r.auftrag).sort(), ADMIN_FELDER)
  assert.equal((await melden('offen', null, await jetzt(pg))).code, 409)
  assert.equal((await melden('bereit', 'x', await jetzt(pg))).code, 409)
  assert.equal((await melden('halt', 'Bearer abc', await jetzt(pg))).code, 409)
  const alt = new Date(Date.now() - 3600_000).toISOString()
  assert.equal((await melden('bereit', null, alt)).code, 200)  // aelter: ueberschreibt nicht
  assert.equal((await ansicht(pg, r.auftrag.id)).zugang.zugang, 'halt')
  await assert.rejects(als(pg, 'authenticated', ADMIN, `select public.euler_agentursuche_zugang_melden('bereit', null, now())`))
})

test('0090: Zugangsstand ohne Auftrag lesbar (00 zu c367057, Variante b), nur fuer Admins', async () => {
  const pg = await db()
  const za = (rolle, uid) => als(pg, rolle, uid, `select public.euler_agentursuche_zugang_ansicht() r`).then(r0)
  assert.equal(await za('authenticated', ADMIN), null)                                     // nie gemeldet -> null
  await als(pg, 'service_role', null, `select public.euler_agentursuche_zugang_melden('halt', 'zugang_abgelehnt', now())`)
  const r = await za('authenticated', ADMIN_FR)                                             // global, kein Bereich noetig
  assert.deepEqual(Object.keys(r).sort(), ['eingang_at', 'grund', 'zeit', 'zugang'])
  assert.equal(r.zugang, 'halt'); assert.equal(r.grund, 'zugang_abgelehnt')
  await assert.rejects(za('authenticated', FREMD), {code: '42501'})                         // kein Admin
  await assert.rejects(za('authenticated', null), {code: '42501'})
  await pg.query(`update public.portal_settings set admin_ids = '{}'`)                     // Portalpause/kein Admin mehr
  await assert.rejects(za('authenticated', ADMIN), {code: '42501'})
  await assert.rejects(als(pg, 'anon', null, `select public.euler_agentursuche_zugang_ansicht()`))      // revoke anon
  await assert.rejects(als(pg, 'service_role', null, `select public.euler_agentursuche_zugang_ansicht()`))
  await assert.rejects(als(pg, 'authenticated', ADMIN, `select * from public.euler_agentursuche_zugang`))
})

test('0090: Hinweistext wie im Vertrag (Pflichttext mit ß)', async () => {
  const pg = await db()
  const h = (await anfragen(pg, 'ZOE STAR')).auftrag.hinweis
  assert.equal(h, 'Katalogtreffer (Euler), kein Beleg für eine Mitgliedschaft. Maßgeblich bleibt Backstage. '
                + 'Daraus folgt keine Freigabe und keine Aktivierung.')
})
