// node tests/paket101-fokus-name.cjs · Playwright, nur lokale Quellen und Testdaten (Paket 101 L1, L2)
// L1: Fokusrahmen der Dashboard-Zeilen ganz sichtbar (nicht von .rows overflow:hidden abgeschnitten), kein waagerechtes Scrollen
// L2: neue Supporter-Hinweise im zugänglichen Namen des Kopf-Knopfs
const {chromium} = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const z = f => fs.readFileSync('vendor/zoe-ui/src/' + f, 'utf8')
// gleiche Reihenfolge wie vendor/zoe-ui/build.cjs (siehe tests/zoe-update-11.test.mjs)
const css = ['ui.css','supporter.css','design-1.1.css','dashboard-1.4.css','dashboard-u7.css','creator-detail.css','meine-creator.css','theme.css'].map(z).join('\n')
const source = ['icons','brand','live-links'].map(n => z(n + '.js')).join('') + 'const styles=' + JSON.stringify(css) + ';\n' +
  ['creator-detail','ui','supporter','meine-creator'].map(n => z(n + '.js')).join('\n')
const OUT = process.env.ZOE_BILDER || ''

;(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM || undefined})
  try {
    for (const width of [320, 390]) {
      const page = await browser.newPage({viewport:{width,height:800},serviceWorkers:'block'})
      page.setDefaultTimeout(4000)
      await page.route('**/*', route => route.request().isNavigationRequest()
        ? route.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0"><div id="mount"></div>'})
        : route.abort())
      await page.goto('https://local.invalid/')
      await page.addScriptTag({content:'(()=>{"use strict";\n' + source + '\n})();'})
      await page.evaluate(() => {
        window.app = ZoeUI.mount(document.querySelector('#mount'), {
          decide(){throw Error('Keine Schreibaktion erlaubt')},
          query:async()=>({total:0,items:[],summary:{asOf:'12:00'},feedOK:true,feedState:'ok',
            counts:{live:3,own:0,watch:1,pruefung:0},alertState:{state:'aktiv',roomWs:'ok'},supportState:'ok',
            alerts:[{creatorId:'a1',handle:'probe_a',supporter:'Test',giftName:'Rose',count:2,at:100000}]}),
        }, {start:'today', market:'DE'})
      })
      // L2: zugänglicher Name mit Zustand
      await page.getByRole('button', {name:'Supporter-Hinweise · neue Treffer', exact:true}).waitFor()
      // L1: jede Zeile der Scouting-Liste per Tastatur fokussieren und Rahmen gegen den Ausschnitt von .rows prüfen
      const lines = page.locator('#u7-scout .rows > .line')
      const n = await lines.count()
      assert.ok(n >= 3, 'Zeilen im Scouting-Abschnitt: ' + n)
      await page.locator('#u7-scout').scrollIntoViewIfNeeded()
      await page.keyboard.press('Tab') // Tastatur-Modus, damit :focus-visible gilt
      for (let i = 0; i < n; i++) {
        const r = await lines.nth(i).evaluate(el => {
          el.focus()
          const s = getComputedStyle(el), rows = el.parentElement.getBoundingClientRect(), b = el.getBoundingClientRect()
          const w = parseFloat(s.outlineWidth), off = parseFloat(s.outlineOffset)
          // Rahmenkante = Elementkante + Abstand + Breite (bei negativem Abstand nach innen)
          const ext = Math.max(0, off + w)
          return {fv: el.matches(':focus-visible'), style: s.outlineStyle, w, off,
            l: b.left - ext, r: b.right + ext, t: b.top - ext, btm: b.bottom + ext,
            rl: rows.left, rr: rows.right, rt: rows.top, rb: rows.bottom,
            sw: document.documentElement.scrollWidth, vw: innerWidth}
        })
        assert.ok(r.fv && r.style === 'solid' && r.w >= 2, width + ' px Zeile ' + i + ': Fokusrahmen sichtbar ' + JSON.stringify(r))
        assert.ok(r.l >= r.rl - 0.5 && r.r <= r.rr + 0.5 && r.t >= r.rt - 0.5 && r.btm <= r.rb + 0.5,
          width + ' px Zeile ' + i + ': Rahmen innerhalb des Ausschnitts ' + JSON.stringify(r))
        assert.ok(r.sw <= r.vw, width + ' px: kein waagerechtes Scrollen (' + r.sw + ' > ' + r.vw + ')')
        if (OUT && i === 1) await page.screenshot({path: OUT + '/dash_link_fokus_' + width + '.png'})
      }
      await page.close()
      console.log('OK ' + width + ' px: ' + n + ' Zeilen mit ganz sichtbarem Fokusrahmen, Name mit neuen Treffern')
    }
  } finally { await browser.close() }
})().catch(err => {console.error(err); process.exitCode = 1})
