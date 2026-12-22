import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
const read = p => readFileSync(new URL('../'+p,import.meta.url),'utf8').replace(/\r\n/g,'\n')
const settle = () => new Promise(resolve=>setImmediate(resolve))
async function mount(start='today',market='DE',count=11, delivered=8){
  const nodes = {}, calls=[], routes=[], handlers={}, storage=new Map()
  const lookup = key => nodes[key] ??= {after(){},dataset:{},innerHTML:'',addEventListener(){},querySelectorAll(){return []},classList:{toggle(){},remove(){},add(){}}}
  const root={querySelector:lookup,addEventListener:(k,fn)=>handlers[k]=fn}
  const store={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)}
  const window={sessionStorage:store,localStorage:store,location:{assign:s=>routes.push(s)},scrollTo(){},addEventListener(){},removeEventListener(){},dispatchEvent(){}}
  const ctx=vm.createContext({window,AbortController,Event,setInterval(){},clearInterval(){},setTimeout(){},clearTimeout(){}})
  vm.runInContext(read('public/zoe-ui/zoe.js'),ctx)
  const query=async args=>{
    calls.push(args)
    const items=Array.from({length:count?delivered:0},(_,i)=>({id:String(i),handle:'team_'+i,own:true,live:true,diamonds:20-i}))
    if(args.view==='own')items.push({id:'X',handle:'offline',own:true,live:false})
    return {total:items.length,items,counts:{own:count,live:0,mine:0},summary:{asOf:'Test'}}
  }
  window.ZoeUI.mount({shadowRoot:root},{query,decide(){}},{start,market})
  await settle()
  async function click(a){
    const button={dataset:{a},closest(){return null},setAttribute(){}}
    handlers.click({target:{closest:()=>button}})
    await settle()
  }
  return {click,calls,routes,storage,html:key=>lookup(key).innerHTML,body:()=>lookup('#body').innerHTML}
}
test('Heute und Menü führen zur gemeinsamen Planung, ohne lokale Termindaten',async()=>{
  const ui=await mount()
  // Update 7: "Heute im Fokus" zeigt Push nur bei heutigem Auslöser; der Weg zur Planung bleibt im Menü
  assert.match(ui.html('aside'),/go-push/)
  await ui.click('go-push')
  assert.deepEqual(ui.routes,['/portal/admin/planung'])
  assert.deepEqual(ui.calls.map(q=>q.view),['today'])
  // Integration 1.4: nur Darstellung (ZOE 1.1, zoe.color.v1) im Speicher, keine Termindaten
  assert.deepEqual([...ui.storage.keys()].filter(k=>k!=='zoe.color.v1'),[])
})
test('Land und Originalmarke wechseln, Push bleibt in FR aus',async()=>{
  const ui=await mount()
  assert.match(ui.html('header'),/zoe-de-161\.webp/)
  await ui.click('market-FR')
  assert.match(ui.html('header'),/zoe-fr-161\.webp/)
  assert.doesNotMatch(ui.body()+ui.html('aside'),/go-push/)
  await ui.click('go-push')
  assert.deepEqual(ui.routes,[])
  assert.equal(ui.calls.at(-1).market,'FR')
  // Integration 1.4: Darstellung kommt aus ZOE 1.1 (Mehr -> Darstellung, data-zoe-mode), kein eigener Palette-Knopf
  assert.equal(ui.storage.get('zoe:market'),'FR')
})
test('LIVE zeigt nur eigene Lives aus der vollständigen verfügbaren Seite, mit Abdeckung',async()=>{
  assert.match(read('app/portal/admin/zoe/page.tsx'),/start="own"/)
  const ui=await mount('own')
  assert.equal(ui.calls[0].view,'today')
  assert.equal(ui.calls[0].order,'diamonds')
  assert.match(ui.body(),/8 von 11/)
  assert.match(ui.html('#results'),/team_7/)
  assert.doesNotMatch(ui.html('#results'),/offline/)
  await ui.click('own-all')
  assert.equal(ui.calls.at(-1).view,'own')
  assert.match(ui.html('#results'),/offline/)
  await ui.click('own-now')
  assert.equal(ui.calls.at(-1).view,'today')
  await ui.click('go-live')
  assert.equal(ui.calls.at(-1).view,'live')
})
test('Kein Messwert und bestätigte Null bleiben unterscheidbar',async()=>{
  assert.match((await mount('own','DE',null)).html('#results'),/Stand unklar/)
  assert.match((await mount('own','DE',0)).html('#results'),/niemand live/)
})
test('Klick auf Jetzt LIVE öffnet alle 81 gelieferten Streams ohne Blättern',async()=>{
  const ui=await mount('today','DE',81,81)
  assert.match(ui.body(),/data-a="go-own">Jetzt LIVE/)
  await ui.click('go-own')
  const entries=ui.html('#results')
  assert.equal((entries.match(/<article /g)||[]).length,81)
  assert.doesNotMatch(entries,/data-a="next"|data-a="prev"/)
})
