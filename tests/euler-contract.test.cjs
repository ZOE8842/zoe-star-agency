const test = require('node:test')
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {execFileSync} = require('node:child_process')
const {stripTypeScriptTypes} = require('node:module')
const {z} = require('zod')

test('Euler v3 → echte ZOE-Importschemata → Supporter-Zuordnung DE und FR, offline', async () => {
  const route=readFileSync('app/api/sync/live-rooms/route.ts','utf8')
  const src=route.slice(route.indexOf('const MAX_FUTURE_MS'),route.indexOf('const CheckSchema'))
  const {EventSchema,MetricSchema}=new Function('z',stripTypeScriptTypes(src)+'; return {EventSchema,MetricSchema}')(z)
  const code=stripTypeScriptTypes(readFileSync('lib/supporter/events.ts','utf8'))
  const {attributeEvents}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'))
  const script="from test_zoe_euler import *; print(json.dumps([NOW,ROOM,HOST,[context(m).convert(sample(),LIST,NOW) for m in ['DE','FR']]]))"
  const [now,room,creatorId,pairs]=JSON.parse(execFileSync(process.env.PYTHON || (process.platform==='win32'?'python':'python3'),
    ['-B','-c',script],{cwd:'tools',encoding:'utf8'}))
  for(const [index,market] of ['DE','FR'].entries()){
    const events=pairs[index].events.map(x=>EventSchema.parse(x))
    // aus R5 uebernommen, an Nachtrag04/supporter_gifts angepasst: Serie ohne groupId = msgId
    assert.deepEqual(events.map(x=>x.event_id),['g:'+room+':1:wl_19','v:'+room+':wl_19'])
    const metric=MetricSchema.parse(pairs[index].metrics[0])
    assert.equal(metric.market,market)
    assert.equal(metric.viewers_now,0)
    const result=attributeEvents(events,[{market,room,creatorId,handle:'test',start:now-10000}],now)
    assert.equal(result.gifts.length,1)
    assert.equal(result.gifts[0].catalogDiamonds,null)
    assert.equal(result.gifts[0].recipientId,creatorId)
    assert.equal(result.visits.length,1)
  }
})
