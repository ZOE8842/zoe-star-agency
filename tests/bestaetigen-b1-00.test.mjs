// B1 · Zusatzpruefungen des Integrators (00). Aufruf: node --test tests/bestaetigen-b1-00.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const M = await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(read('lib/zoe-ui/model.ts'))).toString('base64'))

function input(market, now, checkAt, free = true) {
  const base = Date.parse('2026-12-23T08:50:00Z')
  const rooms = [0, 1, 2].map((i) => ({market, id: 'sec' + i, room: String(711 + i), handle: 'creator_' + i, status: 'live',
    at: now - 1000, start: base - i, startKnown: true, inMaster: true, isTeam: false, diamonds: 10 - i,
    viewersNow: null, viewersTotal: null, likes: null}))
  return {now, rooms, checks: rooms.map(({id, room}) => ({id, room, market, eligible: true, at: checkAt})),
    freeIds: {DE: new Set(), FR: new Set(), [market]: new Set(free ? rooms.map((r) => r.id) : [])}, decisions: [], watch: new Map(),
    own: [], ownStale: {DE: true, FR: true}, roomTTL: 6 * 60000, checkTTL: 5 * 60000}
}

for (const market of ['DE', 'FR']) {
  test(market + ': gedrueckter und neu geladener Eintrag haben videoKey/session/version im selben Format', () => {
    const now = Date.parse('2026-12-23T09:00:00Z')
    const a = M.buildCandidates(input(market, now, now - 60000)).find((p) => p.id === 'sec1')
    const b = M.buildCandidates(input(market, now + 30000, now - 60000)).find((p) => p.id === 'sec1')
    assert.equal(typeof a.videoKey, 'string')
    assert.deepEqual([a.videoKey, a.session, a.version, a.handle], [b.videoKey, b.session, b.version, b.handle])
  })

  test(market + ': Suche nach Handle findet genau das Profil seitenunabhaengig; abgelaufene Pruefung = nicht gelistet (warten)', () => {
    const now = Date.parse('2026-12-23T09:00:00Z')
    const all = M.buildCandidates(input(market, now, now - 60000))
    const q = (cands) => M.queryProfiles(cands, {market, view: 'live', search: 'creator_2', only: false, order: 'name', offset: 0, limit: 48})
    assert.deepEqual(q(all).items.map((p) => p.id), ['sec2'])
    // Pruefung aelter als Anzeigefrist: Profil faellt aus der LIVE-Liste (ui.js wartet dann, bricht nicht ab)
    // (select() liefert dann keinen frei-Treffer mehr; hier nachgebildet)
    const expired = M.buildCandidates(input(market, now, now - 6 * 60000, false))
    assert.equal(q(expired).items.length, 0)
  })
}

test('ui.js: nicht gefunden = warten; gefunden aber anderer Stand = Abbruch; Markt- oder Ansichtswechsel stoppt', () => {
  const ui = read('vendor/zoe-ui/src/ui.js')
  // Codex-P2: nicht gelistet -> abwechselnd warten und Server fragen (Fremdreservierung -> Abbruch mit Grund)
  assert.match(ui, /if\(!p\)\{job\.misses=\(job\.misses\|\|0\)\+1;if\(job\.misses%2\)\{showWait\('Warte auf aktuelle LIVE- und Agenturprüfung\. Noch nicht reserviert\.'\);return later\(\)\}\}/)
  // Codex-P2: Ansichtswechsel beendet das Warten
  assert.match(ui, /if\(v!==view\)\{if\(autoTake\)toast\('Ansicht gewechselt\. Automatische Bestätigung beendet\.'\);stopAuto\(\)\}/)
  // Nicht-Master-Kandidat: sofort klarer Grund, keine Pruefanforderung (zoeDecide)
  const a = read('app/portal/admin/zoe/actions.ts')
  assert.ok(a.indexOf('if (room.row.in_master !== true)') < a.indexOf('supabase.rpc("live_take_click"'))
  assert.match(ui, /p\.version!==version\|\|p\.takeRoom!==original\.takeRoom\|\|p\.session!==original\.session/)
  assert.match(ui, /if\(autoTake\)\{stopAuto\(\);toast\('Markt gewechselt\. Automatische Bestätigung beendet\.'\)\}/)
  assert.match(ui, /search:original\.handle,order:'name',only:false,support:'all',offset:0,limit:48/)
  // Quelle und Bundle gleich (nur Zeilenenden)
  const bundle = read('public/zoe-ui/zoe.js')
  assert.ok(bundle.includes("const waiting='Prüfung angefordert. Noch nicht reserviert. Das kann mehr als 10 Minuten dauern und gelingt mit den aktuellen Prüffristen oft nicht."))
  assert.doesNotMatch(ui, /Bestätigung folgt automatisch/)       // kein Versprechen einer baldigen Bestaetigung
  assert.match(read('components/zoe-ui/ZoeOverlay.tsx'), /zoe\.js\?v=58-kombi/)
})

test('ENTWURF 0088: Gruen-Pfad legt gebundenen Auftrag an, kein live_request_check, kein Rueckfall', () => {
  const a = read('app/portal/admin/zoe/actions.ts')
  assert.doesNotMatch(a, /live_request_check/)
  const i = a.indexOf('supabase.rpc("live_take_click"')
  assert.ok(i > a.indexOf('if (room.room !== expectRoom || room.start !== expectSession)'))
  assert.ok(i > a.indexOf('if (expectRoom === undefined || expectSession === undefined)'))
  assert.match(a, /p_session: expectSession,\n\s+p_expected_version: plan\.expectedVersion,/)
  // fehlende Funktion -> "Migration offen", sonst allgemeiner Fehler; nie ein Rueckfall
  assert.match(a, /if \(clickError\) \{/)
  assert.match(a, /"Bestätigen per Auftrag ist noch nicht eingerichtet \(Migration 0088 offen\)\. Nichts angefordert\."/)
  assert.match(a, /"Bestätigen fehlgeschlagen\. Nichts reserviert\. Bitte Status prüfen\."/)
  // live_decide wird fuer Gruen nicht mehr erreicht: der Gruen-Zweig kehrt vor live_decide immer zurueck
  const green = a.slice(i, a.indexOf('const { data: res, error } = await supabase.rpc("live_decide"'))
  assert.match(green, /return \{ ok: false, message: TAKE_CLICK_MESSAGES\[String\(c\.reason\)\] \?\? "Nichts angefordert\. Bitte Status prüfen\." \};\n  \}\n/)
})

test('Codex/Pruefer-P2: automatische Bestaetigung bindet sich an Raum/Sitzung, ausgeblendet wird nie zugeordnet', () => {
  const ui = read('vendor/zoe-ui/src/ui.js')
  assert.match(ui, /api\.decide\(\{id,state:'mine',version,expectRoom:original\.takeRoom,expectSession:original\.session\}\)/)
  assert.ok(read('public/zoe-ui/zoe.js').includes("expectRoom:original.takeRoom,expectSession:original.session"))
  const a = read('app/portal/admin/zoe/actions.ts')
  assert.match(a, /expectRoom: z\.string\(\)\.regex\(\/\^\[0-9\]\{1,32\}\$\/\)\.optional\(\),/)
  const i = a.indexOf('if (room.room !== expectRoom || room.start !== expectSession)')
  assert.ok(i > 0 && i < a.indexOf('supabase.rpc("live_take_click"'))                 // vor jeder Anforderung
  // B1 (Codex-P2 0731): fehlende Bindung im Gruen-Fall -> Abbruch VOR Datenabruf und Anforderung
  const g = a.indexOf('if (expectRoom === undefined || expectSession === undefined)')
  assert.ok(g > a.indexOf('} else {', a.indexOf('plan.action === "red"')) && g < a.indexOf('loadLiveData(supabase, now)', g) && g < a.indexOf('supabase.rpc("live_take_click"'))
  assert.equal(a.slice(a.indexOf('plan.action === "undo"'), a.indexOf('plan.action === "red"')).includes('expectRoom'), false)
  assert.ok(a.indexOf('if (state === "mine" && hides.ids.has(id))') < a.indexOf('planDecision(id, current'))
  assert.match(read('components/zoe-ui/ZoeAdmin.tsx'), /typeof expectRoom === "string" \? \{ expectRoom \}/)
  // Modell: takeRoom nur bei LIVE und gueltiger Raum-ID, unabhaengig von videoKey
  assert.match(read('lib/zoe-ui/model.ts'), /\.\.\.\(live === true && \/\^\[0-9\]\{1,32\}\$\/\.test\(r\.room\) \? \{ takeRoom: r\.room \} : \{\}\),/)
  assert.match(ui, /Eine andere Entscheidung, ein Ansichts- oder Marktwechsel beendet das Warten\./)
  // Pruefer-P3 (a1f7e7e): Raumwechsel schliesst ein offenes Profil, auch ohne videoKey
  assert.ok(ui.includes("'own','videoKey','takeRoom','backstageRoomId'") && read('public/zoe-ui/zoe.js').includes("'own','videoKey','takeRoom','backstageRoomId'"))
})
