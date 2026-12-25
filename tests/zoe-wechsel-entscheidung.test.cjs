// Tests mit echtem ZOE-Mount und simuliertem DOM, ohne Netz und ohne Wartezeit.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = name => fs.readFileSync(path.resolve(__dirname, '../vendor/zoe-ui/src', name+'.js'), 'utf8');
const scripts = ['icons','brand','live-links','creator-detail','ui','supporter','meine-creator'].map(source).join('\n');
const tick = () => new Promise(resolve => setImmediate(resolve));

async function setup(t, start='live') {
  const timers = new Map(), nodes = {}, calls = [], edits = [], listeners = {}, pending = {};
  const person = {id:'de1', handle:'beispiel', market:'DE', eligible:'free', status:'active',
    live:true, session:1000, version:1, takeRoom:'7001', diamonds:5, minutes:2, own:start==='own'};
  const data = {counts:{live:1,own:1,master:1,watch:0}, total:1, items:[person],
    summary:{asOf:'10:00'},feedOK:true,teamOK:true};
  let timer=0, controls=[];
  const storage = {getItem:()=>null,setItem(){}};
  const win = {addEventListener(k,fn){listeners[k]=fn},removeEventListener(){},dispatchEvent(){},
    history:{pushState(){}},location:{pathname:'/portal/admin/zoe',search:'',hash:''},
    scrollTo(){},sessionStorage:storage};
  function node() {
    return {events:{},dataset:{},hidden:true,classList:{toggle(){},remove(){}},after(){},
      querySelector:k=>nodes[k]??=node(), querySelectorAll:k=>k==='.tools .switch [data-a]'?controls:[],
      addEventListener(k,fn){this.events[k]=fn},removeEventListener(){},contains:()=>true,
      setAttribute(k,v){this[k]=v},showModal(){this.open=true},close(){this.open=false}};
  }
  const root=node();
  const ctx={window:win,document:{cookie:'zoe_admin_region=DE'},localStorage:storage,AbortController,Event,
    setInterval:()=>1,clearInterval(){},setTimeout(fn,ms){timers.set(++timer,{fn,ms});return timer},
    clearTimeout(id){timers.delete(id)},console,styles:''};
  vm.runInNewContext(scripts,ctx);
  const api={
    query(q){calls.push(q);if(q.limit===48)return new Promise(done=>{pending.returnPage=()=>done(data)});return Promise.resolve(data)},
    decide(q){edits.push(q);return new Promise((ok,fail)=>{pending.retry=()=>fail({retry:'pruefung'})})},
  };
  const app=win.ZoeUI.mount({shadowRoot:root},api,{start,market:'DE'});
  t.after(()=>app.destroy());
  await tick();
  const click=a=>root.events.click({target:{closest:()=>({dataset:{a},closest:()=>({dataset:{id:person.id}})})}});
  const back=hash=>{win.location.hash=hash;listeners.popstate()};
  const next=()=>[...timers.values()].find(x=>x.ms===30000);
  const capture=()=>{
    controls=[...nodes['#body'].innerHTML.matchAll(/<button data-a="(grid|list)"([^>]*)>/g)].map(([,a,attrs])=>{
      const c=node();
      c.dataset.a=a;
      c.on=attrs.includes('class="on"');
      c['aria-pressed']=attrs.match(/aria-pressed="([^"]+)"/)?.[1];
      c.classList.toggle=(k,v)=>{if(k==='on')c.on=v};
      return c;
    });
    return controls;
  };
  return {click,back,pending,edits,calls,next,nodes,capture,app,root,data};
}

test('Browser zurück während der ersten Bestätigung verhindert späteren Autostart',async t=>{
  const ui=await setup(t);
  const request=ui.click('mine');
  ui.back('#zoe-mine');
  await tick();
  assert.equal(ui.calls.at(-1).view,'mine');
  ui.pending.retry();
  await request;
  assert.equal(ui.next(),undefined);
  assert.equal(ui.edits.length,1);
});
for (const action of ['market-FR','cancel-take','back']) {
  test(action+' beendet laufendes Warten auch bei später Profilantwort',async t=>{
    const ui=await setup(t);
    const request=ui.click('mine');
    ui.pending.retry();
    await request;
    assert.equal(ui.nodes['#take-status'].hidden,false);
    const step=ui.next().fn();
    assert.equal(ui.calls.at(-1).limit,48);
    if(action==='back')ui.back('#zoe-mine');else ui.click(action);
    ui.pending.returnPage();
    await step;
    await tick();
    assert.equal(ui.edits.length,1);
    assert.equal(ui.nodes['#take-status'].hidden,true);
    if(action==='market-FR'){
      assert.equal(ui.calls.at(-1).market,'FR');
      assert.equal(ui.nodes['.toast'].hidden,false);
      assert.match(ui.nodes['.toast'].innerHTML,/Markt gewechselt/);
    }
    if(action==='back')assert.match(ui.nodes['.toast'].innerHTML,/Ansicht gewechselt/);
  });
}
test('Meine Creator: gewählte Darstellung sofort visuell und für Screenreader aktiv',async t=>{
  const ui=await setup(t,'own');
  const controls=ui.capture();
  function check(mode){
    assert.equal(controls.length,2);
    for(const c of controls){
      assert.equal(c.on,c.dataset.a===mode);
      assert.equal(c['aria-pressed'],String(c.on));
    }
  }
  check('grid');
  ui.click('list');
  check('list');
  assert.match(ui.nodes['#results'].innerHTML,/class="rows"/);
  ui.click('grid');
  check('grid');
  assert.match(ui.nodes['#results'].innerHTML,/class="grid"/);
  assert.equal(ui.calls.length,1);
});

for (const [state,teamOK,expected] of [
  ['unclear',true,/LIVE-Stand unklar/],['complete',false,/LIVE-Stand unklar/],
  ['incomplete',true,/Keine Treffer im geladenen Teil/],['complete',true,/Keine Treffer<\/strong>/],
]) test('Eigene LIVE-Suche ohne Treffer: '+state+', Teamquelle '+teamOK, async t=>{
  const ui=await setup(t,'own');
  Object.assign(ui.data,{total:0,items:[],teamOK,ownList:{state,shown:1,total:2,note:'Test'}});
  ui.root.events.input({target:{id:'find',value:'beispiel'}});
  ui.app.refresh();
  await tick();
  assert.match(ui.nodes['#results'].innerHTML,expected);
  assert.match(ui.nodes['#results'].innerHTML,/data-a="clear"/);
});
