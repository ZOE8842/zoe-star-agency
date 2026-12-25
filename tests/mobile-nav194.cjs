// Build with node vendor/zoe-ui/build.cjs then run CHROMIUM=/path/to/chromium node tests/mobile-nav194.cjs
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const path=require('node:path')
function mount(){
 const api={demo:false,query:async({market,view,offset,limit})=>{
  const items=Array.from({length:31},(_,i)=>({id:'c'+i,handle:'account_'+i,market,own:false,live:true,hidden:false,eligible:'free',status:'active',diamonds:60000,minutes:20,eyes:1234,liveUrl:'https://www.tiktok.com/@account_'+i+'/live'}))
  return {items:items.slice(offset,offset+limit),total:items.length,counts:{own:3,live:31,master:23998,watch:123,hidden:2025,mine:6,off:22},summary:{asOf:'10:00'},feedOK:true}
 },decide:async()=>{throw Error('unexpected write')}}
 window.app=ZoeUI.mount(document.querySelector('#mount'),api,{start:'live',market:'DE',links:[{label:'Akademie',sub:'Schulungen und Vorschau',href:'/portal/admin/akademie'},{label:'Klassischer Admin',sub:'Bisherige Übersicht',href:'/portal/admin'},{label:'Einladbarkeit prüfen',sub:'Masterliste und Prüfstand',href:'/portal/admin/scout'}]})
}
async function check(browser,width,height,pwa){
 const page=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true,serviceWorkers:'block'})
 page.setDefaultTimeout(2000)
 const errs=[]
 page.on('pageerror',err=>errs.push(String(err)))
 await page.route('**/*',r=>{
  const u=new URL(r.request().url())
  if(/^\/brand\/zoe-(de|fr)-161\.webp$/.test(u.pathname))return r.fulfill({path:path.resolve('public'+u.pathname),contentType:'image/webp'})
  return r.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><style>body{margin:0}</style><div id="mount"></div>'})
 })
 await page.goto('http://localhost/')
 // The mobile UI has no standalone-specific CSS. Simulate the iOS standalone flag
 // and physical insets, not an installed app, real Safari, cache, or iOS system chrome.
 const inset=pwa?(width>=1000?{top:24,bottom:20,left:0,right:0}:height>width?
   {top:48,bottom:34,left:0,right:0}:{top:0,bottom:21,left:47,right:47}):{top:0,bottom:0,left:0,right:0}
 if(pwa){
   const cdp=await page.context().newCDPSession(page)
   await cdp.send('Emulation.setSafeAreaInsetsOverride',{insets:inset})
   await page.evaluate(()=>Object.defineProperty(navigator,'standalone',{value:true}))
 }
 await page.addScriptTag({path:'public/zoe-ui/zoe.js'})
 await page.evaluate(mount)
 await page.locator('.tools').waitFor()
 const expectTargets=async sel=>{
   const problems=await page.evaluate(({sel,inset,width})=>{
     const root=document.querySelector('#mount').shadowRoot
     const issues=[]
     if(document.documentElement.scrollWidth>width||innerWidth>width)issues.push('horizontal overflow')
     for(const el of root.querySelectorAll(sel)){
       const b=el.getBoundingClientRect()
       if(!b.width||!b.height)continue
       const id=el.dataset.a||el.className||el.tagName
       if(b.width<43.99||b.height<43.99)issues.push([id,b.width,b.height])
       if(b.left<inset.left-.1||b.right>innerWidth-inset.right+.1)issues.push([id,'horizontal clipping'])
       if(el.closest('header,nav')&&(b.top<inset.top-.1||b.bottom>innerHeight-inset.bottom+.1))issues.push([id,'vertical clipping'])
     }
     return issues
   },{sel,inset,width})
   assert.deepEqual(problems,[],width+'px '+(pwa?'standalone':'browser')+' '+JSON.stringify(problems))
 }
 const tap=sel=>page.locator(sel).first().tap()
 const hamburger=width<=995?'header .menu-open':'aside [data-a=more]'
 await expectTargets('header button,nav button,.tools button,.tools select,.pages button,article:first-child button,article:first-child a.ttlink')
 await tap(hamburger)
 await page.locator('dialog[open]').waitFor()
 await expectTargets('dialog button,dialog a')
 await page.locator('dialog').evaluate(el=>el.scrollTop=5000)
 const close=await page.locator('dialog .modalbar .square').boundingBox()
 assert(close.y>=inset.top-.1&&close.y+close.height<height-inset.bottom)
 await tap('dialog [data-a=close]')
 await tap(width<=995?'nav [data-a=more]':'aside [data-a=more]')
 await page.locator('dialog[open]').waitFor()
 // Die Masterliste ist nicht mehr als eigener Menüpunkt verfügbar.
 assert.equal(await page.locator('dialog [data-a=go-master]').count(),0)
 await tap('dialog [data-a=go-mine]')
 await page.locator('dialog[open]').waitFor({state:'hidden'})
 await expectTargets('.tools button,.tools select,.tabs button')
 // Codex-P2 (25.12.): "Meine Auswahl" hat keine Tabs. Damit die Tab-Pruefung nicht leer laeuft,
 // zusaetzlich die Ansicht mit Tabs oeffnen (Ausgeblendet/Global aus, wie frueher ueber die Masterliste) und erst
 // nachweisen, dass Tabs da sind, dann Groesse und Abschneiden pruefen wie vorher.
 for(const ziel of ['go-hidden']){
  await tap(width<=995?'nav [data-a=more]':'aside [data-a=more]')
  await page.locator('dialog[open]').waitFor()
  await tap('dialog [data-a='+ziel+']')
  await page.locator('dialog[open]').waitFor({state:'hidden'})
  await page.locator('.tabs button').first().waitFor()
  assert((await page.locator('.tabs button:visible').count())>=2,ziel+': keine Tabs')
  await expectTargets('.tools button,.tools select,.tabs button')
 }
 await tap('[data-a=go-live]:visible')
 // Scouting hat jetzt feste Profilzeilen statt des alten Listenumschalters.
 await page.locator('.scout-row').first().waitFor()
 await expectTargets('.scout-row:first-child')
 await tap('button.brand:visible')
 await page.locator('.heading button[data-a=day]').waitFor()
 await expectTargets('.heading button,.section button,.row:first-child button')
 await tap('header [data-a=market-FR]')
 await tap('header .appearance')
 await tap(hamburger)
 assert.equal(await page.locator('dialog button[data-a=go-push]').count(),0)
 await tap('dialog [data-a=go-own]')
 for(const tab of ['own-all','own-now']){
   const selector='.tabs button[data-a='+tab+']'
   await page.locator(selector).waitFor()
   assert.equal(await page.locator('.tabs button:visible').count(),2)
   await expectTargets('.tabs button')
   await tap(selector)
   await page.locator(selector+'.on').waitFor()
   assert.equal(await page.locator('.tabs button.on').count(),1)
 }
 assert.deepEqual(errs,[])
 await page.close()
 console.log('OK',width,height,pwa?'standalone geometry':'browser')
}
async function checkHeader(browser){
 const page=await browser.newPage()
 try{
   await page.route('**/*',r=>r.abort())
   await page.setContent('<!doctype html><style>body{margin:0;height:200vh}html{overflow-y:scroll}::-webkit-scrollbar{width:15px}</style><div id="mount"></div>')
   await page.addScriptTag({path:'public/zoe-ui/zoe.js'})
   await page.evaluate(mount)
   await page.locator('.tools').waitFor({timeout:3000})
   for(const width of [320,359,375,390,430,768]){
     await page.setViewportSize({width,height:640})
     for(const dock of [false,true]){
       await page.locator('[data-refresh-slot]').evaluate((slot,dock)=>{
         slot.innerHTML=dock?'<button data-zoe-refresh style="flex:none;width:44px;height:44px"></button>':''
       },dock)
       const boxes=await page.locator('header button:visible').evaluateAll(nodes=>({
         available:document.documentElement.clientWidth,
         controls:nodes.map(n=>[n.className,n.getBoundingClientRect().toJSON()])
       }))
       assert.equal(boxes.available,width-15)
       assert.ok(boxes.controls.some(([name])=>name.includes('bell')))
       for(const [name,box] of boxes.controls){
         assert.ok(box.left>=0 && box.right<=boxes.available && box.width>=44 && box.height>=44,
           JSON.stringify({width,dock,name,box}))
       }
     }
   }
   console.log('OK header with scrollbar, local and docked refresh')
 }finally{await page.close()}
}
;(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,ignoreDefaultArgs:['--hide-scrollbars']})
 try{
   await checkHeader(b)
   for(const pwa of [false,true])await Promise.all([[320,568],[375,667],[390,844],[430,932],[768,1024],[844,390],[1024,768]].map(([w,h])=>check(b,w,h,pwa)))}
 finally{await b.close()}
})().catch(err=>{console.error(err);process.exitCode=1})
