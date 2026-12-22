const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {stripTypeScriptTypes}=require('node:module')
const src=readFileSync('lib/zoe-ui/server.ts','utf8')
const guard=new Function('TEAM_LIVE_STALE_MS',stripTypeScriptTypes(src.slice(src.indexOf('function guardOverview('),src.indexOf('function teamNow(')))+';return guardOverview')(35*60000) // Update 6: 30-Min.-Grundtakt + 5 Min.
const now=Date.now()
const snap=age=>({kind:'ok',rows:[{scraped_at:new Date(now-age).toISOString()}]})
for(const liveCount of [0,3])test('Old overview count '+liveCount+' is unknown, daily metrics retained',()=>{
 const info={liveCount,stale:false,text:'DE',summary:{today:45}}
 for(const age of [-1000,35*60000+1,54*60000,58*60000]){
   const checked=guard(info,info,snap(age),now)
   assert.equal(checked.liveCount,null)
   assert.equal(checked.stale,true)
   assert.equal(checked.summary.today,45)
 }
 assert.equal(guard(info,info,snap(5000),now),info)
 const current={...info,liveCount:7,teamAt:now-12000}
 assert.equal(guard(info,current,snap(54*60000),now),current)
})
