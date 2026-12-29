// ZOE 1.5 · Mobil zuerst: Menue vor dem Datenabruf und bei Ausfall, Burger links oben, Logo -> Dashboard
// Aufruf aus dem Projektstamm: node --test tests/zoe-mobil-15.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
// Integration 1.4: Zeilenenden vereinheitlichen (Windows-Checkout mit CRLF)
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replaceAll(String.fromCharCode(13) + String.fromCharCode(10), String.fromCharCode(10))

test('zoe.js: Kopf und Menue vor dem ersten Abruf und im Fehlerfall', () => {
  const ui = read('vendor/zoe-ui/src/ui.js')
  assert.ok(ui.includes('const c=result?.counts||{};'))
  assert.match(ui, /header\(\);\$\('#body'\)\.innerHTML='<p class="loading" role="status">Daten werden geladen …<\/p>';\n refresh\(\);/)
  // 1.6.1: Fehlerzweig über resetView(), das header() zeichnet
  assert.match(ui, /else resetView\(\);\s*\$\('#body'\)\.innerHTML='<p>'/)
  assert.match(ui, /function resetView\(\)\{[\s\S]*?header\(\)/)
})

test('zoe.js: Burger links oben öffnet das volle Menue, Logo führt zum Dashboard (Umsetzung 1.6)', () => {
  const ui = read('vendor/zoe-ui/src/ui.js')
  assert.ok(ui.includes("$('header').innerHTML=`${icon('more','Menu','Menü öffnen','menu-open',22)}${brand()}"))
  assert.ok(ui.includes("if(a==='menu'||a==='more'){"))
  assert.ok(ui.includes("line('go-today','LayoutDashboard','Dashboard'"))
  assert.match(read('vendor/zoe-ui/src/brand.js'), /data-a="go-today"/)
})

test('scout-1.1.js: Menue bleibt bei Ausfall, Kopf vor dem Abruf', () => {
  const ui = read('vendor/scout-1.1/src/ui.js')
  assert.ok(ui.includes('const c=result?.counts||{};'))
  assert.ok(!ui.includes("$('aside').innerHTML='';$('header').innerHTML='';$('nav').innerHTML='';"))
  assert.match(ui, /header\(\);\/\* ZOE-1\.5 M1: Menü vor dem Datenabruf \*\/\n refresh\(\);/)
})

test('Version 15m an beiden Browserdateien (und Scout)', () => {
  assert.match(read('components/zoe-ui/ZoeOverlay.tsx'), /src="\/zoe-ui\/zoe\.js\?v=scout-profilstand-r2-2912"/ /* R2 + 03/21: neues Bundle */)
  assert.match(read('components/planung/ZoePlanung.tsx'), /src="\/zoe-plan\/zoe-plan\.js\?v=163-design"/)
  assert.match(read('components/scout/ZoeOverlay.tsx'), /src="\/zoe-ui\/scout-1\.1\.js\?v=25-profil"/)
})

test('Tempo: Freigabe und Datenabruf parallel, Ergebnis ohne Freigabe verworfen', () => {
  const a = read('app/portal/admin/zoe/actions.ts')
  assert.match(a, /const \[allowed, out\] = await Promise\.all\(\[\n\s*hasLiveAccess\(supabase\),/)
  assert.match(a, /if \(!allowed\) return \{ ok: false, message: NO_ACCESS \};/)
  assert.match(read('lib/zoe-ui/server.ts'), /\.select\("scraped_at,chart,chart_month"\)/)
})

test('Tempo 2: erste Daten mit der Seite, nur nach Rolle und Freigabe, einmal verwendet', () => {
  const page = read('app/portal/admin/zoe/ZoeAdminPage.tsx')
  assert.match(page, /const \[, allowed, first\] = await Promise\.all\(\[\n\s*requireAdmin\(\),\n\s*liveAccessForRequest\(\),\n\s*zoeQueryData\(/)
  assert.ok(page.indexOf('if (!allowed)') < page.indexOf('initial={initial}'))
  const adm = read('components/zoe-ui/ZoeAdmin.tsx')
  assert.match(adm, /const pre = pending;\n\s*pending = null;/)
  assert.match(adm, /Date\.now\(\) - pre\.at < INITIAL_MAX_AGE_MS && Date\.now\(\) - born < INITIAL_MAX_AGE_MS && sameRequest\(pre\.req, input\)/)
})

test('Klassischer Admin: geschlossenes Mobil-Menue erzeugt keine Ueberbreite', () => {
  const drawer = read('components/MobileNavDrawer.tsx')
  assert.match(drawer, /<div className="fixed top-0 left-0 z-\[9999\] h-\[100dvh\] w-full overflow-hidden pointer-events-none">/)
  assert.match(drawer, /fixed top-0 left-0 w-full h-\[100dvh\] z-\[9998\]/)
})

test('1.6.3: Leiste von Admin/Planung/Akademie/Finanzen mit Länderlogo -> Dashboard und Mond/Sonne', () => {
  const sw = read('components/zoe-ui/ZoeSwitch.tsx')
  assert.match(sw, /<a href=\{ZOE_START\} aria-label=\{\(brand\?\.alt \?\? "ZOE★"\) \+ " · zum Dashboard"\}/)
  assert.match(sw, /document\.documentElement\.dataset\.zoeTheme = dark \? "black" : "white";/)
  assert.match(sw, /aria-label="Dunkelmodus"/)
  // bis das Land feststeht leerer Platz statt falscher Marke
  assert.match(sw, /brand \? \([\s\S]*?\) : \([\s\S]*?logoEmpty/)
})

test('1.6.3: Inhalt von Akademie, Finanzen, Planung folgt Hell/Dunkel', () => {
  for (const p of ['app/portal/admin/akademie/page.tsx', 'app/portal/admin/finanzen/page.tsx', 'app/portal/admin/planung/page.tsx'])
    assert.match(read(p), /data-zoe-surface=""/, p)
  const css = read('styles/globals.css')
  assert.match(css, /html\[data-zoe-theme="black"\] \[data-zoe-surface\]/)
  assert.match(read('components/planung/ZoePlanung.tsx'), /data-zoe-theme=\{theme\}/)
  assert.match(read('vendor/zoe-planung-1.0/src/ui.css'), /:host\(\[data-zoe-theme="black"\]\) \.page\{background:#0c0c10/)
})

test('1.6.3: Planung bei FR ohne DE-Logo, mit Hinweis; kein generierter Schriftzug', () => {
  const page = read('app/portal/admin/planung/page.tsx')
  // B3: bei FR endet die Seite vor jedem Datenabruf mit dem Hinweis (kein Umweg in die DE-Runde)
  const fr = page.indexOf('get("zoe_admin_region")?.value === "FR"')
  assert.ok(fr > 0 && fr < page.indexOf('loadWeekOverview(') && fr < page.indexOf('<PlanungClient'))
  assert.match(page, /Push-Planung nur für Deutschland/)
  assert.ok(!read('vendor/zoe-planung-1.0/src/view.js').includes("ZOE<span>✦</span>"))
  assert.match(read('components/planung/PlanungStart.tsx'), /\{fr === null \? <span aria-hidden[^}]*\}\} \/> : fr \? <strong role="status">Push nur für Deutschland<\/strong>/)
})
