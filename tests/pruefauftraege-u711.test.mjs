// Hotfix 7.1.1 · Pruefauftraege: DE hoechstens ein Block je 10 Min., offene Auftraege 15 Min.
// sichtbar, schon gepruefte fallen heraus. Aufruf: node --test tests/pruefauftraege-u711.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

const src = readFileSync(new URL('../lib/sync/live-rooms.ts', import.meta.url), 'utf8')
// Importe entfernen, benoetigte Konstante setzen (wie lib/live/selection.ts)
const js = 'const CHECK_TTL_MS = 5 * 60_000;\n' + stripTypeScriptTypes(src).replace(/^import[\s\S]*?from\s+"[^"]+";\s*$/gm, '')
const M = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'))

const NOW = Date.parse('2026-12-22T10:00:00Z')
const iso = (minAgo) => new Date(NOW - minAgo * 60_000).toISOString()
const room = (id, minAgo, market = 'DE') => ({market, room_id: 'r' + id, handle: 'h' + id, creator_id: 'sec' + id, check_requested_at: iso(minAgo)})

// Minimaler Ersatz fuer den Supabase-Client: merkt sich Filter, liefert feste Daten
function fakeSb({rooms, checks, checksError = null}) {
  const calls = []
  const q = (table) => {
    const f = {table}
    const api = {
      select() { return api }, in(c, v) { f[c] = v; return api }, gte(c, v) { f['gte_' + c] = v; return api },
      order() { return api }, limit(n) { f.limit = n; calls.push(f)
        if (table === 'live_rooms') return Promise.resolve({data: rooms.filter((r) => r.check_requested_at >= f.gte_check_requested_at), error: null})
        return Promise.resolve(checksError ? {data: null, error: checksError} : {data: checks, error: null}) },
    }
    return api
  }
  return {from: q, calls}
}

test('Auftraege bleiben 15 Min. sichtbar (Pruefdienst alle 10 Min.), aeltere nicht', async () => {
  const sb = fakeSb({rooms: [room(1, 2), room(2, 9), room(3, 14), room(4, 16)], checks: []})
  const out = await M.openChecks(sb, NOW)
  assert.deepEqual(out.map((r) => r.room_id), ['r1', 'r2', 'r3'])
})

test('schon gepruefte Auftraege (Ergebnis nach dem Auftrag) fallen heraus, aeltere Ergebnisse nicht', async () => {
  const sb = fakeSb({rooms: [room(1, 12), room(2, 12), room(3, 12, 'FR')], checks: [
    {market: 'DE', creator_id: 'sec1', checked_at: iso(8)},   // nach dem Auftrag -> erledigt
    {market: 'DE', creator_id: 'sec2', checked_at: iso(13)},  // vor dem Auftrag -> bleibt offen
    {market: 'DE', creator_id: 'sec3', checked_at: iso(1)},   // anderer Markt -> zaehlt nicht
  ]})
  const out = await M.openChecks(sb, NOW)
  assert.deepEqual(out.map((r) => r.room_id), ['r2', 'r3'])
})

test('ohne lesbare Ergebnisse: altes 5-Min.-Fenster (keine Doppelpruefung)', async () => {
  const sb = fakeSb({rooms: [room(1, 3), room(2, 9)], checks: null, checksError: {message: 'x'}})
  const out = await M.openChecks(sb, NOW)
  assert.deepEqual(out.map((r) => r.room_id), ['r1'])
})

test('hoechstens 50 Auftraege je Markt in der Antwort', async () => {
  const sb = fakeSb({rooms: Array.from({length: 80}, (_, i) => room(i, 1)), checks: []})
  assert.equal((await M.openChecks(sb, NOW)).length, 50)
})

test('Hotfix 7.1.3: FR-Auftrag faellt bei vielen DE-Auftraegen nicht heraus (auch im Fallback)', async () => {
  const rooms = [...Array.from({length: 60}, (_, i) => room(i, 1)), room(900, 4, 'FR')]
  const out = await M.openChecks(fakeSb({rooms, checks: []}), NOW)
  assert.equal(out.filter((r) => r.market === 'DE').length, 50)
  assert.deepEqual(out.filter((r) => r.market === 'FR').map((r) => r.room_id), ['r900'])
  const fb = await M.openChecks(fakeSb({rooms, checks: null, checksError: {message: 'x'}}), NOW)
  assert.equal(fb.filter((r) => r.market === 'FR').length, 1)
  assert.match(src, /export const OPEN_CHECK_PER_MARKET = 50;/)
  assert.match(src, /\.limit\(OPEN_CHECK_FETCH\)/)
})

test('Sync: rollierendes 9-Min.-Fenster fuer DE und FR', () => {
  assert.match(src, /export const BLOCK_GAP_MS = FR_BLOCK_GAP_MS;/)
  assert.match(src, /\.eq\("market", market\)\s*\.gte\("check_requested_at", new Date\(now - BLOCK_GAP_MS\)\.toISOString\(\)\)/)
  // FREIPRUEFUNG FR (27.12.): FR wie DE nur der Rest bis 30 je Blockfenster (keine FR-Sondersperre mehr)
  assert.doesNotMatch(src, /if \(market === "FR" && recent > 0\) return 0;/)
  assert.match(src, /const blockLeft = Math\.max\(0, CHECK_BLOCK - recent\);/)
  assert.match(src, /export const PENDING_WINDOW_MS = 15 \* 60_000;/)
})

test('Ergebnisse in Stapeln zu 25 (kurze URL); volle Antwort gilt als Lesefehler', async () => {
  const sb = fakeSb({rooms: Array.from({length: 60}, (_, i) => room(i, 3)), checks: []})
  await M.openChecks(sb, NOW)
  const parts = sb.calls.filter((c) => c.table === 'live_eligibility_checks')
  assert.equal(parts.length, 3)
  assert.ok(parts.every((c) => c.creator_id.length <= 25))
  const full = fakeSb({rooms: [room(1, 3), room(2, 9)], checks: Array.from({length: 1000}, () => ({market: 'DE', creator_id: 'x', checked_at: iso(1)}))})
  assert.deepEqual((await M.openChecks(full, NOW)).map((r) => r.room_id), ['r1'])
})

test('C10: Stundenbudget 180 (6 Bloecke zu 30)', async () => {
  const sel = readFileSync(new URL('../lib/live/selection.ts', import.meta.url), 'utf8')
  assert.match(sel, /export const CHECK_HOUR_CAP = 180;/)
  assert.match(sel, /export const CHECK_BLOCK = 30;/)
})

for (const market of ['DE','FR']) test(market+' offene Aufträge vor Ablauf nicht aus den 50 verdrängen', async () => {
  const block = (start, age) => Array.from({length:30},(_,i)=>room(start+i,age,market))
  const recent = block(0,1), urgent = block(100,11)
  const out = await M.openChecks(fakeSb({rooms:[...recent,...urgent],checks:[]}),NOW)
  assert.equal(out.length,50)
  assert.equal(out.filter(r=>r.check_requested_at===iso(11)).length,30)
  const remaining = await M.openChecks(fakeSb({rooms:[...recent,...urgent],checks:[]}),NOW+10*60_000)
  assert.equal(remaining.length,30)
  // Der Dienst nutzt pro Handle die neueste Anforderung. Niemals den neueren Raum verdrängen.
  const newer = {...recent[0], handle:urgent[0].handle.toUpperCase()}
  const dup = await M.openChecks(fakeSb({rooms:[newer,...recent.slice(1),...urgent],checks:[]}),NOW)
  assert.ok(dup.some(x=>x.room_id===newer.room_id))
  assert.ok(!dup.some(x=>x.room_id===urgent[0].room_id))
})

test('D1 an den Grenzen 5 und 14 Minuten vor dem Antwortschnitt',async()=>{
  for(const market of ['DE','FR']){
    const rooms=[room(0,1,market),room(1,5,market),room(2,13.999,market),room(3,14,market),
                 ...Array.from({length:48},(_,i)=>room(i+4,4.999,market))]
    const out=await M.openChecks(fakeSb({rooms,checks:[]}),NOW)
    assert.equal(out.length,50)
    assert.deepEqual(out.filter(r=>Number(r.room_id.slice(1))<4).map(r=>r.room_id),['r1','r2'])
  }
})
