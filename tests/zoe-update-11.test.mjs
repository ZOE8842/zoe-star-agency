// ZOE 1.1 · Marke, Darstellung, eine Leiste (19.12.2026, Aura)
// Aufruf aus dem Projektstamm: node --test tests/zoe-update-11.test.mjs
// Kein Netz, keine Datenbank.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import vm from 'node:vm'

// Integration 1.4: Zeilenenden vereinheitlichen (Windows-Checkout mit CRLF)
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replaceAll(String.fromCharCode(13) + String.fromCharCode(10), String.fromCharCode(10))
// Bundles: build.cjs normalisiert Zeilenenden (040a4cf), deshalb wie read()
const readRaw = read
const bytes = (p) => readFileSync(new URL('../' + p, import.meta.url))
const sha = (b) => createHash('sha256').update(b).digest('hex').toUpperCase()

// SHA-256 der Originale aus ZOE-Update-1.1.zip (brand/zoe-de.webp, brand/zoe-fr.webp)
const ORIGINAL = {
  'public/brand/zoe-de.webp': '41EC9808C599D67A21C108B2B0903B1F02E2D144CDAE393E8D230F1ADF487733',
  'public/brand/zoe-fr.webp': 'D03B5241ABAB25164927C762DDF4A455335A6D391538596B5C743F208EAA293A',
}

test('Originallogos bytegleich zum Uebergabe-ZIP', () => {
  for (const [p, h] of Object.entries(ORIGINAL)) assert.equal(sha(bytes(p)), h, p)
})

async function brandTs() {
  const {stripTypeScriptTypes} = await import('node:module')
  const js = stripTypeScriptTypes(read('lib/zoe-ui/brand.ts'))
  return import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'))
}

test('brandFor: DE Gold, FR Blau-Weiss-Rot, sonst Fehler (nie fremde Marke)', async () => {
  const b = await brandTs()
  // ZOE 1.6: wieder die vollstaendigen Originale (Motiv-Freistellung verworfen), Stern direkt hinter ZOE
  assert.deepEqual(b.brandFor('DE'), {src: '/brand/zoe-de-161.webp', alt: 'ZOE★ Star Agency'})
  assert.deepEqual(b.brandFor('FR'), {src: '/brand/zoe-fr-161.webp', alt: 'ZOE★ Star France'})
  assert.deepEqual({...b.ORIGINAL_SRC}, {DE: '/brand/zoe-de.webp', FR: '/brand/zoe-fr.webp'})
  assert.throws(() => b.brandFor('IT'))
  assert.throws(() => b.brandFor('__proto__'))
  assert.equal(b.COLOR_KEY, 'zoe.color.v1')
  assert.equal(b.parseMode('black'), 'black')
  assert.equal(b.parseMode('lila'), 'white')
  assert.match(b.regionCookie('FR', true), /^zoe_admin_region=FR; path=\/portal\/admin;.*secure$/)
})

// brand.js (Bundle-Teil) in einer VM mit kleinem DOM-Ersatz pruefen
function brandJs(stored) {
  const store = new Map(stored ? [['zoe.color.v1', stored]] : [])
  const ctx = {
    localStorage: {getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v))},
    console: {error() {}},
  }
  vm.createContext(ctx)
  vm.runInContext(read('vendor/zoe-ui/src/brand.js') + ';this.api={brandFor,logo,readTheme,applyBrand,bindBrand}', ctx)
  return {api: ctx.api, store}
}
function fakeShell() {
  const img = {alt: '', attrs: {src: '/brand/zoe-de.webp'}, getAttribute(k) { return this.attrs[k] }, setAttribute(k, v) { this.attrs[k] = v }, removeAttribute(k) { delete this.attrs[k] }}
  const btns = ['white', 'black'].map((m) => ({dataset: {zoeMode: m}, attrs: {}, setAttribute(k, v) { this.attrs[k] = v }}))
  const listeners = {}
  return {
    img, btns, dataset: {},
    querySelectorAll: (s) => (s === 'img.zoe-brand' ? [img] : s === '[data-zoe-mode]' ? btns : []),
    addEventListener: (n, f) => { listeners[n] = f },
    removeEventListener: (n) => { delete listeners[n] },
    contains: () => true,
    listeners,
  }
}

test('brand.js: logo(market) nur Originalbild 60x60, Modus vor dem ersten Zeichnen, Land und Modus getrennt', () => {
  const {api, store} = brandJs('black')
  assert.equal(api.logo('FR'), '<img class="zoe-brand" width="60" height="60" src="/brand/zoe-fr-161.webp" alt="ZOE★ Star France" fetchpriority="high">')
  assert.throws(() => api.logo('XX'))
  const shell = fakeShell()
  const ctl = api.bindBrand(shell, 'DE')
  assert.equal(shell.dataset.zoeTheme, 'black') // aus zoe.color.v1
  assert.equal(shell.dataset.zoeMarket, 'DE')
  ctl.update('FR')
  assert.equal(shell.dataset.zoeMarket, 'FR')
  assert.equal(shell.dataset.zoeTheme, 'black') // Landwechsel laesst Modus stehen
  assert.equal(shell.img.attrs.src, '/brand/zoe-fr-161.webp')
  // Schalter data-zoe-mode="white"
  shell.listeners.click({target: {closest: () => shell.btns[0]}})
  assert.equal(shell.dataset.zoeTheme, 'white')
  assert.equal(store.get('zoe.color.v1'), 'white')
  assert.equal(shell.btns[0].attrs['aria-pressed'], 'true')
  assert.equal(shell.dataset.zoeMarket, 'FR')
  ctl.dispose()
  assert.equal(shell.listeners.click, undefined)
})

test('Bundles: kein generierter Stern/Schriftzug, kein altes Logo, theme.css nach dem bisherigen CSS', () => {
  for (const [p, src] of [['public/zoe-ui/zoe.js', 'vendor/zoe-ui/src/ui.js'], ['public/zoe-ui/scout-1.1.js', 'vendor/scout-1.1/src/ui.js']]) {
    const js = read(p)
    assert.ok(!js.includes('M13 0 16.8 8.6'), p + ': Stern')
    assert.ok(!js.includes('STAR AGENCY</small>'), p + ': alte Wortmarke')
    assert.ok(!js.includes('/app-icons/icon-192.png'), p + ': altes Logo')
    assert.ok(js.includes("'/brand/zoe-de-161.webp'") && js.includes("'/brand/zoe-fr-161.webp'"), p)
    // ZOE 1.5: Flaggen-Umschalter mit zugaenglichen Laendernamen
    assert.ok(js.includes(`aria-label="'+zoeFlags[m].name`) && js.includes("name:'Deutschland'") && js.includes("name:'Frankreich'"), p)
    // ZOE 1.6: Hell/Dunkel als Schalter direkt neben den Flaggen (data-appearance)
    assert.ok(js.includes('data-appearance'), p)
    const ui = read(src)
    assert.ok(ui.includes('const brandCtl=bindBrand(shell,market)'), src)
    assert.ok(ui.includes('brandCtl.update(market)') && ui.includes('brandCtl.dispose()'), src)
    // Stylesheet-Reihenfolge: ui.css -> design-1.1.css -> theme.css
    const styles = JSON.parse(js.match(/const styles=("(?:[^"\\]|\\.)*");/)[1])
    const a = styles.indexOf('ZOE 1.1 · Design-Anpassung'), b = styles.indexOf('[data-zoe-theme="black"]{--bg')
    assert.ok(a > 0 && b > a, p + ': Reihenfolge')
  }
})

test('Bundles entsprechen den Quellen', () => {
  const z = (f) => readRaw('vendor/zoe-ui/src/' + f)
  const s = (f) => readRaw('vendor/scout-1.1/src/' + f)
  const css = (u) => u + '\n' + z('design-1.1.css') + '\n' + z('theme.css')
  // ZOE 1.4: zoe.js enthaelt zusaetzlich dashboard-1.4.css (nach design-1.1.css, vor theme.css)
  // Integration 1.4: supporter.css direkt nach ui.css, supporter.js nach ui.js (Supporter 1.4)
  const zoeCss = z('ui.css') + '\n' + z('supporter.css') + '\n' + z('design-1.1.css') + '\n' + z('dashboard-1.4.css') + '\n' + z('dashboard-u7.css') /* Update 7 */ + '\n' + z('creator-detail.css') + '\n' + z('meine-creator.css') + '\n' + z('theme.css') // Meine Creator 1.4
  const zoe = '(()=>{\n"use strict";\n' + z('icons.js') + z('brand.js') + z('live-links.js') + 'const styles=' + JSON.stringify(zoeCss) + ';\n' + z('creator-detail.js') + '\n' + z('ui.js') + '\n' + z('supporter.js') + '\n' + z('meine-creator.js') + '\n})();\n'
  const scout = '(()=>{\n"use strict";\n' + s('icons.js') + z('brand.js') + z('live-links.js') + 'const styles=' + JSON.stringify(css(s('ui.css'))) + ';\n' + s('ui.js') + '\n})();\n'
  assert.equal(readRaw('public/zoe-ui/zoe.js'), zoe)
  assert.equal(readRaw('public/zoe-ui/scout-1.1.js'), scout)
})

test('Keine doppelte Leiste: auf ZOE-Seiten nur natives Ersatzmenue, das nach dem Mount verschwindet', () => {
  const src = read('components/zoe-ui/ZoeSwitch.tsx')
  // ZOE 1.5: Heute/LIVE/Scout bekommen das native Menue aus der Serverausgabe (ohne JS bedienbar)
  // R2: alle Bereiche ausser den ZOE-Oberflaechen (Heute/LIVE/Scout/Altweg) behalten die Leiste
  assert.match(src, /const own = !\["today","live","scout","legacy"\]\.includes\(active\);[\s\S]*?if \(!own\) return <ZoeNativeMenu active=\{active\} market=\{market\} \/>;/)
  assert.match(read('components/zoe-ui/ZoeSwitch.module.css'), /:global\(html\[data-zoe-ui="ready"\]\) \.bar \{\s*display: none;/)
  for (const f of ['components/zoe-ui/ZoeOverlay.tsx', 'components/scout/ZoeOverlay.tsx']) {
    assert.match(read(f), /document\.documentElement\.dataset\.zoeUi = "ready"/, f)
    assert.match(read(f), f.includes('scout/') ? /\?v=18-reload"/ /* 01+20: Scout mit Aktualisieren-Knopf */ : /\?v=58-kombi"/, f)   // R2: zoe.js neu
  }
  // Rueckwege in den ZOE-Oberflaechen
  assert.match(read('components/zoe-ui/ZoeAdmin.tsx'), /href: ZOE_CLASSIC_ADMIN/)
  assert.match(read('components/scout/ScoutPanel.tsx'), /href: ZOE_START/)
})

test('Codex-Gate: globales Aktivieren nur mit Bestaetigung, Darstellung auch am Desktop, Besitz im alten LIVE-Raster', () => {
  const ui = read('vendor/zoe-ui/src/ui.js')
  assert.ok(ui.includes("btn('confirm-active'") && ui.includes("a==='confirm-active'&&p"))
  assert.ok(!ui.includes("if(off)return btn('active'"))
  // ZOE 1.6: Menue-Eintrag heisst "Menü", Darstellung sitzt als Schalter neben den Flaggen
  assert.ok(ui.includes("btn('more',ic('Menu',20)+'Menü','navitem')"))
  assert.ok(read('vendor/scout-1.1/src/ui.js').includes("btn('more',ic('Menu',20)+'Menü','navitem')"))
  const live = read('app/portal/admin/scouting/live/actions.ts')
  const own = live.indexOf('row.decided_by !== user.id'), rpc = live.indexOf('supabase.rpc("live_decide"')
  assert.ok(own > 0 && rpc > own, 'Besitzerpruefung vor live_decide')
})

test('Rot heisst "Fuer mich ausblenden", keine globale Deaktivierung aus dem Raster', () => {
  const ui = read('vendor/zoe-ui/src/ui.js')
  assert.ok(ui.includes('für mich ausblenden'))
  assert.ok(!ui.includes('Aus Masterliste deaktivieren'))
  assert.ok(ui.includes("p.status==='taken'"))
})

test('Heute startet auf Tag, fehlende Werte als "–", "Stand fehlt" getrennt von "Niemand live"', () => {
  const ui = read('vendor/zoe-ui/src/ui.js')
  // R2: go() schreibt zusaetzlich die Adresse (Zurueck/Neuladen), Tag und Sortierung bleiben Standard
  assert.match(ui, /function go\(v,watch=false,write=true\)\{[\s\S]*?month=false;[\s\S]*?order='diamonds'/)
  // Integration 1.4: Unterscheidung jetzt in ownStatus() aus Paket 1.3
  // 1.9.3/P0-1133: strenger, auch Hintergrundfehler und teamOK=false gelten als unklar
  assert.ok(ui.includes("if(stale||bgFailed||result.teamOK===false||count==null)return 'LIVE-Stand unklar'"))
  assert.ok(ui.includes("if(count===0)return 'Gerade niemand live'"))
  assert.equal(read('app/portal/admin/zoe/heute/page.tsx').includes('start="today"') || read('app/portal/admin/zoe/heute/page.tsx').includes("start=\"today\""), true)
})
