// Reale Tab-, Enter- und Escape-Aktionen an lokalen Testdaten, ohne Netz oder Schreibaktionen.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const read=name=>fs.readFileSync('vendor/zoe-ui/src/'+name+'.js','utf8')
const source=['icons','brand','live-links','creator-detail','ui','supporter','meine-creator'].map(read).join('\n')
;(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM || undefined})
 try {
  const page=await browser.newPage({serviceWorkers:'block'})
  page.setDefaultTimeout(2500)
  const errors=[]
  page.on('pageerror',err=>errors.push(err.message))
  await page.route('**/*',route=>route.abort())
  await page.setContent('<div id="mount"></div>')
  await page.addScriptTag({content:'(()=>{"use strict";const styles="";\n'+source+'\n})();'})
  await page.evaluate(()=>{
    window.ids=['a','b']
    window.app=ZoeUI.mount(document.querySelector('#mount'),{
      decide(){throw Error('Keine Schreibaktion erlaubt')},
      query:async({market,view})=>{
        const items=view==='live'?ids.map(id=>({id,market,handle:'test_'+id,eligible:'free',status:'active',
          session:1000,version:1,live:true,diamonds:42,minutes:20,own:false})):[]
        return {total:items.length,items,summary:{asOf:'10:00'},counts:{live:items.length,own:0,watch:0},feedOK:true}
      }
    },{start:'live',market:'DE'})
  })
  const focus=selector=>page.locator(selector).focus()
  const check=async selector=>assert.equal(await page.evaluate(s=>document.querySelector('#mount').shadowRoot.activeElement?.matches(s),selector),true,selector)
  const refresh=async ids=>page.evaluate(async ids=>{
    if(ids)window.ids=ids
    app.refresh()
    await new Promise(resolve=>setTimeout(resolve,0))
  },ids)
  const b='.scout-row[data-id=b]'
  await focus(b)
  await refresh(['b','a'])
  await check(b)
  assert.equal(await page.getByRole('listitem').getByRole('button',{name:'Details @test_b'}).count(),1)
  await page.keyboard.press('Enter')
  await page.locator('dialog[open]').waitFor()
  await focus('dialog [data-a=mine]')
  await refresh()
  await check('dialog [data-a=mine]')
  await page.keyboard.press('Escape')
  await check(b)
  await page.keyboard.press('Space')
  await page.locator('dialog[open]').waitFor()
  await refresh(['a'])
  await check('#find')
  for(const s of ['aside [data-a=go-own]','header [data-a=market-FR]','nav [data-a=go-live]']){
    await focus(s)
    await refresh()
    await check(s)
  }
  await page.locator('aside .navitem[data-a=go-today]').click()
  await focus('#body [data-a=month]')
  await refresh()
  await check('#body [data-a=month]')
  assert.deepEqual(errors,[])
  console.log('Fokus, Scouting-Rollen, Profil, Rückkehr, Listenwechsel, Navigation und Dashboard bestanden')
 } finally {await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1})
