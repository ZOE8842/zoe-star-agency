// Local bundle only. All requests are intercepted.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
async function run(b,width){
 const page=await b.newPage({viewport:{width,height:820},hasTouch:width<500,isMobile:width<500})
 page.setDefaultTimeout(3500)
 const errors=[]
 page.on('pageerror',e=>errors.push(String(e)))
 await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><div id="mount"></div>'}))
 await page.goto('https://www.zoe-star.de/portal/admin/zoe/heute')
 async function mount(){
  await page.addScriptTag({path:'public/zoe-ui/zoe.js'})
  await page.evaluate(()=>{
   document.cookie='zoe_admin_region=FR; Path=/portal/admin'
   sessionStorage.setItem('zoe:market','DE')
   const api={demo:false,query:async({market,view})=>{
     window.seen=market+' '+view
     return {items:[],total:0,feedOK:false,teamOK:false,counts:{watch:45,own:null,live:0,master:0,mine:0,hidden:0,off:0},diagnose:{coverage:{masterTotal:23998}},summary:{asOf:'10:00'},notice:'Datenquelle'}
   },decide:async()=>{throw Error('unexpected write')}}
   window.app=ZoeUI.mount(document.querySelector('#mount'),api,{start:'today',market:'DE',links:['Finanzen','Events','Rangliste','Akademie','Weitere'].map((label,i)=>({label,href:'/test/'+i}))})
  })
 }
 await mount()
 await page.getByText('LIVE-Stand unklar · Hinweise ansehen',{exact:true}).waitFor()
 assert.equal(await page.evaluate(()=>window.seen),'FR today')
 assert.doesNotMatch(await page.locator('#body').innerText(),/0 freie LIVE-Profile/)
 const click=a=>page.locator('[data-a="'+a+'"]:visible').first().click()
 // Ausfall im FR-Feed: Zugang bleibt ohne Signalpunkt, kein irreführender LIVE-Link.
 const entry=page.locator('header [data-a="alerts"]')
 await entry.waitFor()
 assert.equal(await entry.isEnabled(),true)
 assert.ok(await entry.evaluate(el=>!el.classList.contains('dot') && el.getBoundingClientRect().right<=innerWidth))
 await entry.click()
 const panel=page.locator('[data-supporter-body]')
 assert.match(await panel.innerText(),/Stand veraltet/)
 assert.match(await panel.innerText(),/Öffnet die Scouting-Verwaltung/)
 assert.equal(await panel.locator('a').getAttribute('href'),'/portal/admin/scouting#supporter-watchlist')
 await page.locator('dialog [data-a=close]').click()
 await click('more')
 assert.equal(await page.locator('dialog a').count(),5)
 assert.equal(await page.locator('dialog [data-a=go-push]').count(),0)
 // Seit 7.1.6 gibt es die Masterliste nur noch als Altlink auf LIVE-Scouting.
 assert.equal(await page.locator('dialog [data-a=go-master]').count(),0)
 await page.locator('dialog [data-a=go-live]').click()
 const check=async()=>{
   await page.waitForFunction(()=>window.seen==='FR live')
   assert.doesNotMatch(await page.locator('#body').innerText(),/Aktive Masterliste/)
   assert.match(await page.title(),/LIVE-Scouting · FR/)
   assert.match(page.url(),/#zoe-live$/)
 }
 await check()
 await page.goBack()
 await page.getByText('LIVE-Stand unklar · Hinweise ansehen',{exact:true}).waitFor()
 assert.match(await page.title(),/Dashboard · FR/)
 await page.goForward()
 await check()
 await page.reload()
 await mount()
 await check()
 await page.evaluate(()=>history.replaceState(null,'','#zoe-master'))
 await page.reload()
 await mount()
 await page.waitForFunction(()=>window.seen==='FR live')
 assert.match(await page.title(),/LIVE-Scouting · FR/)
 await click('go-own')
 await page.getByText('Jetzt LIVE',{exact:true}).first().waitFor()
 assert.match(await page.title(),/Meine Creator · FR/)
 await click('market-DE')
 await page.waitForFunction(()=>window.seen==='DE today')
 assert.deepEqual(errors,[])
 await page.close()
 console.log('OK navigation',width)
}
;(async()=>{const b=await chromium.launch({executablePath:process.env.CHROMIUM||undefined});try{await Promise.all([320,375,390,1440].map(w=>run(b,w)))}finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1})
