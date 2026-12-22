// ZOE Akademie · Tabelle je Streamer (Agent 07). Synthetische Daten. Aufruf: node --test tests/akademie-tabelle.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')
const T = await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(read('lib/akademie/tabelle.ts'))).toString('base64'))

const L = ['T1', 'R1', 'R2'].map((id) => ({id, title: `${id} · Kurs ${id}`}))
const P = (id, handle, o = {}) => ({id, handle, market: 'DE', groups: ['Agency 1'], extra: false, sent: [], reason: null, ...o})
const ST = (handle, o = {}) => ({handle, market: 'DE', star: {text: 'Star erreicht · 12 Star-Tage (Stand 20.12.2026)'}, livePro: {text: '–', why: 'keine Quelle'},
  graduation: {text: 'Graduiert', source: 'Backstage (creator_backstage_meta, ohne Marktfeld, nur DE)'}, months: [{month: '2026-10'}, {month: '2026-11'}, {month: '2026-12'}], ...o})

test('Eine Zeile je Streamer: Lektionen, nächste fällige, Star, Graduierung mit Herkunft, Hinweise', () => {
  const rows = T.buildTabRows([
    P('1', 'mila', {sent: ['T1']}),
    P('2', 'bea', {sent: ['T1', 'R1', 'R2']}),
    P('3', 'cora', {sent: null, reason: 'mehrere aktive Zeilen in der Versandliste'}),
    P('4', 'luanaqueeen', {groups: [], extra: true, sent: ['T1', 'R1']}),
    P('@fr', 'fr_one', {market: 'FR', groups: ['France']}),
  ], L, [ST('mila'), ST('bea', {star: {text: 'nicht erreicht · 3 Star-Tage (Stand 20.12.2026)'}})], {today: [{id: '1', lessonId: 'R1', dueOn: '2026-12-22'}], later: [{id: '4', lessonId: 'R2', dueOn: '2026-12-24'}]})
  const by = Object.fromEntries(rows.map((r) => [r.handle, r]))
  assert.deepEqual([by.mila.done, by.mila.total, by.mila.next, by.mila.zustand, by.mila.faelligAm], [1, 3, 'R1', 'faellig', '2026-12-22'])
  assert.equal(by.mila.monate, 'Okt 26 – Dez 26')
  assert.equal(by.mila.star, 'ja · 12 Tage')
  assert.equal(by.mila.gradQuelle, 'ohne Marktfeld (nur DE)')
  assert.deepEqual([by.bea.zustand, by.bea.next, by.bea.starOk], ['fertig', null, false])
  assert.deepEqual([by.cora.done, by.cora.next, by.cora.zustand], [null, null, 'unklar'])
  assert.match(by.cora.hinweis, /Verlauf unklar: mehrere aktive Zeilen/)
  assert.deepEqual([by.luanaqueeen.gruppe, by.luanaqueeen.zustand, by.luanaqueeen.next], ['keine (Ausnahme)', 'spaeter', 'R2'])
  assert.match(by.luanaqueeen.hinweis, /Ausnahme ohne Gruppe/)
  assert.deepEqual([by.fr_one.next, by.fr_one.zustand, by.fr_one.star, by.fr_one.graduierung], ['T1', 'offen', '–', '–'])
})

test('Gruppenabgleich alt: nächste Lektion bekannt, aber keine Fälligkeit behauptet', () => {
  const [r] = T.buildTabRows([P('1', 'mila', {sent: ['T1']})], L, [], null)
  assert.deepEqual([r.next, r.zustand, r.faelligAm], ['R1', 'offen', null])
})

test('Suche und Sortierung', () => {
  const rows = T.buildTabRows([P('1', 'zora', {sent: ['T1', 'R1', 'R2']}), P('2', 'anna', {sent: []}), P('3', 'mia', {sent: null}), P('@x', 'xfr', {market: 'FR', groups: ['France']})], L, [], {today: [{id: '2', lessonId: 'T1', dueOn: '2026-12-22'}], later: []})
  assert.deepEqual(T.sortRows(rows, 'zustand').map((r) => r.handle), ['anna', 'xfr', 'mia', 'zora'])
  assert.deepEqual(T.sortRows(rows, 'handle').map((r) => r.handle), ['anna', 'mia', 'xfr', 'zora'])
  assert.deepEqual(T.sortRows(rows, 'fortschritt').map((r) => r.handle), ['zora', 'anna', 'xfr', 'mia'])
  assert.deepEqual(T.filterRows(rows, '@ZO').map((r) => r.handle), ['zora'])
  assert.deepEqual(T.filterRows(rows, 'france').map((r) => r.handle), ['xfr'])
  assert.equal(T.filterRows(rows, '  ').length, 4)
})

test('Seite: Tabelle oben, Senden nur über den Bestätigungsdialog, feste Spalte und seitliches Scrollen nur in der Tabelle', () => {
  const page = read('app/portal/admin/akademie/page.tsx'), comp = read('components/planung/AkademieTabelle.tsx'), css = read('components/planung/AkademieTabelle.module.css')
  assert.ok(page.indexOf('<AkademieTabelle') < page.indexOf('<Akademie snapshot'))
  for (const bad of ['fetch(', 'onSubmit', 'formAction', 'action=', 'sendBeacon', 'XMLHttpRequest']) assert.equal(comp.includes(bad), false, bad)
  // Nesip 22.12. "Den Senden-Knopf einbauen": der Knopf öffnet nur den Dialog, die Serveraktion läuft erst
  // nach Häkchen + "Jetzt senden"; ohne 0082 oder mit altem Gruppenstand bleibt er aus.
  const senden = comp.match(/<button[^>]*>\s*Senden \(\{plan\.items\.length\}\)\s*<\/button>/)
  assert.ok(senden, 'Senden-Knopf vorhanden')
  assert.match(senden[0], /onClick=\{oeffnen\}/)
  assert.match(senden[0], /disabled=\{!!sendenGrund \|\| laeuft\}/)
  assert.equal((comp.match(/schulungSendenAction\(/g) ?? []).length, 1)
  assert.match(comp, /const bestaetigen = \(\) => \{[\s\S]*schulungSendenAction\(keys, text, inhalt\)/)
  assert.match(comp, /onClick=\{bestaetigen\} disabled=\{!geprueft \|\| laeuft/)
  assert.ok(comp.includes('<dialog ref={dialog}'))
  assert.ok(comp.includes('Sendeweg nicht verbunden (0082 nicht eingespielt).'))
  assert.match(css, /\.scroll \{ overflow-x: auto/)
  assert.match(css, /\.fix \{ position: sticky; left: 0/)
  assert.ok(comp.includes('r.gradQuelle'))
})

test('Kurztexte: Star ja/nein mit Tagen, Herkunft als Etikett', () => {
  assert.equal(T.kurzStar('nicht erreicht · 3 Star-Tage (Stand 20.12.2026)'), 'nein · 3 Tage')
  assert.equal(T.kurzStar('Star erreicht (Stand 20.12.2026)'), 'ja')
  assert.equal(T.kurzStar('–', 'nicht im Wochenvergleich'), '– (nicht im Wochenvergleich)')
  assert.equal(T.kurzQuelle('Backstage (creator_backstage_meta, per ID)'), 'per ID')
  assert.equal(T.kurzQuelle('Backstage (creator_backstage_meta, Markt FR)'), 'Markt FR')
  assert.equal(T.kurzQuelle('Backstage (creator_backstage_meta)'), null)
})

test('Codex P2: leerer Lehrplan -> zurückgestellt mit Hinweis, nie "alles erhalten"', () => {
  const [r] = T.buildTabRows([P('1', 'mila', {sent: ['T1']})], [], [], null)
  assert.deepEqual([r.zustand, r.done, r.next], ['unklar', null, null])
  assert.match(r.hinweis, /kein Lehrplan/)
})

test('Vorbereitung je Creator: nur auswählbare mit Sprache, Paket wie am Fold, Überspringen mit Grund, nichts gesendet', () => {
  const rows = T.buildTabRows([
    P('1', 'mila', {sent: ['T1'], lang: 'DE', format: 'Folien + Video'}),
    P('2', 'bea', {sent: ['T1', 'R1', 'R2'], lang: 'DE'}),
    P('3', 'cora', {sent: null, lang: 'DE'}),
    P('4', 'tr_one', {sent: [], lang: 'TR', format: 'nur Folien'}),
    P('5', 'ohne_sprache', {sent: ['T1']}),
    P('6', 'inaktiv', {sent: ['T1'], lang: 'DE'}), // nicht im Fold-Plan (Codex 00 P2)
  ], L, [], {today: [{id: '1', lessonId: 'R1', dueOn: '2026-12-22'}],
    later: [{id: '4', lessonId: 'T1', dueOn: '2026-12-23'}, {id: '5', lessonId: 'R1', dueOn: '2026-12-23'}]})
  assert.deepEqual(rows.map((r) => r.auswaehlbar), [true, false, false, true, true, false])
  const v = T.vorbereiten(rows, new Set(rows.map((r) => r.key)))
  assert.deepEqual(v.items.map((i) => [i.handle, i.lektion, i.paket, i.format]), [['mila', 'R1', 'DE R1', 'Folien + Video'], ['tr_one', 'T1', 'TR T1', 'nur Folien']])
  assert.deepEqual(v.uebersprungen.map((u) => [u.handle, u.grund]), [['bea', 'hat alle Lektionen'], ['cora', 'Verlauf unklar oder kein Lehrplan'], ['ohne_sprache', 'Schulungssprache unbekannt'], ['inaktiv', 'nicht im Fold-Plan (inaktiv, ohne aktuelle Gruppe oder gesperrt)']])
  assert.match(v.text, /^Schulung vorbereitet \(nicht gesendet\): 2 Creator/)
  assert.match(v.text, /@mila · DE R1 · Folien \+ Video · fällig 22\.12\./)
  assert.equal(T.vorbereiten(rows, new Set()).items.length, 0)
})
