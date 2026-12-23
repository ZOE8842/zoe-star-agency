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

// HISTORIE-1015 (Codex 23.12.): Die Raumerfassung belegt mit ENTER nur den Eintritt, nicht die Anwesenheit.
// Ohne handle in der Karteikarte darf kein "Nicht @ zugerechnet." erscheinen.
test('Historische Besuche belegen nur den Eintritt, Gastgeschenke bleiben ohne Host-Zuordnung',()=>{
  for (const own of [true,false]) {
    const support={giftTotal:0,unassigned:{guest:1},visits:[{supporter:'Watchlist #19',at:'2026-12-22T11:00:00Z'}],visitTotal:1}
    const html=panel({...detail,own,support},'ok')
    assert.doesNotMatch(html,/@undefined|@ zugerechnet|im Raum seit/)
    assert.match(html,/Eintritt am 22\.12\.2026, 12:00 Uhr/)
    assert.match(html,/Nicht diesem Creator zugerechnet/)
    assert.match(html,/1 Geschenk markierter Supporter im Raum nicht zugeordnet/)   // HISTORIE-1015b: Einzahl
    assert.match(html,/Besuche \(Eintritt, kein Geschenk\)/)
    assert.doesNotMatch(html,/Anwesenheit|anwesend/)
  }
})

test('HISTORIE-1015: mit handle (Supporter-Ansicht) bleibt die Nennung @handle erhalten, Zaehlweise unveraendert',()=>{
  const block = new Function('esc','fmt',src('supporter')+'\nreturn supportBlock')(String,String)
  const html = block({handle:'abc.de',supporter:{giftTotal:0,unassigned:{guest:2},visits:[],visitTotal:0}},'ok','ok')
  assert.match(html,/2 Geschenke markierter Supporter im Raum nicht zugeordnet \(an Gäste\)\. Nicht @abc\.de zugerechnet\./)
  assert.doesNotMatch(html,/diesem Creator/)
})

test('Besuche und Raumgeschenke stehen auch ohne Host-Beleg in der geschlossenen Historie',()=>{
  for(const own of [true,false]){
    const summary=(state,support)=>panel({...detail,own,support},state,'blocked').split('<summary>')[1].split('</summary>')[0]
    const s={giftTotal:0,inRoomTotal:2,visitTotal:1,gifts:[],visits:[],inRoom:[]}
    for(const state of ['ok','inactive']){
      const text=summary(state,s)
      assert.match(text,/1 Eintritt · 2 Geschenkereignisse im Raum \(Empfänger offen\)/)
      assert.doesNotMatch(text,/0 Geschenkereignisse/)
      if(state==='inactive')assert.match(text,/Erfassung gesperrt/)
    }
    assert.doesNotMatch(summary('missing',s),/Eintritt|Geschenk/)
    assert.match(summary('ok',{...s,giftTotal:3,visitTotal:2}),/3 Geschenkereignisse an den Creator · 2 Eintritte · 2 Geschenkereignisse im Raum/)
  }
})
