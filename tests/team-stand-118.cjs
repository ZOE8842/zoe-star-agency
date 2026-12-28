// node tests/team-stand-118.cjs · Playwright, nur lokale Quellen und Testdaten (Paket 118)
// Kachel "Jetzt LIVE": Zeilen je Markt sichtbar, kein waagerechtes Scrollen bei 320 und 390 px.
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
      const page = await browser.newPage({viewport:{width,height:900},serviceWorkers:'block'})
      page.setDefaultTimeout(4000)
      await page.route('**/*', route => route.request().isNavigationRequest()
        ? route.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0"><div id="mount"></div>'})
        : route.abort())
      await page.goto('https://local.invalid/')
      await page.addScriptTag({content:'(()=>{"use strict";\n' + source + '\n})();'})
      await page.evaluate(() => {
        const now = Date.now()
        window.app = ZoeUI.mount(document.querySelector('#mount'), {
          decide(){throw Error('Keine Schreibaktion erlaubt')},
          query:async()=>({total:0,items:[],summary:{asOf:'12:00'},feedOK:true,teamOK:false,teamAsOf:'00:48',
            counts:{live:0,own:null,watch:0,pruefung:0},alerts:[],
            teamStand:[{market:'DE',at:now-42*60000,ageMin:42,state:'unvollstaendig'},{market:'FR',at:now-60000,ageMin:1,state:'ok'}]}),
        }, {start:'today', market:'DE'})
      })
      const box = page.locator('#u7-live .u7-teamstand')
      await box.waitFor()
      const text = await box.innerText()
      assert.match(text, /DE: letzter gültiger Stand \d\d:\d\d · vor 42 Min\. · seitdem nicht vollständig lesbar/)
      assert.match(text, /FR: vollständiger Stand \d\d:\d\d · vor 1 Min\./)
      const m = await page.evaluate(() => ({sw: document.documentElement.scrollWidth, vw: innerWidth}))
      assert.ok(m.sw <= m.vw, width + ' px: kein waagerechtes Scrollen ' + JSON.stringify(m))
      // Zeilen bleiben innerhalb des Abschnitts (Umbruch statt Überlauf)
      const over = await box.evaluate(el => { const s = el.closest('section').getBoundingClientRect(); return [...el.children].some(p => { const r = p.getBoundingClientRect(); return r.left < s.left - 0.5 || r.right > s.right + 0.5 }) })
      assert.equal(over, false, width + ' px: Zeilen innerhalb des Abschnitts')
      if (OUT) await page.locator('#u7-live').screenshot({path: OUT + '/jetzt_live_teamstand_' + width + '.png'})
      await page.close()
      console.log('OK ' + width + ' px: Team-LIVE-Stand je Markt sichtbar, kein waagerechtes Scrollen')
    }
  } finally { await browser.close() }
})().catch(err => {console.error(err); process.exitCode = 1})
