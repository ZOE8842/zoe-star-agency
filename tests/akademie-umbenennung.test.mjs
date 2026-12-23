// Akademie · Umbenennung über stabile IDs und Versandhistorie ohne Doppelzustellung (Agent 07, 23.12.2026).
// Synthetische Daten, kein Versand. Aufruf: node --test tests/akademie-umbenennung.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import {PGlite} from '@electric-sql/pglite'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')
const url = (js) => 'data:text/javascript;base64,' + Buffer.from(js).toString('base64')
const T = await import(url(stripTypeScriptTypes(read('lib/akademie/tabelle.ts'))))
const S = await import(url(stripTypeScriptTypes(read('lib/akademie/senden.ts'))))

const L = ['T1', 'R1', 'R2'].map((id) => ({id, title: `${id} · Kurs ${id}`}))
const P = (id, handle, o = {}) => ({id, handle, market: 'DE', groups: ['Agency 1'], extra: false, sent: ['T1'], reason: null, lang: 'DE', format: 'Folien + Video', ...o})
const JOBS = (id, lesson) => ({today: [{id, lessonId: lesson, dueOn: '2026-12-23'}], later: []})
const belegKey = (market, personId, lesson) => `${market}:${personId}|${lesson}` // wie lib/akademie/laden.ts
const plan = (profile, jobs, belegt) => {
  const rows = T.buildTabRows([profile], L, [], jobs)
  return S.sendenPlan(T.vorbereiten(rows, new Set(rows.map((r) => r.key))), new Set(belegt))
}
const ID = '7000000000000000001'

test('Umbenennung DE: gleiche Backstage-ID, neuer Name -> gleiche Zeile, Verlauf bleibt, gleiche Lektion bleibt gesperrt', () => {
  const vorher = T.buildTabRows([P(ID, 'mila')], L, [], JOBS(ID, 'R1'))[0]
  const nachher = T.buildTabRows([P(ID, 'mila_neu')], L, [], JOBS(ID, 'R1'))[0]
  assert.equal(vorher.key, nachher.key)                      // Schlüssel ist Markt + ID, nicht der Name
  assert.deepEqual([nachher.next, nachher.done], ['R1', 1])  // Verlauf hängt an der ID
  // Auftrag wurde unter dem alten Namen angelegt (wartet/läuft/gesendet/unklar): neuer Name ändert nichts
  const p = plan(P(ID, 'mila_neu'), JOBS(ID, 'R1'), [belegKey('DE', ID, 'R1')])
  assert.equal(p.items.length, 0)
  assert.deepEqual(p.schonBeauftragt, ['mila_neu'])
  // Dialoginhalt ändert sich mit dem Namen: alte Bestätigung gilt nicht mehr (Serveraktion vergleicht planInhalt)
  const alt = plan(P(ID, 'mila'), JOBS(ID, 'R1'), [])
  const neu = plan(P(ID, 'mila_neu'), JOBS(ID, 'R1'), [])
  assert.notDeepEqual(S.planInhalt(alt.items), S.planInhalt(neu.items))
})

test('Versandhistorie: nach dem Senden erst gesperrt über den Auftrag, ab dem nächsten Datenstand über den Verlauf', () => {
  // 1. Datenstand noch alt (R1 offen), Auftrag R1 "gesendet" -> keine zweite R1
  assert.equal(plan(P(ID, 'mila'), JOBS(ID, 'R1'), [belegKey('DE', ID, 'R1')]).items.length, 0)
  // 2. nächster Datenstand: R1 steht im Verlauf -> nächste Lektion R2, R1 taucht nicht mehr auf
  const p = plan(P(ID, 'mila', {sent: ['T1', 'R1']}), JOBS(ID, 'R2'), [belegKey('DE', ID, 'R1')])
  assert.deepEqual(p.items.map((i) => i.lektion), ['R2'])
  // 3. alle Lektionen erhalten -> nichts mehr auswählbar
  assert.equal(plan(P(ID, 'mila', {sent: ['T1', 'R1', 'R2']}), {today: [], later: []}, []).items.length, 0)
})

// Datenbank: Doppelversand-Schutz in 0082 (in Produktion) mit 0083
async function db() {
  const pg = new PGlite()
  await pg.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
    create table public.profiles (id uuid primary key, role text); create table public.portal_settings (admin_ids uuid[], admin_only boolean);
    insert into public.profiles values ('11111111-1111-4111-8111-111111111111', 'admin');
    insert into public.portal_settings values (array['11111111-1111-4111-8111-111111111111'::uuid], false);
    create function public.portal_is_allowed_admin() returns boolean language sql stable as $$ select false $$;
    create function public.portal_access_ok() returns boolean language sql stable as $$ select true $$;`)
  await pg.exec(read('supabase/migrations/0082_academy_send_orders.sql'))
  await pg.exec(read('supabase/migrations/0083_academy_send_haertung.sql'))
  return pg
}
const bestellen = async (pg, items) => (await pg.query(`select public.academy_send_request('11111111-1111-4111-8111-111111111111'::uuid, $1::jsonb, $2) r`,
  [JSON.stringify(items), 'SENDEN ' + items.length])).rows[0].r
const I = (person_id, handle, lesson = 'R1') => ({market: 'DE', person_id, handle, lesson_id: lesson, lang: 'DE', format: 'Folien + Video', paket: 'DE ' + lesson})

test('DB: Umbenennung bei gleicher ID und gleicher Name mit neuer ID werden beide als doppelt abgewiesen', async () => {
  const pg = await db()
  assert.equal((await bestellen(pg, [I(ID, 'mila')])).created, 1)
  assert.equal((await bestellen(pg, [I(ID, 'mila_neu')])).duplicates, 1)               // gleiche ID, neuer Name
  assert.equal((await bestellen(pg, [I('7000000000000000099', 'Mila')])).duplicates, 1) // gleicher Name, andere ID
  assert.equal((await bestellen(pg, [I(ID, 'mila_neu', 'R2')])).created, 1)             // nächste Lektion geht
  // auch nach "gesendet" und "unklar" bleibt die Lektion gesperrt
  const c = (await pg.query(`select public.academy_send_claim() r`)).rows[0].r.order
  await pg.query(`select public.academy_send_finish($1, $2::uuid, 'unklar', 'x', null)`, [c.id, c.token])
  assert.equal((await bestellen(pg, [I(ID, 'mila_neu')])).duplicates, 1)
})
