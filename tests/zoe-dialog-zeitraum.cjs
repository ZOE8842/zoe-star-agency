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

test('Dynamische Aufgaben bleiben einzeln einblendbar und kommen bei neuer Lieferung gleicher Anzahl wieder',async t=>{
  const task={key:'events',title:'Termin',due:'Heute',value:1,unit:'Event'}
  const page=await dashboard(t,[task,{...task,title:'Zweiter Termin'}])
  const focus=page.locator('#u7-fokus')
  const hide=i=>focus.locator('[data-a=fokus-hide][data-i="'+i+'"]')
  const restore=i=>focus.locator('[data-a=fokus-restore][data-i="'+i+'"]')
  await hide(0).click()
  assert.equal(await hide(1).count(),1)
  await hide(1).click()
  assert.doesNotMatch(await focus.innerText(),/erledigt|nichts fällig/i)
  assert.ok(await restore(1).evaluate(el=>el.matches(':focus')))
  await restore(1).click()
  assert.ok(await hide(1).evaluate(el=>el.matches(':focus')))
  await page.evaluate(()=>ui.refresh())
  await hide(0).waitFor()
  assert.equal(await restore(0).count(),0)
  assert.equal(await hide(1).count(),1)
})

test('Nur feste Erinnerungen gelten für heute je Konto und Markt, Wiederherstellen bleibt wirksam',async t=>{
  const page=await dashboard(t,[{key:'yang',title:'Liste',due:'Montag',value:null}])
  const hide=page.locator('[data-a=fokus-hide]')
  const restore=page.locator('[data-a=fokus-restore]')
  const refresh=async changes=>page.evaluate(async x=>{
    Object.assign(h,x)
    ui.refresh()
    await new Promise(resolve=>setTimeout(resolve,0))
  },changes)
  assert.equal(await hide.innerText(),'Heute ausblenden')
  await hide.click()
  await refresh({})
  await restore.waitFor()
  await refresh({viewer:'zweites-konto'})
  await hide.waitFor()
  await refresh({viewer:'demo',day:'2026-12-26'})
  await hide.waitFor()
  await refresh({day:'2026-12-25'})
  await restore.waitFor()
  await page.locator('[data-a=market-FR]').first().click()
  await hide.waitFor()
  await page.locator('[data-a=market-DE]').first().click()
  await restore.click()
  await refresh({})
  await hide.waitFor()
  await page.evaluate(()=>{localStorage.setItem=()=>{throw Error('kein Speicher')}})
  await hide.click()
  assert.equal(await restore.count(),0)
  assert.match(await page.locator('.toast').innerText(),/Nicht geändert/)
})
