// ZOE 1.4 · Design 20: Land vor der Anmeldung, nur Originalmarke, Icons aus dem Original
// Aufruf aus dem Projektstamm: node --test tests/zoe-design-14.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync, existsSync} from 'node:fs'
import {execSync} from 'node:child_process'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')

async function brandTs() {
  const {stripTypeScriptTypes} = await import('node:module')
  const js = stripTypeScriptTypes(read('lib/zoe-ui/brand.ts'))
  return import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'))
}

test('Land vor der Anmeldung: zuletzt gewählt, sonst DE, Fehler im Speicher ergeben DE', async () => {
  const b = await brandTs()
  const mem = new Map()
  const store = {getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v)}
  assert.equal(b.readRegion(store), 'DE')
  b.rememberRegion('FR', store)
  assert.equal(b.readRegion(store), 'FR')
  mem.set(b.REGION_KEY, '<script>')
  assert.equal(b.readRegion(store), 'DE')
  assert.equal(b.readRegion({getItem: () => { throw new Error('gesperrt') }}), 'DE')
  assert.equal(b.readRegion(null), 'DE')
})

test('Keine alten Markenbilder mehr in App und Komponenten', () => {
  const out = execSync('git grep -n -E "zoe_monogram_v3|zoe_lockup|zoe_avatar_|brand/avatar-" -- app components lib || true', {cwd: new URL('..', import.meta.url)}).toString()
  assert.equal(out.trim(), '')
})

test('Logo und BrandLogo nutzen brandFor, ohne Filter oder Beschnitt', () => {
  for (const f of ['components/Logo.tsx', 'components/zoe-ui/BrandLogo.tsx']) {
    const s = read(f)
    assert.match(s, /brandFor\(/, f)
    assert.match(s, /contain/, f)
    assert.doesNotMatch(s, /filter|grayscale|opacity|object-cover|clip-path/, f)
  }
  assert.match(read('app/portal/login/page.tsx'), /<BrandLogo /)
})

test('Icons und Favicon vorhanden (aus dem Original abgeleitet, Plattformgrenzen dokumentiert)', () => {
  for (const f of ['icon-192.png', 'icon-512.png', 'apple-touch-icon.png', 'maskable-icon-192.png', 'maskable-icon-512.png']) {
    assert.ok(existsSync(new URL('../public/app-icons/' + f, import.meta.url)), f)
  }
  assert.ok(existsSync(new URL('../public/favicon.ico', import.meta.url)))
  assert.match(read('public/app-icons/README.md'), /Plattformgrenzen/)
})

test('ZOE 1.5: kein schwarzer Hintergrund hinter dem Logo, Motiv statt Original in der Anzeige', () => {
  const theme = read('vendor/zoe-ui/src/theme.css')
  assert.doesNotMatch(theme, /\.zoe-brand\{[^}]*background:#000/)
  for (const f of ['zoe-de-motiv.webp', 'zoe-fr-motiv.webp']) assert.ok(existsSync(new URL('../public/brand/' + f, import.meta.url)), f)
})
