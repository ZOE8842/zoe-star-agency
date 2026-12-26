// node tests/supporter-listenrueckweg.cjs · isolierte Navigation mit Testdaten, kein Backend
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const read=f=>fs.readFileSync('vendor/zoe-ui/src/'+f,'utf8')
const css=['ui','supporter','design-1.1','dashboard-1.4','dashboard-u7','creator-detail','meine-creator','theme'].map(n=>read(n+'.css')).join('\n')
const source=['icons','brand','live-links','creator-detail','ui','supporter','meine-creator'].map(n=>read(n+'.js')).join('\n')
const home='https://local.invalid/portal/admin/zoe/heute'
const list='/portal/admin/scouting'
const card='#body a[href$="#supporter-watchlist"]'
const hints='header [data-a="alerts"]'
const active=el=>el===el.getRootNode().activeElement
;(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined})
 try {
  for(const width of [320,390]){
   const page=await browser.newPage({viewport:{width,height:700},serviceWorkers:'block'})
   page.setDefaultTimeout(4000)
   await page.route('**/*',route=>{
    const url=new URL(route.request().url())
    if(url.origin!=='https://local.invalid'||!route.request().isNavigationRequest())return route.abort()
    const html=url.pathname===list?'<a id="return" href="'+home+'">Dashboard</a>':'<div id="mount"></div>'
    return route.fulfill({contentType:'text/html',body:'<!doctype html><style>body{margin:0}</style>'+html})
   })
   async function mount(market='DE'){
    await page.addScriptTag({content:'(()=>{"use strict";const styles='+JSON.stringify(css)+';\n'+source+'\n})();'})
    await page.evaluate(m=>{window.app=ZoeUI.mount(document.querySelector('#mount'),{
     decide(){throw Error('Keine Aktionen')},
     query:async()=>({total:0,items:[],summary:{asOf:'12:00'},feedOK:true,
       counts:{live:0,own:0,watch:0,pruefung:0},alerts:[]})
    },{start:'today',market:m})},market)
    await page.locator(card).waitFor()
   }
   await page.goto(home)
   await mount()
   await page.locator(card).click()
   await page.locator('#return').click()
   await mount()
   assert.ok(await page.locator(card).evaluate(active),'Fokus auf Dashboard-Link')
   assert.ok(await page.locator(card).evaluate(el=>el.getBoundingClientRect().top>0&&el.getBoundingClientRect().bottom<innerHeight))
   await page.locator(hints).click()
   await page.locator('dialog .supwatch').click()
   await page.locator('#return').waitFor()
   await page.goBack()
   await mount()
   assert.ok(await page.locator('dialog .supwatch').evaluate(active),'Dialog und Fokus nach Browser-Zurück')
   await page.keyboard.press('Escape')
   assert.ok(await page.locator(hints).evaluate(active),'Escape zurück zum Auslöser')
   await page.reload()
   await mount()
   assert.equal(await page.locator('dialog[open]').count(),0,'Rückkehr nur einmal')
   const row=page.locator('#body [data-a="alerts"]')
   await row.click()
   await page.locator('dialog .supwatch').click()
   await page.locator('#return').click()
   await mount()
   await page.locator('dialog .supwatch').waitFor()
   await page.keyboard.press('Escape')
   assert.ok(await row.evaluate(active),'Escape zurück zur Hinweiszeile')
   await page.locator(hints).click()
   await page.locator('dialog .supwatch').click()
   await page.locator('#return').click()
   await mount('FR')
   assert.equal(await page.locator('dialog[open]').count(),0,'Kein Übertrag zum anderen Markt')
   console.log(width,'OK')
   await page.close()
  }
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1})
