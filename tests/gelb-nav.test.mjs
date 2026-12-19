// GELB 1 · statische Pruefungen fuer Leiste und Bundle-Trennung (19.12.2026)
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')

test('Leiste: Rueckweg zur Adminuebersicht und die drei Bereiche', () => {
  const src = read('components/zoe-ui/ZoeSwitch.tsx')
  for (const href of ['"/portal/admin"', '"/portal/admin/zoe/heute"', '"/portal/admin/zoe"', '"/portal/admin/scout"'])
    assert.ok(src.includes(href), href)
  assert.ok(src.includes('aria-current'))
})

test('Leiste erst nach der Zugriffspruefung', () => {
  for (const p of ['app/portal/admin/zoe/ZoeAdminPage.tsx', 'app/portal/admin/scout/page.tsx']) {
    const src = read(p)
    const guard = src.indexOf('hasLiveAccess(supabase)')
    const bar = src.indexOf('<ZoeSwitch')
    assert.ok(guard > 0 && bar > guard, p)
  }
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
  const {loadLiveData} = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'))
  const now = Date.now(), ts = (age) => new Date(now - age).toISOString()
  const feed = {market: 'DE', room_id: '3000', creator_id: 'uid1', handle: 'demo', source: 'scout_feed', in_master: true, is_team: false,
    status: 'live', status_at: ts(30000), started_at: ts(60000)}
  const team = {market: 'FR', creator_id: 'uid1'}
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
            return (ok) => ok({data, error: null, count: 0})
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
