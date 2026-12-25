/* Direkter Quelltest: isoliertes Chromium, erfundene Daten, keine Netzverbindung. */
const test=require('node:test')
const assert=require('node:assert/strict')
const {chromium}=require('playwright')
const fs=require('node:fs')
const read=name=>fs.readFileSync(__dirname+'/../vendor/zoe-ui/src/'+name+'.js','utf8')
const source=['icons','brand','live-links','creator-detail','ui','supporter','meine-creator'].map(read).join('\n')
async function dashboard(t,focus){
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM || undefined})
  t.after(()=>browser.close())
  const page=await browser.newPage({serviceWorkers:'block'})
  page.setDefaultTimeout(2500)
  await page.route('**/*',route=>route.abort())
  await page.setContent('<div id="mount"></div>')
  await page.addScriptTag({content:'(()=>{"use strict";const styles="";\n'+source+'\n})();'})
  await page.evaluate(focus=>{
    const store=new Map()
    Object.defineProperty(window,'localStorage',{value:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},configurable:true})
    window.h={day:'2026-12-25',viewer:'demo',focus,extras:{state:'not_connected'},leads:{state:'ok',total:1}}
    window.ui=ZoeUI.mount(document.querySelector('#mount'),{
      query:async()=>({total:0,items:[],summary:{asOf:'10:00'},counts:{own:0,live:0},heute:structuredClone(h)}),
      decide(){throw Error('Keine Schreibaktion')},
      leads:async()=>({ok:true,page:0,total:1,pageSize:50,items:[{handle:'probe'}]})
    },{start:'today',market:'DE'})
  },focus)
  await page.locator('#u7-fokus').waitFor()
  return page
}

test('Tag/Monat melden den aktiven Zeitraum und behalten Fokus',async t=>{
  const page=await dashboard(t,[])
  for(const a of ['day','month','day']){
    const b=page.locator('[data-a='+a+']').first()
    await b.focus()
    await page.keyboard.press('Enter')
    assert.equal(await page.locator('.switch [aria-pressed=true]').getAttribute('data-a'),a)
    assert.equal(await page.locator('.switch [aria-pressed=false]').count(),1)
    assert.ok(await b.evaluate(el=>el.matches(':focus')))
  }
})

test('Dialogname folgt auch dem Wechsel Liste, Detail, Liste und Menü',async t=>{
  const page=await dashboard(t,[])
  const named=name=>page.getByRole('dialog',{name,exact:true}).waitFor()
  await page.locator('[data-a=leads]').first().click()
  await named('Zur Überprüfung')
  await page.locator('dialog [data-a=lead]').click()
  await named('@probe')
  await page.keyboard.press('Enter')
  await named('Zur Überprüfung')
  await page.keyboard.press('Escape')
  await page.locator('[data-a=more]').first().click()
  await named('Menü')
})
