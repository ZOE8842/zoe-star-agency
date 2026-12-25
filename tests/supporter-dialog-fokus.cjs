// node tests/supporter-dialog-fokus.cjs · Playwright, nur lokale Quellen und Testdaten
const {chromium} = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const read = name => fs.readFileSync('vendor/zoe-ui/src/' + name + '.js', 'utf8')
const source = ['icons','brand','live-links','creator-detail','ui','supporter','meine-creator'].map(read).join('\n')

;(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM || undefined})
  try {
    const page = await browser.newPage({serviceWorkers:'block'})
    page.setDefaultTimeout(4000)
    await page.route('**/*', route => route.request().isNavigationRequest()
      ? route.fulfill({contentType:'text/html',body:'<!doctype html><div id="mount"></div>'})
      : route.abort())
    await page.goto('https://local.invalid/')
    await page.addScriptTag({content:'(()=>{"use strict";const styles="";\n'+source+'\n})();'})
    await page.evaluate(() => {
      let n=0
      window.gift='Rose'
      window.app=ZoeUI.mount(document.querySelector('#mount'),{
        decide(){throw Error('Keine Schreibaktion erlaubt')},
        query:async()=>({total:0,items:[],summary:{asOf:'12:00'},feedOK:true,notice:'Stand '+(++n),
          counts:{live:1,own:0,watch:1,pruefung:0},
          alerts:[{creatorId:'a1',handle:'probe_a',supporter:"O'Neil & Co",giftName:window.gift,count:2,at:100000}]}),
      },{start:'live',market:'DE'})
    })
    const open=page.locator('header [data-a=alerts]')
    const body=page.locator('[data-supporter-body]')
    const button=body.locator('[data-a=showwatch]')
    await open.click()
    assert.match(await body.innerHTML(),/O'Neil &amp; Co/)
    await page.locator('dialog [data-a=close]').focus()
    await page.keyboard.press('Tab')
    const first=await button.elementHandle()
    const focused=el=>el.isConnected && el.getRootNode().activeElement===el
    assert.ok(await first.evaluate(focused),'Tab fokussiert Treffer ansehen')
    await page.evaluate(()=>window.app.refresh())
    await page.locator('#notice').filter({hasText:'Stand 2'}).waitFor()
    assert.ok(await first.evaluate(focused),'Identischer Abruf erhält Knoten und Tastaturfokus')
    await page.evaluate(()=>{window.gift='Stern';window.app.refresh()})
    await body.filter({hasText:'Stern'}).waitFor()
    assert.doesNotMatch(await body.textContent(),/Rose/)
    await page.locator('dialog [data-a=close]').click()
    await open.click()
    await body.filter({hasText:'Stern'}).waitFor()
    console.log('OK Supporter-Hinweise: Fokus, geänderte Daten und erneutes Öffnen')
  } finally { await browser.close() }
})().catch(err=>{console.error(err);process.exitCode=1})
