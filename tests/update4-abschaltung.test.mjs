// Update 4 (Entscheidung Nesip 20.12.2026): Creator-Rankings und Story-Render-Seiten abgeschaltet.
// Keine Service-Role-Lesezugriffe mehr dort, kein Sync-Schluessel mehr in URLs.
import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync, readFileSync} from 'node:fs'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')

test('Seiten /portal/rankings und /share/*ranking existieren nicht mehr (404)', () => {
  for (const p of ['app/portal/rankings/page.tsx', 'app/share/monatsranking/page.tsx', 'app/share/tagesranking/page.tsx'])
    assert.equal(existsSync(new URL('../' + p, import.meta.url)), false, p)
})

test('Kein Menuepunkt verweist mehr auf /portal/rankings', () => {
  for (const p of ['components/PortalNav.tsx', 'components/zoe-ui/ZoeAdmin.tsx'])
    assert.doesNotMatch(read(p), /href: "\/portal\/rankings"/, p)
})
