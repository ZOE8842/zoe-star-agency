// Local React refresh control, no remote access. All server responses and handles synthetic.
const ts=require('typescript'), fs=require('node:fs'),path=require('node:path')
// FEHLERABSCHLUSS-0559: ZOE_ENGINE=webkit prüft denselben Ablauf im iPhone-nahen Motor
const pw=require('playwright'),engine=process.env.ZOE_ENGINE==='webkit'?'webkit':'chromium',assert=require('node:assert/strict')
const read=p=>fs.readFileSync(p,'utf8')
function bundle(classic=false){
 let src='const reg={},cache={};function req(k){if(cache[k])return cache[k];const e=cache[k]={};reg[k](e,req);return e;}'
 for(const [key,file] of Object.entries({'react':'react/react','react/jsx-runtime':'react/react-jsx-runtime','react-dom':'react-dom/react-dom','client':'react-dom/react-dom-client',scheduler:'scheduler/scheduler'})){
  const [pkg,name]=file.split('/'),p=path.join(path.dirname(require.resolve(pkg+'/package.json')),'cjs',name+'.production.js')
  src+='reg["'+key+'"]=function(exports,require){\n'+read(p)+'\n};'
 }
 const file='components/zoe-ui/RefreshButton.tsx'
 const code=ts.transpileModule(read(file),{fileName:file,compilerOptions:{target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS}}).outputText
 src+='reg["next/navigation"]=e=>{e.useRouter=()=>window.router;e.usePathname=()=>location.pathname};reg.ctrl=function(exports,require){\n'+code+'\n};'
 if(classic){
   for(const [key,f] of [['@/lib/zoe-ui/entry','lib/zoe-ui/entry.ts'],['@/lib/zoe-ui/brand','lib/zoe-ui/brand.ts'],['bar','components/zoe-ui/ZoeSwitch.tsx']]){
     const js=ts.transpileModule(read(f),{fileName:f,compilerOptions:{target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS}}).outputText
     src+='reg['+JSON.stringify(key)+']=function(exports,require){\n'+js+'\n};'
   }
   src+='reg["next/link"]=e=>{e.__esModule=true;e.default="a"};reg["./ZoeSwitch.module.css"]=e=>{e.__esModule=true;e.default={}};'
   src+='req("client").createRoot(document.getElementById("bar")).render(req("react").createElement(req("bar").ZoeSwitch));'
 }
 return src+'window.refreshRoot=req("client").createRoot(document.getElementById("root"));window.refreshRoot.render(req("react").createElement(req("ctrl").RefreshButton));'
}
async function run(b,width,watch=0,feedOK=watch>0,hasAlert=watch>0){
 const page=await b.newPage({viewport:{width,height:820},hasTouch:width<500,isMobile:width<500,serviceWorkers:'block'})
 const requests=[],errs=[]
 page.setDefaultTimeout(4500)
 page.on('pageerror',e=>errs.push(e.message))
 await page.route('**/*',r=>{
  const u=new URL(r.request().url())
  if(u.pathname==='/api/live/refresh'){
   if(r.request().method()==='POST'){
     requests.push(r.request().postDataJSON())
     if(requests.length===2)return r.fulfill({status:503,json:{ok:false,reason:'nicht_verfuegbar'}})
     return r.fulfill({json:{ok:true,id:'test1'}})
   }
   return r.fulfill({json:{ok:true,id:u.searchParams.get('id'),status:'erledigt',finished_at:'2026-12-20T11:06:00.000Z'}})
  }
  if(u.pathname.startsWith('/brand/'))return r.fulfill({path:path.resolve('public'+u.pathname),contentType:'image/webp'})
  return r.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}</style><div id="root"></div><div id="mount" data-zoe-overlay></div>'})
 })
 await page.goto('https://app.example.test/portal/admin/zoe/heute')
 await page.addScriptTag({path:'public/zoe-ui/zoe.js'})
 await page.evaluate(({watch,feedOK,hasAlert})=>{
  localStorage.setItem('zoe.refresh.auto.v1.DE.jetzt_live',Date.now().toString())
  window.router={refresh(){throw Error('page remounted')}}
  window.queries=0
  window.app=ZoeUI.mount(document.querySelector('#mount'),{
    // S5: Der Zugang bleibt sichtbar. Nur aktuelle bestätigte Hinweise setzen den Signalpunkt.
    query:async({market})=>{queries++;return {items:[],total:0,feedOK,teamOK:true,teamAsOf:'12:06',counts:{live:null,own:0,master:0,mine:0,watch},
      alerts:hasAlert?[{creatorId:'a1',handle:'probe_a',supporter:'Test',giftName:'Rose',count:2,at:Date.now()}]:[],summary:{asOf:'11:55'},notice:market,noticeMore:'Detail'}},
    subscribe(fn){window.addEventListener('zoe:refresh',fn);return ()=>window.removeEventListener('zoe:refresh',fn)},
    decide(){throw Error('no writes')}
  },{start:'own',market:'DE',onMarket(m){document.cookie='zoe_admin_region='+m+'; Path=/'}})
 },{watch,feedOK,hasAlert})
 await page.locator('header .reload').waitFor()
 assert.equal(await page.locator('header .reload').isVisible(),true,'fallback before mount '+width)
 if(width<390){
   assert.equal(await page.evaluate(()=>innerWidth),width,'local refresh fits '+width)
 }
 await page.addScriptTag({content:bundle()})
 const btn=page.locator('header .appearance + [data-refresh-slot] button')
 await btn.waitFor()
 assert.equal(await page.locator('[data-zoe-refresh]').count(),1)
 assert.match(await page.locator('#top').innerText(),/12:06/)
 assert.equal(await page.locator('header .reload').isVisible(),false,'one refresh at '+width)
 assert.equal(await page.locator('header').evaluate(h=>[...h.querySelectorAll('.reload,[data-zoe-refresh]')].filter(e=>e.getClientRects().length&&getComputedStyle(e).display!=='none').length),1,'exactly one at '+width)
 if(width<390){
   assert.equal(await page.locator('header').evaluate(el=>el.getBoundingClientRect().right<=window.innerWidth && window.innerWidth===document.documentElement.clientWidth && document.documentElement.scrollWidth<=window.innerWidth),true,'no overflow at '+width)
   assert.equal(await page.evaluate(()=>innerWidth),width)
 }
 const supporter=page.locator('header [data-a=alerts]')
 assert.equal(await supporter.count(),1,'genau ein Supporter-Zugang bei '+width)
 assert.ok(await supporter.isVisible(),'Supporter-Zugang sichtbar bei '+width)
 assert.equal(await supporter.evaluate(el=>el.classList.contains('dot')),feedOK && hasAlert,
   'Signalpunkt bei '+width+' watch='+watch+' feedOK='+feedOK+' hasAlert='+hasAlert)
 const layout=await page.locator('header').evaluate(el=>{
   const a=[...el.querySelectorAll('button')].map(e=>e.getBoundingClientRect()).filter(b=>b.width).sort((a,b)=>a.left-b.left)
   return a.every((r,i)=>r.left>=0 && r.right<=innerWidth+.1 && r.width>=43.9 && r.height>=43.9 && !a.some((o,j)=>j!==i && r.left<o.right-.01 && o.left<r.right-.01 && r.top<o.bottom-.01 && o.top<r.bottom-.01))
 })
 assert.equal(layout,true,'buttons at '+width)
 await page.locator('summary').click()
 await page.locator('input#find').fill('qa')
 // Ein zweiter Tab hat inzwischen die andere Region im gemeinsam genutzten Cookie gespeichert.
 await page.evaluate(()=>{document.cookie='zoe_admin_region=FR; Path=/'})
 await page.locator('header [data-a=market-DE][aria-pressed=true]').waitFor()
 const firstPost=page.waitForResponse(r=>r.url().endsWith('/api/live/refresh')&&r.request().method()==='POST')
 await btn.click()
 await firstPost
 await page.locator('[data-zoe-refresh][aria-busy=true]').waitFor()
 assert.equal(requests[0]?.market,'DE','DE-Ansicht muss trotz FR-Cookie den DE-Auftrag senden')
 const status=page.locator('[data-refresh-status-text]')
 const checkStatus=async()=>{
   const h=await page.locator('header').boundingBox()
   const s=await status.boundingBox()
   assert.ok(s && h && s.y>=h.y+h.height && s.x>=0 && s.x+s.width<=width+.1,'status under header '+width+' watch='+watch)
   // Handy-Fotos 26.12.: Meldung im Fluss, der folgende Inhalt beginnt darunter (nichts verdeckt)
   const frei=await status.evaluate(e=>{const host=e.closest('[data-refresh-status]');const nx=host&&host.nextElementSibling;if(!nx)return true;
     return getComputedStyle(e).position!=='fixed'&&nx.getBoundingClientRect().top>=e.getBoundingClientRect().bottom-0.5})
   assert.ok(frei,'status covers nothing '+width)
 }
 await checkStatus()
 await page.getByText('Haupt-PC quittiert · 12:06 Uhr').waitFor({timeout:9500})
 assert.equal(await page.locator('input#find').inputValue(),'qa')
 assert.equal(await page.locator('details[open]').count(),1)
 assert.equal(await page.evaluate(()=>queries>=3),true)
 await page.locator('header [data-a=market-FR]').click()
 await page.evaluate(()=>{document.cookie='zoe_admin_region=DE; Path=/'})
 await btn.click()
 await page.getByText('Nur gespeicherte Daten · Haupt-PC nicht verbunden').waitFor()
 await checkStatus()
 assert.deepEqual(requests,[{market:'DE',bereich:'jetzt_live'},{market:'FR',bereich:'jetzt_live'}])
 await page.evaluate(()=>window.refreshRoot.unmount())
 assert.equal(await page.locator('[data-zoe-refresh]').count(),0)
 assert.equal(await page.locator('header .reload').isVisible(),true,'fallback after unmount '+width)
 // fremder Inhalt im Platzhalter ersetzt den zentralen Knopf nicht
 await page.locator('header [data-refresh-slot]').evaluate(el=>el.append(document.createElement('i')))
 assert.equal(await page.locator('header .reload').isVisible(),true,'fallback with foreign slot content '+width)
 assert.deepEqual(errs,[])
 await page.close()
 console.log('OK header refresh',width,watch,feedOK,hasAlert)
}
// Ohne Speicherzugriff darf der 15-Sekunden-Timer weder die Sperrfrist umgehen
// noch eine noch nicht quittierte Runde neu starten.
async function blockedStorage(b){
 const page=await b.newPage({serviceWorkers:'block'})
 try{
  await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<div id="root"></div><div id="mount" data-zoe-overlay></div>'}))
  await page.goto('http://localhost/portal/admin/zoe')
  await page.evaluate(()=>{
   window.router={refresh(){}}
   document.cookie='zoe_admin_region=FR; Path=/'
   Object.defineProperty(window,'localStorage',{get(){throw new Error('gesperrt')}})
   let now=Date.now()
   Date.now=()=>now
   window.advance=ms=>{now+=ms; window.tick()}
   const original=window.setInterval.bind(window)
   window.setInterval=(fn,ms)=>ms===15000?(window.tick=fn,7331):original(fn,ms)
   window.posts=0
   window.markets=[]
   window.fetch=async(_,opts)=>{
    window.markets.push(JSON.parse(opts.body).market)
    if(++window.posts===1)return Response.json({ok:false,reason:'nicht_verfuegbar'},{status:503})
    return new Promise(()=>{})
   }
  })
  await page.addScriptTag({content:bundle()})
  await page.waitForFunction(()=>typeof window.tick==='function')
  assert.equal(await page.locator('[data-zoe-refresh]').getAttribute('title'),'Aktualisieren')
  await page.locator('[data-zoe-refresh]').click()
  await page.getByText('Markt wählen').waitFor({timeout:4000})
  assert.equal(await page.evaluate(()=>{window.tick();return posts}),0,'kein FR-Auftrag im ladenden Overlay')
  await page.evaluate(()=>{
    document.querySelector('#mount').attachShadow({mode:'open'}).innerHTML='<header><button aria-pressed="true" data-a="market-DE">DE</button></header>'
    window.dispatchEvent(new Event('zoe:refresh-market'))
  })
  await page.getByText('Nur gespeicherte Daten · Haupt-PC nicht verbunden').waitFor({timeout:4000})
  assert.deepEqual(await page.evaluate(()=>window.markets),['DE'])
  assert.equal(await page.evaluate(()=>{advance(15000);document.dispatchEvent(new Event('visibilitychange')); return posts}),1)
  assert.equal(await page.evaluate(()=>{advance(105000);return posts}),2)
  await page.locator('[aria-busy=true]').waitFor({timeout:4000})
  assert.equal(await page.evaluate(()=>{advance(120000);return posts}),2)
 }finally{await page.close()}
}
async function classicMarket(b){
 const page=await b.newPage({serviceWorkers:'block'})
 try{
  page.setDefaultTimeout(4500)
  await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<div id="bar"></div><div id="root"></div>'}))
  await page.goto('https://app.example.test/portal/admin/events')
  await page.evaluate(()=>{
   document.cookie='zoe_admin_region=FR; Path=/portal/admin'
   const later=window.setTimeout.bind(window),every=window.setInterval.bind(window)
   window.hints=0
   window.setTimeout=(fn,ms,...args)=>ms===5000?(window.hints++,window.hideHint=fn,7332):later(fn,ms,...args)
   window.setInterval=(fn,ms,...args)=>ms===15000?(window.tick=fn,7331):every(fn,ms,...args)
   window.router={refresh(){}}
   window.posts=[]
   window.fetch=async(_,opts)=>{
    posts.push(JSON.parse(opts.body))
    return Response.json({ok:false,reason:'nicht_verfuegbar'},{status:503})
   }
  })
  await page.addScriptTag({content:bundle(true)})
  const btn=page.locator('[data-zoe-refresh]')
  await page.getByText('Markt wählen').waitFor()
  assert.equal(await btn.getAttribute('title'),'Markt wählen')
  await page.waitForFunction(()=>window.hints===1)
  await page.evaluate(()=>window.hideHint())
  await page.waitForFunction(()=>document.querySelector('[data-refresh-status-text]').style.opacity==='0')
  await page.evaluate(()=>{window.tick();document.dispatchEvent(new Event('visibilitychange'))})
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
  assert.equal(await page.evaluate(()=>window.hints),1,'kein erneuter Hinweis ohne Wechsel')
  assert.deepEqual(await page.evaluate(()=>posts),[])
  // Das Cookie allein reicht nicht. Die Flagge in dieser Leiste bestaetigt die Wahl.
  await page.locator('[data-zoe-refresh-market="FR"]').first().click()
  await page.getByText('Nur gespeicherte Daten · Haupt-PC nicht verbunden').waitFor()
  assert.deepEqual(await page.evaluate(()=>posts),[{market:'FR',bereich:'events'}])
  await page.evaluate(()=>{document.cookie='zoe_admin_region=DE; Path=/portal/admin'})
  await btn.click()
  await page.getByText('Markt wählen').waitFor()
  assert.equal(await page.evaluate(()=>posts.length),1)
 }finally{await page.close()}
}
;(async()=>{const b=await pw[engine].launch(engine==='chromium'?{executablePath:process.env.CHROMIUM||undefined}:{});try{
 await classicMarket(b)
 await blockedStorage(b)
 await Promise.all([320,359,360,375,389,390,430,768,1440].map(w=>run(b,w)))
 await Promise.all([320,375,390,430].map(w=>run(b,w,123)))
 // Markierungen ohne Hinweis und gespeicherter Treffer bei Feed-Ausfall bleiben ohne Punkt.
 await Promise.all([run(b,375,123,true,false),run(b,390,123,false,true)])
}finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1})
