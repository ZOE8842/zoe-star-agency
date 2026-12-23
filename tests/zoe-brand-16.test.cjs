const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm"),crypto=require('node:crypto')
const load=p=>fs.readFileSync(p,"utf8")
for (const [region,digest] of Object.entries({de:'596a969cb65a455b57cac6c42169f45f6b06ce131214e6ffc59236fb9a374c78',fr:'0574c89c6fefbb6ddee5d7aaa92e3456d32f083cfa23fd3af52b691e94b479ff'})){
 test(region+' Webversion des Drive-Originals',()=>assert.equal(crypto.createHash('sha256').update(fs.readFileSync('public/brand/zoe-'+region+'-161.webp')).digest('hex'),digest))
}
for(const file of ['zoe.js','scout-1.1.js'])for(const market of ['DE','FR'])test(file+' '+market+' Menü vor Daten, Dashboard, Modus und Land',async()=>{
 const nodes={},store=new Map(),loads=[]
 const localStorage={getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)}
 const win={addEventListener(){},removeEventListener(){},dispatchEvent(){},scrollTo(){},sessionStorage:localStorage}
 function node(){return {after(){},classList:{remove(){},toggle(){}},dataset:{},events:{},querySelector:k=>nodes[k]??=node(),querySelectorAll:s=>s==='[data-appearance]'?[toggle]:[],contains:()=>true,addEventListener(k,f){this.events[k]=f},removeEventListener(){},setAttribute(k,v){this[k]=v},showModal(){this.open=true},close(){this.open=false}}}
 const toggle=node(),root=node()
 vm.runInNewContext(load('public/zoe-ui/'+file),{window:win,localStorage,AbortController,Event,setInterval:()=>1,clearInterval(){},setTimeout:()=>1/* 7.1.9: Hinweis nach 12 s */,clearTimeout(){},console})
 const app=win.ZoeUI.mount({shadowRoot:root},{query:args=>{loads.push(args);return new Promise(()=>{})},decide(){throw Error()}},{start:'live',market})
 const shell=nodes['.shell'],html=nodes.header.innerHTML
 assert.match(html,new RegExp('/brand/zoe-'+market.toLowerCase()+'-161.webp'))
 assert.match(html,/class="gold-star".*fill="#edb938"/)
 assert.match(html,/class="menu-open"/)
 assert.match(html,/class="market flags".*<\/div><button type="button" class="appearance"/)
 const mode=()=>shell.events.click({target:{closest:s=>s==='[data-appearance]'?toggle:null}})
 mode();assert.equal(shell.dataset.zoeTheme,'black');assert.equal(toggle['aria-pressed'],'true')
 assert.equal(store.get('zoe.color.v1'),'black')
 const click=a=>root.events.click({target:{closest:s=>s==='[data-a]'?{dataset:{a},closest:()=>null}:null}})
 click('more');assert.match(nodes.dialog.innerHTML,/Meine Creator/);assert.match(nodes.dialog.innerHTML,/Dashboard/)
 click('go-today');assert.equal(loads.at(-1).view,'today')
 const other=market==='DE'?'FR':'DE'
 click('market-'+other);assert.equal(shell.dataset.zoeMarket,other);assert.equal(shell.dataset.zoeTheme,'black')
 mode();assert.equal(shell.dataset.zoeTheme,'white')
 app.destroy()
})
