// Nur lokale Tests der Eingabe und Bereinigung. Keine Netz- oder Datenbankaufrufe.
const { readFileSync } = require('node:fs')
const { stripTypeScriptTypes } = require('node:module')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { z } = require('zod')
function section(path, a, b) {
  const s = readFileSync(path, 'utf8')
  const start = s.indexOf(a), end = s.indexOf(b, start)
  assert.ok(start >= 0 && end > start, a)
  return s.slice(start, end)
}
const route = 'app/api/sync/live-rooms/route.ts'
const src = section('lib/live/view.ts', 'export function normalizeLiveHandle', 'export function tiktokLiveUrl').replace('export ', '') +
  section(route, 'const MAX_FUTURE_MS', 'const RoomSchema') +
  section(route, 'const TeamSchema', '// 0078:') +
  section('lib/sync/live-rooms.ts', 'const TEAM_HANDLE_RE', 'export interface LiveSyncResult')
const { TeamSchema, cleanTeam } = new Function('z',stripTypeScriptTypes(src)+';return {TeamSchema,cleanTeam}')(z)
const stamp = '2026-01-03T19:00:00Z'
const base = {handle:'test_a', diamonds:123, room_id:'9988776655443322110'}
const metrics = {started_at:'2026-01-03T19:30:00+01:00', viewers_now:0, viewers_total:456}
const full = {...base,...metrics}
const team = (live_now,market='DE')=> TeamSchema.parse({market, scraped_at:stamp, live_now})
const run = rows=>cleanTeam([team(rows)]).rows[0].live_now
for (const market of ['DE','FR']) test(market+' Zusatzfelder, grosse ID und echte Null',()=>{
  const values = cleanTeam([team([{...full,unexpected:12}],market)])
  assert.deepEqual(values.rows[0].live_now,[full])
})
test('ohne Zusatzfelder unveraendert',()=>assert.deepEqual(run([base]),[base]))
test('ohne Raum keine Zusatzwerte',()=>{
  const simple={handle:'test_a', diamonds:123}
  assert.deepEqual(run([{...simple,...metrics}]),[simple])
})
test('ungueltige Zusatzfelder einzeln auslassen',()=>{
  for (const n of [-1,0.5,Number.MAX_SAFE_INTEGER+1,null,'3',{},Infinity,NaN]) {
    const {viewers_now,...rest}=full
    assert.deepEqual(run([{...full,viewers_now:n}]),[rest])
  }
  for(const time of ['2026-01-03T19:00:01Z','2025-02-29T17:00:00Z','2026-01-01T04:05:00','gar kein Datum',1,null]) {
    const {started_at,...rest}=full
    assert.deepEqual(run([{...full,started_at:time}]),[rest])
  }
})
test('zwei Handles im selben Raum, keine Sitzungswerte',()=>{
  assert.deepEqual(run([full,{...full,handle:'test_b'}]),[base,{...base,handle:'test_b'}])
})
test('gleicher Handle in zwei Raeumen, keine Sitzungswerte',()=>{
  assert.deepEqual(run([full,{...full,handle:'@TEST_A',room_id:'2'}]),[base])
})
test('DE und FR sind unabhaengig',()=>{
  const v=cleanTeam([team([full]),team([{...full,viewers_total:0}],'FR')])
  assert.deepEqual(v.rows.map(t=>t.live_now[0].viewers_total),[456,0])
})
test('vorhandene strenge ID- und Diamantenpruefung bleibt',()=>{
  assert.throws(()=>team([{...full,room_id:123}]))
  assert.throws(()=>team([{...full,diamonds:-1}]))
})
