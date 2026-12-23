import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const src = file => readFileSync(new URL('../vendor/zoe-ui/src/'+file+'.js', import.meta.url),'utf8')
const panel = new Function('esc','fmt',src('supporter')+'\n'+src('creator-detail')+'\nreturn creatorDetailPanel')(String,String)
const detail = {own:false,connected:true,history:[],support:{giftTotal:0}}
test('H2: no confirmed zero in unavailable supporter history',()=>{
  for (const own of [true,false]) {
    const d = {...detail,own}
    for (const reason of ['blocked','stale','unreachable','not_connected']) {
      const html = panel(d,'inactive',reason)
      assert.doesNotMatch(html,/0 Geschenkereignisse/)
      assert.match(html,/Keine bestätigte Null/)
    }
    assert.match(panel(d,'inactive','blocked'),/Erfassung gesperrt/)
    assert.match(panel(d,'ok'),/0 Geschenkereignisse/)
    assert.doesNotMatch(panel(d,'missing'),/0 Geschenkereignisse/)
    assert.match(panel(d,'missing'),/nicht lesbar/)
  }
})
test('H2: prior evidence remains visible while blocked',()=>{
  const html = panel({...detail,support:{giftTotal:2,gifts:[]}},'inactive','blocked')
  assert.match(html,/2 Geschenkereignisse \(unvollständig\)/) // 00: Umlaut korrekt (Patch hatte ?)
  assert.match(html,/Erfassung gesperrt/)
})
test('H2: profile passes room and source state to history',()=>{
  assert.match(src('ui'),/creatorDetailPanel\(p\.detail,result\?\.supportState,result\?\.supportRoomWs\)/)
})
