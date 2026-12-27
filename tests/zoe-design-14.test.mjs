// ZOE 1.4 · Design 20: Land vor der Anmeldung, nur Originalmarke, Icons aus dem Original
// Aufruf aus dem Projektstamm: node --test tests/zoe-design-14.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync, existsSync} from 'node:fs'
import {spawnSync} from 'node:child_process'

// Zeilenenden vereinheitlichen (Windows-Checkout mit CRLF)
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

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

test('Land vor der Anmeldung: auch ein blockierter localStorage-Getter darf das Login-Logo nicht abbrechen', async () => {
  const {default: ts} = await import('typescript')
  const {runInNewContext} = await import('node:vm')
  const win = {get localStorage() { throw new Error('Zugriff gesperrt') }}
  const load = (file, imports) => {
    const {outputText} = ts.transpileModule(read(file), {fileName: file, compilerOptions: {
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
    }})
    const exports = {}
    runInNewContext(outputText, {exports, window: win, require: key => imports[key]})
    return exports
  }
  const brand = load('lib/zoe-ui/brand.ts', {})
  let chosen
  const {BrandLogo} = load('components/zoe-ui/BrandLogo.tsx', {
    '@/lib/zoe-ui/brand': brand,
    react: {useEffect: fn => fn(), useState: initial => [initial, v => {chosen = v}]},
    'react/jsx-runtime': {jsx: (_, attrs) => attrs},
  })
  BrandLogo({})
  assert.equal(chosen, 'DE')
  assert.equal(BrandLogo({market: 'FR'}).src, brand.brandFor('FR').src)
  assert.doesNotThrow(() => brand.rememberRegion('FR'))
  const mem = new Map()
  Object.defineProperty(win, 'localStorage', {value: {getItem: k => mem.get(k), setItem: (k,v) => mem.set(k,v)}})
  brand.rememberRegion('FR')
  BrandLogo({})
  assert.equal(chosen, 'FR')
  assert.equal(brand.readRegion(null), 'DE')
})

test('Keine alten Markenbilder mehr in App und Komponenten', () => {
  const result = spawnSync('git', ['grep', '-n', '-E', 'zoe_monogram_v3|zoe_lockup|zoe_avatar_|brand/avatar-', '--', 'app', 'components', 'lib'],
    {cwd: new URL('..', import.meta.url), encoding: 'utf8'})
  assert.ifError(result.error)
  assert.equal(result.status, 1, result.stderr || result.stdout || 'git grep hat keinen eindeutigen Leerbefund geliefert')
  assert.equal(result.stdout.trim(), '')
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

test('ZOE 1.6: keine Freistellung mehr, nur die Originale', () => {
  for (const f of ['zoe-de-motiv.webp', 'zoe-fr-motiv.webp']) assert.ok(!existsSync(new URL('../public/brand/' + f, import.meta.url)), f)
})
