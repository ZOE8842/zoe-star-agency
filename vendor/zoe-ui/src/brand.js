/* ZOE 1.1 · Marke und Darstellung (aus brand.mjs der Übergabe 19.12.2026, Aura).
   Gleiche Logik wie brand.mjs, nur als Skriptteil des Bundles (ohne export),
   weil zoe.js und scout-1.1.js als einfache Skripte geladen werden.
   * Nur die zwei Originalbilder unter /brand/ (bytegleich aus dem ZIP).
   * Keine Schrift-/SVG-Marke, kein Filter, kein Beschnitt.
   * Modus "white"/"black" in localStorage zoe.color.v1, Land getrennt davon. */
const zoeBrandMap=Object.freeze({
 DE:{src:'/brand/zoe-de.webp',alt:'ZOE Star Agency'},
 FR:{src:'/brand/zoe-fr.webp',alt:'ZOE Star France'}
});
function brandFor(market){
 if(!Object.hasOwn(zoeBrandMap,market))throw new Error('ZOE market required');
 return {...zoeBrandMap[market]};
}
function logo(market){
 const {src,alt}=brandFor(market);
 return '<img class="zoe-brand" width="60" height="60" src="'+src+'" alt="'+alt+'" fetchpriority="high">';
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
 try{localStorage.setItem(zoeColorKey,mode)}catch{}
 return mode;
}
/* Einmal nach mount() aufrufen. Bei neu gerenderten Kopfzeilen logo(market) erneut einsetzen. */
function bindBrand(shell,initialMarket){
 let market=initialMarket,mode=applyBrand(shell,market);
 const click=e=>{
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
