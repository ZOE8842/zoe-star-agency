// A1-Nacharbeit (Codex, Befund Mittel): Offset-Seiten ohne gemeinsamen Datenstand. Abnahme isoliert:
// Wegfall + Zugang bei gleicher Summe, laufendes Schreiben ueber mehrere Aufrufe, Lesefehler auf einer
// mittleren Seite. PostgREST-Nachbildung im Speicher: jede Seite ist ein eigener Stand (wie je Anfrage),
// max-rows begrenzt die Seitenlaenge. Aufruf: node --test tests/paged-keyset.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

const P = await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(
  readFileSync(new URL('../lib/live/paged.ts', import.meta.url), 'utf8'))).toString('base64'))

// Tabelle mit unveraenderlichem Schluessel id (gleich lange Zeichenketten) und veraenderlicher Spalte
const id = (i) => 'r' + String(i).padStart(6, '0')
function tabelle(n) { const m = new Map(); for (let i = 0; i < n; i++) m.set(id(i), {id: id(i), market: 'DE', room_id: String(i), status_at: i}); return m }
const sortiert = (m) => [...m.values()].sort((a, b) => (a.id < b.id ? -1 : 1))

// Keyset-Seite: Schluessel > after, aufsteigend, hoechstens min(size, maxRows); vorher Mutation
const keysetSeite = (m, {maxRows = 1000, vorher = () => {}, fehlerBei = -1} = {}) => {
  let n = 0
  return (after, size) => {
    vorher(n, m)
    if (n++ === fehlerBei) return Promise.resolve({data: null, error: {code: 'XX000', message: 'timeout'}})
    const rows = sortiert(m).filter((r) => after === null || r.id > after).slice(0, Math.min(size, maxRows))
    return Promise.resolve({data: rows.map((r) => ({...r})), error: null})
  }
}
// Offset-Seite (alter Weg): range(lo, hi), exakte Gesamtzahl je Anfrage
const offsetSeite = (m, {maxRows = 1000, vorher = () => {}} = {}) => {
  let n = 0
  return (lo, hi) => {
    vorher(n++, m)
    const alle = sortiert(m)
    return Promise.resolve({data: alle.slice(lo, Math.min(hi + 1, lo + maxRows)).map((r) => ({...r})), error: null, count: alle.length})
  }
}

test('Gegenprobe alter Weg: Wegfall + Zugang zwischen Seiten bei gleicher Summe -> stille Luecke', async () => {
  const m = tabelle(2500)
  // nach Seite 1: eine schon gelesene Zeile faellt weg, eine neue am Ende kommt dazu (Summe gleich)
  const vorher = (n, t) => { if (n === 1) { t.delete(id(10)); t.set(id(999999), {id: id(999999), market: 'DE', room_id: 'neu', status_at: 0}) } }
  const r = await P.readPages(offsetSeite(m, {vorher}), ['market', 'room_id'])
  assert.equal(r.error, null)                                     // kein Fehler gemeldet ...
  const ids = new Set(r.data.map((x) => x.id))
  assert.equal(ids.has(id(1000)), false)                          // ... aber id 1000 fehlt still
})

test('Keyset: Wegfall + Zugang bei gleicher Summe -> jede durchgehend vorhandene Zeile genau einmal', async () => {
  const m = tabelle(2500)
  const durchgehend = new Set([...m.keys()].filter((k) => k !== id(10)))
  const vorher = (n, t) => { if (n === 1) { t.delete(id(10)); t.set(id(999999), {id: id(999999), market: 'DE', room_id: 'neu', status_at: 0}) } }
  const r = await P.readKeyset(keysetSeite(m, {vorher}), 'id', {max: 4000})
  assert.equal(r.error, null)
  const ids = r.data.map((x) => x.id)
  assert.equal(new Set(ids).size, ids.length)                     // keine Dublette
  for (const k of durchgehend) assert.ok(ids.includes(k), k)      // keine Luecke
})

test('Keyset: laufendes Schreiben ueber mehrere Aufrufe (Zugang, Wegfall, Aenderung) -> kein Abbruch, keine Luecke', async () => {
  for (let lauf = 0; lauf < 5; lauf++) {
    const m = tabelle(3395)
    const anfang = new Set(m.keys())
    const entfernt = new Set()
    let neu = 0
    const vorher = (n, t) => {
      // je Seite: zwei neue Zeilen (zufaellige Schluessel, auch vor dem Cursor), eine faellt weg,
      // alle Zeilen aendern die veraenderliche Spalte (wie status_at)
      for (let j = 0; j < 2; j++) { const k = 'r' + String(Math.floor(Math.random() * 999999)).padStart(6, '0') + 'n' + (neu++); t.set(k, {id: k, market: 'DE', room_id: k, status_at: 0}) }
      const weg = id(Math.floor(Math.random() * 3395)); if (t.delete(weg)) entfernt.add(weg)
      for (const r of t.values()) r.status_at++
    }
    const r = await P.readKeyset(keysetSeite(m, {vorher, maxRows: 700}), 'id', {max: 8000})
    assert.equal(r.error, null, 'Lauf ' + lauf)
    const ids = r.data.map((x) => x.id)
    assert.equal(new Set(ids).size, ids.length)
    for (const k of anfang) if (!entfernt.has(k)) assert.ok(ids.includes(k), 'Lauf ' + lauf + ' fehlt ' + k)
  }
})

test('Keyset: Lesefehler auf einer mittleren Seite -> kein Stand, keine Teilmenge', async () => {
  const r = await P.readKeyset(keysetSeite(tabelle(3000), {fehlerBei: 1}), 'id', {max: 4000})
  assert.equal(r.data, null)
  assert.equal(r.error.message, 'timeout')
})

test('Keyset: kurze Seiten mitten im Ergebnis, Dublette, fehlender Schluessel, Obergrenze', async () => {
  // max-rows 300 < angefragte 1000: liest trotzdem bis zur leeren Seite
  assert.equal((await P.readKeyset(keysetSeite(tabelle(1234), {maxRows: 300}), 'id', {max: 4000})).data.length, 1234)
  // Dublette ueber Seitengrenze -> kein Stand
  const dup = (after) => Promise.resolve({data: after === null ? [{id: 'a'}, {id: 'b'}] : after === 'b' ? [{id: 'b'}] : [], error: null})
  assert.equal((await P.readKeyset(dup, 'id', {max: 10})).error.code, 'incomplete_read')
  // fehlender Schluessel -> kein Stand
  const ohne = () => Promise.resolve({data: [{x: 1}], error: null})
  assert.equal((await P.readKeyset(ohne, 'id', {max: 10})).error.code, 'incomplete_read')
  // ueber der Obergrenze: Aufrufer erhaelt mehr als max und meldet "unvollstaendig"
  assert.ok((await P.readKeyset(keysetSeite(tabelle(50)), 'id', {max: 20})).data.length > 20)
  // leere Tabelle
  assert.deepEqual((await P.readKeyset(keysetSeite(tabelle(0)), 'id', {max: 20})).data, [])
  // Zahlen-Schluessel (bigint id als JSON-Zahl)
  const zahl = (after) => Promise.resolve({data: [1, 2, 3].filter((v) => after === null || v > Number(after)).map((v) => ({id: v})), error: null})
  assert.equal((await P.readKeyset(zahl, 'id', {max: 10})).data.length, 3)
})

// Abnahme 2240: gleich viele Ein- und Austritte WAEHREND des Lesens -> zweiter Vergleich sichert ab
test('readKeysetStabil: Ein- und Austritt waehrend des ersten Lesens -> erneut gelesen, vollstaendige Liste', async () => {
  const m = tabelle(2500)
  let schreiben = true
  // waehrend des ersten Lesens: ein Eintritt VOR dem Cursor (wird verpasst) und ein Austritt (Summe gleich)
  const vorher = (n, t) => { if (schreiben && n === 1) { t.set('r000000a', {id: 'r000000a', market: 'DE', room_id: 'neu', status_at: 0}); t.delete(id(2400)) ; schreiben = false } }
  const r = await P.readKeysetStabil(keysetSeite(m, {vorher}), keysetSeite(m), 'id', {max: 4000})
  assert.equal(r.error, null)
  const ids = new Set(r.data.map((x) => x.id))
  assert.deepEqual(ids, new Set(m.keys()))                        // genau der aktuelle Bestand, nichts fehlt
})

test('readKeysetStabil: dauerhaftes Schreiben zwischen den Lesungen -> nach den Versuchen kein Stand (fail-closed)', async () => {
  const m = tabelle(1500)
  let n = 0
  const unruhig = (after, size) => { { const k = 'z' + (n++); m.set(k, {id: k, market: 'DE', room_id: 'x', status_at: 0}) }; return keysetSeite(m)(after, size) }
  const r = await P.readKeysetStabil(unruhig, unruhig, 'id', {max: 8000, versuche: 2})
  assert.equal(r.data, null)
  assert.equal(r.error.code, 'incomplete_read')
})

test('readKeysetStabil: Lesefehler im Vergleich -> kein Stand; ruhige Tabelle -> erster Versuch genuegt', async () => {
  const m = tabelle(1200)
  const r = await P.readKeysetStabil(keysetSeite(m), keysetSeite(m, {fehlerBei: 1}), 'id', {max: 4000})
  assert.equal(r.data, null)
  let aufrufe = 0
  const zaehlend = (after, size) => { aufrufe++; return keysetSeite(m)(after, size) }
  const ok = await P.readKeysetStabil(keysetSeite(m), zaehlend, 'id', {max: 4000})
  assert.equal(ok.data.length, 1200)
  assert.equal(aufrufe, 3)                                        // 2 volle Seiten + leere Endseite
})
