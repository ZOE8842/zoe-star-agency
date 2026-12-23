// ENTWURF 0088 (prep/b1-klick-app): Der alte Gruen-Pfad (validateTake vor live_request_check) entfaellt.
// Die Frische prueft jetzt die Datenbank in live_take_finish (Tests: tests/b1-klick-0088-db.test.mjs).
// Hier nur: der alte Pfad ist vollstaendig weg, damit kein ungebundener Rueckfall bleibt.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const src=readFileSync(new URL('../app/portal/admin/zoe/actions.ts',import.meta.url),'utf8')
test('alter Gruen-Pfad entfernt (kein validateTake, kein live_request_check, kein check_requested_at)',()=>{
  assert.doesNotMatch(src,/validateTake\(|live_request_check|check_requested_at/)
})
