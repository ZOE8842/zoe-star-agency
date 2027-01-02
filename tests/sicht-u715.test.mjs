// Hotfix 7.1.5 · Abweichungen aus Nesips Sichtpruefung 14:10 (A2, A8, C4, Detail, Jetzt LIVE).
// Aufruf: node --test tests/sicht-u715.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const ui = read('vendor/zoe-ui/src/ui.js')
const bundle = read('public/zoe-ui/zoe.js')

test('A8: Kopf-Glocke = Backstage-Benachrichtigungen, rot mit Anzahl, fuehrt zur Nachrichtenansicht', () => {
  assert.match(ui, /\$\{appearanceButton\(\)\}\$\{icon\('reload'[^`]*?\}\$\{bellButton\(c\)\}<\/div>`/)
  assert.match(ui, /<b class="u7-bellnum">\$\{fmt\(u\)\}<\/b>/)
  assert.match(ui, /if\(a==='bell'\)return openBell\(\);/)
  assert.match(ui, /async function openBell\(\)[\s\S]*?go\('today'\)[\s\S]*?await navigation;[\s\S]*?openBackstage\('u7-notices'\);/)
  assert.match(read('vendor/zoe-ui/src/dashboard-u7.css'), /\.u7-bellnum\{/)
})

test('A2: ein Kennzahlen-Block, eine Zeitangabe, keine doppelten Overview-Kacheln, "Letzte Stunde" nur mit Wert', () => {
  assert.match(ui, /const keep=m=>m&&!\(m\.key==='hour'&&m\.value==null\);/)
  assert.match(ui, /Stand \$\{esc\(bhm\(kT\)\)\}\$\{older\}/)
  // Codex-P2: nur ersetzte Overview-Kacheln entfallen, uebrige behalten ihre eigene Zeit
  // POSTFACHDESIGN-2224: Jetzt LIVE steht als eigene kompakte Zeile, uebrige Kacheln wie bisher
  assert.match(ui, /const restKeys=OV_KEYS\.filter\(k=>!replaced\(k\)&&k!=='liveNow'\)/)
  assert.match(ui, /const liveNowRow=d\?liveRow\(\[pick\(M,'liveNow'\)\]\.filter\(keep\)\.map\(mark\)\[0\]\):'';/)
  assert.match(ui, /const showSrc=iS!=='ok'\|\|!!older;/)
  assert.match(ui, /'Backstage Tageskarte '\+b\.market\+' · '\+restKeys\.map\(k=>pick\(M,k\)\)\.filter\(keep\)\.map\(m=>m\.label\)\.join\(', '\)/)
  assert.doesNotMatch(ui, /übrige Kacheln/) // TEAMCHECK B4/R7
})

test('Beschriftung: "LIVE heute" / "gültig LIVE heute" statt "Creator LIVE"', async () => {
  const js = stripTypeScriptTypes(read('lib/zoe-ui/day-value.ts')).replace(/^import .*$/gm, '')
  const D = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'))
  assert.equal(D.DAY_INDICATORS.agency_live_ucnt_f0d0htn.label, 'LIVE heute')
  assert.equal(D.DAY_INDICATORS.agency_valid_live_ucnt_f0d0htn.label, 'gültig LIVE heute')
  assert.doesNotMatch(read('lib/zoe-ui/day-value.ts'), /label: "Creator LIVE"/)
})

test('C4: Zeile "live seit HH:MM" bzw. "gesichtet seit HH:MM", nie "gerade live"; FR-Suche "gesichtet vor n min"', () => {
  assert.match(ui, /if\(Number\.isFinite\(p\.minutes\)\)return 'live seit '\+hm\(/)
  assert.match(ui, /return Number\.isFinite\(p\.session\)\?'gesichtet seit '\+hm\(p\.session\):'live';/)
  assert.match(ui, /if\(p\.frSuche&&Number\.isFinite\(p\.seenAt\)\)return 'gesichtet vor '/)
  assert.doesNotMatch(ui, /:'gerade live';/)
})

test('Detail kompakt: leere Felder weg, Fusstext passt zu "Ablehnen"/"Bestätigen", Supporter-Hinweis eine Zeile', () => {
  // Karten-Korrektur P2-3: nur Zusatzfelder ohne Wert fallen weg; Diamanten, Dauer, Zuschauer, Gesamt bleiben ("–" mit Grund)
  assert.match(ui, /stats=profileStats\(p,stats\)/)
  // Folgeauftrag P8: Pflichtfelder ueber ihren Schluessel, nicht ueber die Position
  assert.match(ui, /\.filter\(\(\[,v,,k\]\)=>k\|\|v!=='–'&&v!==''\)/)
  for (const k of ['diamonds', 'minutes', 'eyes', 'views']) assert.match(ui, new RegExp(`'–'(?:/\\*[^*]*\\*/)?,'${k}'\\]`), k)
  assert.match(ui, /„Ablehnen“ gilt nur für dich, alle anderen sehen das Profil weiter\. „Bestätigen“ reserviert es für dich allein\./)
  assert.doesNotMatch(ui, /„Zu mir“ reserviert/)
  // 7.1.11: differenzierter Grund, weiterhin eine Zeile mit "Keine bestätigte Null"
  assert.match(read('vendor/zoe-ui/src/supporter.js'), /Erfassung '\+esc\(supWhy\(rw\)\.k\)\+' · '\+esc\(supWhy\(rw\)\.t\)\+' Keine bestätigte Null\./)
})

test('Jetzt LIVE: eigene Creator ohne "Agentur · –"', () => {
  assert.match(ui, /p\.own&&p\.live\?\(unclear\?'LIVE unklar':'<i class="red"><\/i>LIVE'\)/)
})

test('Bundle enthaelt die Aenderungen', () => {
  for (const s of ['u7-bellnum', 'gesichtet seit ', '„Bestätigen“ reserviert', 'Der Status der Raumverbindung fehlt.', 'noch nicht verbunden']) assert.ok(bundle.includes(s), s)
  assert.ok(!bundle.includes('Die Raumverbindung ist aus.'))
})

test('Codex-P2: Abbruch waehrend des ersten Aufrufs verhindert den Auto-Start', () => {
  assert.match(ui, /function stopAuto\(\)\{autoGen\+\+;/)
  assert.match(ui, /if\(gen!==autoGen\)return;return startAuto\(p\.id,p\.version,p,e\.retry\)/)
})

test('Codex-P2 R2: Vergleichswert "gestern" bleibt sichtbar, auch wenn der heutige Wert fehlt', () => {
  assert.match(ui, /i\.same!=null\?'gestern '\+esc\(uval\(i\.same,i\.unit\)\):i\.value==null\?'kein Wert in der Messung':'gestern: –'/)
})
