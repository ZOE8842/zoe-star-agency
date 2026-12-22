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
  assert.match(srv, /if \(error \|\| !Array\.isArray\(data\)\) return out;/)
  assert.match(srv, /if \(recruiting\) candInput\.profiles = await loadScoutProfiles\(sb, req\.market, candInput\.rooms\);/)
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
  assert.match(srv, /async function loadBeobachtet\(/)
  assert.match(srv, /if \(recruiting\) candInput\.beobachtet = await loadBeobachtet\(sb, req\.market, \[\.\.\.freeIds\[req\.market\]\]\);/)
  assert.match(srv, /if \(error \|\| !Array\.isArray\(data\)\) return out;/)
  assert.doesNotMatch(srv, /eulerstream/i)
})
