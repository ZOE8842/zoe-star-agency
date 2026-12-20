const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm")
const tick=()=>new Promise(r=>setImmediate(r))
function mount(file){
 const nodes={}, loads=[], path=[], edits=[], store=new Map()
 const localStorage={getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)}
 const win={addEventListener(){},removeEventListener(){},scrollTo(){},sessionStorage:localStorage,location:{assign:s=>path.push(s)}}
 function node(){return {classList:{toggle(){},remove(){}},dataset:{},events:{},querySelector:k=>nodes[k]??=node(),querySelectorAll:()=>[],contains:()=>true,addEventListener(k,f){this.events[k]=f},removeEventListener(){},setAttribute(k,v){this[k]=v},showModal(){this.open=true},close(){this.open=false}}}
 const root=node()
 const ctx={window:win,localStorage,AbortController,setInterval:()=>1,setTimeout:()=>1,clearInterval(){},clearTimeout(){},console}
 vm.runInNewContext(fs.readFileSync('public/zoe-ui/'+file,'utf8'),ctx)
 const app=win.ZoeUI.mount({shadowRoot:root},{query:q=>new Promise((resolve,reject)=>loads.push({...q,resolve,reject})),decide(q){edits.push(q);throw Error('test')}},{start:'live',market:'DE'})
 const click=(a,id)=>root.events.click({target:{closest:s=>s==='[data-a]'?{dataset:{a},closest:()=>id?{dataset:{id}}:null}:null}})
 const profile={id:'de1',handle:'probe_de',market:'DE',eligible:'free',status:'active',session:1000,live:true,version:1,diamonds:600,minutes:20}
 const resolve=async(p=profile)=>{loads.at(-1).resolve({counts:{live:1,own:0,master:1,watch:1},total:p?1:0,items:p?[p]:[],summary:{asOf:'10:00'},feedOK:true});await tick()}
 return {app,click,nodes,loads,resolve,path,profile,edits}
}
for(const file of ['zoe.js','scout-1.1.js']){
 test(file+' Länderwechsel und Fehler ohne fremde Daten',async()=>{
   const {app,click,nodes,loads,resolve,path}=mount(file)
   await resolve()
   assert.match(nodes['#results'].innerHTML,/probe_de/)
   click('market-FR')
   assert.match(nodes['#body'].innerHTML,/geladen/)
   assert.equal(nodes['header .bell'].disabled,true)
   assert.doesNotMatch(nodes.aside.innerHTML,/Push-Planung/)
   loads.at(-1).reject(Error('mock'))
   await tick()
   assert.match(nodes.header.innerHTML,/Menü öffnen/)
   assert.match(nodes['#body'].innerHTML,/Erneut versuchen/)
   click('alerts');assert.ok(!nodes.dialog.open)
   click('more');assert.doesNotMatch(nodes.dialog.innerHTML,/Push-Planung/)
   click('close');click('market-DE');click('go-push')
   assert.deepEqual(path,['/portal/admin/planung']);app.destroy()
 })
 test(file+' nur eine gefilterte Anfrage für Supporter',async()=>{
   const {app,click,loads,resolve}=mount(file)
   await resolve();click('showwatch')
   assert.equal(loads.length,2)
   assert.ok(loads.at(-1).support==='gift'||loads.at(-1).only);app.destroy()
 })
 test(file+' veraltetes Profil wird geschlossen',async()=>{
   const {app,click,resolve,nodes,profile,edits}=mount(file)
   await resolve();click('profile',profile.id)
   assert.ok(nodes.dialog.open)
   nodes['[data-id]']={dataset:{id:profile.id}}
   app.refresh();await resolve({...profile,eligible:'bound',version:2})
   assert.equal(nodes.dialog.open,false);assert.equal(edits.length,0);app.destroy()
 })
 test(file+' späte DE-Antwort überschreibt FR nicht',async()=>{
   const {app,click,loads,resolve,profile,nodes}=mount(file)
   click('market-FR');await resolve({...profile,market:'FR',handle:'probe_fr'})
   loads[0].resolve({counts:{},total:1,items:[profile],summary:{asOf:'alt'}});await tick()
   assert.match(nodes['#results'].innerHTML,/probe_fr/);assert.doesNotMatch(nodes['#results'].innerHTML,/probe_de/);app.destroy()
 })
}
test('ZOE Navigation, Tages-/Monatswechsel, eigene LIVE und Layoutwechsel',async()=>{
 const {app,click,loads,resolve,nodes}=mount('zoe.js')
 await resolve()
 for(const view of ['master','off','hidden','mine','today']){
  click('go-'+view);await resolve(null);assert.equal(loads.at(-1).view,view)
  assert.doesNotMatch(nodes['#body'].innerHTML,/nicht geladen/)
 }
 let before=loads.length;click('month');assert.match(nodes['#body'].innerHTML,/im Monat/);click('day');assert.equal(loads.length,before)
 click('go-own');await resolve(null);assert.equal(loads.at(-1).view,'today')
 before=loads.length;click('list');click('grid');assert.equal(loads.length,before)
 click('own-all');await resolve(null);assert.equal(loads.at(-1).view,'own');app.destroy()
})
test('Neue Sitzung bei unveränderter Version schließt altes Profil',async()=>{
 const {app,click,resolve,nodes,profile}=mount('zoe.js')
 await resolve();click('profile',profile.id)
 assert.ok(nodes.dialog.open);nodes['[data-id]']={dataset:{id:profile.id}}
 app.refresh();await resolve({...profile,session:2000})
 assert.equal(nodes.dialog.open,false);app.destroy()
})
