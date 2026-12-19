// ZOE 1.4 · Zaehlerfolge der Admin-Diagnose (Ursache der "52"), ohne Build.
// Nachgestellt wird der Produktionsstand 19.12.2026 22:00 (nur Zahlen, keine
// echten IDs): 59 Raumzeilen, 58 sec_uid, 1 eigener Creator, 5 ohne Masterlisten-
// Markierung, keine Pruefung, keine Entscheidung -> 52 Master-Kandidaten, 0 sichtbar.
// Aufruf: node --test tests/zoe-funnel.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

const js = stripTypeScriptTypes(readFileSync(new URL('../lib/zoe-ui/model.ts', import.meta.url), 'utf8'))
const M = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'))

const NOW = Date.parse('2026-12-19T23:00:00Z')
const room = (i, over = {}) => ({
  id: `sec${i}`, market: 'DE', room: String(1000 + i), handle: `h${i}`, status: 'live',
  at: Date.parse('2026-12-19T21:00:20Z'), start: Date.parse('2026-12-19T20:00:00Z'), startKnown: true,
  inMaster: true, isTeam: false, diamonds: null, viewersNow: null, viewersTotal: null, likes: null, ...over,
})

function input(rooms, extra = {}) {
  return {
    now: NOW, rooms, checks: [], freeIds: {DE: new Set(), FR: new Set()}, decisions: [],
    watch: new Map(), own: [], ownStale: {DE: true, FR: true},
    roomTTL: 7 * 60_000, checkTTL: 5 * 60_000, viewer: 'u-a', hidden: new Set(), ...extra,
  }
}

test('Stand 22:00: 59 Zeilen -> 52 Master-Kandidaten, 0 sichtbar', () => {
  const rooms = []
  for (let i = 0; i < 58; i++) rooms.push(room(i, {inMaster: i >= 5, isTeam: i === 57}))
  // ein Creator in zwei Raeumen (aelterer Raum)
  rooms.push(room(10, {room: '2010', at: Date.parse('2026-12-19T19:00:00Z')}))
  const inp = input(rooms)
  const all = M.buildCandidates(inp)
  const f = M.funnelFor(inp, all, 'DE')
  assert.deepEqual(
    {rows: f.rows, rooms: f.rooms, ids: f.ids, team: f.team, notMaster: f.notMaster, master: f.master},
    {rows: 59, rooms: 59, ids: 58, team: 1, notMaster: 5, master: 52},
  )
  // alter Stand: nicht frisch, nicht frei, nichts sichtbar
  assert.equal(f.liveFresh, 0)
  assert.equal(f.freeFresh, 0)
  assert.equal(f.visible, 0)
  // gleicher Wert wie der Zaehler der Ansicht "master" (frueher "Masterliste")
  assert.equal(M.countsFor(all, 'DE').master, 52)
  assert.equal(M.countsFor(all, 'DE').live, 0)
})

test('frisch, frei, reserviert, global aus, persoenlich ausgeblendet', () => {
  const at = NOW - 60_000
  const rooms = [1, 2, 3, 4, 5].map((i) => room(i, {at}))
  // Pruefungen wie in der Produktion: positiv, gleicher Raum, frisch. freeIds wie
  // select() sie liefert: OHNE Reservierte und global Ausgeschlossene.
  const checks = [1, 2, 3, 4].map((i) => ({id: `sec${i}`, market: 'DE', room: String(1000 + i), eligible: true, at: NOW - 30_000}))
  const inp = input(rooms, {
    checks,
    freeIds: {DE: new Set(['sec1', 'sec4']), FR: new Set()},
    decisions: [
      {id: 'sec2', handle: 'h2', market: 'DE', state: 'green', version: 1, by: 'u-b'},
      {id: 'sec3', handle: 'h3', market: 'DE', state: 'red', version: 1, by: 'u-b'},
    ],
    hidden: new Set(['sec4']),
  })
  const all = M.buildCandidates(inp)
  const f = M.funnelFor(inp, all, 'DE')
  assert.equal(f.master, 5)
  assert.equal(f.liveFresh, 5)
  assert.equal(f.freeFresh, 4)
  assert.equal(f.reserved, 1)
  assert.equal(f.globalOff, 1)
  assert.equal(f.hiddenMine, 1)
  // sichtbar nur sec1: frei, nicht reserviert, nicht aus, nicht ausgeblendet
  assert.equal(f.visible, 1)
  assert.equal(M.funnelFor(inp, all, 'FR').master, 0)
})
