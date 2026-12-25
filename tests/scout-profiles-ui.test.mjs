// 0078 · Profilanzeige und Lese-/Schreibweg (statische Pruefung, keine Datenbank)
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')

test('Profil fremder Creator: Masterliste mit Quelle und Stand, keine Monats-Diamanten', () => {
  const ui = read('vendor/zoe-ui/src/ui.js')
  // Update 7: Detail fremder Creator = Pruefung + Masterliste (falls vorhanden)
  assert.match(ui, /!p\.own\?pruefPanel\(p\)\+\(p\.masterProfile\?masterProfilePanel\(p\.masterProfile\)/)
  assert.match(ui, /Quelle: \$\{m\.quelle==='france_scout'\?'France Scout':'Master Scout'\} \(Haupt-PC\), Stand/)
  assert.match(ui, /Diamanten im Monat: nicht belegt/)
  assert.match(ui, /Die Einladungsart hier ist kein Prüfergebnis für diesen LIVE/)
})

test('Lesen toleriert fehlende Tabelle, Schreiben toleriert fehlende Migration', () => {
  const srv = read('lib/zoe-ui/server.ts')
  assert.match(srv, /async function loadScoutProfiles\(/)
  // Hotfix 7.1.7 (ChatGPT Teilfehler): Lesefehler werfen und werden in zoeQueryData isoliert (allSettled)
  assert.match(srv, /if \(error \|\| !Array\.isArray\(data\)\) throw new Error\("extra_read_failed"\);/)
  // 7.1.9 (Codex-Patch): Profile erst fuer die ausgelieferte Seite, isoliert per allSettled
  assert.match(srv, /loadScoutProfiles\(sb, req\.market, page\.items\.map\(/)
  assert.match(srv, /if \(profiles\.status === "fulfilled"\) \{ for \(const p of page\.items\) p\.masterProfile = profiles\.value\.get\(p\.id\); \}/)
  const sync = read('lib/sync/live-rooms.ts')
  assert.match(sync, /sb\.rpc\("scout_profiles_ingest", \{ p: payload\.profiles \}\)/)
  assert.match(sync, /!isMissingRelation\(pErr\) && pErr\.code !== "PGRST202" && pErr\.code !== "42883"/)
  const route = read('app/api/sync/live-rooms/route.ts')
  assert.match(route, /profiles: z\.array\(ProfileSchema\)\.max\(500\)\.default\(\[\]\)/)
  assert.match(route, /creator_type: z\.enum\(\["Regular", "Premium"\]\)\.nullable\(\)\.optional\(\)/)
})

test('Update 7: eigene Beobachtung als Stichprobe, Diamanten 30 Tage nicht belegt, Follower nur Masterliste', () => {
  const ui = read('vendor/zoe-ui/src/ui.js')
  assert.match(ui, /' LIVEs · Ø '\+\(b\.avgZuschauer==null\?'–':fmt\(b\.avgZuschauer\)\)\+' Zuschauer \(Stichprobe\)'/)
  assert.match(ui, /\['Diamanten 30 Tage','nicht belegt'\]/)
  assert.match(ui, /\['Follower \(Masterliste\)',p\.masterProfile\?fmt\(p\.masterProfile\.follower\):'nicht belegt'\]/)
  const srv = read('lib/zoe-ui/server.ts')
  assert.match(read('lib/zoe-ui/history.ts'), /async function loadBeobachtet\(/)
  assert.match(srv, /loadBeobachtet\(sb, req\.market, page\.items, freeIds\[req\.market\], now\),/)
  assert.match(srv, /if \(history\.status === "fulfilled"\) \{ for \(const p of page\.items\) p\.beobachtet = history\.value\.get\(p\.id\); \}/)
  assert.doesNotMatch(srv, /eulerstream/i)
})
