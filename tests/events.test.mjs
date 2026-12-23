// 16 · Events: LIVE Fest (TikTok) und eigene Challenges getrennt, Fristen nur aus der Quelle,
// Rangabstände, Regeln. Testdaten = gekürzte echte Backstage-Antworten (ohne Personendaten).
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')
const ev = await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(read('lib/events/model.ts'))).toString('base64'))
const KAMP = JSON.parse(read('tests/fixtures/events/kampagnen_beispiel.json'))
const LF = JSON.parse(read('tests/fixtures/events/livefest_beispiel.json'))
const JETZT = Date.parse('2026-12-20T03:30:00+01:00')

test('Trennung: TikTok-Vorlage (LIVE Fest) vs. eigene Challenge, jede Kampagne genau einmal', () => {
  const r = ev.kampagnenAus(KAMP, JETZT)
  assert.deepEqual(r.tiktok.map((k) => k.name).sort(), ['LIVE FEST Global Premier Campaign', 'LIVE FEST Global Star Campaign'])
  assert.deepEqual(r.eigen.map((k) => k.name).sort(), ['❄️ SHORT CHALLENGE DEZEMBER❄️', '❄️ WINTERFINALE 2026 ❄️ Liga 1'])
  assert.equal(r.doppelt, 1) // dieselbe Kampagne in einer zweiten Antwort zählt nicht doppelt
  assert.ok(r.tiktok.every((k) => k.vorlage && k.vorlage.startsWith('[LIVE FEST]')))
  assert.ok(r.eigen.every((k) => k.vorlage === null))
})

test('Regeln und Wertung aus der Quelle: Short Challenge 8 gültige Tage + 1200 Min., Winterfinale Diamant x1 / Minute x10', () => {
  const r = ev.kampagnenAus(KAMP, JETZT)
  const sc = r.eigen.find((k) => k.name.includes('SHORT CHALLENGE'))
  assert.deepEqual(sc.regeln.map((g) => [g.art, g.ziel]), [['live_minuten', 1200], ['gueltige_tage', 8]])
  const wf = r.eigen.find((k) => k.name.includes('WINTERFINALE'))
  assert.deepEqual(wf.wertung.map((w) => [w.art, w.faktor]), [['diamanten', 1], ['live_minuten', 10]])
  const lf = r.tiktok.find((k) => k.name.includes('Star'))
  // unbekannte Metriken bleiben unbekannt (mit Nummer), nichts wird geraten
  assert.deepEqual(lf.wertung.map((w) => [w.art, w.metrik]), [['diamanten', 1], ['unbekannt', 2], ['unbekannt', 14]])
  assert.ok(lf.pkRunden >= 1)
})

test('Fristen nur aus der Quelle: Status je Zeitpunkt, fehlende Frist bleibt unbekannt', () => {
  const r = ev.kampagnenAus(KAMP, JETZT)
  const sc = r.eigen.find((k) => k.name.includes('SHORT CHALLENGE'))
  assert.equal(sc.status, 'beendet'); assert.equal(new Date(sc.endeMs).toISOString(), '2026-12-10T22:59:59.000Z')
  const lf = r.tiktok.find((k) => k.name.includes('Star'))
  assert.equal(lf.status, 'laeuft'); assert.equal(new Date(lf.endeMs).toISOString(), '2026-12-21T22:50:00.000Z')
  const ohne = ev.kampagneAus({ActivityID: '7700000000000000001', Name: 'Test', AppliedActivityTemplate: {TemplateID: '0'}}, JETZT)
  assert.equal(ohne.endeMs, null); assert.equal(ohne.status, 'unbekannt')
  assert.equal(ev.kampagneAus({Name: 'ohne ID'}, JETZT), null)
})

test('LIVE Fest: Rang, Abstand vorne/hinten aus sichtbaren Nachbarn, Meilenstein-Rest und Tempo bis zur Quellfrist', () => {
  const s = ev.liveFestAus(LF, JETZT)
  assert.deepEqual(s.eigen, {platz: 161, punkte: 2116389, platzGestern: 161})
  assert.equal(s.abstandVorne, 11572)
  assert.equal(s.abstandHinten, 2116389 - 2104601)
  assert.equal(s.meilenstein.spur, 'Global Bronze')
  assert.equal(s.meilenstein.rest, 5119972 - 2116389)
  assert.equal(new Date(s.meilenstein.fristMs).toISOString(), '2026-12-21T23:59:59.000Z')
  const stunden = (s.meilenstein.fristMs - JETZT) / 3600000
  assert.equal(s.meilenstein.proStundeNoetig, Math.ceil((5119972 - 2116389) / stunden))
  // nach der Frist: kein Tempo mehr, Rest bleibt sichtbar
  const spaet = ev.liveFestAus(LF, Date.parse('2026-12-22T01:00:00+01:00'))
  assert.equal(spaet.meilenstein.proStundeNoetig, null)
  // ohne sichtbaren Nachbarn dahinter: Abstand hinten unbekannt
  const ohne = ev.liveFestAus({...LF, umgebung: LF.umgebung.filter((z) => z.platz <= 161)}, JETZT)
  assert.equal(ohne.abstandHinten, null)
  // ohne Meilenstein-Frist: keine abgeleitete Frist, kein Tempo
  const keineFrist = ev.liveFestAus({...LF, meilensteine: [{...LF.meilensteine[0], frist_unix: null}]}, JETZT)
  assert.equal(keineFrist.meilenstein.fristMs, null); assert.equal(keineFrist.meilenstein.proStundeNoetig, null)
})

test('Zwei Nummernkreise: Wertungsschlüssel 20 ist NICHT "gültige Tage" (nur bei Zielen belegt)', () => {
  const k = ev.kampagneAus({ActivityID: '7700000000000000002', Name: 'X', AppliedActivityTemplate: {TemplateID: '1'},
    ActivityComponentList: [{CalculationCriteriaList: [{metric_key: 20, factor: '60'}], TaskDetailList: [{MetricKey: 20, Target: '8'}]}]}, JETZT)
  assert.deepEqual(k.wertung.map((w) => [w.art, w.metrik]), [['unbekannt', 20]])
  assert.deepEqual(k.regeln.map((r) => [r.art, r.ziel]), [['gueltige_tage', 8]])
})

test('Codex P2: Abstand vorne nur aus sichtbarem Nachbarn, Stand ohne Offset = Berliner Zeit', () => {
  const ohneVorne = ev.liveFestAus({...LF, umgebung: LF.umgebung.filter((z) => z.platz !== 160)}, JETZT)
  assert.equal(ohneVorne.abstandVorne, null)
  assert.equal(ev.liveFestAus(LF, JETZT).abstandVorne, 2127961 - 2116389)
  assert.equal(new Date(ev.berlinZeit('2026-12-20T03:22')).toISOString(), '2026-12-20T02:22:00.000Z')
  assert.equal(new Date(ev.berlinZeit('2026-07-20T03:22')).toISOString(), '2026-07-20T01:22:00.000Z')
  assert.equal(new Date(ev.berlinZeit('2026-12-20T03:22:00Z')).toISOString(), '2026-12-20T03:22:00.000Z')
})

test('Paket 1.8: Widersprüche der Quelle sichtbar (475-Punkte-Fall vom 18.12.), echte Probe ohne Widerspruch', () => {
  assert.deepEqual(ev.liveFestAus(LF, JETZT).widersprueche, [])
  const fall = {...LF, eigen: {...LF.eigen, punkte: 1242863, abstand_vorne: undefined}, meilenstein_diamanten: 1243338}
  const s = ev.liveFestAus(fall, JETZT)
  assert.ok(s.widersprueche.some((w) => w.includes('475')))
  // gemeldeter Abstand passt nicht zum sichtbaren Nachbarn: Abstand wird nicht angezeigt
  const falsch = ev.liveFestAus({...LF, eigen: {...LF.eigen, abstand_vorne: 999}}, JETZT)
  assert.equal(falsch.abstandVorne, null)
  assert.ok(falsch.widersprueche.some((w) => w.includes('999')))
  // Codex P2: Platz dahinter meldet einen falschen Abstand -> Vorsprung nicht anzeigen
  const hinten = ev.liveFestAus({...LF, umgebung: LF.umgebung.map((z) => z.platz === 162 ? {...z, abstand_vorne: 999} : z)}, JETZT)
  assert.equal(hinten.abstandHinten, null)
  assert.ok(hinten.widersprueche.some((w) => w.includes('dahinter')))
})

test('Ausgetretene: nur über User-ID ausgeschlossen, Rest zählt als "Status unklar", ohne Kampagne nicht zugeordnet', () => {
  const aus = ev.ausgetretenAus({quelle: 'Notiz 16.12.', datum: '2026-12-16', user_ids: ['7000000000000000002', 'kein-id']})
  assert.equal(aus.ids.size, 1)
  const antworten = [
    {json: {HostList: [
      {HostID: '7000000000000000001', ActivityID: '7100000000000000001'},
      {HostID: '7000000000000000002', ActivityID: '7100000000000000001'},
      {HostID: '7000000000000000003'},
    ]}},
    {json: {HostList: [{HostID: '7000000000000000001', ActivityID: '7100000000000000001'}]}}, // Doppelung
  ]
  const r = ev.teilnehmerAus(antworten, aus)
  assert.deepEqual(r.jeKampagne.get('7100000000000000001'), {gewertet: 1, ausgeschlossen: 1})
  assert.equal(r.ohneKampagne, 1)
  // ohne gültige Quelle (Datum fehlt) keine Wirkung: alle zählen mit
  assert.equal(ev.ausgetretenAus({quelle: 'x', user_ids: ['7000000000000000002']}), null)
  assert.deepEqual(ev.teilnehmerAus(antworten, null).jeKampagne.get('7100000000000000001'), {gewertet: 2, ausgeschlossen: 0})
})
