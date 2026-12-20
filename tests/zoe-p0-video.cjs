const {chromium}=require("playwright")
const assert=require("node:assert/strict")
async function run(browser,width,market){
 const page=await browser.newPage({viewport:{width,height:820},hasTouch:width<500,isMobile:width<500})
 const errors=[]
 page.setDefaultTimeout(4000)
 page.on('pageerror',err=>errors.push(String(err)))
 await page.route('**/*',r=>r.abort())
 await page.setContent('<!DOCTYPE html><meta name="viewport" content="width=device-width, initial-scale=1"><div id="mount"></div>')
 await page.addScriptTag({path:'public/zoe-ui/zoe.js'})
 await page.evaluate(m=>{
   window.state={ok:true,active:0,opened:0}
   const adapter={
     async query(){
       const items=[{market:m,own:false,live:true,handle:'test_sample',id:'uid01',videoKey:'7721115309029034785',scoutUntil:Date.now()+60000,
        eligible:'free',status:'active',diamonds:42,eyes:10,minutes:1,history:[],liveUrl:'https://www.tiktok.com/@test_sample/live'}]
       return {feedOK:state.ok,teamOK:false,items,total:1,counts:{live:state.ok?1:null,master:1,watch:0},summary:{asOf:'10:00'}}
     },
     async openScoutStream({room,market,creator}){
       if(room!=='7721115309029034785'||creator!=='uid01'||market!==m)throw Error('wrong session')
       state.active++;state.opened++
       const c=document.createElement('canvas'),ctx=c.getContext('2d')
       c.width=160;c.height=240
       let n=0
       const id=setInterval(()=>{ctx.fillStyle=n++%2?'red':'blue';ctx.fillRect(0,0,160,240)},40)
       const stream=c.captureStream(24)
       return {stream,release(){state.active--;clearInterval(id);stream.getTracks().forEach(t=>t.stop())}}
     },
     decide(){throw Error('no write')}
   }
   window.app=ZoeUI.mount(document.querySelector('#mount'),adapter,{start:'live',market:m})
 },market)
 const frames=async selector=>{
   const vid=page.locator(selector);await vid.waitFor()
   return await vid.evaluate(v=>new Promise((resolve,reject)=>{
     const timeout=setTimeout(()=>reject(Error('video stalled')),2500)
     let n=0;function frame(){if(++n===5){clearTimeout(timeout);resolve(n)}else v.requestVideoFrameCallback(frame)}
     v.requestVideoFrameCallback(frame)
   }))
 }
 assert.equal(await frames('.preview video'),5)
 await page.locator('.cover').click()
 assert.equal(await frames('dialog video'),5)
 await page.evaluate(()=>{state.ok=false;app.refresh()})
 await page.waitForFunction(()=>state.active===0)
 assert.equal(await page.locator('video').count(),0)
 assert.deepEqual(errors,[])
 console.log('OK simulated frames and cleanup',width,market)
 await page.close()
}
;(async()=>{const b=await chromium.launch({executablePath:process.env.CHROMIUM||undefined});try{for(const width of [375,1440])for(const market of ['DE','FR'])await run(b,width,market)}finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1})
