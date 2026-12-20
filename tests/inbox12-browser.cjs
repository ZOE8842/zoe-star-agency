// Run from repository root with playwright and Chromium installed.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM || undefined});
 try{
 for(const width of [375,390,1440]){
   const page=await browser.newPage({viewport:{width,height:820},hasTouch:width<500});
   const errors=[];page.on('pageerror',e=>errors.push(String(e)));page.setDefaultTimeout(2800);
   await page.route('**/*',route=>{
     const url=new URL(route.request().url()), pathname=url.pathname;
     if(url.origin!=='http://localhost')return route.abort();
     if(/^\/brand\/zoe-(de|fr)-161\.webp$/.test(pathname))return route.fulfill({path:path.resolve('public'+pathname),contentType:'image/webp'});
     return route.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="UTF-8"><div id="mount"></div>'})});
   await page.goto('http://localhost/');await page.addScriptTag({path:path.resolve('public/zoe-ui/zoe.js')});
   await page.evaluate(()=>window.ZoeUI.mount(document.querySelector('#mount'),{query:async()=>new Promise(()=>{}),decide:async()=>{}},{start:'today'}));
   const b=name=>page.getByRole('button',{name,exact:true});
   const click=async locator=>width<500?locator.tap():locator.click();
   for(const market of ['DE','FR']){
     await click(page.getByLabel(market==='DE'?'Deutschland':'Frankreich',{exact:true}));
     for(const mode of ['white','black']){
       if(await page.locator('.shell').getAttribute('data-zoe-theme')!==mode)await click(page.getByLabel('Dunkelmodus',{exact:true}));
       assert.equal(await page.locator('.shell').getAttribute('data-zoe-theme'),mode);
       await click(page.locator('[data-a="go-live"]:visible').first());
       assert.equal(await page.locator('.crumb strong').textContent(),'LIVE-Scouting');
       const logo=page.locator('.brand.zoe:visible img').first();
       assert.equal(await logo.getAttribute('src'),'/brand/zoe-'+market.toLowerCase()+'-161.webp');
       await logo.evaluate(img=>img.decode());
       if(width<500){await click(b('Menü öffnen'));await click(page.getByRole('dialog').getByRole('button',{name:/Inbox/}))}
       else await click(b('Inbox'));
       const panel=page.locator('dialog.ib-dialog');await panel.waitFor();
       assert((await panel.innerText()).includes(market+' · Lokaler'));
       if(mode==='white'){
         assert((await panel.innerText()).includes('Noch keine Masterliste'));
         const row={handle:'example_12',market,sec_uid:'test_00012'};
         for(const [name,data] of [['Profilkarten JSON',[{...row,source:'dardan'},{...row,source:'highlights'}]],['Masterliste JSON',[row]]]){
          await page.getByLabel(name,{exact:true}).setInputFiles({name:'t.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
          await page.getByText(name.startsWith('Profil')?'Karten eingelesen.':'Masterliste abgeglichen.',{exact:true}).waitFor();
         }
         const download=page.waitForEvent('download');await click(b('Prüfliste speichern'));const d=await download;
         const entries=JSON.parse(fs.readFileSync(await d.path(),'utf8'));assert.equal(entries.length,1);assert.equal(entries[0].market,market);
         await click(panel.locator('summary'));await click(b('Dardan'));await panel.locator('textarea').fill('@example_open');await click(b('Zur Klärung aufnehmen'));
       }
       assert.equal(await panel.locator('.ib-row').count(),2);
       await click(b('Nur offen'));assert.equal(await panel.locator('.ib-row').count(),1);
       assert(await panel.evaluate(n=>n.scrollWidth<=n.clientWidth+1));
       await click(b('Schließen'));await click(page.locator('.brand.zoe:visible').first());
       assert(await page.locator('.crumb').textContent().then(t=>t.includes('Dashboard')));
       assert.deepEqual(errors,[]);console.log('OK',width,market,mode)
     }
   }
   await page.close();
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
