// Local React form, no remote access. All server responses and handles synthetic.
const ts=require('typescript'), fs=require('node:fs'),path=require('node:path')
const {chromium}=require('playwright'),assert=require('node:assert/strict')
const read=p=>fs.readFileSync(p,'utf8')
function bundle(){
 let src='const reg={},cache={};function req(k){if(cache[k])return cache[k];const e=cache[k]={};reg[k](e,req);return e;}'
 for(const [key,file] of Object.entries({'react':'react/react','react/jsx-runtime':'react/react-jsx-runtime','react-dom':'react-dom/react-dom','client':'react-dom/react-dom-client',scheduler:'scheduler/scheduler'})){
  const [pkg,name]=file.split('/'),p=path.join(path.dirname(require.resolve(pkg+'/package.json')),'cjs',name+'.production.js')
  src+='reg["'+key+'"]=function(exports,require){\n'+read(p)+'\n};'
 }
 for(const file of ['app/push/PushLink.tsx','lib/push/time.ts','lib/push/dates.ts','lib/push/rules.ts','lib/push/texts.ts','lib/planung/core.ts','components/planung/guide.ts','components/planung/PushFields.tsx']){
  const code=ts.transpileModule(read(file),{fileName:file,compilerOptions:{target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS}}).outputText
  src+='reg["@/'+file.split('.')[0]+'"]=function(exports,require){\n'+code.replaceAll('require("./rules")','require("@/lib/push/rules")').replaceAll('require("./guide")','require("@/components/planung/guide")').replaceAll('require("./PushFields.module.css")','({default:new Proxy({},{get:(_,k)=>k})})')+'\n};'
 }
 return src+'req("client").createRoot(document.getElementById("root")).render(req("react").createElement(req("@/app/push/PushLink").PushLink));'
}
const script=bundle()
async function run(b,width){
 const page=await b.newPage({viewport:{width,height:820},hasTouch:width<500,isMobile:width<500,serviceWorkers:'block'})
 const saves=[],errs=[]
 const host='https://app.example.test/push'
 page.setDefaultTimeout(2500)
 page.on('pageerror',e=>{errs.push(e.message);console.error(e.message)})
 await page.route('**/*',r=>{
  const u=new URL(r.request().url())
  if(u.pathname==='/api/push-link'){
   const q=r.request().postDataJSON()
   if(q.op==='save')saves.push(q)
   const handle={alice:'alice_de',bob:'bob_fr',empty:''}[q.token]
   return r.fulfill({json:handle===undefined?{ok:false,reason:'invalid'}:{ok:true,handle,weekStart:'2026-12-23',open:true,language:q.token==='bob'?'FR':'DE',version:1,decision:q.decision??null,slots:q.slots??null}})
  }
  if(u.pathname==='/app.js')return r.fulfill({contentType:'application/javascript; charset=utf-8',body:script})
  return r.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+read('public/push/push.css')+read('components/planung/PushFields.module.css')+'</style><div id="root"></div><script src="/app.js"></script>'})
 })
 const account=page.locator('[data-push-account]')
 const expect=async t=>account.filter({hasText:t}).waitFor()
 const submit=page.locator('.submit')
 const fits=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),"overflow "+width)
 await page.goto(host+'#alice')
 await expect('@alice_de')
 await fits()
 assert.equal(page.url(),host)
 await page.reload()
 await expect('@alice_de')
 await fits()
 await page.goto('https://app.example.test/other')
 await page.goto(host)
 await expect('Kein Account')
 await page.locator('input[type=time]').first().fill('20:30')
 await submit.click()
 assert.ok(await submit.isDisabled())
 await page.goto(host+'#alice')
 await expect('@alice_de')
 await fits()
 await page.locator('input[type=time]').first().fill('20:30')
 await submit.click()
 await expect('@alice_de')
 await fits()
 await account.locator('button').click()
 await page.getByText(/privaten Agentur-Chat/).waitFor()
 await page.reload()
 await expect('Kein Account')
 await page.goto(host+'#alice')
 await expect('@alice_de')
 await fits()
 await page.goto(host+'#bob')
 await expect('@bob_fr')
 assert.equal(await page.locator('input[type=time]').first().inputValue(),'')
 assert.equal(saves.length,0)
 await page.locator('input[type=time]').first().fill('21:00')
 await submit.click()
 await expect('@bob_fr')
 await submit.click()
 await account.waitFor({state:'detached'})
 assert.equal(saves.length,1)
 assert.equal(saves[0].token,'bob')
 assert.equal(saves[0].slots[0],'21:00')
 assert.ok(!('handle' in saves[0]))
 await page.goto(host+'#empty')
 await page.locator('main > .card h2').waitFor()
 assert.equal(await submit.count(),0)
 await page.goto(host+'#vorschau')
 await expect(/Aperçu sans compte|Kein Account/)
 assert.deepEqual(errs,[])
 await page.close()
 console.log('OK personal push',width)
}
;(async()=>{const b=await chromium.launch({executablePath:process.env.CHROMIUM||undefined});try{await Promise.all([320,390,1440].map(w=>run(b,w)))}finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1})
