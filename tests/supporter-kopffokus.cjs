// node tests/supporter-kopffokus.cjs · nur lokale Testdaten, kein Backend
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const read=f=>fs.readFileSync('vendor/zoe-ui/src/'+f,'utf8')
const css=['ui','supporter','design-1.1','dashboard-1.4','dashboard-u7','creator-detail','meine-creator','theme'].map(n=>read(n+'.css')).join('\n')
const source=['icons','brand','live-links','creator-detail','ui','supporter','meine-creator'].map(n=>read(n+'.js')).join('\n')
const active=el=>el===el.getRootNode().activeElement
;(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined})
 try {
  for(const width of [320,390,1280]){
   const page=await browser.newPage({viewport:{width,height:700},serviceWorkers:'block'})
   page.setDefaultTimeout(4000)
   await page.route('**/*',route=>route.abort())
   await page.setContent('<!doctype html><style>body{margin:0}</style><div id="mount"></div>')
   await page.addScriptTag({content:'(()=>{"use strict";const styles='+JSON.stringify(css)+';\n'+source+'\n})();'})
   await page.evaluate(()=>{
    window.hit=false
    window.app=ZoeUI.mount(document.querySelector('#mount'),{
     decide(){throw Error('Keine Aktionen')},
     query:async()=>({total:0,items:[],summary:{asOf:'12:00'},feedOK:!window.offline,
      counts:{live:0,own:0,watch:0,pruefung:0},alertState:{state:'aktiv',roomWs:'ok',gifts:0,visits:0},
      alerts:window.hit?[{handle:'test',creatorId:'test',supporter:'A',count:1,giftName:'Test',at:Date.now()}]:[]})
    },{start:'today',market:'DE'})
   })
   const button=page.locator('header [data-a="alerts"]')
   const update=async hit=>{
    await page.evaluate(h=>{window.hit=h;window.app.refresh()},hit)
    await page.locator('header [data-a="alerts"][aria-label="Supporter-Hinweise'+(hit?' · neue Treffer':'')+'"]').waitFor()
   }
   await page.locator('header [aria-label="Supporter-Hinweise"]').waitFor()
   await button.focus()
   await update(true)
   assert.ok(await button.evaluate(active),'Beim ersten Treffer bleibt der Fokus auf der Kopftaste')
   await page.keyboard.press('Enter')
   await page.locator('dialog .supwatch').focus()
   await update(false)
   assert.ok(await page.locator('dialog .supwatch').evaluate(active),'Bei offenem Dialog bleibt der Link fokussiert')
   await page.keyboard.press('Escape')
   await page.locator('dialog[open]').waitFor({state:'hidden'})
   assert.ok(await button.evaluate(active),'Nach Wegfall des Treffers führt Escape zur Kopftaste')
   await update(true)
   await update(false)
   assert.ok(await button.evaluate(active),'Der letzte Treffer entfällt bei geschlossener Ansicht')
   await page.evaluate(()=>{window.offline=true;window.app.refresh()})
   await page.locator('header [aria-label="Supporter-Hinweise · LIVE-Stand unklar"]').waitFor()
   assert.ok(await button.evaluate(active),'Auch bei fehlendem Feed bleibt die Taste fokussiert')
   await page.evaluate(()=>{window.offline=false})
   await update(false)
   assert.ok(await button.evaluate(active),'Fokus nach Rückkehr des Feeds')
   await page.close()
   console.log(width,'OK')
  }
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1})
