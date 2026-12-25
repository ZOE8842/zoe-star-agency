// KLICKSCHUTZ 25.12.: Aktualisieren-Knopf im Overlay, lokal und ohne Netz.
// 1. Neuzeichnen des Kopfs zwischen Drücken und Loslassen darf den Klick nicht verschlucken.
// 2. Während einer laufenden Runde lösen Doppelklick und Takt keinen zweiten POST aus.
// 3. Nach dem Ende der Runde ist der nächste Klick sofort wieder möglich.
// Aufruf wie zoe-refresh-gesamt (CHROMIUM=..., ZOE_ENGINE=webkit für WebKit).
const ts=require('typescript'),fs=require('node:fs'),path=require('node:path')
const pw=require('playwright'),engine=process.env.ZOE_ENGINE==='webkit'?'webkit':'chromium',assert=require('node:assert/strict')
const read=p=>fs.readFileSync(p,'utf8')
function bundle(){
 let src='const reg={},cache={};function req(k){if(cache[k])return cache[k];const e=cache[k]={};reg[k](e,req);return e;}'
 for(const [key,file] of Object.entries({'react':'react/react','react/jsx-runtime':'react/react-jsx-runtime','react-dom':'react-dom/react-dom','client':'react-dom/react-dom-client',scheduler:'scheduler/scheduler'})){
  const [pkg,name]=file.split('/'),p=path.join(path.dirname(require.resolve(pkg+'/package.json')),'cjs',name+'.production.js')
  src+='reg["'+key+'"]=function(exports,require){\n'+read(p)+'\n};'
 }
 const file='components/zoe-ui/RefreshButton.tsx'
 const code=ts.transpileModule(read(file),{fileName:file,compilerOptions:{target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS}}).outputText
 src+='reg["next/navigation"]=e=>{e.useRouter=()=>window.router;e.usePathname=()=>location.pathname};reg.ctrl=function(exports,require){\n'+code+'\n};'
 return src+'window.refreshRoot=req("client").createRoot(document.getElementById("root"));window.refreshRoot.render(req("react").createElement(req("ctrl").RefreshButton));'
}
async function seite(b){
 const page=await b.newPage({viewport:{width:1440,height:820},serviceWorkers:'block'})
 const st={posts:0,fertig:false,errs:[],bodies:[]}
 page.setDefaultTimeout(6000)
 page.on('pageerror',e=>st.errs.push(e.message))
 await page.route('**/*',r=>{
  const u=new URL(r.request().url())
  if(u.pathname==='/api/live/refresh'){
   if(r.request().method()==='POST'){st.posts++;st.bodies.push(r.request().postDataJSON());return r.fulfill({json:{ok:true,id:'t'+st.posts}})}
   // Runde bleibt offen, bis der Test sie beendet
   return r.fulfill({json:st.fertig?{ok:true,id:u.searchParams.get('id'),status:'erledigt',finished_at:'2026-12-25T18:00:00.000Z'}:{ok:true,id:u.searchParams.get('id'),status:'offen'}})
  }
  if(u.pathname.startsWith('/brand/'))return r.fulfill({path:path.resolve('public'+u.pathname),contentType:'image/webp'})
  return r.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}</style><div id="root"></div><div id="mount" data-zoe-overlay></div>'})
 })
 await page.goto('https://app.example.test/portal/admin/zoe/heute')
 await page.addScriptTag({path:'public/zoe-ui/zoe.js'})
 await page.evaluate(()=>{
  // Kein Auto-Start: letzte Runde gilt als gerade gelaufen
  localStorage.setItem('zoe.refresh.auto.v1.DE.jetzt_live',Date.now().toString())
  window.router={refresh(){throw Error('page remounted')}}
  window.app=ZoeUI.mount(document.querySelector('#mount'),{
    query:async()=>({items:[],total:0,feedOK:false,teamOK:true,teamAsOf:'12:06',counts:{live:null,own:0,master:0,mine:0,watch:0},alerts:[],summary:{asOf:'11:55'}}),
    subscribe(fn){window.addEventListener('zoe:refresh',fn);return ()=>window.removeEventListener('zoe:refresh',fn)},
    decide(){throw Error('no writes')}
  },{start:'own',market:'DE',onMarket(m){document.cookie='zoe_admin_region='+m+'; Path=/'}})
 })
 await page.locator('header .reload').waitFor()
 // Steuerbare Uhr und abgefangener 15-s-Takt des Knopfs (nur für den Knopf, zoe.js läuft schon)
 await page.evaluate(()=>{
  let off=0;const echt=Date.now.bind(Date);Date.now=()=>echt()+off;window.vorspulen=ms=>{off+=ms}
  const orig=window.setInterval.bind(window)
  window.setInterval=(fn,ms,...a)=>ms===15000?(window.takt=fn,4242):orig(fn,ms,...a)
 })
 await page.addScriptTag({content:bundle()})
 const btn=page.locator('header [data-refresh-slot] button')
 await btn.waitFor()
 return {page,st,btn}
}
const warte=ms=>new Promise(r=>setTimeout(r,ms))

async function klickschutz(b){
 const {page,st,btn}=await seite(b)
 try{
  // Zählt, wie oft der Kopf in der Haltephase tatsächlich neu gezeichnet werden sollte
  const box=await btn.boundingBox()
  // Markierung im Kopf: verschwindet erst, wenn header() den Kopf wirklich neu zeichnet
  const markiere=()=>page.locator('header .crumb').evaluate(el=>el.setAttribute('data-probe','1'))
  const markiert=()=>page.locator('header .crumb[data-probe]').count()
  await markiere()
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2)
  await page.mouse.down()
  // Neuzeichnen wie bei der verzögerten Suche (refresh -> paint -> header) während der Knopf gedrückt ist
  await page.evaluate(()=>window.app.refresh())
  await warte(300)
  assert.equal(await markiert(),1,'während des Drückens kein Neuzeichnen des Kopfs')
  await page.mouse.up()
  await page.locator('[data-zoe-refresh][aria-busy=true]').waitFor()
  await warte(200)
  assert.equal(st.posts,1,'Klick trotz Neuzeichnen während des Drückens angekommen')
  // Kopf wurde nach dem Loslassen nachgezeichnet, genau ein zentraler Knopf, lokaler verborgen
  assert.equal(await markiert(),0,'Kopf nach dem Loslassen nachgezeichnet')
  assert.equal(await page.locator('[data-zoe-refresh]').count(),1)
  assert.equal(await page.locator('header .reload').isVisible(),false)

  // Laufende Runde: Doppelklick (per Ereignis, der Knopf ist gesperrt) und Takt lösen nichts aus
  // Knopf liegt im Shadow DOM des Overlays: über den Locator ansprechen
  await page.locator('[data-zoe-refresh]').evaluate(b=>{b.click();b.click()})
  await btn.dblclick({force:true}).catch(()=>{})
  await page.evaluate(()=>{document.dispatchEvent(new Event('visibilitychange'));window.dispatchEvent(new Event('focus'))})
  await warte(400)
  assert.equal(st.posts,1,'kein zweiter POST während der laufenden Runde')

  // Runde beenden: nächster Klick ist sofort möglich
  st.fertig=true
  await page.locator('[data-zoe-refresh][aria-busy=false]').waitFor({timeout:15000})
  st.fertig=false
  await btn.click()
  await page.locator('[data-zoe-refresh][aria-busy=true]').waitFor()
  assert.equal(st.posts,2,'nach Rundenende sofort wieder startbar')
  assert.deepEqual(st.errs,[])
 }finally{await page.close()}
}

async function selbstheilung(b){
 // Ausbleibendes Loslassen und fremder Zeiger: Kopf wird spätestens nach 1,5 s nachgezeichnet,
 // ein anderer Zeiger hebt den Schutz nicht vorzeitig auf.
 const {page,btn}=await seite(b)
 try{
  const box=await btn.boundingBox()
  await page.locator('header .crumb').evaluate(el=>el.setAttribute('data-probe','1'))
  // Drücken mit Zeiger 7 direkt per Ereignis, ohne Loslassen
  await btn.evaluate(el=>el.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,composed:true,pointerId:7})))
  await page.evaluate(()=>window.app.refresh())
  await warte(300)
  // Fremder Zeiger 9 wird losgelassen: Schutz bleibt
  await page.evaluate(()=>window.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,pointerId:9})))
  await warte(100)
  assert.equal(await page.locator('header .crumb[data-probe]').count(),1,'fremder Zeiger hebt den Schutz nicht auf')
  // Ohne Loslassen: nach der Höchstdauer nachgezeichnet
  await warte(1500)
  assert.equal(await page.locator('header .crumb[data-probe]').count(),0,'nach 1,5 s nachgezeichnet')
  void box
 }finally{await page.close()}
}

async function takteUndMarkt(b){
 const {page,st,btn}=await seite(b)
 try{
  await page.waitForFunction(()=>typeof window.takt==='function')
  // Laufende Runde: ein fälliger Takt (2 Min. später) löst keinen zweiten Auftrag aus
  await btn.click()
  await page.locator('[data-zoe-refresh][aria-busy=true]').waitFor()
  assert.equal(st.posts,1)
  await page.evaluate(()=>{window.vorspulen(3*60000);window.takt()})
  await warte(300)
  assert.equal(st.posts,1,'Takt während laufender Runde ohne zweiten POST')
  // Die vorgespulte Zeit beendet die Runde (keine Antwort); danach startet der nächste Takt sofort
  await page.locator('[data-zoe-refresh][aria-busy=false]').waitFor({timeout:15000})
  await page.evaluate(()=>{window.vorspulen(3*60000);window.takt()})
  await page.locator('[data-zoe-refresh][aria-busy=true]').waitFor()
  assert.equal(st.posts,2,'Freigabe nach dem vorigen Abruf: Takt startet sofort')
  assert.deepEqual(st.bodies.map(x=>x.market),['DE','DE'])
  // Marktwechsel während der laufenden DE-Runde: Runde endet, kein weiterer DE-Auftrag
  await page.locator('header [data-a=market-FR]').click()
  await page.locator('header [data-a=market-FR][aria-pressed=true]').waitFor()
  await page.locator('[data-zoe-refresh][aria-busy=false]').waitFor({timeout:5000})
  const vorher=st.posts
  await btn.click()
  await page.locator('[data-zoe-refresh][aria-busy=true]').waitFor()
  await warte(200)
  assert.equal(st.posts,vorher+1)
  assert.equal(st.bodies.at(-1).market,'FR','nach Wechsel nur Auftrag für FR')
  assert.ok(st.bodies.slice(2).every(x=>x.market==='FR'),'kein Auftrag für den falschen Markt')
  assert.deepEqual(st.errs,[])
 }finally{await page.close()}
}

async function marktImHalten(b){
 // Zeiger 7 hält Aktualisieren, ein zweiter Zeiger (Maus) wechselt auf FR, dann Loslassen und Klick:
 // der Auftrag muss für FR sein, obwohl das Neuzeichnen des Kopfs aufgeschoben ist (Codex HOCH 25.12.).
 const {page,st,btn}=await seite(b)
 try{
  await btn.evaluate(el=>el.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,composed:true,pointerId:7})))
  const t0=Date.now()
  await page.locator('header [data-a=market-FR]').click()
  await warte(150)
  // Noch innerhalb der Haltephase (vor der 1,5-s-Grenze) muss die Marktwahl schon FR zeigen
  assert.equal(await page.locator('header [data-a=market-FR][aria-pressed=true]').count(),1,'Marktwahl in der Haltephase aktuell')
  assert.equal(await page.locator('header [data-a=market-DE][aria-pressed=true]').count(),0)
  assert.ok(Date.now()-t0<1400,'Prüfung lag innerhalb der Haltephase')
  await btn.evaluate(el=>{el.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,composed:true,pointerId:7}));el.click()})
  await page.locator('[data-zoe-refresh][aria-busy=true]').waitFor()
  await warte(200)
  assert.deepEqual(st.bodies.map(x=>x.market),['FR'],'Auftrag nur für den neu gewählten Markt')
  assert.deepEqual(st.errs,[])
 }finally{await page.close()}
}

async function neustartAusDone(b){
 // Hinweis Oberchat 25.12.: Neustart direkt aus der Anzeige "done", Klick und fälliger Takt
 // im selben Moment dürfen nur einen neuen Auftrag auslösen.
 const {page,st,btn}=await seite(b)
 try{
  await page.waitForFunction(()=>typeof window.takt==='function')
  st.fertig=true
  await btn.click()
  await page.locator('[data-zoe-refresh][aria-busy=false]').waitFor({timeout:15000})
  assert.equal(st.posts,1)
  st.fertig=false
  // Neustart aus done, sofort Doppelklick und Takt
  await page.locator('[data-zoe-refresh]').evaluate(el=>{el.click();el.click();window.takt()})
  await page.locator('[data-zoe-refresh][aria-busy=true]').waitFor()
  // 40 s später (Runde noch gültig, 30-s-Grenze der Rückkehr überschritten): nur die Sperre verhindert einen Start
  for(let i=0;i<5;i++){
   await page.evaluate(()=>{window.vorspulen(40000);document.dispatchEvent(new Event('visibilitychange'))})
   await warte(60)
   await page.evaluate(()=>{window.vorspulen(-40000)})
  }
  await warte(300)
  assert.equal(st.posts,2,'nur ein neuer Auftrag nach Neustart aus done')
  assert.deepEqual(st.errs,[])
 }finally{await page.close()}
}

async function gegenprobe(b){
 // Ohne Neuzeichnen: ein normaler Klick ergibt genau einen POST
 const {page,st,btn}=await seite(b)
 try{
  await btn.click()
  await page.locator('[data-zoe-refresh][aria-busy=true]').waitFor()
  await warte(200)
  assert.equal(st.posts,1)
  assert.deepEqual(st.errs,[])
 }finally{await page.close()}
}

;(async()=>{
 const b=await pw[engine].launch(engine==='chromium'?{executablePath:process.env.CHROMIUM||undefined}:{})
 try{await gegenprobe(b);await klickschutz(b);await selbstheilung(b);await takteUndMarkt(b);await marktImHalten(b);await neustartAusDone(b);console.log('zoe-refresh-klick ok ('+engine+')')}
 finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
