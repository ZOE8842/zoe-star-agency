// Markt-Schutz creator_backstage_meta (20.12.2026): ein Upsert darf den Markt einer Zeile nie wechseln.
// Aufruf aus dem Projektstamm: node --test tests/creator-meta-markt.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const src = read('lib/sync/backstage-creator-meta.ts')

async function metaMarket() {
  // nur die reine Funktion laden (die Datei importiert Supabase/Audit)
  const {stripTypeScriptTypes} = await import('node:module')
  const start = src.indexOf('export function metaMarket')
  const ende = src.indexOf('\n}\n', start) + 3
  const js = stripTypeScriptTypes(src.slice(start, ende))
  const mod = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'))
  return mod.metaMarket
}

test('metaMarket: FR nur bei "FR", sonst DE (Altbestand ohne Angabe = DE)', async () => {
  const m = await metaMarket()
  assert.equal(m('FR'), 'FR')
  assert.equal(m(' fr '), 'FR')
  assert.equal(m('DE'), 'DE')
  assert.equal(m(null), 'DE')
  assert.equal(m(undefined), 'DE')
  assert.equal(m(''), 'DE')
  assert.equal(m(42), 'DE')
})

test('Sync-Library: bestehende Zeile liest den Markt und verweigert einen Wechsel vor dem Upsert', () => {
  assert.match(src, /graduation_status_label, markt:raw_snapshot->>market"\)/)
  const pruef = src.indexOf('if (marktNeu !== marktAlt)')
  const upsert = src.indexOf('.upsert(payload')
  assert.ok(pruef > 0 && upsert > pruef, 'Pruefung muss vor dem Upsert stehen')
  assert.match(src, /reason: `market conflict \(\$\{marktAlt\} -> \$\{marktNeu\}\)`/)
  assert.match(src, /const marktNeu = metaMarket\(row\.raw_snapshot\?\.\["market"\]\);/)
})
