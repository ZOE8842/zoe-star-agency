// Isolierter Erstabruf mit verzögerter Antwort, Fehler und Wiederholung.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const read=f=>fs.readFileSync('vendor/zoe-ui/src/'+f,'utf8')
const css=['ui','supporter','design-1.1','dashboard-1.4','dashboard-u7','creator-detail','meine-creator','theme'].map(n=>read(n+'.css')).join('\n')
const source=['icons','brand','live-links','creator-detail','ui','supporter','meine-creator'].map(n=>read(n+'.js')).join('\n')
;(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined})
 try {
  for(const [width,market] of [[320,'DE'],[390,'FR']]){
   const page=await browser.newPage({viewport:{width,height:700},serviceWorkers:'block'})
   page.setDefaultTimeout(3000)
   await page.route('**/*',route=>route.abort())
   await page.setContent('<!doctype html><div id="mount"></div>')
   await page.addScriptTag({content:'(()=>{"use strict";const styles='+JSON.stringify(css)+';\n'+source+'\n})();'})
   await page.evaluate(m=>{
    window.calls=[]
    window.app=ZoeUI.mount(document.querySelector('#mount'),{
     decide(){throw Error('Keine Aktion')},
     query:q=>new Promise((resolve,reject)=>calls.push({resolve,reject,market:q.market}))
    },{start:'today',market:m})
   },market)
   const open=page.locator('header [data-a="alerts"]')
   const box=page.locator('dialog[open] [data-supporter-body]')
   const link=box.locator('.supwatch')
   const retry=box.locator('[data-a="retry"]')
   await open.click()
   assert.match(await box.innerText(),/werden geladen/)
   assert.equal(await retry.count(),0)
   await link.focus()
   await page.evaluate(()=>calls[0].reject(Error('INTERN')))
   await retry.waitFor()
   assert.match(await box.innerText(),/nicht geladen/)
   assert.doesNotMatch(await box.innerText(),/INTERN|Keine Treffer/)
   assert.ok(await link.evaluate(n=>n.getRootNode().activeElement===n))
   await retry.click()
   assert.match(await box.innerText(),/werden geladen/)
   assert.equal(await retry.count(),0)
   assert.deepEqual(await page.evaluate(()=>calls.map(c=>c.market)),[market,market])
   await link.focus()
   await page.evaluate(()=>calls[1].resolve({total:0,items:[],summary:{asOf:'12:00'},feedOK:true,
    counts:{live:0,own:0,watch:0,pruefung:0},alertState:{state:'aktiv',roomWs:'ok',gifts:0,visits:0},alerts:[]}))
   assert.doesNotMatch(await box.innerText(),/werden geladen|nicht geladen/)
   assert.ok(await link.evaluate(n=>n.getRootNode().activeElement===n))
   await page.keyboard.press('Escape')
   assert.ok(await open.evaluate(n=>n.getRootNode().activeElement===n))
   await page.close()
   console.log(width,market,'OK')
  }
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1})
