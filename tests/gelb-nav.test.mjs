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
