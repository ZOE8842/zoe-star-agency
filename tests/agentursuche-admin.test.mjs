// Agentursuche (Weg b) · Admin-Ansicht /portal/admin/agentursuche · ENTWURF-Abnahme (25.12.2026).
// Laedt die ECHTEN .ts/.tsx-Dateien (TypeScript transpileModule) und rendert sie mit react-dom/server.
// Ersetzt werden nur: requireAdmin (Fake-Client), hasLiveAccess, next/navigation, next/headers.
// Kein Netz, keine Datenbank, keine echte Suchanfrage.
// Aufruf: node --test tests/agentursuche-admin.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync, existsSync} from 'node:fs'
import {createRequire} from 'node:module'
import {dirname, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const req = createRequire(import.meta.url)
const ts = req('typescript')
const React = req('react')
const {renderToStaticMarkup} = req('react-dom/server')

// Modul-Lader: .ts/.tsx transpilieren (CommonJS), Stubs vor echten Paketen
function loader(stubs) {
  const cache = new Map()
  const datei = (base) => ['.ts', '.tsx', '/index.ts'].map((e) => base + e).find(existsSync) ?? null
  function load(file) {
    if (cache.has(file)) return cache.get(file).exports
    const js = ts.transpileModule(readFileSync(file, 'utf8'), {fileName: file, compilerOptions: {
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true}}).outputText
    const mod = {exports: {}}
    cache.set(file, mod)
    const rq = (s) => {
      if (s in stubs) return stubs[s]
      if (s.startsWith('@/')) return load(datei(resolve(root, s.slice(2))))
      if (s.startsWith('./') || s.startsWith('../')) return load(datei(resolve(dirname(file), s)))
      return req(s)
    }
    new Function('exports', 'require', 'module', js)(mod.exports, rq, mod)
    return mod.exports
  }
  return load
}

class Weiter extends Error { constructor(ziel) { super('redirect'); this.ziel = ziel } }
function umgebung({rpc, zugriff = true, cookie = null} = {}) {
  const aufrufe = []
  const sb = {rpc: async (name, args) => { aufrufe.push({name, args}); return rpc(name, args) }}
  const stubs = {
    '@/lib/supabase/auth-helpers': {requireAdmin: async () => ({supabase: sb, user: {id: 'u'}, profile: {role: 'admin'}})},
    '@/lib/live/access-once': {hasLiveAccess: async () => zugriff},
    'next/navigation': {redirect: (z) => { throw new Weiter(z) }},
    'next/headers': {cookies: async () => ({get: (k) => (k === 'zoe_admin_region' && cookie ? {value: cookie} : undefined)})},
  }
  const load = loader(stubs)
  return {
    aufrufe,
    page: load(resolve(root, 'app/portal/admin/agentursuche/page.tsx')),
    actions: load(resolve(root, 'app/portal/admin/agentursuche/actions.ts')),
    lib: load(resolve(root, 'lib/euler/agentursuche-admin.ts')),
  }
}
async function seite(env, params = {}) {
  const el = await env.page.default({searchParams: Promise.resolve(params)})
  return renderToStaticMarkup(el)
}

const ID = '22222222-2222-4222-8222-222222222222'
const auftrag = (x = {}) => ({id: ID, status: 'ok', grund: null, treffer: [{agency_id: '123', name: 'Agentur Nord'}],
  has_more: false, messzeit: '2026-12-25T09:15:30+00:00', angefragt_at: '2026-12-25T09:10:00+00:00', bereich: 'DE',
  hinweis: 'Katalogtreffer (Euler), kein Nachweis einer Mitgliedschaft.', ...x})
const antwort = (x = {}) => ({ok: true, auftrag: auftrag(x.auftrag), warnung: null, zugang: null, ...x, ...(x.auftrag ? {auftrag: auftrag(x.auftrag)} : {})})
const mitAnsicht = (data, extra = {}) => umgebung({...extra, rpc: (n) => n === 'euler_agentursuche_ansicht' ? {data, error: null}
  : n === 'euler_agentursuche_loeschlauf_ueberfaellig' ? {data: {ok: true, letzter_lauf: null, ueberfaellig: false}, error: null}
  : {data: null, error: {code: 'XX000', message: 'unerwartet'}}})
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

const WARN = 'Löschlauf überfällig, die 30-Tage-Löschung ist nicht mehr gesichert.'
const KEIN_NACHWEIS = 'Treffer sind kein Nachweis einer Agenturzugehörigkeit.'

test('Warnung loeschlauf_ueberfaellig erscheint deutlich mit Vertragstext, sonst nicht', async () => {
  const mit = await seite(mitAnsicht(antwort({warnung: 'loeschlauf_ueberfaellig'})), {id: ID})
  assert.ok(text(mit).includes(WARN))
  assert.match(mit, /role="alert"[^>]*>[^]*Löschlauf überfällig/)
  const ohne = await seite(mitAnsicht(antwort({warnung: null})), {id: ID})
  assert.ok(!text(ohne).includes('Löschlauf überfällig'))
  // unbekannte Warnung: kein Ersatztext, kein Rohwert
  const fremd = await seite(mitAnsicht(antwort({warnung: 'irgendwas_<b>'})), {id: ID})
  assert.ok(!fremd.includes('irgendwas'))
})

test('Warnung auch ohne Auftrag (Startseite) ueber loeschlauf_ueberfaellig()', async () => {
  const env = umgebung({rpc: (n) => n === 'euler_agentursuche_loeschlauf_ueberfaellig'
    ? {data: {ok: true, letzter_lauf: '2026-12-24T00:00:00+00:00', ueberfaellig: true}, error: null} : {data: null, error: null}})
  const html = await seite(env)
  assert.ok(text(html).includes(WARN))
  // Codex P2 (2): Zugangsstand wird immer mit abgefragt
  assert.deepEqual(env.aufrufe.map((a) => a.name).sort(), ['euler_agentursuche_loeschlauf_ueberfaellig', 'euler_agentursuche_zugang_ansicht'])
})

// Codex P2 (1) zu c367057: Warnung immer unabhaengig vom Auftrag ermitteln und zusammenfuehren
const rpcs = (map) => umgebung({rpc: (n) => (n in map ? map[n] : {data: null, error: {code: 'XX000', message: 'unerwartet'}})})
const LL = (ueberfaellig) => ({data: {ok: true, letzter_lauf: '2026-12-24T00:00:00+00:00', ueberfaellig}, error: null})
const FEHLT = {data: null, error: {code: 'PGRST202', message: 'Could not find the function'}}
test('Codex P2-1: not_found plus ueberfaelliger Loeschlauf zeigt die Warnung', async () => {
  const env = rpcs({euler_agentursuche_ansicht: {data: {ok: false, reason: 'not_found'}, error: null},
    euler_agentursuche_loeschlauf_ueberfaellig: LL(true), euler_agentursuche_zugang_ansicht: {data: null, error: null}})
  const t = text(await seite(env, {id: ID}))
  assert.ok(t.includes('Auftrag nicht gefunden'))
  assert.ok(t.includes(WARN))
  assert.ok(env.aufrufe.some((a) => a.name === 'euler_agentursuche_loeschlauf_ueberfaellig'))
})
test('Codex P2-1: Warnung ist ueberfaellig, sobald Ansicht ODER Loeschlauf-Abfrage es meldet', async () => {
  const mit = (warnung, ll) => rpcs({euler_agentursuche_ansicht: {data: antwort({warnung}), error: null},
    euler_agentursuche_loeschlauf_ueberfaellig: LL(ll), euler_agentursuche_zugang_ansicht: {data: null, error: null}})
  assert.ok(text(await seite(mit(null, true), {id: ID})).includes(WARN))
  assert.ok(text(await seite(mit('loeschlauf_ueberfaellig', false), {id: ID})).includes(WARN))
  assert.ok(!text(await seite(mit(null, false), {id: ID})).includes('Löschlauf überfällig'))
})

// Codex P2 (2): Zugang ohne Auftrag ueber euler_agentursuche_zugang_ansicht()
const start = (zug) => rpcs({euler_agentursuche_loeschlauf_ueberfaellig: LL(false), euler_agentursuche_zugang_ansicht: zug})
const knopfGesperrt = (html) => /<button[^>]*disabled/.test(html)
const Z = {zugang: 'bereit', grund: null, zeit: '2026-12-25T08:00:00+00:00', eingang_at: '2026-12-25T08:04:00+00:00'}
test('Codex P2-2: Zugangs-RPC fehlt -> "Zugangsstand nicht abrufbar", Knopf aktiv, Seite eingerichtet', async () => {
  const html = await seite(start(FEHLT))
  const t = text(html)
  assert.ok(t.includes('Zugangsstand nicht abrufbar'))
  assert.ok(!t.includes('noch nicht eingerichtet'))
  assert.ok(/<form/.test(html) && !knopfGesperrt(html))
  assert.ok(!/PGRST|Could not find/.test(html))
  // 42883 ebenso
  assert.ok(text(await seite(start({data: null, error: {code: '42883', message: 'x'}}))).includes('Zugangsstand nicht abrufbar'))
})
test('Codex P2-2: Zugangs-RPC null -> "Kein Zugangsstand gemeldet", Knopf aktiv', async () => {
  const html = await seite(start({data: null, error: null}))
  assert.ok(text(html).includes('Kein Zugangsstand gemeldet'))
  assert.ok(!knopfGesperrt(html))
})
test('Codex P2-2: Zugangs-RPC bereit -> Beobachtungszeit, Knopf aktiv', async () => {
  const html = await seite(start({data: Z, error: null}))
  const t = text(html)
  assert.ok(t.includes('Euler-Zugang bereit'))
  assert.match(t, /Beobachtet 25\.12\.2026, 09:00:00/)
  assert.ok(!knopfGesperrt(html))
})
test('Codex P2-2: Zugangs-RPC halt/kontingent -> Stoerung, Knopf gesperrt (auch ohne Auftrag)', async () => {
  for (const [zugang, grund] of [['halt', 'zugang_abgelehnt'], ['kontingent_erschoepft', 'kontingent_erschoepft']]) {
    const html = await seite(start({data: {...Z, zugang, grund}, error: null}))
    assert.ok(text(html).includes('Störung'), zugang)
    assert.ok(knopfGesperrt(html), zugang)
  }
  // auch in der Auftragsansicht hat der aktuelle Zugangsstand Vorrang
  const env = rpcs({euler_agentursuche_ansicht: {data: antwort({zugang: Z}), error: null},
    euler_agentursuche_loeschlauf_ueberfaellig: LL(false), euler_agentursuche_zugang_ansicht: {data: {...Z, zugang: 'halt', grund: 'halt'}, error: null}})
  assert.ok(knopfGesperrt(await seite(env, {id: ID})))
})

test('Zugang bereit/halt/kontingent: Beobachtungszeit zeit (Berlin), eingang_at nur als eingegangen', async () => {
  const z = {zugang: 'bereit', grund: null, zeit: '2026-12-25T08:00:00+00:00', eingang_at: '2026-12-25T08:04:00+00:00'}
  const bereit = text(await seite(mitAnsicht(antwort({zugang: z})), {id: ID}))
  assert.ok(bereit.includes('Euler-Zugang bereit'))
  assert.match(bereit, /Beobachtet 25\.12\.2026, 09:00:00/)          // zeit in Europe/Berlin
  assert.match(bereit, /eingegangen 25\.12\.2026, 09:04:00/)
  assert.ok(!/Beobachtet 25\.12\.2026, 09:04/.test(bereit))           // eingang_at nie als Beobachtung

  const haltHtml = await seite(mitAnsicht(antwort({zugang: {...z, zugang: 'halt', grund: 'zugang_abgelehnt'}})), {id: ID})
  const halt = text(haltHtml)
  assert.ok(halt.includes('Störung'))
  assert.ok(halt.includes('Euler-Zugang gestoppt (Halt). Keine Abfragen, bis ein Mensch den Halt am Haupt-PC prüft.'))
  assert.ok(halt.includes('zugang_abgelehnt'))
  assert.match(haltHtml, /data-zugang="halt"[^>]*role="alert"|role="alert"[^>]*data-zugang="halt"/)
  // bei Halt: Anfrageknopf gesperrt (kein "Erneut versuchen")
  assert.match(haltHtml, /<button[^>]*disabled/)
  assert.ok(!/erneut versuchen/i.test(halt))

  const kont = text(await seite(mitAnsicht(antwort({zugang: {...z, zugang: 'kontingent_erschoepft', grund: 'kontingent_erschoepft'}})), {id: ID}))
  assert.ok(kont.includes('Störung'))
  assert.ok(kont.includes('Kontingent erschöpft'))

  // Beobachtungszeit fehlt: kein Ersatz durch eingang_at
  const ohneZeit = text(await seite(mitAnsicht(antwort({zugang: {...z, zeit: null}})), {id: ID}))
  assert.ok(ohneZeit.includes('Beobachtungszeit fehlt'))
  assert.ok(!/Beobachtet 25\.12/.test(ohneZeit))
})

test('ohne zugang: "Kein Zugangsstand gemeldet", keine Ersatzwerte', async () => {
  // Zugangs-RPC liefert null (nie gemeldet); ein Fehler der Zugangs-RPC ergibt dagegen "nicht abrufbar" (Test unten)
  const nie = rpcs({euler_agentursuche_ansicht: {data: antwort({zugang: null}), error: null},
    euler_agentursuche_loeschlauf_ueberfaellig: LL(false), euler_agentursuche_zugang_ansicht: {data: null, error: null}})
  const t = text(await seite(nie, {id: ID}))
  assert.ok(t.includes('Kein Zugangsstand gemeldet'))
  assert.ok(!t.includes('Euler-Zugang bereit'))
  // unbekannter Zustand gilt nicht als bereit
  const u = text(await seite(mitAnsicht(antwort({zugang: {zugang: 'irgendwas', grund: null, zeit: null, eingang_at: null}})), {id: ID}))
  assert.ok(!u.includes('Euler-Zugang bereit'))
  assert.ok(!u.includes('irgendwas'))
})

test('Treffer als Text: HTML maskiert, nur agency_id + Bezeichnung, kein Link, Hinweis kein Nachweis', async () => {
  const boese = '<img src=x onerror=alert(1)><a href="https://x">Agentur</a>'
  const html = await seite(mitAnsicht(antwort({auftrag: {treffer: [
    {agency_id: '777', name: boese},
    {agency_id: '888', name: 'Agentur Süd', contact: 'geheim@example.org', website_url: 'https://geheim.example'},
  ], has_more: true}})), {id: ID})
  assert.ok(!html.includes('<img'))
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'))
  assert.ok(!/<a [^>]*href="https:\/\/x"/.test(html))
  assert.ok(!html.includes('geheim'))
  const t = text(html)
  assert.ok(t.includes('777') && t.includes('888') && t.includes('Agentur Süd'))
  assert.ok(t.includes(KEIN_NACHWEIS))
  assert.ok(t.includes('Weitere Treffer vorhanden, Suche verfeinern.'))
  assert.match(t, /Messzeit 25\.12\.2026, 10:15:30/)
  assert.match(t, /Angefragt 25\.12\.2026, 10:10:00/)
  // keine Aktion aus Treffern
  assert.ok(!/freigeben|einladen|aktivieren/i.test(t.replace(/keine Freigabe|keine Aktivierung/gi, '')))
  assert.equal((html.match(/<button/g) || []).length, 1)              // nur "Suche anfragen"
})

test('0090: ok ohne lesbare Treffer zeigt einen Fehler und keine Erfolgsmeldung', async () => {
  for (const treffer of [[], null, [{agency_id:'3', name:'\u00a0\u200b'}]]) {
    const html = await seite(mitAnsicht(antwort({auftrag:{treffer,has_more:true}})),{id:ID,wv:'1'})
    assert.match(html,/data-status="fehler"/)
    assert.ok(text(html).includes('Keine lesbaren Treffer'))
    assert.doesNotMatch(text(html),/Katalogtreffer vorhanden|Kein Katalogtreffer|Weitere Treffer vorhanden|Einzelne Treffer|wiederverwendet/)
  }
  const gemischt = [{agency_id:'1',name:'\u200b'}, {agency_id:'2',name:'Nord'}]
  const html = await seite(mitAnsicht(antwort({auftrag:{treffer:gemischt}})),{id:ID})
  assert.match(html,/data-status="ok"/)
  assert.ok(text(html).includes('Nord') && text(html).includes('Einzelne Treffer'))
})

test('Treffer mit ungueltiger agency_id werden nicht angezeigt; leer zeigt Pflichttext', async () => {
  const t = text(await seite(mitAnsicht(antwort({auftrag: {treffer: [{agency_id: '12a', name: 'X-Agentur'}, {agency_id: '9', name: 'Gut'}]}})), {id: ID}))
  assert.ok(!t.includes('X-Agentur'))
  assert.ok(t.includes('Gut'))
  const leer = text(await seite(mitAnsicht(antwort({auftrag: {status: 'leer', treffer: []}})), {id: ID}))
  assert.ok(leer.includes('Kein Katalogtreffer. Das belegt nicht, dass keine Agentur besteht.'))
})

test('fehlende Migration: "noch nicht eingerichtet", kein Rohfehler (Start, Ansicht, Anfrage)', async () => {
  const fehlt = () => ({data: null, error: {code: 'PGRST202', message: 'Could not find the function public.euler_agentursuche_ansicht(p_id) in the schema cache'}})
  for (const params of [{}, {id: ID}]) {
    const html = await seite(umgebung({rpc: fehlt}), params)
    assert.ok(text(html).includes('Agentursuche ist noch nicht eingerichtet'), JSON.stringify(params))
    assert.ok(!/schema cache|PGRST|Could not find|euler_agentursuche_/.test(html))
    assert.ok(!/<form/.test(html))                                    // ohne 0090 keine Anfrage
  }
  // 42883 (undefined_function) ebenso
  const html = await seite(umgebung({rpc: () => ({data: null, error: {code: '42883', message: 'function x does not exist'}})}), {id: ID})
  assert.ok(text(html).includes('Agentursuche ist noch nicht eingerichtet'))
  // Serveraktion: Weiterleitung mit festem Code, ohne Fehlertext
  const env = umgebung({rpc: fehlt})
  const fd = new FormData(); fd.set('query', 'Agentur'); fd.set('bereich', 'DE')
  await assert.rejects(env.actions.anfragenAction(fd), (e) => e.ziel === '/portal/admin/agentursuche?meldung=nicht_eingerichtet')
  const nach = await seite(umgebung({rpc: fehlt}), {meldung: 'nicht_eingerichtet'})
  assert.ok(text(nach).includes('Agentursuche ist noch nicht eingerichtet'))
})

test('sonstiger DB-Fehler: neutraler Text, kein Rohfehler', async () => {
  const html = await seite(umgebung({rpc: () => ({data: null, error: {code: 'XX000', message: 'interner Rohfehler mit Details'}})}), {id: ID})
  assert.ok(!html.includes('Rohfehler'))
  assert.ok(text(html).includes('Ansicht derzeit nicht abrufbar'))
})

test('keine Interna: Token, query_norm, query, angefragt_von, eingang_at des Auftrags, hinweis-Rohtext erscheinen nicht', async () => {
  const data = antwort({auftrag: {uebernahme_token: 'TOKEN-GEHEIM', query_norm: 'norm-geheim', query: 'suchtext-geheim',
    angefragt_von: 'admin-geheim', eingang_at: '2026-12-25T09:20:00+00:00', gueltig_bis: '2026-12-25T09:25:00+00:00',
    uebernommen_at: '2026-12-25T09:11:00+00:00', spaet_uebernommen: true}})
  const html = await seite(mitAnsicht(data), {id: ID})
  for (const s of ['TOKEN-GEHEIM', 'norm-geheim', 'suchtext-geheim', 'admin-geheim', 'spaet', 'uebernommen', '10:20:00', '10:25:00', '10:11:00'])
    assert.ok(!html.includes(s), s)
  // Ansichtsmodell: nur feste Felder
  const vm = mitAnsicht(data).lib.deuteAntwort(data)
  assert.deepEqual(Object.keys(vm.auftrag).sort(), ['angefragt_at', 'bereich', 'grund', 'has_more', 'id', 'messzeit', 'status', 'treffer'])
  for (const t of vm.auftrag.treffer) assert.deepEqual(Object.keys(t).sort(), ['agency_id', 'name'])
})

test('Ablehnungen der RPC: feste deutsche Texte (forbidden, not_found, zu_viele_offene, parameter_ungueltig)', async () => {
  const env = (data) => umgebung({rpc: (n) => n === 'euler_agentursuche_ansicht' ? {data, error: null}
    : {data: {ok: true, ueberfaellig: false}, error: null}})
  assert.ok(text(await seite(env({ok: false, reason: 'not_found'}), {id: ID})).includes('Auftrag nicht gefunden'))
  assert.ok(text(await seite(env({ok: false, reason: 'forbidden'}), {id: ID})).includes('nicht berechtigt'))
  assert.ok(text(await seite(env(null), {meldung: 'zu_viele_offene'})).includes('Höchstens 5 offene Anfragen'))
  assert.ok(text(await seite(env(null), {meldung: 'parameter_ungueltig'})).includes('3 bis 128 Zeichen'))
  // unbekannte Meldung wird nicht gespiegelt
  const fremd = await seite(env(null), {meldung: '<script>x</script>'})
  // (React haengt fuer Formular-Aktionen ein eigenes <script> an; geprueft wird nur die Spiegelung)
  assert.ok(!fremd.includes('<script>x') && !fremd.includes('&lt;script') && !fremd.includes('data-meldung'))
  // ungueltige id: keine Abfrage
  const e2 = env({ok: true})
  await seite(e2, {id: 'kein-uuid'})
  assert.ok(!e2.aufrufe.some((a) => a.name === 'euler_agentursuche_ansicht'))
})

test('Serveraktion: prueft Zugriff, Suchtext, Bereich; leitet nur auf feste Ziele weiter', async () => {
  const ok = umgebung({rpc: () => ({data: antwort(), error: null})})
  const fd = (q, b) => { const f = new FormData(); f.set('query', q); f.set('bereich', b); return f }
  await assert.rejects(ok.actions.anfragenAction(fd('  Agentur Nord ', 'FR')), (e) => e.ziel === `/portal/admin/agentursuche?id=${ID}`)
  assert.deepEqual(ok.aufrufe, [{name: 'euler_agentursuche_anfragen', args: {p_query: 'Agentur Nord', p_bereich: 'FR'}}])
  // Wiederverwendung sichtbar
  const wv = umgebung({rpc: () => ({data: {...antwort(), wiederverwendet: true}, error: null})})
  await assert.rejects(wv.actions.anfragenAction(fd('Agentur', 'DE')), (e) => e.ziel === `/portal/admin/agentursuche?id=${ID}&wv=1`)
  assert.ok(text(await seite(mitAnsicht(antwort()), {id: ID, wv: '1'})).includes('wiederverwendet'))
  // ungueltig: kein RPC-Aufruf
  for (const [q, b] of [['ab', 'DE'], ['x'.repeat(129), 'DE'], ['Agentur', 'IT'], ['Agen\u0007tur', 'DE']]) {
    const e = umgebung({rpc: () => ({data: antwort(), error: null})})
    await assert.rejects(e.actions.anfragenAction(fd(q, b)), (x) => x.ziel === '/portal/admin/agentursuche?meldung=parameter_ungueltig')
    assert.equal(e.aufrufe.length, 0)
  }
  // ohne Admin-Freigabe: kein RPC-Aufruf
  const nein = umgebung({zugriff: false, rpc: () => ({data: antwort(), error: null})})
  await assert.rejects(nein.actions.anfragenAction(fd('Agentur', 'DE')), (x) => x.ziel === '/portal/admin/agentursuche?meldung=kein_zugriff')
  assert.equal(nein.aufrufe.length, 0)
  // Ablehnung der RPC: fester Code
  const voll = umgebung({rpc: () => ({data: {ok: false, reason: 'zu_viele_offene'}, error: null})})
  await assert.rejects(voll.actions.anfragenAction(fd('Agentur', 'DE')), (x) => x.ziel === '/portal/admin/agentursuche?meldung=zu_viele_offene')
})

test('Seite ohne Admin-Freigabe: kein RPC-Aufruf, kein Formular', async () => {
  const env = umgebung({zugriff: false, rpc: () => ({data: antwort(), error: null})})
  const html = await seite(env, {id: ID})
  assert.equal(env.aufrufe.length, 0)
  assert.ok(text(html).includes('Kein Zugriff'))
  assert.ok(!/<form/.test(html))
})

test('Bereich-Vorauswahl aus dem Markt-Cookie, nur DE/FR', async () => {
  const fr = await seite(umgebung({cookie: 'FR', rpc: () => ({data: {ok: true, ueberfaellig: false}, error: null})}))
  assert.match(fr, /<option value="FR" selected="">/)
  const de = await seite(umgebung({cookie: 'XX', rpc: () => ({data: {ok: true, ueberfaellig: false}, error: null})}))
  assert.match(de, /<option value="DE" selected="">/)
})

test('Status offen/in_arbeit: wartet auf den Haupt-PC, keine Treffer', async () => {
  const t = text(await seite(mitAnsicht(antwort({auftrag: {status: 'offen', treffer: [], messzeit: null, has_more: null}})), {id: ID}))
  assert.ok(t.includes('Wartet auf den Haupt-PC'))
  assert.ok(t.includes('keine gültige Messzeit') || !t.includes('Messzeit 2'))
})

// 04 @ ee98b02: echte RPC euler_agentursuche_zugang_ansicht(); ohne Admin-Recht FEHLER 42501 -> nie "nie gemeldet"
test('ee98b02: Zugangs-RPC 42501 (forbidden) -> "Zugangsstand nicht abrufbar", nicht "Kein Zugangsstand gemeldet"', async () => {
  const html = await seite(start({data: null, error: {code: '42501', message: 'forbidden'}}))
  const t = text(html)
  assert.ok(t.includes('Zugangsstand nicht abrufbar'))
  assert.ok(!t.includes('Kein Zugangsstand gemeldet'))
  assert.ok(!html.includes('42501') && !html.includes('forbidden'))
})

test('ee98b02: Seite ruft genau die RPC-Namen aus dem 0090-Entwurf, Hinweistext gleich dem Pflichttext', async () => {
  const sql = readFileSync(resolve(root, 'supabase/entwurf/0090_euler_agentursuche_ENTWURF.sql'), 'utf8')
  const page = readFileSync(resolve(root, 'app/portal/admin/agentursuche/page.tsx'), 'utf8')
  for (const n of ['euler_agentursuche_zugang_ansicht', 'euler_agentursuche_loeschlauf_ueberfaellig', 'euler_agentursuche_ansicht']) {
    assert.ok(page.includes(`"${n}"`), n)
    assert.ok(sql.includes(`create or replace function public.${n}(`), n)
  }
  const PFLICHT = 'Katalogtreffer (Euler), kein Beleg für eine Mitgliedschaft. Maßgeblich bleibt Backstage. Daraus folgt keine Freigabe und keine Aktivierung.'
  const lib = umgebung({rpc: () => ({data: null, error: null})}).lib
  assert.equal(lib.TEXT.katalog, PFLICHT)
  const m = sql.match(/'hinweis', '([^']*)'\s*\|\|\s*'([^']*)'/)
  assert.equal(m[1] + m[2], PFLICHT)
  // in der Trefferansicht steht der Pflichttext genau so
  assert.ok(text(await seite(mitAnsicht(antwort()), {id: ID})).includes(PFLICHT))
})

// Codex P2 zu 6cd5f87: Ansicht ok mit zugang null darf einen Fehler der Zugangs-RPC nicht ueberdecken
test('Codex P2 6cd5f87: Ansicht ok + zugang null + zugang_ansicht-Fehler -> "Zugangsstand nicht abrufbar"', async () => {
  for (const code of ['42501', 'XX000', 'PGRST202']) {
    const env = rpcs({euler_agentursuche_ansicht: {data: antwort({zugang: null}), error: null},
      euler_agentursuche_loeschlauf_ueberfaellig: LL(false),
      euler_agentursuche_zugang_ansicht: {data: null, error: {code, message: 'roh'}}})
    const html = await seite(env, {id: ID})
    const t = text(html)
    assert.ok(t.includes('Zugangsstand nicht abrufbar'), code)
    assert.ok(!t.includes('Kein Zugangsstand gemeldet'), code)
    assert.ok(t.includes('Agentur Nord'), code)                       // Auftrag bleibt sichtbar
    assert.ok(!html.includes(code) && !html.includes('roh'), code)
  }
  // gueltiger Zugang aus der Ansicht darf als Rueckfall dienen
  const env = rpcs({euler_agentursuche_ansicht: {data: antwort({zugang: {...Z, zugang: 'halt', grund: 'halt'}}), error: null},
    euler_agentursuche_loeschlauf_ueberfaellig: LL(false), euler_agentursuche_zugang_ansicht: {data: null, error: {code: 'XX000'}}})
  const html = await seite(env, {id: ID})
  assert.ok(text(html).includes('Störung') && /<button[^>]*disabled/.test(html))
})

test('0090: Suchtext im Formular und der Aktion nach Unicode-Zeichen zaehlen', async () => {
  const env = mitAnsicht(antwort())
  const stern = '\u{1f31f}'
  const q = stern.repeat(128)
  const f = new FormData()
  f.set('bereich', 'DE')
  for (const wert of [stern.repeat(2), q+stern, 'a\tb', '\nABC']) {
    f.set('query', wert)
    await assert.rejects(env.actions.anfragenAction(f), e => e.ziel.endsWith('meldung=parameter_ungueltig'))
  }
  assert.equal(env.aufrufe.length, 0)
  assert.equal(env.lib.pruefeSuchtext('  '+q+'  '), q)
  assert.equal(env.lib.pruefeSuchtext(stern+'AB'), stern+'AB')
  const feld = (await seite(env)).match(/<input[^>]*name="query"[^>]*>/)[0]
  assert.doesNotMatch(feld, /maxlength="128"/i)
  const pattern = new RegExp('^(?:'+feld.match(/pattern="([^"]+)"/)[1]+')$', 'u')
  for (const v of [stern.repeat(2), q+stern, 'ab ', 'x'.repeat(129)]) assert.ok(!pattern.test(v))
  for (const v of ['  abc  ', q, 'A B', stern.repeat(3)]) assert.ok(pattern.test(v))
})

test('0090: 256 Unicode-Zeichen im Namen bleiben sichtbar, 257 werden verworfen', async () => {
  const name = '\u{1f31f}'.repeat(256)
  const treffer = [{agency_id:'9',name}, {agency_id:'8',name:name+'x'}]
  const html = await seite(mitAnsicht(antwort({auftrag:{treffer}})), {id: ID})
  assert.ok(html.includes(name))
  assert.ok(!html.includes(name+'x'))
  assert.ok(html.includes('Einzelne Treffer'))
})

test('0090: ungueltige Katalogkennungen und leere Bezeichnungen unterdruecken', () => {
  const treffer = ['0','01','1'.repeat(21)].map(agency_id=>({agency_id,name:'Test'}))
  treffer.push({agency_id:'2',name:'   '},{agency_id:'3',name:'Nord'})
  const ergebnis = mitAnsicht(antwort()).lib.deuteAntwort(antwort({auftrag:{treffer}}))
  assert.deepEqual(ergebnis.auftrag.treffer,[{agency_id:'3',name:'Nord'}])
  assert.equal(ergebnis.trefferVerworfen,true)
})

test('Zugang zwischen beiden Abfragen gewechselt: juengste Meldung zaehlt, bei Zweifel bleibt die Stoerung', async () => {
  const alt = {...Z, zugang:'halt', grund:'halt'}
  const neu = {...Z, zeit:'2026-12-25T08:03:00Z', eingang_at:'2026-12-25T08:05:00Z'}
  const stopp = {...neu, zugang:'kontingent_erschoepft', grund:'kontingent_erschoepft'}
  for (const [erste, zweite, gesperrt] of [
    [Z, stopp, true], [null, stopp, true], [alt, neu, false],
    [neu, alt, false], [stopp, Z, true], [Z, alt, true], [alt, Z, true],
    [alt, {...neu, zeit:null}, true], [Z, {...stopp, zeit:null}, true],
    [alt, {...Z, eingang_at:neu.eingang_at}, false], [alt, null, true],
  ]) {
    const env = rpcs({euler_agentursuche_ansicht: {data:antwort({zugang:zweite}),error:null},
      euler_agentursuche_loeschlauf_ueberfaellig:LL(false), euler_agentursuche_zugang_ansicht:{data:erste,error:null}})
    const html = await seite(env,{id:ID})
    assert.equal(knopfGesperrt(html), gesperrt)
    assert.equal(text(html).includes('Euler-Zugang bereit'), !gesperrt)
    assert.equal(env.aufrufe.length,3)
  }
})

// Codex P2 zu 364ea32: Treffer nur aus unsichtbaren Zeichen (U+034F, U+FE0F) erscheint nie als "Katalogtreffer vorhanden"
test('Codex P2 364ea32: Treffer nur U+034F bzw. U+FE0F wird nicht als Treffer angezeigt', async () => {
  for (const name of ['͏', '️', '͏️']) {
    const html = await seite(mitAnsicht(antwort({auftrag: {treffer: [{agency_id: '41', name}]}})), {id: ID})
    assert.ok(!html.includes('data-status="ok"'), JSON.stringify(name))
    assert.ok(!text(html).includes('Katalogtreffer vorhanden'), JSON.stringify(name))
    assert.ok(text(html).includes('Keine lesbaren Treffer'), JSON.stringify(name))
  }
  // sichtbarer Name mit Variationsselektor bleibt ein Treffer
  const ok = await seite(mitAnsicht(antwort({auftrag: {treffer: [{agency_id: '42', name: '❤️ Agentur'}]}})), {id: ID})
  assert.ok(ok.includes('data-status="ok"'))
})

// Codex P2 zu 364ea32: Zeiten streng (Kalender, Uhrzeit, Zone Pflicht); ungueltiges "bereit" verdraengt keinen Halt
const zugangPaar = (zaZugang, ansichtZugang) => rpcs({euler_agentursuche_ansicht: {data: antwort({zugang: ansichtZugang}), error: null},
  euler_agentursuche_loeschlauf_ueberfaellig: LL(false), euler_agentursuche_zugang_ansicht: {data: zaZugang, error: null}})
const HALT = {zugang: 'halt', grund: 'halt', zeit: '2026-12-25T08:00:00+00:00', eingang_at: '2026-12-25T08:00:01+00:00'}
test('Codex P2 364ea32: ungueltige Zeit (30. Februar, ohne Zone, 25 Uhr) laesst "bereit" keinen Halt verdraengen', async () => {
  for (const zeit of ['2027-02-30T08:00:00Z', '2027-02-29T08:00:00Z', '2027-12-25T09:00:00', '2026-12-25T25:00:00Z', '2026-12-25T08:60:00Z', '2026-13-01T08:00:00Z']) {
    for (const [a, b] of [[HALT, {...Z, zeit}], [{...Z, zeit}, HALT]]) {
      const html = await seite(zugangPaar(a, b), {id: ID})
      assert.ok(text(html).includes('Störung'), zeit)
      assert.ok(/<button[^>]*disabled/.test(html), zeit)
    }
  }
  const vm = mitAnsicht(antwort()).lib.deuteZugang({...Z, zeit: '2026-02-30T08:00:00Z', eingang_at: '2026-12-25T08:00:00'})
  assert.equal(vm.zeit, null)
  assert.equal(vm.eingang_at, null)
})
test('Codex P3 364ea32: Mikrosekunden zaehlen (Beobachtungszeit und Eingang)', async () => {
  const bereit = {...Z, zeit: '2026-12-25T08:00:00.456200Z', eingang_at: '2026-12-25T08:00:05+00:00'}
  const halt = {...HALT, zeit: '2026-12-25T08:00:00.456100Z', eingang_at: '2026-12-25T08:00:05+00:00'}
  // bereit ist 100 us juenger -> bereit gilt, Knopf aktiv (beide Reihenfolgen)
  for (const [a, b] of [[halt, bereit], [bereit, halt]]) {
    const html = await seite(zugangPaar(a, b), {id: ID})
    assert.ok(text(html).includes('Euler-Zugang bereit'))
    assert.ok(!/<button[^>]*disabled/.test(html))
  }
  // gleiche Beobachtungszeit, Eingang entscheidet auf die Mikrosekunde (auch mit anderem Offset)
  const t = '2026-12-25T09:00:00.000001+01:00'                          // = 08:00:00.000001Z
  const b2 = {...Z, zeit: t, eingang_at: '2026-12-25T08:00:07.000002Z'}
  const h2 = {...HALT, zeit: '2026-12-25T08:00:00.000001Z', eingang_at: '2026-12-25T08:00:07.000001Z'}
  for (const [a, b] of [[h2, b2], [b2, h2]]) assert.ok(!/<button[^>]*disabled/.test(await seite(zugangPaar(a, b), {id: ID})))
  // Halt mikrosekunden-juenger -> Halt
  const h3 = {...h2, eingang_at: '2026-12-25T08:00:07.000003Z'}
  for (const [a, b] of [[h3, b2], [b2, h3]]) assert.ok(/<button[^>]*disabled/.test(await seite(zugangPaar(a, b), {id: ID})))
})
