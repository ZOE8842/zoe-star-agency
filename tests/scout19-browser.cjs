// From the repository root, after node vendor/zoe-ui/build.cjs:
// CHROMIUM=/path/to/chromium node tests/scout19-browser.cjs
// Real UI bundle, in-memory adapter, no Supabase or TikTok connections.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');

function mountFixture() {
  const s = window.scout = {viewer:'one', hidden:[], taken:[], calls:[], feedOK:true};
  const api = {
    demo:false,
    async query({market, offset, limit, invitation}) {
      const rows = Array.from({length:53}, (_, i) => {
        const handle = 'scout_' + market.toLowerCase() + '_' + (i+1);
        return {
          id:handle, handle, market, version:9, status:'active', live:true,
          own:false, hidden:false, eligible:'free', diamonds:530-i, eyes:12, minutes:23,
          invitation:i%2?'regular':'premium',eligibilityAt:Date.now(),scoutSession:'a'.repeat(64), liveUrl:'https://www.tiktok.com/@'+handle+'/live'
        };
      }).filter(p=>!invitation||invitation==='all'||invitation===p.invitation).filter(p => !s.hidden.includes(s.viewer+'/'+p.id) && !s.taken.includes(p.id));
      return {
        items:rows.slice(offset,offset+limit), total:rows.length, feedOK:s.feedOK,
        sourceOK:true, counts:{master:53,live:rows.length}, summary:{asOf:'12:00'}
      };
    },
    async decide(payload,ticket) {
      s.calls.push(structuredClone(payload));
      if(payload.state==='off') s.hidden.push(s.viewer+'/'+payload.id);
      if(payload.state==='mine') {
        if(s.calls.filter(c=>c.id===payload.id).length===1) throw {zoe:'Prüfung',retryCheck:true,ticket:'server-ticket'};
        if(ticket!=='server-ticket') throw Error('missing server ticket');
        s.taken.push(payload.id);
      }
      return {revision:10, previous:'active'};
    }
  };
  window.app = window.ZoeUI.mount(document.querySelector('#mount'),api,{start:'live'});
}

async function check(browser,width,market) {
  const phone = width<500;
  const page = await browser.newPage({viewport:{width,height:820},hasTouch:phone,isMobile:phone,serviceWorkers:'block'});
  const errors = [];
  page.on('pageerror',e=>errors.push(String(e)));
  page.setDefaultTimeout(4500);
  await page.route('**/*',route=>{
    const url = new URL(route.request().url());
    if(url.origin==='http://localhost'){
      if(/^\/brand\/zoe-(de|fr)-161\.webp$/.test(url.pathname))
        return route.fulfill({path:path.resolve('public'+url.pathname),contentType:'image/webp'});
      if(url.pathname==='/') return route.fulfill({contentType:'text/html',body:
        '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0}</style><div id="mount"></div>'});
    }
    errors.push(url.href);
    return route.abort();
  });
  await page.clock.install();
  await page.goto('http://localhost/');
  await page.addScriptTag({path:path.resolve('public/zoe-ui/zoe.js')});
  await page.evaluate(mountFixture);

  const press = locator=>phone?locator.tap():locator.click();
  const id = n=>'scout_'+market.toLowerCase()+'_'+n;
  const card = n=>page.locator('article[data-id="'+id(n)+'"]');
  const decisions = ()=>page.evaluate(()=>window.scout.calls);
  const refresh = patch=>page.evaluate(patch=>{
    Object.assign(window.scout,patch);
    window.app.refresh();
  },patch);
  const cancel = page.locator('[data-a="abort-take"]');
  await press(page.getByLabel(market==='DE'?'Deutschland':'Frankreich',{exact:true}));
  await card(1).waitFor();
  assert.equal(await card(1).locator('.invite-tag').textContent(),'Premium');
  assert.equal(await card(2).locator('.invite-tag').textContent(),'Regulär');
  await press(card(1).locator('.cover'));
  assert.equal(await page.locator('dialog .invite-tag').textContent(),'Premium');
  await press(page.locator('dialog [data-a="close"]'));
  await press(page.locator('[data-a="type-regular"]'));
  await card(1).waitFor({state:'detached'});
  await card(2).waitFor();
  await press(page.locator('[data-a="type-premium"]'));
  await card(2).waitFor({state:'detached'});
  await card(1).waitFor();
  await press(page.locator('[data-a="type-all"]'));
  await card(2).waitFor();
  const next = page.locator('[data-a="next"]');
  for(let i=0;i<5 && await next.count();i++) await press(next);
  await card(53).waitFor();
  assert.equal(await next.count(),0);
  const link = card(53).locator('a.ttlink');
  assert.equal(await link.getAttribute('href'),'https://www.tiktok.com/@'+id(53)+'/live');
  assert.equal(await link.getAttribute('target'),'_blank');
  assert.match(await link.getAttribute('rel'),/\bnoopener\b/);
  assert.equal(await page.locator('iframe').count(),0);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  assert.ok(await page.locator('.main').evaluate(el=>el.scrollWidth<=el.clientWidth+1));

  await press(card(53).locator('[data-a="off"]'));
  await card(53).waitFor({state:'detached'});
  const [red] = await decisions();
  assert.equal(red.id,id(53));
  assert.equal(red.state,'off');
  assert.equal(red.confirm,undefined);
  await refresh({viewer:'two'});
  await card(53).waitFor();
  await refresh({viewer:'one'});
  await card(53).waitFor({state:'detached'});

  await press(card(52).locator('[data-a="mine"]'));
  await press(cancel);
  await page.clock.fastForward(3800);
  await card(52).waitFor();
  assert.equal((await decisions()).length,2,'Abbruch verhindert weitere Versuche');

  await press(card(51).locator('[data-a="mine"]'));
  await cancel.waitFor();
  const before = await decisions();
  assert.equal(before.length,3);
  assert.equal(before[2].id,id(51));
  assert.equal(before[2].state,'mine');
  assert.equal(before[2].version,9);
  assert.equal(before[2].scoutSession,'a'.repeat(64));
  await page.clock.fastForward(3200);
  await card(51).waitFor({state:'detached'});
  const after = await decisions();
  assert.equal(after.length,4);
  assert.deepEqual(after[3],before[2]);
  await refresh({viewer:'two'});
  await card(53).waitFor();
  assert.equal(await card(51).count(),0,'Zuordnung sperrt das Profil für beide Nutzer');

  await refresh({feedOK:false});
  await card(53).waitFor({state:'detached'});
  assert.equal(await page.locator('article, .ttlink, [data-a="mine"]').count(),0);
  assert.deepEqual(errors,[]);
  console.log('OK',width,market,'Scouting, Seite 3, Ausblenden, Abbruch, Zuordnung und veraltete Daten');
  await page.close();
}

(async()=>{
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM || undefined});
  try {
    for(const width of [375,1440]) for(const market of ['DE','FR']) await check(browser,width,market);
  } finally { await browser.close(); }
})().catch(err=>{ console.error(err); process.exitCode=1; });
