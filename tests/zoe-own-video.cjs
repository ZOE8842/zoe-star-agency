// Run from repository root after node vendor/zoe-ui/build.cjs. No calls to real sites.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
async function run(b,width,market){
 const page=await b.newPage({viewport:{width,height:820},hasTouch:width<500,isMobile:width<500})
 const pop=[],errors=[]
 page.setDefaultTimeout(4000)
 page.on('pageerror',err=>errors.push(String(err)))
 await page.route('**/*',r=>{
   const u=new URL(r.request().url())
   if(u.hostname==='live-backstage.tiktok.com')pop.push(u.href)
   return r.fulfill({contentType:'text/html',body:'<!DOCTYPE html><meta name="viewport" content="width=device-width, initial-scale=1"><div id="mount"></div>'})
 })
 await page.goto('https://www.zoe-star.de/portal/admin/zoe')
 await page.addScriptTag({path:'public/zoe-ui/zoe.js'})
 await page.evaluate(m=>{
   window.sc={ok:true,room:'7721115309029034785',count:3}
   const adapter={demo:false,async query({market,view}){
    const live=view==='live'
    const items=Array.from({length:live?0:sc.count},(_,i)=>({
     id:'p'+i,handle:'test_'+i,own:true,live:true,market,eligible:'own',status:'active',
     liveUrl:'https://www.tiktok.com/@test_'+i+'/live',backstageRoomId:i===0?sc.room:i===1?undefined:7721115309029034785,
     diamonds:1800,minutes:19,eyes:21,views:45
    }))
    return {feedOK:false,teamOK:sc.ok,items,total:items.length,counts:{live:0,own:sc.ok?sc.count:null},summary:{asOf:'10:00'},
     ownList:{state:sc.ok?(sc.count?'complete':'empty'):'unclear',shown:sc.count,total:sc.count,note:'Test'}}
   },decide:()=>{throw Error('unexpected write')}}
   window.app=ZoeUI.mount(document.querySelector('#mount'),adapter,{start:'own',market:m,roomTest:true})
 },market)
 const refresh=async patch=>page.evaluate(p=>{Object.assign(sc,p);app.refresh()},patch)
 const rows=page.locator('.ownrow'),play=page.locator('.ownrow [data-a=room-test]')
 await play.first().waitFor()
 assert.equal(await rows.count(),3)
 assert.equal(await play.count(),1)
 assert.equal(await page.locator('.ownrow a.zoe-live-link').count(),3)
 assert.equal(pop.length,0)
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 await page.getByRole('button',{name:'Listenansicht'}).click()
 await play.first().click()
 const frame=page.locator('dialog iframe')
 await frame.waitFor()
 await page.waitForRequest(/live-backstage/, {timeout:300}).catch(()=>{})
 assert.deepEqual(pop,['https://live-backstage.tiktok.com/portal/anchor/live/room?id=7721115309029034785&enter_from=live_list'])
 await refresh({})
 assert.equal(await frame.count(),1)
 await refresh({room:'7721115309029034786'})
 await frame.waitFor({state:'detached'})
 await play.first().click()
 await frame.waitFor()
 await refresh({ok:false})
 await frame.waitFor({state:'detached'})
 assert.equal(await rows.count(),0)
 assert.match(await page.locator('#results').innerText(),/unklar/)
 await refresh({ok:true,count:0})
 assert.match(await page.locator('#results').innerText(),/Niemand LIVE/)
 await refresh({count:31})
 assert.equal(await rows.count(),31)
 if(!await page.locator('#results .empty').count())await page.locator('[data-a=go-live]:visible').first().click()
 await page.getByText('Aktuelle LIVE-Daten fehlen',{exact:true}).waitFor()
 assert.doesNotMatch(await page.locator('#top').innerText(),/0 live/i)
 assert.deepEqual(errors,[])
 console.log('OK',width,market)
 await page.close()
}
;(async()=>{const b=await chromium.launch({executablePath:process.env.CHROMIUM||undefined});try{await Promise.all([375,1440].flatMap(w=>['DE','FR'].map(m=>run(b,w,m))))}finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1})
