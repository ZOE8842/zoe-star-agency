// A1 (Gesamtcheck 2211): Scout 1.1 "Daten konnten nicht geladen werden". Ursache: lib/scout/project-bindings.ts
// las Raeume (6 h) und Messwerte (2 h) mit EINER Anfrage (.limit). PostgREST liefert je Anfrage hoechstens
// max-rows Zeilen (Supabase-Standard 1000). Bei mehr Zeilen war count != geliefert -> rowsOf warf
// "Stand unvollstaendig" -> die Server Action schlug fehl -> Fehlertext, Wiederholen half nie.
// Produktion 25.12. (nur gelesen): 3.395 Raumzeilen in 6 h, 3.641 DE-Messwerte in 2 h.
// Ohne Netz und Datenbank. Aufruf: node --test tests/scout11-seiten-a1.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

const src = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')
const P = await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(src('lib/live/paged.ts'))).toString('base64'))

// PostgREST-Nachbildung: exakte Gesamtzahl, je Anfrage hoechstens maxRows Zeilen
const MAX_ROWS = 1000
const rows = (n) => Array.from({length: n}, (_, i) => ({market: i % 2 ? 'DE' : 'FR', room_id: String(100000 + i)}))
const anfrage = (alle) => (from, to) => Promise.resolve({data: alle.slice(from, Math.min(to + 1, from + MAX_ROWS)), error: null, count: alle.length})

// alte Pruefung aus project-bindings (rowsOf): count muss der gelieferten Zahl entsprechen
const rowsOfAlt = (res) => { if (res.count !== res.data.length) throw new Error('Stand unvollständig'); return res.data }

test('Ursache: eine Einzelanfrage bei 3.395 Zeilen liefert 1.000 -> "Stand unvollständig"', async () => {
  const res = await anfrage(rows(3395))(0, 4000)
  assert.equal(res.data.length, 1000)
  assert.throws(() => rowsOfAlt(res), /Stand unvollständig/)
})

test('Fix: seitenweise (readPages) liefert alle 3.395 bzw. 3.641 Zeilen vollstaendig', async () => {
  for (const n of [0, 999, 1000, 1001, 3395, 3641]) {
    const r = await P.readPages(anfrage(rows(n)), ['market', 'room_id'])
    assert.equal(r.error, null, String(n))
    assert.equal(r.data.length, n, String(n))
  }
})

test('Vollstaendigkeitspruefung bleibt: Luecke, Dublette oder wechselnde Gesamtzahl -> kein Stand', async () => {
  const alle = rows(2500)
  const luecke = (from, to) => Promise.resolve({data: from === 1000 ? [] : alle.slice(from, Math.min(to + 1, from + MAX_ROWS)), error: null, count: 2500})
  assert.equal((await P.readPages(luecke, ['market', 'room_id'])).error.code, 'incomplete_read')
  const dublette = (from, to) => Promise.resolve({data: alle.slice(from === 1000 ? 999 : from, Math.min(to + 1, from + MAX_ROWS)), error: null, count: 2500})
  assert.equal((await P.readPages(dublette, ['market', 'room_id'])).error.code, 'incomplete_read')
  let k = 0
  const wechsel = (from, to) => Promise.resolve({data: alle.slice(from, Math.min(to + 1, from + MAX_ROWS)), error: null, count: 2500 + (k++)})
  assert.equal((await P.readPages(wechsel, ['market', 'room_id'])).error.code, 'incomplete_read')
})

test('project-bindings: grosse Lesungen seitenweise mit Totalordnung, Obergrenzen und Pruefung bleiben', () => {
  const s = src('lib/scout/project-bindings.ts')
  assert.match(s, /import \{ readPages \} from "@\/lib\/live\/paged";/)
  for (const [tab, keys] of [['live_rooms', '\\["market", "room_id"\\]'], ['live_room_metrics', '\\["market", "room_id", "source", "measured_at"\\]'],
    ['live_eligibility_checks', '\\["market", "creator_id", "source", "checked_at"\\]'], ['live_decisions', '\\["creator_id"\\]']])
    assert.match(s, new RegExp(`\\.from\\("${tab}"\\)[\\s\\S]*?\\.range\\(lo, hi\\), ${keys}\\)`), tab)
  assert.doesNotMatch(s, /\.limit\(LIMIT\./)                      // keine Einzelanfrage mit Limit mehr
  assert.match(s, /const LIMIT = \{ rooms: 4000, metrics: 8000, checks: 4000, decisions: 5000 \} as const;/)
  assert.match(s, /throw new Error\(`Stand unvollständig: \$\{name\}`\)/)
  assert.match(s, /const \{ supabase, user \} = await requireAdmin\(\);/)   // Rechte unveraendert
})

test('Klassischer Admin: Hauptweg Scout -> ZOE-Scouting, alter Lesemodus bewusst als Alternative', () => {
  const s = src('app/portal/admin/page.tsx')
  assert.match(s, /\["\/portal\/admin\/zoe\/scouting","Scout"\]/)
  assert.match(s, /href="\/portal\/admin\/scout\?ansicht=alt"/)
  assert.match(s, /Scout 1\.1 · alter Lesemodus \(nur lesen\)/)
  // alter Lesemodus bleibt ohne Schreibweg (kein decisionAction)
  assert.doesNotMatch(src('app/portal/admin/scout/actions.ts'), /export async function decisionAction|rpc\("live_decide"/)
})
