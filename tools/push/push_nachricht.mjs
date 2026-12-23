// Push 1.9.4 · Persönlicher Nachrichtentext mit GENAU dem App-Code (lib/push/dates.ts personalMessage).
// Eingabe über stdin (nie als Argument, damit der Link nicht in der Prozessliste steht): {"week":"2026-12-23","lang":"DE","link":"https://…/push#…"}
// Ausgabe: der Text auf stdout. Keine Protokollierung.
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

const root = new URL('../../', import.meta.url)
const lade = (rel, ersetzen = (s) => s) =>
  'data:text/javascript;base64,' + Buffer.from(ersetzen(stripTypeScriptTypes(readFileSync(new URL(rel, root), 'utf8')))).toString('base64')
const rules = lade('lib/push/rules.ts')
const dates = await import(lade('lib/push/dates.ts', (s) => s.replace(/from\s+["']\.\/rules["']/, `from "${rules}"`)))

let eingabe = ''
for await (const teil of process.stdin) eingabe += teil
const e = JSON.parse(eingabe)
if (!/^\d{4}-\d{2}-\d{2}$/.test(e.week) || !['DE', 'FR', 'TR'].includes(e.lang) || !/^https:\/\/[^\s#]+\/push#[A-Za-z0-9_-]{20,100}$/.test(e.link)) {
  process.stderr.write('ungueltige Eingabe\n'); process.exit(2)
}
process.stdout.write(dates.personalMessage(e.week, e.lang, e.link))
