// FR-Suche (Freigabe Oberchat 22.12.): Sichtungen mit Label "fr_suche" gelten 15 min als frisch
// (Such-Takt 15 min), alle anderen weiter mit der normalen Frist. Ohne Netz und Datenbank.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

const load = async (p) => import('data:text/javascript;base64,' +
  Buffer.from(stripTypeScriptTypes(readFileSync(new URL('../' + p, import.meta.url), 'utf8'))).toString('base64'))
const S = await load('lib/live/selection.ts')

const now = 1_800_000_000_000
const raum = (id, alterMin, labels) => ({id, market: 'FR', room: '88' + id.length, live: true,
  at: now - alterMin * 60_000, start: now - 3600_000, labels})
const eingabe = (rooms) => ({market: 'FR', rooms, checks: [], master: new Set(rooms.map((r) => r.id)), roster: new Map(),
  decided: new Set(), blocked: new Set(), now, roomTTL: S.BOARD_ROOM_TTL_MS})

test('FR-Suche: 10 min alte Sichtung bleibt Kandidat, normale Sichtung nicht', () => {
  const r = S.select(eingabe([raum('a1', 10, ['fr_suche']), raum('b1', 10, [])]))
  assert.deepEqual(r.pending.map((s) => s.id), ['a1'])
  const alt = S.select(eingabe([raum('a1', 16, ['fr_suche'])]))
  assert.equal(alt.pending.length, 0)                    // nach 15 min nicht mehr
  assert.equal(S.raumFrist({market: 'FR', labels: ['fr_suche']}, S.BOARD_ROOM_TTL_MS), 15 * 60_000)
  assert.equal(S.raumFrist({market: 'FR', labels: []}, S.BOARD_ROOM_TTL_MS), S.BOARD_ROOM_TTL_MS)
  // Pruefer P2-6: Uebernahme-Frist (3 min) bleibt auch fuer FR-Suche streng
  assert.equal(S.raumFrist({market: 'FR', labels: ['fr_suche']}, 180_000), 180_000)
  assert.equal(S.istFrSuche({row: {market: 'FR', labels: ['fr_suche']}}), true)
  // Codex-P2 (7.1.3): nur FR; ein DE-Raum mit dem Label bleibt bei der normalen Frist
  assert.equal(S.istFrSuche({market: 'DE', labels: ['fr_suche']}), false)
  assert.equal(S.raumFrist({market: 'DE', labels: ['fr_suche']}, S.BOARD_ROOM_TTL_MS), S.BOARD_ROOM_TTL_MS)
  const de = S.select({...eingabe([{...raum('d1', 10, ['fr_suche']), market: 'DE'}]), market: 'DE'})
  assert.equal(de.pending.length, 0)
})

test('Anzeige: Zeile zeigt das Alter der FR-Sichtung, Server reicht das Label durch', () => {
  const ui = readFileSync(new URL('../vendor/zoe-ui/src/ui.js', import.meta.url), 'utf8')
  assert.match(ui, /if\(p\.frSuche&&Number\.isFinite\(p\.seenAt\)\)return 'gesichtet vor '/)
  const srv = readFileSync(new URL('../lib/zoe-ui/server.ts', import.meta.url), 'utf8')
  assert.match(srv, /frSuche: r\.row\.market === "FR" && Array\.isArray\(r\.row\.labels\) && r\.row\.labels\.includes\("fr_suche"\)/)
  // Codex-P2 (7.1.3): neue Pruefauftraege (Auto und Alarm) nur fuer frische Sichtungen (6 Min.)
  const sync = readFileSync(new URL('../lib/sync/live-rooms.ts', import.meta.url), 'utf8')
  assert.equal((sync.match(/now - s\.at <= BOARD_ROOM_TTL_MS/g) ?? []).length, 2)
  const model = readFileSync(new URL('../lib/zoe-ui/model.ts', import.meta.url), 'utf8')
  assert.match(model, /const frist = r\.frSuche \? Math\.max\(ttl, 15 \* 60_000\) : ttl;/)
  assert.match(model, /scoutUntil: Math\.min\(r\.at \+ \(r\.frSuche \? Math\.max\(input\.roomTTL, 15 \* 60_000\)/)
})
