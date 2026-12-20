/* ZOE 1.1 · Marke und Darstellung (aus brand.mjs der Übergabe 19.12.2026, Aura).
   Gleiche Logik wie brand.mjs, nur als Skriptteil des Bundles (ohne export),
   weil zoe.js und scout-1.1.js als einfache Skripte geladen werden.
   * Webversionen der Drive-PNGs, vollständig und proportional verkleinert.
   * Keine Schrift-/SVG-Marke, kein Filter, kein Beschnitt.
   * Modus "white"/"black" in localStorage zoe.color.v1, Land getrennt davon. */
const zoeBrandMap=Object.freeze({
 /* DE und FR aus dem Paket 1.6.1. */
 DE:{src:'/brand/zoe-de-161.webp',alt:'ZOE★ Star Agency'},
 FR:{src:'/brand/zoe-fr-161.webp',alt:'ZOE★ Star France'}
});
/* ZOE 1.5: Länderumschalter mit Flaggen (oben rechts), zugänglicher Name je Land */
const zoeFlags=Object.freeze({
 DE:{name:'Deutschland',svg:'<svg viewBox="0 0 5 3" width="30" height="18" aria-hidden="true"><rect width="5" height="1" fill="#000"/><rect y="1" width="5" height="1" fill="#D00"/><rect y="2" width="5" height="1" fill="#FFCE00"/></svg>'},
 FR:{name:'Frankreich',svg:'<svg viewBox="0 0 3 2" width="27" height="18" aria-hidden="true"><rect width="1" height="2" fill="#0055A4"/><rect x="1" width="1" height="2" fill="#fff"/><rect x="2" width="1" height="2" fill="#EF4135"/></svg>'}
});
function marketSwitch(current){
 return '<div class="market flags" role="group" aria-label="Land wählen">'+['DE','FR'].map(m=>
  '<button type="button" data-a="market-'+m+'" class="flag'+(current===m?' on':'')+'" aria-pressed="'+(current===m)+'" aria-label="'+zoeFlags[m].name+'" title="'+zoeFlags[m].name+'">'+zoeFlags[m].svg+'</button>').join('')+'</div>';
}
function brandFor(market){
 if(!Object.hasOwn(zoeBrandMap,market))throw new Error('ZOE market required');
 return {...zoeBrandMap[market]};
}
function logo(market){
 const {src,alt}=brandFor(market);
 return '<img class="zoe-brand" width="60" height="60" src="'+src+'" alt="'+alt+'" fetchpriority="high">';
}

function agencyHome(market){
 const name=market==='FR'?'Star France':'Star Agency';
 const title=brandFor(market).alt+' · Dashboard';
 return '<button class="brand zoe" type="button" aria-label="'+title+'" data-a="go-today">'+logo(market)+
 '<span aria-hidden="true"><strong>ZOE<svg class="gold-star" viewBox="0 0 24 24"><path fill="#edb938" d="M12 .75l3.44 7 7.72 1.12-5.58 5.44 1.32 7.68-6.9-3.62-6.9 3.62 1.32-7.68L.84 8.87l7.72-1.12Z"/></svg></strong><small>'+name+'</small></span></button>';
}
function appearanceButton(){
 return '<button type="button" class="appearance" data-appearance aria-label="Dunkelmodus" aria-pressed="false">'+
 '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path class="moon" d="M20.7 14A9 9 0 0 1 10 3.3 9 9 0 1 0 20.7 14Z"/><g class="sun"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/></g></svg></button>';
}
const zoeColorKey='zoe.color.v1';
function readTheme(){
 try{return localStorage.getItem(zoeColorKey)==='black'?'black':'white'}catch{return 'white'}
}
function applyBrand(shell,market,mode=readTheme()){
 const info=brandFor(market);
 if(!['black','white'].includes(mode))throw new Error('ZOE mode required');
 shell.dataset.zoeMarket=market;
 shell.dataset.zoeTheme=mode;
 shell.querySelectorAll('img.zoe-brand').forEach(img=>{
  img.alt=info.alt;
  if(img.getAttribute('src')!==info.src){img.removeAttribute('data-failed');img.setAttribute('src',info.src)}
 });
 shell.querySelectorAll('[data-zoe-mode]').forEach(btn=>btn.setAttribute('aria-pressed',String(btn.dataset.zoeMode===mode)));
 shell.querySelectorAll('[data-appearance]').forEach(btn=>{
  btn.setAttribute('aria-pressed',String(mode==='black'));
  btn.title=mode==='black'?'Hell einstellen':'Dunkel einstellen';
 });
 try{localStorage.setItem(zoeColorKey,mode)}catch{}
 return mode;
}
/* Einmal nach mount() aufrufen. Bei neu gerenderten Kopfzeilen logo(market) erneut einsetzen. */
function bindBrand(shell,initialMarket){
 let market=initialMarket,mode=applyBrand(shell,market);
 const click=e=>{
  const toggle=e.target.closest?.('[data-appearance]');
  if(toggle&&shell.contains(toggle)){
   mode=applyBrand(shell,market,mode==='white'?'black':'white');
   return;
  }
  const btn=e.target.closest?.('[data-zoe-mode]');
  if(btn&&shell.contains(btn))mode=applyBrand(shell,market,btn.dataset.zoeMode);
 };
 /* Ladefehler: Platz leer halten (keine Ersatzmarke) und Fehler melden */
 const broken=e=>{
  const img=e.target;
  if(img&&img.matches?.('img.zoe-brand')){img.setAttribute('data-failed','1');console.error('ZOE-Logo konnte nicht geladen werden:',img.getAttribute('src'))}
 };
 shell.addEventListener('click',click);
 shell.addEventListener('error',broken,true);
 return {
  update(next){mode=applyBrand(shell,next,mode);market=next},
  mode(){return mode},
  dispose(){shell.removeEventListener('click',click);shell.removeEventListener('error',broken,true)}
 };
}
