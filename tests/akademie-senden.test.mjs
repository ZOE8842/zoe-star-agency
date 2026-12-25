// Akademie · Senden-Knopf: Plan, Serveraktion, Worker-Endpunkt (statisch und rein, kein Versand, keine DB).
// Aufruf: node --test tests/akademie-senden.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')
const url = (js) => 'data:text/javascript;base64,' + Buffer.from(js).toString('base64')
const S = await import(url(stripTypeScriptTypes(read('lib/akademie/senden.ts'))))

const V = (key, handle, lektion, paket = 'DE ' + lektion) => ({key, handle, market: 'DE', lektion, titel: lektion + ' · Titel', sprache: 'DE', format: 'Folien + Video', paket, zustand: 'faellig', faelligAm: null})

test('Plan: schon beauftragte (gleiche Person + Lektion) fallen raus, andere Lektion bleibt', () => {
  const v = {items: [V('DE:1', 'mila', 'R1'), V('DE:2', 'bea', 'R1'), V('DE:3', 'cora', 'T2')], uebersprungen: [], text: ''}
  const p = S.sendenPlan(v, new Set(['DE:1|R1', 'DE:3|R1']))
  assert.deepEqual(p.items.map((i) => i.handle), ['bea', 'cora'])
  assert.deepEqual(p.schonBeauftragt, ['mila'])
  assert.equal(p.zuViele, false)
  assert.equal(S.bestaetigungsText(2), 'SENDEN 2')
  assert.deepEqual(S.paketUebersicht(p.items).map((x) => [x.paket, x.anzahl]), [['DE R1', 1], ['DE T2', 1]])
  // 00 7.1 P2: geänderter Benutzername bei gleicher ID ergibt einen anderen Planinhalt -> neue Bestätigung nötig
  assert.notDeepEqual(S.planInhalt([V('DE:2', 'bea', 'R1')]), S.planInhalt([V('DE:2', 'bea_neu', 'R1')]))
  const viele = {items: Array.from({length: 31}, (_, i) => V('DE:' + (i + 10), 'h' + i, 'R1')), uebersprungen: [], text: ''}
  assert.equal(S.sendenPlan(viele, new Set()).zuViele, true)
})

test('Serveraktion: Admin-Prüfung, Neuberechnung auf dem Server, Bestätigung passend zur Server-Anzahl', () => {
  const a = read('app/portal/admin/akademie/actions.ts')
  assert.ok(a.startsWith('"use server";'))
  const fn = a.split('export async function schulungSendenAction')[1].split('export async function')[0]
  // Reihenfolge: Admin, Datenstand neu laden, Plan, Bestätigung, erst dann RPC
  const idx = (s) => { const i = fn.indexOf(s); assert.ok(i >= 0, s); return i }
  assert.ok(idx('requireAdmin()') < idx('hasLiveAccess(supabase)'))
  // 0083: Bestellen nur über service_role mit der Admin-ID der geprüften Sitzung
  assert.ok(a.includes('process.env.SUPABASE_SERVICE_ROLE_KEY'))
  assert.equal((fn.match(/supabase\.rpc\(/g) ?? []).length, 0)
  assert.ok(idx('hasLiveAccess(supabase)') < idx('ladeAkademieZeilen(supabase)'))
  assert.ok(idx('state.meta.stale') < idx('sendenPlan(vorbereiten(tabRows'))
  assert.ok(idx('bestaetigung !== `SENDEN ${plan.items.length}`') < idx('sr.rpc("academy_send_request", { p_admin: user.id, p_items: items, p_bestaetigung: bestaetigung })'))
  // zwei Aufrufe: einer nur zum Protokollieren abgelehnter Drücke (leere Liste, nichts angelegt), einer echt
  assert.equal((fn.match(/\.rpc\(/g) ?? []).length, 2)
  assert.ok(fn.includes('{ p_admin: user.id, p_items: [], p_bestaetigung: "STAND GEAENDERT" }'))
  assert.equal((fn.match(/await ablehnen\(\)/g) ?? []).length, 2)
  assert.ok(fn.includes('JSON.stringify(planInhalt(plan.items)) !== JSON.stringify([...erwartet].map(String).sort())'))
  assert.equal(/fetch\(|adb|subprocess|child_process/.test(a), false) // die App sendet selbst nichts
})

test('Worker-Endpunkt: eigener Schlüssel fail-closed, kann keine Aufträge anlegen, nichts protokolliert', () => {
  const r = read('app/api/sync/akademie-versand/route.ts').replace(/^\s*\/\/.*$/gm, ''), auth = read('lib/security/sync-auth.ts')
  assert.ok(r.includes('checkAkademieVersandAuth(request)'))
  assert.ok(auth.includes('process.env.AKADEMIE_VERSAND_BEARER, "AKADEMIE_VERSAND_BEARER"'))
  assert.equal(r.includes('academy_send_request'), false)
  assert.equal(r.includes('AKADEMIE_SYNC_BEARER'), false)
  assert.deepEqual([...r.matchAll(/sb\.rpc\("([a-z_]+)"/g)].map((m) => m[1]), ['academy_send_claim', 'academy_send_fold_frei', 'academy_send_heartbeat', 'academy_send_finish', 'academy_send_stop'])
  assert.ok(r.includes('token: z.string().uuid()'))
  assert.equal(/console\.(log|info|error)/.test(r), false)
  assert.ok(r.includes('.strict()'))
})

test('25.12.: "Als unklar schließen" erst nach Lease-Ablauf + 5 min, wie academy_send_cancel in 0083', () => {
  const comp = read('components/planung/AkademieTabelle.tsx'), laden = read('lib/akademie/laden.ts'), mig = read('supabase/migrations/0083_academy_send_haertung.sql')
  assert.match(comp, /const kannUnklarSchliessen = \(a: Auftrag\) => !!a\.lease_until && Date\.now\(\) - Date\.parse\(a\.lease_until\) > 5 \* 60_000/)
  assert.ok(comp.includes('a.status === "laeuft" && kannUnklarSchliessen(a)'))
  assert.equal(comp.includes('30 * 60_000'), false)
  assert.ok(laden.includes('status_at, note, lease_until")'))
  assert.ok(mig.includes("lease_until is not null and lease_until < now() - interval '5 minutes'"))
})
