// ZOE 1.6.3 · Aura-Historie: Vergleich gleicher Wochentage bis gleiche Uhrzeit, Korridor,
// stärkste Stunde, Lücke zur nächsten Anreizstufe. Kein Netz, keine Datenbank.
// Aufruf aus dem Projektstamm: node --test tests/zoe-historie-163.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

async function load() {
  const {stripTypeScriptTypes} = await import('node:module')
  const js = stripTypeScriptTypes(readFileSync(new URL('../lib/zoe-ui/history.ts', import.meta.url), 'utf8'))
  return import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'))
}

// Backstage-Tag = UTC-Tag (Grenze 01:00 Berlin im Winter). Sonntag 20.12.2026.
const DAY = 86_400_000
const start = (iso) => Date.parse(iso + 'T00:00:00Z')
// Stand um hh:mm UTC am Tag mit Wert v (Rundung 10 wie "483,53K")
const row = (dayIso, hh, mm, v, step = 10) => ({
  scraped_at: new Date(start(dayIso) + (hh * 60 + mm) * 60_000).toISOString(),
  logical_today_start: new Date(start(dayIso)).toISOString(),
  diamonds: v, step,
})

test('Beispiel: Sonntag 15 Uhr (Berlin) gegen frühere Sonntage bis 15 Uhr', async () => {
  const {buildHistory} = await load()
  // 15:00 Berlin = 14:00 UTC. Heute 300.000, frühere Sonntage bis 14:00 UTC.
  const rows = [
    row('2026-12-20', 13, 0, 250000), row('2026-12-20', 14, 0, 300000),
    row('2026-12-13', 13, 55, 200000), row('2026-12-13', 16, 0, 900000), // späterer Stand zählt nicht
    row('2026-12-06', 13, 58, 260000),
    row('2026-11-29', 14, 0, 240000),
    row('2026-12-19', 14, 0, 999999), // Samstag zählt nicht
  ]
  const h = buildHistory(rows, Date.parse('2026-12-20T14:05:00Z'))
  assert.equal(h.compare.ok, true)
  assert.equal(h.compare.weekday, 'Sonntag')
  assert.equal(h.compare.untilLocal, '15:00')
  assert.equal(h.compare.samples.length, 3)
  assert.deepEqual(h.compare.samples.map(s => s.value), [200000, 260000, 240000])
  assert.equal(h.compare.min, 200000)
  assert.equal(h.compare.max, 260000)
  assert.equal(h.compare.avg, 233333)
  assert.equal(h.compare.pct, 28.6)
  assert.equal(h.compare.approx, true)
  // stärkste Stunde heute: 14:00–15:00 Berlin, +50.000
  assert.equal(h.hour.ok, true)
  assert.equal(h.hour.from, '14:00')
  assert.equal(h.hour.at, '15:00')
  assert.equal(h.hour.gain, 50000)
})

test('Zu wenig Historie: keine Prozentwerte, Grund mit Anzahl', async () => {
  const {buildHistory} = await load()
  const rows = [row('2026-12-20', 14, 0, 300000), row('2026-12-13', 14, 0, 200000)]
  const h = buildHistory(rows, Date.parse('2026-12-20T14:05:00Z'))
  assert.equal(h.compare.ok, false)
  assert.equal(h.compare.pct, null)
  assert.equal(h.compare.avg, null)
  assert.match(h.compare.reason, /Zu wenig Historie: 1 von mindestens 3/)
})

test('Vergleichspunkt mehr als 90 Minuten vor der gleichen Uhrzeit zählt nicht', async () => {
  const {buildHistory} = await load()
  const rows = [row('2026-12-20', 14, 0, 300000), row('2026-12-13', 11, 0, 100000), row('2026-12-06', 14, 0, 1), row('2026-11-29', 14, 0, 2)]
  const h = buildHistory(rows, Date.parse('2026-12-20T14:05:00Z'))
  assert.equal(h.compare.samples.length, 2)
  assert.equal(h.compare.ok, false)
})

test('Stand vom vorigen Backstage-Tag: kein Vergleich für heute', async () => {
  const {buildHistory} = await load()
  const rows = [row('2026-12-19', 20, 59, 483530), row('2026-12-12', 20, 0, 1), row('2026-12-05', 20, 0, 2), row('2026-11-28', 20, 0, 3)]
  const h = buildHistory(rows, Date.parse('2026-12-20T00:30:00Z'))
  assert.equal(h.compare.ok, false)
  assert.match(h.compare.reason, /vorigen Backstage-Tag/)
})

test('Nächste Anreizstufe: DE Dezember aus belegtem Bezugswert, FR ohne Bezugswert', async () => {
  const {buildStage} = await load()
  const de = buildStage('DE', '2026-12', 18003971)
  assert.equal(de.ok, true)
  assert.equal(de.reached, null) // 18,0M < 70 % von 39,19M
  assert.equal(de.next.label, '2%')
  assert.equal(de.next.threshold, Math.round(39189138 * 0.7))
  assert.equal(de.next.gap, Math.round(39189138 * 0.7) - 18003971)
  const de2 = buildStage('DE', '2026-12', 37300000)
  assert.equal(de2.reached.label, '8%')
  assert.equal(de2.next.label, '9%')
  const fr = buildStage('FR', '2026-12', 870331)
  assert.equal(fr.ok, false)
  assert.match(fr.reason, /Bezugswert FR 2026-12 nicht belegt/)
  assert.equal(buildStage('DE', '2027-01', 1).ok, false)
})

test('Oberfläche: Historie aufklappbar, Lücke als eigene Berechnung gekennzeichnet', () => {
  const ui = readFileSync(new URL('../vendor/zoe-ui/src/ui.js', import.meta.url), 'utf8')
  assert.ok(ui.includes('<details class="hist">'))
  assert.ok(ui.includes('Eigene Auswertung der gespeicherten Stände, keine Prognose.'))
  assert.ok(ui.includes('<em class="kind k-bezug">Eigene Berechnung</em>'))
  assert.ok(ui.includes('Keine Backstage-Prognose.'))
})
