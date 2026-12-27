import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
const read = p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')
const source=stripTypeScriptTypes(read('lib/zoe-ui/supporter.ts'))
const {supporterAlerts}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'))
const ui=read('vendor/zoe-ui/src/ui.js')
const panel=new Function(ui.slice(ui.indexOf('const fmt='),ui.indexOf('const tag='))+'\n'+read('vendor/zoe-ui/src/supporter.js')+'\nreturn supporterPanel')()
const now=Date.parse('2026-12-19T20:20:00Z')
const iso=s=>new Date(now+s*1000).toISOString()
const host={id:'creatorA',room:'123',live:true,market:'DE',start:now-600000,checked:now-10000,
 row:{handle:'creator_a',creator_id:'creatorA',market:'DE',room_id:'123',is_team:false}}
const gift={kind:'gift',supporter_ref:'m:Team Alpha',event_id:'1',room_id:'123',market:'DE',recipient_role:'host',final:true,realtime:true,occurred_at:iso(-20),gift_count:3,gift_name:'Rose'}
const alerts=(events,opts={},rows=[host])=>supporterAlerts({events,rooms:rows,armedAt:now-300000,connected:true,problem:null,...opts},rows,'DE',now)
test('Führender Punkt bleibt im Empfänger und Alarm-Link erhalten',()=>{
 const forHandle=handle=>alerts([gift],{},[{...host,row:{...host.row,handle}}])
 const hits=forHandle('@.creator_a')
 assert.equal(hits.length,1)
 assert.equal(hits[0].handle,'.creator_a')
 assert.ok(panel(hits,'DE',false,{state:'active',roomWs:'ok'}).includes('href="https://www.tiktok.com/@.creator_a/live"'))
 for(const h of ['.','..','.creator_a.','a/b','a b','.'+'a'.repeat(24)])assert.deepEqual(forHandle(h),[])
})
test('Mehrere Supporter pro Host, neuestes Geschenk zuerst, Duplikat nur einmal',()=>{
 const a=alerts([gift,{...gift},{...gift,event_id:'2',occurred_at:iso(-12),supporter_ref:'hash:abcdef01234567'}])
 assert.equal(a.length,2)
 assert.equal(a[0].supporter,'Markiert #abcdef')
 assert.equal(a[1].supporter,'Markiert Team Alpha')
 assert.equal(a[1].count,3)
 assert.doesNotMatch(JSON.stringify(a),/01234567|event_id|room_id|diamonds/)
})
test('Nur bestätigte Host-Geschenke im selben Raum ab Aktivierung',()=>{
 for (const patch of [{supporter_marked:false},{kind:'visit'},{recipient_role:'guest'},{recipient_role:'unknown'},
  {final:false},{realtime:false},{market:'FR'},{room_id:'456'},{event_id:''},{gift_count:0},{gift_count:1.2},
  {supporter_ref:null},{occurred_at:iso(-301)},{occurred_at:iso(1)},{occurred_at:'?'}])
   assert.deepEqual(alerts([{...gift,...patch}]),[])
 assert.deepEqual(alerts([gift],{},[]),[])
 assert.deepEqual(alerts([gift],{rooms:[host,{...host,id:'B'}]}),[])
 assert.deepEqual(alerts([gift,{...gift,recipient_role:'guest'}]),[])
})
test('Watchlist-Markierung wl:<id> erscheint in der Glocke (Agent 04)',()=>{
 const a=alerts([{...gift,supporter_ref:'wl:7'}])
 assert.equal(a.length,1)
 assert.equal(a[0].supporter,'Watchlist #7')
})
test('Nach neuem Geschenk bis zur erneuten Freigabe zurückhalten',()=>{
 const events=[gift,{...gift,event_id:'2',occurred_at:iso(-1)}]
 assert.deepEqual(alerts(events),[])
 assert.equal(alerts(events,{},[{...host,checked:now}]).length,2)
 assert.equal(alerts(events,{armedAt:null}),null)
 assert.equal(alerts(events,{connected:false}),null)
})
test('Anzeige schützt Text, meldet keine falsche Null und verlinkt nur TikTok-Hosts',()=>{
 const rows=alerts([{...gift,gift_name:'<svg onload="bad()">'}])
 const html=panel(rows,'DE',false)
 assert.match(html,/21:19/)
 assert.match(html,/https:\/\/www.tiktok.com\/@creator_a\/live/)
 assert.match(html,/3 × &lt;svg/)
 assert.doesNotMatch(html,/<svg onload/)
 // aaa9c72: Alarmstatus getrennt von der Raumverbindung, keine irreführende "deaktiviert"-Meldung
 assert.match(panel(null,'DE',false,{state:'nicht_scharf'}),/nicht scharfgeschaltet/)
 assert.match(panel(null,'DE',false),/nicht geladen werden/)
 assert.match(panel([],'DE',false,{state:'aktiv',roomWs:'ok',gifts:0,visits:0}),/keine bestätigten/)
 assert.doesNotMatch(panel([],'DE',false),/keine bestätigten/)
 assert.doesNotMatch(panel(rows,'DE',true),/creator_a/)
})

const focusSource=stripTypeScriptTypes(read('lib/heute/fokus.ts'))
const {focusTasks}=await import('data:text/javascript;base64,'+Buffer.from(focusSource).toString('base64'))
const supporterTask=rows=>focusTasks({now,market:'DE',supporter:rows?.length??null}).find(t=>t.key==='supporter')
test('Fokus zählt Hinweise, eine Dreierserie ist ein Hinweis',()=>{
 const single=supporterTask(alerts([gift,{...gift}]))
 assert.equal(single.value,1)
 assert.equal(single.unit,'Hinweis')
 assert.equal(single.action,'alerts')
})
test('Fokus unterscheidet zwei Hinweise von fünf einzelnen Geschenken',()=>{
 const two=supporterTask(alerts([gift,{...gift,event_id:'2',gift_count:2}]))
 assert.equal(two.value,2)
 assert.equal(two.unit,'Hinweise')
})
test('Fokus ohne bestätigte Hinweise hat keine Alarmaufgabe',()=>{
 assert.equal(supporterTask(null),undefined)
 assert.equal(supporterTask(alerts([])),undefined)
})
