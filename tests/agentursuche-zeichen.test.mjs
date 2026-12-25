// Agentursuche · gemeinsame Zeichenregel fuer Admin, Sync und 0090-SQL (Codex-Runde zu fb203c4, 25.12.2026).
// Massstab ist das SQL (PGlite mit supabase/entwurf/0090, NICHT eingespielt):
// * gekuerzt wird nur U+0020 am Rand (btrim ohne zweites Argument), gezaehlt in Codepoints nach dem Kuerzen
// * Steuerzeichen [[:cntrl:]] (C0, DEL, C1) ueberall abgelehnt, NBSP und andere Unicode-Leerzeichen sind Zeichen
// * Ausnahme Katalogname: Admin und Sync lehnen Namen ohne sichtbares Zeichen ab (bewusst strenger als 0090)
// Kein Netz, keine echte Datenbank, keine echte Suche.
// Aufruf: node --test tests/agentursuche-zeichen.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes, createRequire} from 'node:module'
import {pathToFileURL} from 'node:url'
import {PGlite} from '@electric-sql/pglite'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')
const req = createRequire(import.meta.url)
const url = (js) => 'data:text/javascript;base64,' + Buffer.from(js).toString('base64')
const href = (m) => JSON.stringify(pathToFileURL(req.resolve(m)).href)
const zeichenUrl = url(stripTypeScriptTypes(read('lib/euler/agentursuche-zeichen.ts')))
const lade = (p) => import(url(stripTypeScriptTypes(read(p)).replace('"zod"', href('zod'))
  .replace('"./agentursuche-zeichen"', JSON.stringify(zeichenUrl))
  .replace('"./agentursuche-zeit"', JSON.stringify(url(stripTypeScriptTypes(read('lib/euler/agentursuche-zeit.ts')))))))
const SYNC = await lade('lib/euler/agentursuche-sync.ts')
const ADMIN = await lade('lib/euler/agentursuche-admin.ts')

const A = '\u{1D49C}'                       // astrales Zeichen (2 UTF-16-Einheiten, 1 Codepoint)
const NBSP = ' '
// Suchtext: [Fall, Eingabe, erwartet (gekuerzter Text oder null)]
const SUCHE = [
  ['NBSP+ab', NBSP + 'ab', NBSP + 'ab'],
  ['129xNBSP+abc', NBSP.repeat(129) + 'abc', null],
  ['\\tabc', '\tabc', null],
  ['a\\tb', 'a\tb', null],
  ['abc\\n', 'abc\n', null],
  ['C1 U+0085', 'ab\u0085c', null],
  ['3 astrale', A.repeat(3), A.repeat(3)],
  ['2 astrale', A.repeat(2), null],
  ['128 astrale', A.repeat(128), A.repeat(128)],
  ['129 astrale', A.repeat(129), null],
  ['Rand-Leerzeichen', '  abc  ', 'abc'],
  ['Rand-Leerzeichen zu kurz', ' ab ', null],
  ['128 + Rand', ' ' + 'x'.repeat(128) + ' ', 'x'.repeat(128)],
  ['129', 'x'.repeat(129), null],
  ['Ideographisches Leerzeichen am Rand', '　abc', '　abc'],
]
// Katalogname: [Fall, Name, SQL nimmt an, Admin/Sync nehmen an]
const NAMEN = [
  ['nur NBSP', NBSP, true, false],            // gewollte Abweichung: bewusst strenger als 0090
  ['nur ZWJ', '‍', true, false],
  ['nur BOM', '﻿', true, false],
  // Codex P2 zu 364ea32: kombinierende Zeichen (Mn) allein sind nicht sichtbar
  ['nur CGJ U+034F', '͏', true, false],
  ['nur VS16 U+FE0F', '️', true, false],
  ['nur kombinierender Akut', '́́', true, false],
  ['Emoji mit VS16', '❤️', true, true],
  ['Ziffer', '7', true, true],
  ['Satzzeichen', '!', true, true],
  ['nur Leerzeichen', ' ', false, false],
  ['leer', '', false, false],
  [' X', ' X', true, true],
  ['NBSP X', NBSP + 'X', true, true],
  ['\\tX', '\tX', false, false],
  ['X\\t', 'X\t', false, false],
  ['C1', 'X\u009f', false, false],
  ['256 astrale', A.repeat(256), true, true],
  ['257 astrale', A.repeat(257), false, false],
]

// ---- SQL (PGlite) als Massstab
async function db() {
  const pg = new PGlite()
  await pg.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
    create function public.portal_is_allowed_admin() returns boolean language sql stable as $$ select false $$;`)
  await pg.exec(read('supabase/entwurf/0090_euler_agentursuche_ENTWURF.sql'))
  return pg
}
const pg = await db()
// Suchtext wie euler_agentursuche_anfragen: btrim, length 3..128, kein [[:cntrl:]]
async function sqlSuche(s) {
  const r = await pg.query(`select btrim($1::text) q, length(btrim($1::text)) between 3 and 128 and btrim($1::text) !~ '[[:cntrl:]]' ok`, [s])
  return r.rows[0].ok ? r.rows[0].q : null
}
// gespeicherter Suchtext: Tabellenpruefung (CHECK) der Spalte query
async function sqlGespeichert(s) {
  try {
    await pg.query(`insert into public.euler_agentursuche (query, query_norm, angefragt_von, bereich, gueltig_bis)
      values ($1, lower($1), gen_random_uuid(), 'DE', now() + interval '15 minutes')`, [s])
    return true
  } catch { return false }
}
const sqlName = async (n) => (await pg.query(`select public.euler__treffer_ok('ok', $1::jsonb, false) is not null ok`,
  [JSON.stringify([{agency_id: '5', name: n}])])).rows[0].ok

// ---- Sync-Attrappe
const sbOffen = (query) => ({rpc: async () => ({data: {items: [{id: '44444444-4444-4444-8444-444444444444', query, gueltig_bis: '2026-12-25T10:00:00+00:00'}]}, error: null})})
const syncGespeichert = async (q) => (await SYNC.holeOffen(sbOffen(q), null)).body.count === 1
const syncName = async (n) => {
  let gerufen = false
  const sb = {rpc: async () => { gerufen = true; return {data: {code: 200}, error: null} }}
  const r = await SYNC.melden(sb, {id: '44444444-4444-4444-8444-444444444444', token: '55555555-5555-4555-8555-555555555555',
    status: 'ok', grund: null, treffer: [{agency_id: '5', name: n}], has_more: false, messzeit: null})
  return r.status === 200 && gerufen
}
// ---- Admin
const adminName = (n) => {
  const e = ADMIN.deuteAntwort({ok: true, warnung: null, zugang: null, auftrag: {id: '44444444-4444-4444-8444-444444444444',
    status: 'ok', grund: null, treffer: [{agency_id: '5', name: n}], has_more: false, messzeit: null, angefragt_at: null, bereich: 'DE'}})
  return e.art === 'ok' && e.auftrag.treffer.length === 1
}

test('Suchtext: Admin == SQL fuer alle Grenzfaelle', async () => {
  for (const [fall, s, soll] of SUCHE) {
    assert.equal(await sqlSuche(s), soll, 'SQL ' + fall)
    assert.equal(ADMIN.pruefeSuchtext(s), soll, 'Admin ' + fall)
  }
})

test('gespeicherter Suchtext (offen): Sync == SQL-Tabellenpruefung', async () => {
  for (const [fall, s] of SUCHE) {
    const sql = await sqlGespeichert(s)
    assert.equal(await syncGespeichert(s), sql, 'Sync ' + fall)
  }
  // ungekuerzt gespeichert ist nach der Tabellenpruefung unzulaessig
  assert.equal(await sqlGespeichert(' abc'), false)
  assert.equal(await syncGespeichert(' abc'), false)
})

test('Katalogname: Admin == Sync; == SQL ausser der dokumentierten Abweichung (kein sichtbares Zeichen)', async () => {
  for (const [fall, n, sqlSoll, appSoll] of NAMEN) {
    assert.equal(await sqlName(n), sqlSoll, 'SQL ' + fall)
    assert.equal(adminName(n), appSoll, 'Admin ' + fall)
    assert.equal(await syncName(n), appSoll, 'Sync ' + fall)
  }
})

test('Hilfsfunktionen: trimSql kuerzt nur U+0020, hatSichtbaresZeichen', async () => {
  const Z = await import(zeichenUrl)
  assert.equal(Z.trimSql('  a b  '), 'a b')
  assert.equal(Z.trimSql(NBSP + 'a' + NBSP), NBSP + 'a' + NBSP)
  assert.equal(Z.trimSql('\ta\t'), '\ta\t')
  for (const s of [NBSP, '  ', '​', '　', '‍', '﻿', ' ', ''])
    assert.equal(Z.hatSichtbaresZeichen(s), false, JSON.stringify(s))
  for (const s of ['͏', '️', '́', '͏️‍']) assert.equal(Z.hatSichtbaresZeichen(s), false, JSON.stringify(s))
  for (const s of [' X', NBSP + 'X', A, '7', '!', '€', '❤️', 'é']) assert.equal(Z.hatSichtbaresZeichen(s), true, JSON.stringify(s))
  // keine zweite Kuerzungsregel: kein .trim() fuer Suchtext/Namen in Admin- und Sync-Logik
  // (ausgenommen die Kopfzeile Content-Length im Sync, kein Text der Agentursuche)
  for (const p of ['lib/euler/agentursuche-admin.ts', 'lib/euler/agentursuche-sync.ts'])
    for (const z of read(p).split(String.fromCharCode(10)).filter((z) => !z.includes('cl.trim()')))
      assert.ok(!/\.trim\(\)/.test(z), p + ': ' + z)
})

test('Eingabefeld-pattern: laesst nichts zu, was der Server ablehnt; keine Steuerzeichen', async () => {
  const html = read('app/portal/admin/agentursuche/AgentursucheAnsicht.tsx')
  const pattern = /name="query"[^>]*pattern="([^"]+)"/.exec(html)[1]
  const re = new RegExp('^(?:' + pattern + ')$', 'v')       // Browser kompilieren pattern mit dem v-Flag
  // Codex P3: sehr viele Randleerzeichen bestanden das pattern, scheiterten aber am Rohlimit (4096) der Admin-Pruefung
  const weitere = ['\tabc', 'a\tb', 'abc\t', '\u0085abc', 'ab', ' ab ', 'x'.repeat(129), A.repeat(129), '\x7fabc',
    ' '.repeat(4094) + 'abc', ' '.repeat(65) + 'abc', 'abc' + ' '.repeat(65), ' '.repeat(64) + 'abc' + ' '.repeat(64)]
  const { suchtextSql } = await import(zeichenUrl)
  for (const s of [...SUCHE.map((f) => f[1]), ...weitere]) {
    if (re.test(s)) {
      assert.notEqual(await sqlSuche(s), null, 'pattern laesst zu, SQL lehnt ab: ' + JSON.stringify(s))
      assert.notEqual(suchtextSql(s), null, 'pattern laesst zu, Admin-Server lehnt ab: ' + JSON.stringify(s))
    }
  }
  assert.equal(re.test(' '.repeat(4094) + 'abc'), false)
  for (const s of ['\tabc', 'a\tb', 'ab\u0085c', '\x7fabc']) assert.equal(re.test(s), false, JSON.stringify(s))
  for (const s of ['abc', '  abc  ', NBSP + 'ab', A.repeat(128)]) assert.equal(re.test(s), true, JSON.stringify(s))
})
