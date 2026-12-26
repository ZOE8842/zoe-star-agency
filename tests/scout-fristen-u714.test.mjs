// Hotfix 7.1.4 · Anzeige-Fristen im Scouting (Befund Nesip 22.12. 13:45: 0 freie trotz 18-23 freier je Pruefung).
// Aufruf: node --test tests/scout-fristen-u714.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

const load = async (p) => import('data:text/javascript;base64,' +
  Buffer.from(stripTypeScriptTypes(readFileSync(new URL('../' + p, import.meta.url), 'utf8'))).toString('base64'))
const S = await load('lib/live/selection.ts')

const now = 1_800_000_000_000
const min = 60_000
const raum = (id, seenMin) => ({id, market: 'DE', room: '7' + id.length + '01', live: true, at: now - seenMin * min, start: now - 60 * min})
const pruef = (id, room, agoMin, eligible = true) => ({id, market: 'DE', room, eligible, at: now - agoMin * min})
const eingabe = (rooms, checks, ttl) => ({market: 'DE', rooms, checks, master: new Set(rooms.map((r) => r.id)), roster: new Map(),
  decided: new Set(), blocked: new Set(), now, ...ttl})
const board = {roomTTL: S.BOARD_SEEN_TTL_MS, checkTTL: S.BOARD_CHECK_TTL_MS}

test('Fall aus der DB: vor 7 Min. gesichtet, vor 8 Min. frei geprueft -> geprueft frei (vorher: nichts)', () => {
  const r = raum('a1', 7)
  const alt = S.select(eingabe([r], [pruef('a1', r.room, 8)], {roomTTL: S.BOARD_ROOM_TTL_MS, checkTTL: S.CHECK_TTL_MS}))
  assert.equal(alt.scout.length, 0) // so war es in Produktion
  const neu = S.select(eingabe([r], [pruef('a1', r.room, 8)], board))
  assert.deepEqual(neu.scout.map((s) => s.id), ['a1'])
})

test('Grenzen bleiben: Sichtung > 15 Min., Pruefung > 25 Min., anderer Raum, nicht frei, Pruefung vor Start', () => {
  const r = raum('b1', 16)
  assert.equal(S.select(eingabe([r], [pruef('b1', r.room, 1)], board)).scout.length, 0)
  const q = raum('c1', 2)
  assert.equal(S.select(eingabe([q], [pruef('c1', q.room, 26)], board)).scout.length, 0)
  assert.equal(S.select(eingabe([q], [pruef('c1', '999', 3)], board)).scout.length, 0)
  assert.equal(S.select(eingabe([q], [pruef('c1', q.room, 3, false)], board)).scout.length, 0)
  assert.equal(S.select(eingabe([q], [pruef('c1', q.room, 61)], {...board, checkTTL: 120 * min})).scout.length, 0)
})

test('Streng bleiben: Uebernahme 3 Min., neue Pruefauftraege 6 Min.; Anzeige nutzt die neuen Fristen', () => {
  assert.equal(S.TAKE_CHECK_TTL_MS, 3 * min)
  assert.equal(S.TAKE_ROOM_TTL_MS, 3 * min)
  assert.equal(S.BOARD_SEEN_TTL_MS, 15 * min)
  assert.equal(S.BOARD_CHECK_TTL_MS, 25 * min)
  assert.equal(S.BOARD_FEED_TTL_MS, 11 * min)
  const data = readFileSync(new URL('../lib/live/data.ts', import.meta.url), 'utf8')

  const srv = readFileSync(new URL('../lib/zoe-ui/server.ts', import.meta.url), 'utf8')
  assert.match(srv, /roomTTL: BOARD_SEEN_TTL_MS,\s*checkTTL: BOARD_CHECK_TTL_MS,/)
  const sync = readFileSync(new URL('../lib/sync/live-rooms.ts', import.meta.url), 'utf8')
  assert.equal((sync.match(/now - s\.at <= BOARD_ROOM_TTL_MS/g) ?? []).length, 2)
  // Codex-P2: Standard bleibt streng (Auftraege, Alarme, Glocke), nur mode "board" verlaengert
  assert.match(data, /roomTTL: mode === "board" \? BOARD_SEEN_TTL_MS : BOARD_ROOM_TTL_MS,/)
  assert.match(data, /checkTTL: mode === "board" \? BOARD_CHECK_TTL_MS : CHECK_TTL_MS,/)
  assert.match(data, /mode: "strict" \| "board" = "strict"/)
  // Codex-P2 R2: Diagnose/Zaehler aus derselben Anzeige-Auswahl wie die Liste
  // ANZEIGE-0632: Anzeige-Sicht mit nurFreiKandidaten, Fristen unveraendert ("board" bzw. streng)
  assert.match(data, /const shown = data\.connected \? select\(\{ \.\.\.selectInput\(data, m, now, "board"\), nurFreiKandidaten: true \}\) : res;/)
  assert.match(data, /\.\.\.feedStatus\(data, m, now, shown\),/)
  assert.match(srv, /supporterAlerts\(data, select\(\{ \.\.\.selectInput\(data, req\.market, now\), nurFreiKandidaten: true \}, "zoe"\)\.scout/)
  assert.match(srv, /select\(\{ \.\.\.selectInput\(data, m, now, "board"\), nurFreiKandidaten: true \}, "zoe"\)/)
  // 7.1.9: beide Aktionspfade weiter mit strengem Standard (ohne "board")
  assert.equal((sync.match(/selectInput\(data, (m|market), now\)/g) ?? []).length, 2)
  assert.doesNotMatch(sync, /selectInput\(data, (m|market), now, "board"\)/)
})

test('C1: im LIVE-Scouting kein Knopf zur Masterliste', () => {
  const ui = readFileSync(new URL('../vendor/zoe-ui/src/ui.js', import.meta.url), 'utf8')
  assert.doesNotMatch(ui, /Masterliste öffnen/)
  const bundle = readFileSync(new URL('../public/zoe-ui/zoe.js', import.meta.url), 'utf8')
  assert.doesNotMatch(bundle, /Masterliste öffnen/)
})
