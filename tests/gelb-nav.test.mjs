// GELB 1 · statische Pruefungen fuer Leiste und Bundle-Trennung (19.12.2026)
import {createRequire} from 'node:module'
const {keyset} = createRequire(import.meta.url)('./helpers/keyset-emul.cjs')
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')

// Einstieg (lib/zoe-ui/entry.ts) ohne Next laden
async function entry() {
  const {stripTypeScriptTypes} = await import('node:module')
  const js = stripTypeScriptTypes(read('lib/zoe-ui/entry.ts'))
  return import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'))
}

test('Leiste: Rueckweg zur klassischen Adminuebersicht und die drei Bereiche', async () => {
  const e = await entry()
  assert.equal(e.ZOE_CLASSIC_ADMIN, '/portal/admin?ansicht=klassisch')
  // R2 (20.12.2026): Scouting einheitlich unter /portal/admin/zoe/scouting, Events und LIVE-Analyse direkt im Menue
  assert.deepEqual(e.ZOE_AREAS.map((a) => a.href), ['/portal/admin/zoe/heute', '/portal/admin/zoe', '/portal/admin/zoe/scouting', '/portal/admin/planung', '/portal/admin/akademie', '/portal/admin/finanzen', '/portal/admin/events?ansicht=zoe', '/portal/admin/ranking'])
  assert.equal(e.zoeAreaOf('/portal/admin/akademie'), 'akademie')
  assert.equal(e.zoeAreaOf('/portal/admin/finanzen'), 'finanzen')
  assert.equal(e.zoeAreaOf('/portal/admin/planung'), 'planung')
  assert.equal(e.zoeAreaOf('/portal/admin/zoe/heute'), 'today')
  assert.equal(e.zoeAreaOf('/portal/admin/zoe/'), 'live')
  assert.equal(e.zoeAreaOf('/portal/admin/zoe/scouting'), 'scout')
  assert.equal(e.zoeAreaOf('/portal/admin/scout'), 'legacy') // alter Scout 1.1 nur noch als Altweg
  assert.equal(e.zoeAreaOf('/portal/admin/events'), 'events')
  assert.match(read('components/zoe-ui/ZoeAdmin.tsx'), /href: ZOE_EVENTS, label: "Events"/)
  assert.match(read('app/portal/admin/page.tsx'), /href="\/portal\/admin\/events" title="Events"/)
  assert.equal(e.zoeAreaOf('/portal/admin/ranking'), 'ranking')
  assert.equal(e.zoeAreaOf('/portal/admin/heute'), 'admin')
  const src = read('components/zoe-ui/ZoeSwitch.tsx')
  assert.ok(src.includes('href={ZOE_CLASSIC_ADMIN}') && src.includes('aria-current'))
})

test('Standardseite: nur freigegebener Admin landet in Heute, klassisch bleibt erreichbar', async () => {
  const e = await entry()
  assert.equal(e.adminLanding(true), '/portal/admin/zoe/heute')
  assert.equal(e.adminLanding(true, true), null)
  assert.equal(e.adminLanding(false), null)
  assert.equal(e.adminLanding(false, true), null)
  const portal = read('app/portal/page.tsx')
  assert.match(portal, /adminLanding\(await hasLiveAccess\(supabase\)\) \?\? "\/portal\/admin"/)
  const admin = read('app/portal/admin/page.tsx')
  // Weiterleitung erst nach Rollen- und Freigabepruefung
  const role = admin.indexOf('redirect("/portal");')
  const allowed = admin.indexOf('const showZoe = isAdmin && await hasLiveAccess(supabase)')
  const jump = admin.indexOf('if (landing) redirect(landing)')
  assert.ok(role > 0 && allowed > role && jump > allowed)
})

test('Leiste nur im Admin-Layout und erst nach der Freigabepruefung', () => {
  const src = read('app/portal/admin/layout.tsx')
  // ZOE 1.5 (Tempo): Pruefung einmal je Anfrage ueber liveAccessForRequest (React cache), fail-closed dort
  const guard = src.indexOf('const show = await liveAccessForRequest()')
  const bar = src.indexOf('{show && <ZoeSwitch />}')
  assert.ok(guard > 0 && bar > guard)
  const acc = read('lib/live/access-cache.ts')
  assert.match(acc, /if \(!data\.user\) return false;[\s\S]*hasLiveAccess\(supabase\)/)
  assert.match(acc, /catch \{[\s\S]*return false;/)
  for (const p of ['app/portal/admin/zoe/ZoeAdminPage.tsx', 'app/portal/admin/scout/page.tsx'])
    assert.ok(!read(p).includes('<ZoeSwitch'), p)
})

test('beide Wrapper mounten nur das eigene Bundle', () => {
  for (const p of ['components/zoe-ui/ZoeOverlay.tsx', 'components/scout/ZoeOverlay.tsx']) {
    const src = read(p)
    // window.ZoeUI wird nur im onLoad gelesen, nie beim Mounten
    assert.equal(src.match(/\)\.ZoeUI\b/g)?.length, 1, p)
    assert.match(src, /onLoad=\{\(\) => \{\s*ownUI = /, p)
    assert.match(src, /const ui = ownUI;/, p)
  }
})

// Codex P2: Team-Zuordnung darf durch den Quellenfilter nicht verloren gehen
test('Teamzeile aus Backstage (anderer Markt) bleibt im Roster', async () => {
  const {stripTypeScriptTypes} = await import('node:module')
  const src = new URL('../lib/live/data.ts', import.meta.url)
  const js = stripTypeScriptTypes(readFileSync(src, 'utf8'))
    .replace('"./selection"', JSON.stringify(new URL('./selection.ts', src).href))
    .replace('"./view"', JSON.stringify(new URL('./view.ts', src).href))
    // P0-1133: seitenweises Lesen (lib/live/paged.ts)
    .replace('"./paged"', JSON.stringify(new URL('./paged.ts', src).href))
    // ZOE 1.6: gemeinsame Tagesregel/Leertext aus dem Modell
    .replace('"@/lib/zoe-ui/model"', JSON.stringify(new URL('../zoe-ui/model.ts', src).href))
  const {loadLiveData} = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'))
  const now = Date.now(), ts = (age) => new Date(now - age).toISOString()
  const feed = {market: 'DE', room_id: '3000', creator_id: 'uid1', handle: 'demo', source: 'scout_feed', in_master: true, is_team: false,
    status: 'live', status_at: ts(30000), started_at: ts(60000)}
  const team = {market: 'FR', room_id: '4000', creator_id: 'uid1'} // P0-1133: room_id ist Seitenschluessel
  const sb = {
    rpc: async () => ({data: true, error: null}),
    from(table) {
      const q = {filters: []}
      const chain = new Proxy({}, {
        get(_, k) {
          if (k === 'then') {
            let data = []
            if (table === 'live_rooms') data = q.filters.some(([f, c]) => f === 'eq' && c === 'is_team') ? [team] : [feed]
            if (table === 'live_alert_settings') data = null
            // P0-1133: seitenweises Lesen verlangt die exakte Gesamtzahl (count) passend zu den Zeilen
            // A1-Folge: Keyset-Abfragen (order/gt/limit) wie in der Datenbank nachbilden
            data = keyset(data, q.filters.map(([f, ...a]) => [f, a]))
            return (ok) => ok({data, error: null, count: Array.isArray(data) ? data.length : 0})
          }
          return (...args) => { q.filters.push([k, ...args]); return chain }
        },
      })
      return chain
    },
  }
  const data = await loadLiveData(sb, now)
  assert.equal(data.problem ?? null, null)
  assert.equal(data.roster.get('uid1'), 'FR')
})
