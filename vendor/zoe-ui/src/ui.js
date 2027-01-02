/* ZOE-UI 1.0 · lokale Patches (Aura, 19.12.2026), markiert mit "ZOE-Patch":
   P1 Zaehlwerte aus dem Adapter (counts.live/own/watch) nur noch ueber fmt() ins HTML.
   P2 opts.logo: Original-Agenturlogo (nur gleiche Herkunft, Pfad mit "/") statt Platzhalter-Schriftmarke.
   P3 response.notice: Hinweis zu Datenstand/Abdeckung/Entwurf, escaped, ueber dem Inhalt.
   P4 Fehlertexte aus dem Adapter (error.zoe) escaped anzeigen statt nur Standardtext.
   P5 Stiller Refresh erneuert auch Kopf, Zaehler und Datenstand (Suchfeld bleibt erhalten).
   P6 Hintergrund-Refresh auch bei offenem Dialog/fokussiertem Suchfeld; Stand aelter als
      api.staleAfterMs (sonst 3 min): "Stand veraltet · zuletzt hh:mm", LIVE als "unklar".
   ZOE 1.1 (Aura, 19.12.2026), markiert mit "ZOE-1.1":
   U1 Marke nur über logo(market)/bindBrand aus brand.js (Originalbilder DE/FR), goldener Stern im Namen.
   U2 Darstellung in der Kopfzeile, Modus vor dem ersten Zeichnen.
   U3 Heute: Tageszahlen links, Jetzt live rechts (Desktop); mobil eine Spalte.
   U4 Rot = "Für mich ausblenden" (nur persönlich), Status "taken" = von jemand anderem reserviert.
   U5 opts.links: Rückweg in den klassischen Admin und zu Scout (ersetzt die zweite Leiste).
   U6 opts.onMarket: Land wird gespeichert (Cookie über den Adapter), unabhängig vom Modus.
   S1 Supporter 1.4: Schaltflaeche neben der Suche oeffnet Filter + Markierungen (supporter.js),
      Filterwert support (all|gift|visit) geht an api.query, auch in Masterliste und Meine Creator.
   S2 Supporter 1.4: Profil zeigt den Supporter-Block (wer -> wem, Geschenk, Menge, Zeit, Wert, Quelle).
   S3 Supporter 1.4: Glocke zeigt supporterPanel (CODE_04) aus response.alerts, Demo unveraendert.
   MC1 Meine Creator 1.4: "Jetzt LIVE" unter Meine Creator als Tabelle (meine-creator.js) mit
       Listenzustand und "–" mit Grund; Backstage-Analyse fuer einen gewaehlten eigenen Raum.
   Eigene Creator nur mit bestätigter Raum-ID, Scouting nur mit separater Videoquelle. */
const fmt=n=>n==null?'–':Number(n).toLocaleString('de-DE');
const esc=x=>String(x??'').replace(/[<>"'&]/g,k=>({'<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;','&':'&amp;'}[k]));
const ic=(k,s=19)=>`<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${svgIcons[k]||''}</svg>`;
const icon=(a,k,title,cls='',size=19,pressed)=>`<button data-a="${a}" class="${cls}" title="${esc(title)}" aria-label="${esc(title)}"${pressed===undefined?'':' aria-pressed="'+pressed+'"'}>${ic(k,size)}</button>`;
const btn=(a,html,cls='')=>`<button data-a="${a}" class="${cls}">${html}</button>`;
const tag=(name,n)=>`<span>${name}</span><b class="num">${fmt(n)}</b>`;
const time=n=>n==null?'–':n<60?n+' min':Math.floor(n/60)+'h '+String(n%60).padStart(2,'0')+'m';
const stone=()=>'<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24"><path fill="#50D8FF" d="M1 9 6 3H18L23 9 12 22Z"/><path fill="#A4F5FF" d="M1 9H23L18 3H6Z"/><path fill="#459BF6" d="M1 9H7L12 22ZM23 9H17L12 22Z"/><path fill="#FBFFFF" d="M7 9 12 3 17 9Z"/></svg>';
/* Hotfix 7.1.6 (C1): keine Masterliste in der App. Die Ansicht bleibt nur als Ziel-Umleitung auf LIVE-Scouting. */
const NO_MASTER=v=>v==='master'?'live':v;
const modes={live:'LIVE-Scouting',master:'Masterliste',mine:'Meine Auswahl',off:'Deaktiviert',hidden:'Für mich ausgeblendet'/* ZOE-1.1 U4 */,own:'Meine Creator',today:'Dashboard',push:'Push-Planung'};
function mount(el,api,opts={}){
 if(!api?.query||!api.decide)throw Error('ZOE adapter required');
 const root=el.shadowRoot||el.attachShadow({mode:'open'});
 root.innerHTML=`<style>${styles}</style><div class="shell"><aside></aside><div class="main"><header></header><div id="notice" role="note"></div><div id="stale" role="status"></div><div id="take-status" role="status" hidden></div><section id="body"></section></div><nav></nav><dialog aria-labelledby="zoe-dialog-title"></dialog><div class="toast" role="status" hidden></div></div>`;
 const $=s=>root.querySelector(s), on=(x,v)=>x===v?'on':'';
 const shell=$('.shell'),dialog=$('dialog');
 if(api.demo&&opts.portraits)shell.style.setProperty('--sheet','url("'+new URL(opts.portraits,document.baseURI).href+'")');
 let removeTiles=()=>{},disposed=false;
 /* Hotfix 7.1.5: "Bestaetigen" bei aelterer Pruefung. Nach Nesips Druck fordert der Server eine
    frische Pruefung an; die Oberflaeche wiederholt GENAU diesen Druck alle 30 s (hoechstens 25 Min.,
    nur solange die App offen ist) und bestaetigt, sobald die Pruefung frisch ist. Exklusivitaet und
    alle Regeln prueft weiter der Server (live_decide). Ein zweiter Druck oder Ablehnen bricht ab. */
 const AUTO_GAP_MS_U715=30000,AUTO_MAX_MS_U715=25*60000;let autoTake=null,autoGen=0;
 /* Codex-P2: autoGen macht auch einen noch ausstehenden Start ungueltig (Abbruch waehrend des ersten Aufrufs) */
 function stopAuto(){autoGen++;if(autoTake){clearTimeout(autoTake.timer);autoTake.cancelRead?.();autoTake.cancelDecision?.();autoTake=null;$('#take-status').hidden=true}}
 let view=Object.hasOwn(modes,opts.start)?NO_MASTER(opts.start):'live',market=opts.market==='FR'?'FR':'DE',order='diamonds',only=false,offset=0,search='',layout='grid',result,token=0,undo,notice,throttle,month=false,pending=false,slotMap={},cleanVideo,lastOk=0,stale=false,bgFailed=false,support='all';/* ZOE-Patch P6, S1 */
 // Nr. 59: Der Anzeigestandard ist keine bestaetigte Wahl fuer die Akademie.
 let chosenMarket=null;
 if(!api.demo){
   try{
     const regions=document.cookie.split(';').map(c=>c.trim()).filter(c=>c.startsWith('zoe_admin_region='));
     const saved=regions.length===1&&/^zoe_admin_region=(DE|FR)$/.exec(regions[0])?.[1];
     if(saved)market=chosenMarket=saved;
   }catch{}
 }
 // Only view names in the fragment. No IDs, search terms or personal links.
 const entryView=view,navURL=!api.demo&&/^\/portal\/admin\/zoe(?:\/|$)/.test(window.location?.pathname||'')&&!!window.history?.pushState;
 function routeView(){
   const key=/^#zoe-([a-z]+)$/.exec(window.location.hash)?.[1];
   return key&&key!=='push'&&Object.hasOwn(modes,key)?NO_MASTER(key):entryView;
 }
 function address(write){
   if(!navURL)return;
   document.title='ZOE★ · '+modes[view]+' · '+market;
   const goal=view===entryView?'':'#zoe-'+view;
   if(write&&goal!==window.location.hash)window.history.pushState(null,'',window.location.pathname+window.location.search+goal);
 }
 if(navURL)view=routeView();
 // L3: Nur den Rückweg dieses Tabs merken, keine Profile, Suchbegriffe oder Treffer.
 const returnKey='zoe:watchlist-return',listSelector='a[href="/portal/admin/scouting#supporter-watchlist"]';
 let hintsFromCard=false;
 function rememberListOrigin(e){
   if(e.defaultPrevented||e.button!==0||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey)return;
   const link=e.target.closest(listSelector);
   if(!link||link.target&&link.target!=='_self')return;
   const from=dialog.open?(dialog.className==='u7-supporter'?(hintsFromCard?'row':'alerts'):'watch'):'card';
   try{window.sessionStorage.setItem(returnKey,JSON.stringify({from,market,view,at:Date.now(),
     y:Math.round(window.scrollY),top:Math.round(dialog.scrollTop)}))}catch{}
 }
 function takeListOrigin(){
   try{
     const raw=window.sessionStorage.getItem(returnKey);
     if(!raw)return;
     window.sessionStorage.removeItem(returnKey);
     const m=JSON.parse(raw),age=Date.now()-m.at;
     if(m.market!==market||!['alerts','row','watch','card'].includes(m.from)||!Number.isSafeInteger(age)||age<0||age>1800000||
        !Number.isSafeInteger(m.y)||!Number.isSafeInteger(m.top))return;
     const back=window.performance?.getEntriesByType?.('navigation')[0]?.type==='back_forward';
     const ref=document.referrer&&new URL(document.referrer);
     const dashboard=view==='today'&&ref?.origin===window.location.origin&&ref.pathname==='/portal/admin/scouting';
     if(dashboard||back&&m.view===view)return m;
   }catch{}
 }
 let origin=navURL?takeListOrigin():null;
 function restoreListOrigin(){
   if(!origin)return;
   const m=origin;
   origin=null;
   if(disposed||dialog.open||m.market!==market)return;
   const card=$('#body '+listSelector);
   const target=m.from==='row'?$('#body [data-a="alerts"]'):m.from==='alerts'?$('header [data-a="alerts"]'):
     m.from==='watch'&&view===m.view?$('[data-a="watch"]'):card;
   if(!target)return;
   if(m.view===view)window.scrollTo(0,m.y);
   target.focus({preventScroll:true});
   if(target===card){target.scrollIntoView({block:'center'});return}
   target.click();
   if(dialog.open){
     dialog.scrollTop=m.top;
     dialog.querySelector(listSelector)?.focus();
   }
 }
 /* ZOE-1.1 U1/U2: Land und Modus sofort setzen, noch bevor Inhalte gezeichnet werden */
 const brandCtl=bindBrand(shell,market);
 /* ZOE-1.1 U5: nur Pfade der eigenen Herkunft */
 const links=Array.isArray(opts.links)?opts.links.filter(l=>l&&typeof l.href==='string'&&/^\/(?!\/)[A-Za-z0-9._\/?=&-]*$/.test(l.href)&&typeof l.label==='string').slice(0,10):[];
 const linkLine=l=>`<a class="line" href="${esc(l.href)}">${ic(l.icon||'ChevronLeft',21)}<div><strong>${esc(l.label)}</strong><small>${esc(l.sub||'')}</small></div>${ic('ChevronRight',18)}</a>`;
 const staleAfter=Number.isFinite(api.staleAfterMs)&&api.staleAfterMs>0?api.staleAfterMs:180000;
 /* Komplettcheck 97 S7: alle Uhrzeiten in Berliner Zeit (nicht Gerätezeit). Liegt der Zeitpunkt nicht am heutigen
    Berliner Tag, steht das Datum davor ("25.12. 22:12"), damit ein Stand von gestern nicht wie heute aussieht. */
 const berlinTag=t=>new Date(t).toLocaleDateString('de-DE',{timeZone:'Europe/Berlin'});
 const hhmm=t=>{const d=new Date(t);if(!Number.isFinite(d.getTime()))return '–';const hm=d.toLocaleTimeString('de-DE',{timeZone:'Europe/Berlin',hour:'2-digit',minute:'2-digit'});return berlinTag(d)===berlinTag(Date.now())?hm:d.toLocaleDateString('de-DE',{timeZone:'Europe/Berlin',day:'2-digit',month:'2-digit'})+' '+hm};
 const limit=24;
 const photo=p=>p.photo!=null&&api.demo?`<span class="portrait" style="--x:${p.photo%4*100/3}%;--y:${Math.floor(p.photo/4)*50}%"></span>`:p.avatar&&/^https:\/\//.test(p.avatar)?`<img class="portrait" src="${esc(p.avatar)}" alt="" referrerpolicy="no-referrer">`:`<span class="portrait placeholder">${esc(p.handle.slice(0,2).toUpperCase())}</span>`;
 const avatar=p=>`<span class="avatar">${photo(p)}</span>`;
 const label=p=>p.status==='off'?'Deaktiviert':p.status==='mine'?'Mir zugeordnet':p.status==='taken'?'Reserviert':p.eligible==='free'&&nurZuletztFrei(p)?'Zuletzt frei':positivOhneFreigabe(p)?'Positiv geprüft · kein Frei-Kandidat'/* ANZEIGE-0632 */:({own:'Agentur',bound:'Nicht einladbar',free:'Frei',unknown:'Prüfung offen'})[p.eligible]||'Prüfung offen';
 const cls=p=>p.eligible==='free'&&p.status==='active'?'green':'';
 /* ZOE-1.1 U1 (ersetzt ZOE-Patch P2 und den generierten Stern): eine Markenstelle, nur Originalbild je Land */
 const brand=()=>agencyHome(market);
 let liveOnly=view==='own'&&!api.demo;
 const pushVisible=()=>api.demo||market==='DE';
 function ownStatus(){
   const count=result.counts.own;
   if(stale||bgFailed||result.teamOK===false||count==null)return 'LIVE-Stand unklar';
   if(view==='own'&&(search||support!=='all'))return fmt(result.total)+' Treffer';
   if(count===0)return 'Gerade niemand live';
   if(!search&&(view==='today'||liveOnly)&&count!==result.total)
     return fmt(result.total)+' von '+fmt(count)+' LIVE-Profilen verfügbar';
   return fmt(count)+' gerade live';
 }
 function toast(msg,allow=false){if(disposed)return;clearTimeout(notice);let t=$('.toast');t.hidden=false;t.innerHTML=esc(msg)+(allow?btn('undo','Rückgängig'):'');notice=setTimeout(()=>t.hidden=true,5200)}
 // Eine Listenposition ist keine Identitaet. Nach einem Austausch nur dieselbe
 // Aktion desselben Profils im selben Bereich wieder fokussieren.
 function rememberFocus(){
   const el=root.activeElement;
   if(!el)return;
   const area=el.closest('dialog,header,aside,nav,#body,#notice,#take-status');
   if(!area)return;
   // Gleichlautende Zusammenfassungen können zu verschiedenen Supportern gehören.
   const markings=el.closest('[data-markings]');
   if(markings)return ()=>{
     if(!el.isConnected&&markings.isConnected&&dialog.open)markings.focus({preventScroll:true});
   };
   // Der Name der Supporter-Taste im Kopf meldet wechselnde Treffer. Die Aktion bleibt dieselbe.
   const signature=n=>JSON.stringify([n.tagName,n.dataset.a,n.dataset.k,n.closest('[data-id]')?.dataset.id,
     n.getAttribute('href'),area.tagName==='HEADER'&&n.dataset.a==='alerts'?null:n.getAttribute('aria-label'),
     n.hasAttribute('data-appearance')]);
   const key=signature(el),where=area.tagName==='DIALOG',wasMarket=market,wasView=view;
   return ()=>{
     if(disposed||el.isConnected||market!==wasMarket||view!==wasView||where!==dialog.open)return;
     const target=[...area.querySelectorAll('button:not(:disabled),a[href],summary,input,select,textarea')].find(n=>signature(n)===key);
     const fallback=where?dialog.querySelector('[data-a="close"]'):$('#find')||$('#body h1');
     if(!target&&fallback?.tagName==='H1')fallback.tabIndex=-1;
     (target||fallback)?.focus({preventScroll:true});
   }
 }
 let returnFocus;
 let backstageMarkup='';
 function close(){backstageMarkup='';if(dialog.className==='u7-leads')stopLeadRead();if(dialog.open){dialog.close();returnFocus?.();returnFocus=null}cleanVideo?.();cleanVideo=null;dialog.innerHTML=''}
 function show(html,cl=''){
 close();returnFocus=rememberFocus();dialog.className=cl;dialog.innerHTML=html;dialog.showModal();dialog.scrollTop=0;
 }
 const bar=t=>`<div class="modalbar"><h2 id="zoe-dialog-title">${t}</h2>${icon('close','X','Schließen','square')}</div>`;
 /* Hotfix 7.1.5 (A8): Kopf-Glocke = Backstage-Benachrichtigungen, rot mit Anzahl ungelesen (letzter
    bekannter Stand je Markt aus dem Dashboard). Das Supporter-Symbol bleibt erreichbar. Nur bestätigte aktuelle Hinweise erhalten einen Punkt. */
 const unreadSeen={};
 const liveUnavailable=()=>stale||bgFailed||result?.feedOK===false||result?.sourceOK===false;
 /* Paket 101 I2: "Stand veraltet" hat mehrere Ursachen, jede wird getrennt benannt (nichts ausgeblendet) */
 const staleCauses=()=>{const c=[];
  /* Codex p101: Feed-Zustand vom Server zuerst; feedOK false bei Feed ok heißt: persönlicher Filter fehlt */
  const fs=result?.feedState;
  if(fs==='stale')c.push('Scout-Feed älter als 11 Min.');
  else if(fs&&fs!=='ok')c.push('Scout-Feed nicht verfügbar');
  else if(fs==='ok'&&result.feedOK===false)c.push('Persönlicher Filter nicht verfügbar');
  else if(result&&result.feedOK===false)c.push('Scout-Feed nicht bestätigt');
  if(result&&result.feedOK!==false&&result.sourceOK===false)c.push('Quelle nicht bestätigt');
  /* Codex p101: Schwelle, nicht verstrichene Zeit; lastOk zählt nur erfolgreiche Abrufe */
  if(stale)c.push('Browser seit über '+Math.round(staleAfter/60000)+' Min. ohne erfolgreichen Abruf');
  if(bgFailed)c.push('Aktualisierung fehlgeschlagen');
  return c};
 function bellButton(c){
   const X=result?.heute?.extras,n=X?.state==='ok'?X.data?.notices:null;
   if(n&&Number.isFinite(n.unread))unreadSeen[market]=n.unread;
   const u=unreadSeen[market];
   const older=u&&(!Number.isFinite(n?.unread)||X?.data?.stale||bgFailed);
   const title=(older?'Letzter bekannter Stand · ':'')+'Benachrichtigungen von Backstage';
   const bell=`<button data-a="bell" class="bell u7-bell" title="${title}" aria-label="${u?esc((older?'Letzter bekannter Stand · ':'')+fmt(u)+' ungelesene Benachrichtigungen von Backstage'):title}">${ic('Bell',21)}${u?`<b class="u7-bellnum">${fmt(u)}</b>`:''}</button>`;
   // watch zählt markierte Profile. Nur alerts enthält die bestätigten Hinweise der Glocke.
   const hasHints=api.demo?c.watch:!liveUnavailable()&&Array.isArray(result?.alerts)&&result.alerts.length>0;
   /* Paket 101 L2: neue Hinweise nicht nur als roter Punkt, sondern auch im zugänglichen Namen */
   const label=!api.demo&&(!result||liveUnavailable())?'Supporter-Hinweise · LIVE-Stand unklar':hasHints?'Supporter-Hinweise · neue Treffer':'Supporter-Hinweise';
   return (!api.demo||hasHints?icon('alerts','HeartHandshake',label,hasHints?'bell dot':'bell',21):'')+bell;
 }
 function header(){
 // Aufschub: die Marktwahl (aria-pressed) aber sofort richtig setzen, der Aktualisieren-Knopf liest den Markt daraus.
 if(slotHeld){headerDue=true;root.querySelectorAll('header [data-a^="market-"]').forEach(b=>{const on=b.dataset.a==='market-'+market;b.setAttribute('aria-pressed',String(on));b.classList.toggle('on',on)});return}
 address(false);
 /* ZOE-1.5 M1: Kopf und Menü auch ohne Daten (vor dem ersten Abruf, bei Ausfall) */
 const c=result?.counts||{};
 const nav=(v,k,t,n)=>btn('go-'+v,ic(k,20)+t+(n?'<b class="num">'+fmt(n)+'</b>':''),'navitem '+on(view,v));
 /* ZOE-1.1 U1/U5: Seitenleiste mit Originalmarke, Rückwege statt zweiter Leiste */
 $('aside').innerHTML=brand()+`<div class="navset">${nav('today','LayoutDashboard','Dashboard')}${nav('own','UsersRound','Meine Creator')}${(pushVisible()?nav('push','CalendarClock','Push-Planung'):'')}</div><small>RECRUITING</small><div class="navset">${nav('live','Radar','LIVE-Scouting',liveUnavailable()?null:c.live)}${nav('mine','Bookmark','Meine Auswahl',c.mine)}${nav('off','UserRoundMinus','Deaktiviert',c.off)}${nav('hidden','Eye','Ausgeblendet',c.hidden)}${btn('more',ic('Menu',20)+'Menü','navitem')}</div>${links.length?'<small>WEITERE</small><div class="navset">'+links.map(l=>`<a class="navitem" href="${esc(l.href)}">${ic(l.icon||'ChevronLeft',20)}${esc(l.label)}</a>`).join('')+'</div>':''}<div class="account"><strong>Administration</strong></div>`;
 /* ZOE-1.1: EINE kompakte Kopfzeile (Marke, Land, Glocke). Die Marke steht mobil hier, am Desktop in der Seitenleiste. */
 const refreshHost=$('header [data-refresh-slot]')||document.createElement('span');
 refreshHost.dataset.refreshSlot='';
 /* FEHLERABSCHLUSS-0559: WebKit (iPhone) wertet ":has(...) + .reload" nach dem Einhängen des zentralen Knopfs
    nicht neu aus, dann stehen zwei Knöpfe im Kopf. Ein Beobachter markiert den Platzhalter, solange der zentrale
    Knopf wirklich darin steckt; ohne ihn (vor der Montage, nach dem Entfernen) bleibt der lokale Knopf sichtbar. */
 if(!slotObs&&typeof MutationObserver==='function'){const sync=()=>refreshHost.toggleAttribute('data-refresh-docked',[...refreshHost.children].some(e=>e.hasAttribute('data-zoe-refresh')));slotObs=new MutationObserver(sync);slotObs.observe(refreshHost,{childList:true});sync();}
 $('header').innerHTML=`${icon('more','Menu','Menü öffnen','menu-open',22)}${brand()}<div class="crumb">${['today','own','push'].includes(view)?'Agentur':'Recruiting'} ${ic('ChevronRight',15)} <strong>${modes[view]}</strong></div><div class="right">${api.demo?btn('help','Demo','demo'):''}${marketSwitch(market)/* ZOE-1.5: Flaggen statt DE/FR-Text */}${appearanceButton()}${icon('reload','RefreshCw','Jetzt aktualisieren','reload'+(busy?' busy':''),21)/* 2212: Aktualisieren neben Hell/Dunkel */}${bellButton(c)}</div>`;
 $('header .appearance').after(refreshHost);
 window.dispatchEvent(new Event('zoe:refresh-slot'));
 brandCtl.update(market);
 const bell=$('header .u7-bell');
 if(bell)bell.disabled=!result;
 $('nav').innerHTML=[['today','LayoutDashboard','Dashboard'],['own','UsersRound','Creator'],['live','Radar','Scouting'],['mine','Bookmark','Auswahl'],['more','Menu','Mehr']].map(([v,k,t])=>btn(v==='more'?'more':'go-'+v,ic(k,22)+t,on(view,v)||v==='more'&&['push','master','off','hidden'].includes(view)?'on':'')).join('');
 /* Komplettcheck 97 S6: aktiver Menüpunkt für Vorleseprogramme (Seitenleiste und untere Leiste).
    "Mehr" ist aktiv, wenn die aktuelle Seite dort liegt: aria-current="true" statt "page". */
 if(root.querySelectorAll)root.querySelectorAll('aside .navitem, nav button').forEach(b=>{if(b.classList&&b.classList.contains('on'))b.setAttribute('aria-current',b.dataset&&b.dataset.a==='more'?'true':'page');else if(b.removeAttribute)b.removeAttribute('aria-current')});
 }
 /* ANZEIGE-0632: Server setzt bestaetigung, wenn der aktuelle Raum nicht in der Masterliste steht */
 function nichtBestaetigbar(p){return p?.bestaetigung==='nicht_freigeschaltet'}
 /* Codex P2-3: vor jedem state "mine" (auch Rueckgaengig) zusaetzlich der aktuell geladene Profilzustand */
 function mineGesperrt(p){const cur=result?.items?.find(i=>i.id===p?.id&&i.market===p?.market);return nichtBestaetigbar(p)||nichtBestaetigbar(cur)}
 function positivOhneFreigabe(p){return p.eligible==='unknown'&&p.pruefung?.status==='positiv'}
 function profilHinweis(p){
 if(p.status==='mine')return 'Gib das Profil zuerst frei, bevor du es persönlich ausblendest.';
 if(p.hidden){
   const rest=p.status==='off'?' Das Profil bleibt global deaktiviert.':p.status==='taken'?' Es bleibt für jemand anderen reserviert.':'';
   return '„Wieder einblenden“ hebt deine persönliche Ausblendung auf.'+rest;
 }
 if(p.status==='off')return 'Globaler Ausschluss. Nur manuelles Aktivieren hebt ihn auf.';
 if(p.status==='taken')return 'Von jemand anderem reserviert.';
 if(nichtBestaetigbar(p))return '„Ablehnen“ gilt nur für dich. Für Profile außerhalb der Masterliste ist die Bestätigung noch nicht freigeschaltet.';
 return bestaetigungsHinweis(p)||'„Ablehnen“ gilt nur für dich, alle anderen sehen das Profil weiter. „Bestätigen“ reserviert es für dich allein.';
 }
 function bestaetigungsHinweis(p){
 if(p.hidden||p.status!=='active'||p.own||nichtBestaetigbar(p))return '';
 const now=Date.now();
 if(p.live!==true)return 'Kein aktueller LIVE-Status. Eine Reservierung ist gerade nicht möglich.';
 if(liveUnclear(p))return 'LIVE-Quelle für diesen Markt unklar. Beim Bestätigen prüft der Server den aktuellen Stand. Ohne aktuellen Feed ist keine Reservierung möglich.';
 if(Number.isFinite(p.seenAt)&&(now-p.seenAt>15*60000||p.seenAt>now))return 'LIVE-Sichtung nicht mehr aktuell. Bitte lade die Liste neu.';
 if(positivOhneFreigabe(p))return 'Die Prüfung war positiv. Das Profil ist derzeit nicht zur Reservierung verfügbar.';
 if(p.eligible!=='free')return p.eligible==='bound'?'Laut letzter Prüfung nicht einladbar.':'Eine gültige positive Prüfung für diesen Raum fehlt.';
 if(Number.isFinite(p.checkedAt)&&(now-p.checkedAt>25*60000||p.checkedAt>now))return 'Die Prüfung ist nicht mehr aktuell. Bitte lade die Liste neu.';
 if(filterFehlt())return 'Persönlicher Filter nicht verfügbar. Beim Bestätigen prüft der Server die Reservierung.';
 return '';
 }
 function decisions(p,wide=false){
 if(p.own||!p.id)return '';
 const off=p.status==='off',mine=p.status==='mine',id=esc(p.id);
 /* ZOE-1.1 U4: persönlich ausgeblendet → nur persönlich wieder einblenden */
 if(mine)return btn('active',ic('RotateCcw',16)+'Freigeben','restore');
 if(p.hidden)return btn('active',ic('RotateCcw',16)+'Wieder einblenden','restore');
 /* ZOE-1.1 U4 (Codex P1): globaler Ausschluss nur mit ausdrücklicher Bestätigung aufheben */
 if(off)return btn('confirm-active',ic('RotateCcw',16)+'Global aktivieren …','restore');
 /* ZOE-1.1 U4: von jemand anderem reserviert → keine Aktion, nur Hinweis */
 if(p.status==='taken')return '<div class="blocked">Reserviert</div>';
 /* ZOE-1.1 U4: Rot blendet nur für mich aus (keine globale Deaktivierung) */
 return `<div class="decisions ${wide?'wide':''}" data-id="${id}">${/* R2: bei eigener Reservierung kein Ausblenden, nur Zurück */mine?'':`<button data-a="off" class="no" aria-label="@${esc(p.handle)} für mich ausblenden" title="Ablehnen (nur für mich)">${ic('X',21)}<span>Ablehnen</span></button>`}${wide?'':icon('profile','Info','Profil von @'+p.handle,'info',19)}${/* ANZEIGE-0632: "neu" ausserhalb der Masterliste ist geprueft frei, aber nicht bestaetigbar: Hinweis statt Knopf */!mine&&nichtBestaetigbar(p)?'<div class="blocked nf">Bestätigung noch nicht freigeschaltet</div>':mine||p.eligible==='free'?`<button data-a="${mine?'active':'mine'}" class="yes" title="${mine?'Freigeben':'Mir zuordnen'}" aria-label="@${esc(p.handle)} ${mine?'freigeben':'mir zuordnen'}">${ic(mine?'RotateCcw':'Check',21)}<span>${mine?'Zurück':'Bestätigen'}</span></button>`:wide?(positivOhneFreigabe(p)?'<div class="blocked">Keine Reservierung möglich</div>':'<div class="blocked">Zusage erst nach Prüfung</div>'):''/* 22.12.: Status steht auf der Karte */}</div>`;
 }
 const watch=p=>p.watch?`<span class="watch">${ic('Star',14)} ${esc(p.watch)}</span>`:'';
 // Eigene Profile hängen von der Teamquelle ab, nicht vom Scouting-Feed.
 // feedOK schließt den persönlichen Filter ein. feedState beschreibt nur den Markt.
 const filterFehlt=()=>result?.feedState==='ok'&&result.feedOK===false;
 const liveUnclear=p=>stale||bgFailed||(p.own?result?.teamOK===false:
   result?.sourceOK===false||(result?.feedState!=null?result.feedState!=='ok':result?.feedOK===false));
 const nurZuletztFrei=p=>p.live!==true||liveUnclear(p);
 function liveURL(p){
   if(api.demo||liveUnclear(p)||(!p.own&&filterFehlt()))return '';
   /* ZOE 1.7 + 1.6 zusammengefuehrt (Agent 04): EIN Linkweg. Quelle = serverseitig gebauter
      p.liveUrl (tiktokLiveUrl), hier nur die Sperrregeln aus 1.7 und der Abgleich mit dem Handle. */
   return directLiveURL(p,market);
 }
 function testURL(p){return opts.roomTest===true?roomTestURL(p,liveURL(p)):''}
 function tile(p){
 return `<article data-id="${esc(p.id)}"><button class="cover" data-a="profile" aria-label="Details @${esc(p.handle)}">${photo(p)}<span class="preview"></span><div class="shade"></div>${api.demo?'':'<span class="missing">Kein Videobild</span>'}<div class="badges"><span class="live">${liveUnclear(p)?'unklar':'<i></i>LIVE'}</span><span class="viewer" title="${esc(standText(p,'eyes'))}">${ic('Eye',15)}${fmt(p.eyes)}</span></div><div class="cardtext">${watch(p)}<strong>@${esc(p.handle)}</strong><div class="facts" title="${esc(diaTitle(p))}">${stone()}${diaVal(p,true)}<em></em>${ic('Clock3',15)}${time(p.minutes)}</div>${diaMark(p)/* Folgeauftrag P1: Kennzeichnung als eigene Zeile, .facts bleibt so breit wie vorher */}</div></button>${decisions(p)}${/* ZOE 1.6: neuer Tab, Scroll und Filter bleiben hier erhalten; Einbetten blockiert */liveURL(p)?`<a class="ttlink" href="${esc(liveURL(p))}" target="_blank" rel="noopener noreferrer">LIVE auf TikTok öffnen ${ic('ExternalLink',14)}</a>`:''}</article>`;
 }
 function row(p,compact=false){
 const unclear=liveUnclear(p);
 return `<div class="row" data-id="${esc(p.id)}"><button class="person" data-a="profile">${avatar(p)}<div><strong>@${esc(p.handle)}</strong><small class="${cls(p)}">${/* Hotfix 7.1.5: eigene Creator ohne "Agentur · –"; Startzeit nur, wenn belegt */p.own&&p.live?(unclear?'LIVE unklar':'<i class="red"></i>LIVE')+(!unclear&&(Number.isFinite(p.seitCa)||Number.isFinite(p.minutes))?(Number.isFinite(p.seitCa)?' · seit ca. '/* 7.1.9: Messzeit minus gemessene Backstage-Dauer */:' · seit ')+esc(new Date(Number.isFinite(p.seitCa)?p.seitCa:Date.now()-p.minutes*60000).toLocaleTimeString('de-DE',{timeZone:'Europe/Berlin',hour:'2-digit',minute:'2-digit'})):''):`${p.live?(unclear?'LIVE unklar · ':'<i class="red"></i>LIVE · '):''}${label(p)}${p.live&&!unclear&&Number.isFinite(p.minutes)?' · '+time(p.minutes):''}`}</small></div></button>${p.live?`<span class="stat${diaMark(p)?' marked':''}" title="${esc(diaTitle(p))}">${stone()}${diaVal(p,true)}${diaMark(p)/* Folgeauftrag P1: unter dem Wert, .stat waechst nicht */}</span>`:''}${!compact&&!p.own?decisions(p):icon('profile','ChevronRight','Profil')}</div>`
 }
 function head(extra=''){
 return `<div class="heading"><h1>${modes[view]}</h1>${extra}</div>`;
 }
 function tools(){
 const c=result.counts;
 return `<div class="tools"><label class="search">${ic('Search')}<input id="find" type="search" autocomplete="off" placeholder="Creator suchen" aria-label="Creator suchen" value="${esc(search)}"></label>${['live','master','own'].includes(view)?btn('watch',watchInner(),'filter '+(only||support!=='all'?'chosen':'')):''}<div class="grow"></div><label class="sort">${ic('ArrowDownWideNarrow',18)}<select aria-label="Sortieren (Zahlen absteigend, Name aufsteigend)">${Object.entries({diamonds:'Diamanten ↓ meiste zuerst',eyes:'Zuschauer ↓ meiste zuerst',minutes:'Dauer ↓ längste zuerst',name:'Name A–Z'}).map(([v,k])=>`<option value="${v}" ${order===v?'selected':''}>${k}</option>`).join('')}</select>${ic('ChevronDown',15)}</label>${view==='own'?'<div class="switch">'+icon('grid','LayoutGrid','Kacheln',on(layout,'grid'),19,layout==='grid')+icon('list','List','Listenansicht',on(layout,'list'),19,layout==='list')+'</div>':''}</div>`;
 }
 const watchInner=()=>ic('Star',17)+(support==='gift'?'Geschenke':support==='visit'?'Besuche':'Supporter')+(view==='live'&&support==='all'&&!liveUnavailable()&&result.counts.watch?'<b>'+fmt(result.counts.watch)+'</b>':'');
 /* ZOE-Patch P5: Kopfbereich getrennt von Suchfeld/Werkzeugen, damit der stille Refresh ihn erneuern kann */
 function page(){return `<div id="top">${top()}</div>`+tools()+`<div id="results"></div>`}
 function top(){
 const c=result.counts,live=view==='live',master=view==='master';
 let extras=live?(stale||bgFailed||((result.feedOK===false||result.sourceOK===false)&&c.live!=null)?'<span class="pill">Stand veraltet</span>':(c.live==null?`<span class="pill" title="${esc(result.liveReason||'')}">Stand unklar${result.liveReason?' · '+esc(result.liveReason):''}</span>`/* B3: keine 0 ohne aktuelle Quelle */:`<span class="pill"><i class="red"></i>${fmt(c.live)} live</span>`))/* ZOE-Patch P1/P6 */:master&&api.demo?btn('reimport',ic('RefreshCw',15)+'Import testen','filter'):'';
 return head(extras)+`<div class="sub">${/* ZOE-1.1: c.master ist KEINE Masterlisten-Groesse, sondern Masterprofile, die im 6-h-Fenster in Raeumen gesichtet wurden ("52") */''}${live?'Nur geprüft freie LIVEs'+(!liveUnavailable()&&Number.isSafeInteger(c.pruefung)&&c.pruefung>0?' · '+fmt(c.pruefung)+' für dich noch ungeprüft'/* Hotfix 7.1.6 (P1-1): keine Abholung belegt, deshalb nicht "in Prüfung" */:'')+' · Ablehnen gilt dauerhaft nur für dich':master?masterSub():view==='mine'?'Nur deine Reservierungen':view==='off'?'Globale Ausschlüsse (alter roter Knopf), bleiben bis zum bestätigten Aktivieren.':view==='hidden'?'Nur für dich ausgeblendet. Alle anderen sehen diese Profile weiter.':ownStatus()}${/* TEAMCHECK B5/R1: Uhrzeit mit Quelle benennen */live?' · Scout-Feed '+(/\d\d:\d\d/.test(String(result.summary.asOf??''))?'Stand\u00a0'+esc(result.summary.asOf):result.summary.asOf?esc(result.summary.asOf):'Stand unbekannt'):view==='own'&&result.teamOK!==false?' · Team-Liste Stand\u00a0'+esc(result.teamAsOf||'unbekannt'):''}</div>`+
 (view==='own'&&!api.demo?'<div class="tabs">'+btn('own-now','Jetzt LIVE',liveOnly?'on':'')+btn('own-all','Alle Creator',liveOnly?'':'on')+'</div>':'')+
 (master||view==='off'||view==='hidden'?`<div class="tabs">${btn('go-hidden',tag('Ausgeblendet',c.hidden),on(view,'hidden'))}${btn('go-off',tag('Global aus',c.off),on(view,'off'))}</div>`:'');
 }
 // Scout 22.12. (Vorgabe Nesip): kein Videospieler fuer fremde LIVEs mehr (Medien-Schnittstelle entfernt).
 // 0078: belegte Profildaten aus der Masterliste (Haupt-PC). Nur vorhandene Werte, mit Quelle und Stand.
 // Diamanten im Monat gibt es fuer fremde Creator in keiner Quelle und werden nicht angezeigt.
 // Update 7: Pruefung und Herkunft im Detail (nur belegte Werte)
 function pruefPanel(p){
   const positiv=positivOhneFreigabe(p),zeit=positiv?p.pruefung.at:p.checkedAt;
   const at=Number.isFinite(zeit)?new Date(zeit).toLocaleTimeString('de-DE',{timeZone:'Europe/Berlin',hour:'2-digit',minute:'2-digit'})+' Uhr':'–';
   const seen=Number.isFinite(p.seenAt)?new Date(p.seenAt).toLocaleTimeString('de-DE',{timeZone:'Europe/Berlin',hour:'2-digit',minute:'2-digit'})+' Uhr':'–';
   const rows=[['Status',p.eligible==='free'?(nurZuletztFrei(p)?'zuletzt geprüft frei':'geprüft frei'):p.eligible==='bound'?'nicht einladbar':positiv?pruefStatus(p)[1]:'Prüfung offen'],['Geprüft um',at],
     ['Einladungsart (Prüfung)',p.invitation==='premium'?'Premium':p.invitation==='regular'?'Regulär':'nicht gemeldet'],['Quelle',p.quelle==='master'?'Masterliste':p.quelle==='neu'?'neu aus dem Feed':p.quelle==='backstage'?'Backstage-Vorschlag':'nicht belegt'],
     ['Zuletzt gesichtet',seen],['LIVE',liveSeit(p)]];
   const b=p.beobachtet,bSeit=b&&Number.isFinite(b.seit)?new Date(b.seit).toLocaleDateString('de-DE',{timeZone:'Europe/Berlin',day:'2-digit',month:'2-digit'}):'';
   /* FEHLERABSCHLUSS-0559 (Prüfer B P3): das Datum ist der früheste gespeicherte Raum (live_rooms), keine lückenlose Beobachtung */rows.push(['Erfasste LIVEs'+(bSeit?' ab '+bSeit:''),b?fmt(b.lives)+' LIVEs · Ø '+(b.avgZuschauer==null?'–':fmt(b.avgZuschauer))+' Zuschauer (Stichprobe)':'nicht belegt'],
     ['Follower (Masterliste)',p.masterProfile?fmt(p.masterProfile.follower):'nicht belegt'],['Diamanten 30 Tage','nicht belegt']);
   return '<h3>Prüfung</h3><div class="stats">'+rows.map(([k,v])=>`<div><small>${esc(k)}</small><strong>${esc(String(v))}</strong></div>`).join('')+'</div>'+
     '<small>* in der Liste: Einladungsart aus dem Backstage-Abgleich je Creator, nicht aus der Prüfung dieses LIVE.</small>';
 }
 function masterProfilePanel(m){
   const d=t=>Number.isFinite(t)?new Date(t).toLocaleDateString('de-DE',{timeZone:'Europe/Berlin',day:'2-digit',month:'2-digit',year:'numeric'}):'–';
   const stand=Number.isFinite(m.stand)?new Date(m.stand).toLocaleString('de-DE',{timeZone:'Europe/Berlin',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}):'–';
   const rows=[['Follower',fmt(m.follower)],['Sichtungen',fmt(m.seenCount)],['Zuerst gesehen',d(m.firstSeen)],['Zuletzt gesehen',d(m.lastSeen)],
     ['Ranking',m.ranking==null?'–':'#'+fmt(m.ranking)],['Einladungsart (Backstage, je Creator)',m.creatorType==='Premium'?'Premium':m.creatorType==='Regular'?'Regulär':'–']];
   return '<h3>Aus der Masterliste</h3><div class="stats">'+rows.map(([k,v])=>`<div><small>${esc(k)}</small><strong>${esc(String(v))}</strong></div>`).join('')+'</div>'+
     `<small>Quelle: ${m.quelle==='france_scout'?'France Scout':'Master Scout'} (Haupt-PC), Stand ${esc(stand)}. Diamanten im Monat: nicht belegt. Die Einladungsart hier ist kein Prüfergebnis für diesen LIVE.</small>`;
 }
 function masterSub(){
   const a=result.masterActive,t=a&&Number.isSafeInteger(a.total)?fmt(a.total):'unbekannt';
   const st=a&&Number.isSafeInteger(a.at)?' · Stand '+new Date(a.at).toLocaleString('de-DE',{timeZone:'Europe/Berlin',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}):'';
   return 'Aktiver Bestand (Haupt-PC): '+t+st+' · Hier nur der 6-h-Ausschnitt: '+fmt(result.counts.master)+' Kandidaten (Sichtungen und Entscheidungen). Suche, Sortierung und Seiten gelten nur für diesen Ausschnitt.';
 }
 function bindTiles(){
 if(!api.attachTile||!window.IntersectionObserver)return;
 const players=new Map(), visible=new Set();
 const update=()=>{
 for(const [target,stop] of players)if(!visible.has(target)||document.hidden){stop?.();players.delete(target)}
 if(document.hidden)return;
 for(const target of visible){
 if(players.size>=4)break;
 if(players.has(target))continue;
 const profile=result.items.find(p=>p.id===target.closest('[data-id]').dataset.id);
 if(profile&&profile.own)players.set(target,api.attachTile?.(target,profile));   /* 22.12.: kein Scout-Video */
 }
 };
 const observer=new IntersectionObserver(entries=>{
 for(const entry of entries)if(entry.isIntersecting&&entry.intersectionRatio>=0.35)visible.add(entry.target);else visible.delete(entry.target);
 update()
 },{threshold:[0,.35]});
 root.querySelectorAll('.preview').forEach(t=>observer.observe(t));
 document.addEventListener('visibilitychange',update);
 removeTiles=()=>{observer.disconnect();document.removeEventListener('visibilitychange',update);visible.clear();update();removeTiles=()=>{}};
 }
 function listing(){
 // Kein falscher Negativbefund. Belegte Ereignisse bleiben lesbar.
 if(support==='all'||result.supportState!=='inactive'||stale||bgFailed||
    (view==='live'&&(result.feedOK===false||result.sourceOK===false))||
    (view==='own'&&liveOnly&&(result.teamOK===false||result.ownList?.state==='unclear')))return listingRows();
 const kind=support==='gift'?'Geschenke':'Besuche';
 const why=supWhy(result.supportRoomWs);
 const info='<div class="ownlist warn" role="status"><strong>'+kind+' · Erfassung '+esc(why.k)+'</strong>'+
    '<small>'+esc(why.t)+' '+(result.total?'Nur bereits erfasste Ereignisse sind sichtbar.':'Aktuelle '+kind+' lassen sich nicht prüfen.')+'</small>'+
    btn('clear','Filter löschen','link')+(!api.demo&&view==='live'?watchlistLink:'')+'</div>';
 return info+(result.total?listingRows():'');
 }
 function listingRows(){
 const {total,items}=result;
 /* ZOE-Patch MC1: Meine Creator → Jetzt LIVE als Tabelle mit Listenzustand */
 if(view==='live'&&(result.feedOK===false||result.sourceOK===false||stale||bgFailed))return '<div class="empty"><strong>Aktuelle LIVE-Daten fehlen</strong><p>'+esc(result.emptyText||'Die Quelle hat keinen aktuellen Stand geliefert.')+'</p>'+btn('retry','Erneut laden','primary')+'</div>';
 if(support!=='all'&&result.supportState==='missing')return '<div class="empty"><strong>Supporter-Daten nicht verfügbar</strong>'+(!api.demo&&view==='live'?watchlistLink:'')+btn('clear','Filter löschen','primary')+'</div>';
 if(!total&&view==='live'&&!api.demo&&support!=='all'){
   const kind=support==='gift'?'Geschenken':'Besuchen';
   return '<div class="empty"><strong>Keine Treffer im Filter</strong><p>Hier erscheinen nur freie LIVE-Profile mit erfassten '+kind+' markierter Supporter. Deine Supporter-Liste kannst du jederzeit öffnen.</p>'+watchlistLink+btn('clear','Filter löschen','primary')+'</div>';
 }
 if(view==='own'&&liveOnly&&!api.demo){
   const filtered=!!search||support!=='all';
   const clear=filtered?btn('clear','Filter löschen','primary'):'';
   if(stale||bgFailed||result.teamOK===false||result.ownList?.state==='unclear')
     return '<div class="empty"><strong>LIVE-Stand unklar</strong><p>Die aktuelle Liste lässt sich gerade nicht bestätigen.</p>'+btn('retry','Erneut laden','primary')+btn('own-all','Alle Creator','restore')+clear+'</div>';
   if(filtered&&!total&&result.ownList?.state==='incomplete')
     return ownBanner(result.ownList)+'<div class="empty"><strong>Keine Treffer im geladenen Teil</strong>'+clear+'</div>';
 }
 if(view==='own'&&liveOnly&&!api.demo&&result.ownList&&(!search&&support==='all'||total>0)){
   const available=items.filter(p=>p.own&&p.market===market&&p.live===true);
   /* TEAMCHECK B6/R4: Banner beschreibt die Quelle; bei aktivem Filter steht getrennt, wie viele angezeigt werden */
   const fil=[search?'Suche „'+esc(search)+'“':'',support!=='all'?'Supporter':''].filter(Boolean).join(', ');
   const filLine=fil?'<div class="ownfilter"><strong>'+fmt(available.length)+' von '+(result.ownList.total==null?'?':fmt(result.ownList.total))+' LIVE angezeigt</strong><small>Filter: '+fil+'</small>'+btn('clear','Filter löschen','link')+'</div>':'';
   return ownBanner(result.ownList,result.teamAsOf||'unbekannt')+filLine+(available.length?'<div class="ownrows '+(layout==='grid'?'room-grid':'')+'">'+available.map(p=>ownRow(p,testURL(p),liveURL(p))).join('')+'</div>':'');
 }
 if(!total&&view==='master'&&!search&&!only&&support==='all'){
   const n=result.diagnose?.coverage?.masterTotal;
   return '<div class="empty"><strong>'+(n==null?'Gesamtbestand unbekannt':'Aktive Masterliste · '+fmt(n))+'</strong><p>Keine Kandidaten im aktuellen Ausschnitt. Hier erscheinen Sichtungen der letzten 6 Stunden und Entscheidungen.</p>'+btn('retry','Erneut laden','primary')+'</div>';
 }
 if(!total&&view==='own'&&!search&&support==='all')return '<div class="empty"><strong>'+ownStatus()+'</strong>'+btn(liveOnly?'own-all':'retry',liveOnly?'Alle Creator':'Aktualisieren','primary')+'</div>';
 if(!total)return `<div class="empty">${ic('Inbox',32)}<strong>${search||only||support!=='all'?'Keine Treffer':view==='off'?'Keine deaktivierten Profile':view==='hidden'?'Nichts für dich ausgeblendet':view==='mine'?'Deine Auswahl ist leer':view==='live'?(result.counts.live==null?'LIVE-Stand unklar':'Gerade keine bestätigten Lives'):'Keine Profile'}</strong>${/* ZOE 1.4: Grund vom Server (ABNAHME_SCOUT_0003), escaped */view==='live'&&!search&&!only&&support==='all'&&result.emptyText?'<p>'+esc(result.emptyText)+'</p>':''}${/* Hotfix 7.1.4 (C1): im LIVE-Scouting kein Weg zur Masterliste */search||only||support!=='all'?btn('clear','Filter löschen','primary'):view==='live'?'':btn('go-live','Zum Scouting','primary')}</div>`;
 let grid=layout==='grid'&&(view==='live'||view==='own');
 let data=view==='live'?items.filter(p=>p.live===true&&p.eligible==='free'&&!p.own&&!p.hidden&&p.status==='active'&&p.market===market):grid?items.filter(p=>p.live):items;

 if(view==='live'&&!data.length&&total<=limit)return '<p>Gerade keine geprüft freien LIVEs.'+(Number.isSafeInteger(result.counts.pruefung)&&result.counts.pruefung>0?' '+fmt(result.counts.pruefung)+' für dich noch ungeprüft.':'')+'</p>';
 if(view==='live')return `<div class="scout-rows" role="list">${data.map(scoutRow).join('')}</div>`+pages();
 return `<div class="${grid?'grid':'rows'}">${data.map(p=>grid?tile(p):row(p)).join('')}</div>`+(grid&&view==='own'&&items.some(p=>!p.live)?`<h2>Weitere Creator</h2><div class="rows">${items.filter(p=>!p.live).map(p=>row(p)).join('')}</div>`:'')+pages();
 }
 function pages(){
   const {total,items}=result;
   return total>items.length?`<div class="pages">${offset?icon('prev','ChevronLeft','Zurück','square'):''}${fmt(offset+1)}–${fmt(offset+items.length)} von ${fmt(total)}${offset+limit<total?icon('next','ChevronRight','Weiter','square'):''}</div>`:'';
 }
 // Scout 22.12. (Vorgabe Nesip): schlanke Karte ohne Video. Pruefstatus nur aus belegten
 // Pruefungen; ohne Pruefung keine Zusage. Link direkt auf das Original (extern).
 function pruefStatus(p){
   /* ANZEIGE-0632: positiv geprueft, aber kein Frei-Kandidat (reiner Backstage-Vorschlag) */
   if(positivOhneFreigabe(p))return ['kein','Positiv geprüft · kein Frei-Kandidat'];
   if(p.eligible==='free')return ['frei','frei · '+(p.invitation==='premium'?'Premium':p.invitation==='regular'?'Regulär':'Typ unbekannt')];
   if(p.eligible==='bound')return ['bound','nicht einladbar'];
   return ['offen','Prüfung fehlt'];
 }
 // Update 7: eine Zeile je Creator. Tippen oeffnet das Detail, dort LIVE öffnen / Bestätigen / Ablehnen.
 /* STUDIO-0652: reine Backstage-Vorschlaege deutlich als Vorschlag, nie als Masterliste */
 function quelleText(p){return p.quelle==='backstage'?'Backstage-Vorschlag':p.quelle==='neu'?'neu':'Master'}
 function typText(p){
   if(p.invitation==='premium')return 'Premium';if(p.invitation==='regular')return 'Regulär';
   const t=p.masterProfile?.creatorType;return t==='Premium'?'Premium*':t==='Regular'?'Regulär*':'Typ ?';
 }
 function liveSeit(p){
   // Reservierungen und ausgeblendete Profile können auch ohne aktuellen Raum vorliegen.
   if(p.live===false)return 'beendet';
   if(p.live!==true)return 'Stand unklar · kein aktueller Raumbeleg';
   if(liveUnclear(p))return p.own?'Team-LIVE-Quelle unklar':'LIVE-Quelle für diesen Markt unklar';
   // FR-Suche: nur das Alter der Sichtung zeigen, nicht 'gerade live'
   if(p.frSuche&&Number.isFinite(p.seenAt))return 'gesichtet vor '+Math.max(0,Math.round((Date.now()-p.seenAt)/60000))+' min';
   /* Hotfix 7.1.5 (C4): "live seit HH:MM" mit Startzeit; ohne belegten Start die erste Sichtung,
      ehrlich als "gesichtet seit HH:MM" (der Feed kennt den Start oft nicht) */
   const hm=t=>new Date(t).toLocaleTimeString('de-DE',{timeZone:'Europe/Berlin',hour:'2-digit',minute:'2-digit'});
   if(Number.isFinite(p.minutes))return 'live seit '+hm(Date.now()-p.minutes*60000);
   return Number.isFinite(p.session)?'gesichtet seit '+hm(p.session):'live';
 }
 function scoutRow(p){
   const f=typeof zoeFlags==='object'&&zoeFlags[p.market]?zoeFlags[p.market].svg:esc(p.market);
   return `<div role="listitem"><button type="button" class="scout-row" data-a="profile" data-id="${esc(p.id)}" aria-label="Details @${esc(p.handle)}">`+
    `<span class="sr-flag" aria-label="${esc(p.market)}">${f}</span><strong>@${esc(p.handle)}</strong>`+
    `<span class="sr-meta"><span class="chip q-${esc(p.quelle||'master')}">${quelleText(p)}</span><span class="chip">${typText(p)}</span><span>${esc(liveSeit(p))}</span></span>${ic('ChevronRight',18)}</button></div>`;
 }
 function scoutCard(p){
   const [k,txt]=pruefStatus(p);
   // Link fuer jede gemeldete LIVE-Karte mit denselben Sicherheitsregeln (Handle, serverseitige URL,
   // nicht ausgeblendet/reserviert/aus); ein Link belegt weder LIVE-Status noch Freigabe.
   const url=liveURL({...p,eligible:'free'});
   const seen=Number.isFinite(p.seenAt)?new Date(p.seenAt).toLocaleTimeString('de-DE',{timeZone:'Europe/Berlin',hour:'2-digit',minute:'2-digit'})+' Uhr':'–';
   return `<article class="scout-card" data-id="${esc(p.id)}"><button class="person" data-a="profile" aria-label="Details @${esc(p.handle)}"><div><strong>@${esc(p.handle)}</strong><small>${esc(p.market)} · gesichtet ${esc(seen)} · ${p.quelle==='backstage'?'Backstage-Vorschlag':p.quelle==='neu'?'<b class="neu">neu</b> aus dem Feed':'Masterliste'}</small></div></button>`+
    `<span class="pruef ${k}">${esc(txt)}</span>${decisions(p)}`+
    (url?`<a class="ttlink" href="${esc(url)}" target="_blank" rel="noopener noreferrer">LIVE öffnen · extern ${ic('ExternalLink',14)}</a>`:'<small class="ttlink">Kein gültiger Link</small>')+'</article>';
 }
 // Karten-Korrektur P2-3/P1-2: Pflichtfelder (dritter Eintrag = Schluessel) immer zeigen; Unterzeile =
 // Grund bei "–", sonst Kennzeichnung und Messzeit. Uebrige Felder ohne Wert bleiben ausgeblendet.
 // Folgeauftrag P7: bei unklarem LIVE-Stand nur "–" in den Feldern, der Grund steht einmal darunter.
 function profileStats(p,stats){
   const why=k=>p.notes?.[k]||(k==='eyes'&&p.own&&p.live?'aktuell nicht gemessen'/* 7.1.9: viewers_now fehlt */:p.live===false?'nicht LIVE':p.live==null?'LIVE-Stand unklar':'nicht gemessen');
   return stats.map(([txt,val,k])=>{
     if(!k)return [txt,val];
     if(val==='–'||val==='')return [txt,'–',p.live==null?'':why(k),k];
     const sub=k==='diamonds'?[diaText(p),standText(p,'diamonds')].filter(Boolean).join(' · '):standText(p,k);
     return [txt,val,sub,k];
   }).filter(([,v,,k])=>k||v!=='–'&&v!=='');
 }
 function unclearHint(p){
   if(p.live!=null)return '';
   const t=p.notes?.diamonds||p.notes?.eyes||'LIVE-Stand unklar';
   return `<small class="stand">${esc(t)}</small>`;
 }
 function profile(p){
 let stats=[['Diamanten'/* Folgeauftrag P5: "berechnet" (7.1.9, Geschenke × Katalogpreis) steht in der Unterzeile */,p.live?diaVal(p):'–'/* Karten-Korrektur P2-1: gerundet "ca." */,'diamonds'],[p.measuredDuration?'Dauer bei Messung':'Dauer',p.live?time(p.minutes):'–','minutes'],['Zuschauer',p.live&&p.eyes!=null?fmt(p.eyes):'–'/* Folgeauftrag P4: Grund in der Unterzeile */,'eyes'],['Zuschauer gesamt',p.live&&p.views!=null?fmt(p.views):p.live&&Number.isFinite(p.viewsEst)?'ca. '+fmt(Math.round(p.viewsEst))+' (Schätzung laut Backstage)'/* 7.1.9: nie Messwert */:'–','views'],['Ø Zuschauer',p.live&&p.average!=null?fmt(p.average):p.live&&Number.isFinite(p.averageEst)?'ca. Ø '+fmt(Math.round(p.averageEst))+' (Schätzung laut Backstage)':'–'],['Aufrufe',fmt(p.live?p.plays:null)],['Liga',esc(p.league||p.detail?.official?.league||'–')]];
 show(`<div data-id="${esc(p.id)}">${bar('Creator-Profil')}<div class="bigperson">${avatar(p)}<div><h2>@${esc(p.handle)}</h2><small>${p.market==='FR'?'Frankreich':'Deutschland'} · ${label(p)} ${p.live?(liveUnclear(p)?'· LIVE unklar':'· LIVE'):''}</small></div></div>
 ${p.live?`${p.own?'<div id="preview"></div>':''/* 22.12.: kein Video-Platzhalter fuer fremde LIVEs */}${api.demo?'<small>Beispielprofil · simulierte LIVE-Daten</small>':(liveURL(p)?`<a href="${esc(liveURL(p))}" target="_blank" rel="noopener noreferrer" title="Externe Seite (TikTok)">LIVE öffnen · extern ${ic('ExternalLink',16)}</a>`:!p.own&&filterFehlt()&&!liveUnclear(p)?'<small>Externer Link bei fehlendem persönlichem Filter nicht verfügbar.</small>':'<small>Kein gültiger TikTok-Link (Handle ungeprüft oder Stand unklar).</small>')+(testURL(p)?btn('room-test','LIVE ansehen','restore'):'')}`:''}
 ${/* Hotfix 7.1.5: Felder ohne Wert ausblenden (kompakt). Karten-Korrektur P2-3: Diamanten, Dauer,
   Zuschauer und Zuschauer gesamt bleiben immer stehen, fehlend "–" mit kurzem Grund; je Wert Messzeit (P1-2). */(stats=profileStats(p,stats)).length?`<div class="stats">${stats.map(([txt,val,sub,k])=>`<div><small>${txt}</small><strong${k==='diamonds'&&p.live&&p.diamonds!=null&&p.diamondsRounded?' title="gerundet"':''}>${val}</strong>${sub?`<small class="stand">${esc(sub)}</small>`:''}</div>`).join('')}</div>${unclearHint(p)}`:''}
 ${p.watch?`<div class="highlight">${ic('Star')}<div><strong>${esc(p.watch)}</strong><small>${p.gift?esc(p.gift.name)+' · '+fmt(p.gift.amount)+' '+esc(p.gift.unit):'Markierter Supporter · Geschenk unbestätigt'}</small></div></div>`:''}
 ${api.demo?'':supportBlock(p,result?.supportState,result?.supportRoomWs)}
 ${!p.own?pruefPanel(p)+(p.masterProfile?masterProfilePanel(p.masterProfile):''):''}
 ${creatorDetailPanel(p.detail,result?.supportState,result?.supportRoomWs)}
 ${!p.own?`<div class="foot">${decisions(p,true)}${/* ZOE 1.4: globales Deaktivieren nur in der Masterliste, eigene Admin-Aktion mit Begründung */view==='master'&&api.global&&p.status==='active'&&!p.hidden?btn('confirm-off',ic('X',16)+'Global deaktivieren …','restore'):''}<small>${esc(profilHinweis(p))}</small></div>`:''}</div>`);
 if(p.live&&p.own)cleanVideo=api.attachPreview?.($('#preview'),p);   /* 22.12.: fremde LIVEs nur extern */
 }
 const line=(a,k,title,sub)=>btn(a,`${ic(k,21)}<div><strong>${title}</strong><small>${sub}</small></div>${ic('ChevronRight',18)}`,'line');
 /* ZOE-1.4 D1: Dashboard aus summary.board (lib/zoe-ui/dashboard.ts). Jede Zahl mit Art (Ist/Prognose/Vergleich),
    Zustand (gerundet, bestätigte 0, "–" mit Grund), Quelle und Messzeit. Ohne board alte Ansicht (Fallback). */
 const KIND={ist:'Ist',schaetzung:'Schätzung',prognose:'Prognose',bezug:'Vergleich'};
 const berlin=iso=>{const t=Date.parse(iso);return Number.isFinite(t)?new Date(t).toLocaleString('de-DE',{timeZone:'Europe/Berlin',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})+' Uhr':'unbekannt'};
 function mval(m){
 if(!m||m.state==='missing'||m.value==null)return '–';
 const v=Number(m.value);
 if(m.unit==='diamonds'&&m.state==='rounded'&&m.raw)return esc(m.raw);
 const sign=m.key==='hour'&&v>0?'+':'';
 const pre=m.state==='rounded'?'≈ ':'';
 if(m.unit==='usd')return pre+v.toLocaleString('de-DE',{minimumFractionDigits:2,maximumFractionDigits:2})+' $';
 if(m.unit==='percent')return pre+v.toLocaleString('de-DE',{maximumFractionDigits:2})+' %';
 return pre+sign+v.toLocaleString('de-DE');
 }
 const mtag=m=>`<em class="kind k-${esc(m.kind)}">${KIND[m.kind]||''}</em>`+(m.state==='rounded'?'<em class="kind k-round">gerundet</em>':m.state==='zero'?'<em class="kind k-zero">bestätigt 0</em>':'');
 /* Codex R2 P3: "Jetzt LIVE" bleibt ein Knopf zu "Meine Creator" */
 const mtile=m=>{if(!m)return '';const inner=`<small>${esc(m.label)}</small><strong>${mval(m)}</strong><span class="tags">${mtag(m)}${m.old?'<em class="kind k-old">veraltet</em>':''}</span><small class="why">${esc(m.note||m.period)}</small>`,cl=`tile${m.state==='missing'?' miss':''}`,t=esc(m.source+' · '+m.period);
 return m.key==='liveNow'?`<button type="button" data-a="go-own" class="${cl} open-team" title="${t}">${inner}</button>`:`<div class="${cl}" title="${t}">${inner}</div>`};
 const pick=(list,k)=>(list||[]).find(m=>m.key===k);
 /* ZOE-1.4 D3 (Codex P2): fehlender Bonuswert zeigt "–" mit Grund, bestätigte 0 bleibt 0 */
 const pcell=m=>mval(m)+(m&&(m.state==='missing'||m.value==null)?`<small class="why">${esc(m?.note||'fehlt')}</small>`:'');
 function srcLine(sec,what){
 if(!sec)return '';
 const at=sec.measuredAt?berlin(sec.measuredAt):'Messzeit unbekannt';
 return `<div class="srcline${sec.stale||!sec.valid?' old':''}">${esc(what)} · Stand ${esc(at)}${sec.stale?' · <b>veraltet, letzter verlässlicher Stand</b>':''}${sec.valid?'':' · '+esc(sec.reason||'')}</div>`;
 }
 function dayLabel(d,now){
 const at=Date.parse(d.measuredAt);
 if(!d.valid||!Number.isFinite(at)||at>now)return 'Messzeit prüfen';
 const age=Math.floor((now-at)/60000);
 return age>0?'Stand vor '+age+' Min.':'Stand vor weniger als 1 Min.';
 }
 /* Update 7 (Vorgabe Nesip 22.12.): METRIKEN oben. Tagesdiamanten mit "Stand HH:MM" und
    "Gegen Vorwoche", darunter ALLE Tageskennzahlen: Kennzahlen der jüngsten Messung
    (live_day_values.metrics, Vergleich = same_period laut Backstage, Zeitraum nicht belegt) und die
    Overview-Kacheln. Fehlende Werte "–" mit Grund, nie 0. Alle Fremdtexte über esc(). */
 const bhm=t=>Number.isFinite(t)?hhmm(t):'–';/* S7: Berliner Zeit, ab Tageswechsel mit Datum */
 function uval(v,unit){
 if(v==null||!Number.isFinite(Number(v)))return '–';
 const n=Number(v);
 if(unit==='usd')return n.toLocaleString('de-DE',{maximumFractionDigits:0})+' $';
 if(unit==='percent')return n.toLocaleString('de-DE',{maximumFractionDigits:1})+' %';
 return n.toLocaleString('de-DE',{maximumFractionDigits:0});
 }
 function vsYesterday(i){
 if(!i||i.same==null)return 'gegenüber gestern: kein Vergleichswert';
 const c='';/* Hotfix 7.1.4: keine Prozent-Veraenderung, Vergleich ist der Vortag laut Backstage (halber gegen ganzen Tag) */
 return 'Vergleich laut Backstage (gestern): '+uval(i.same,i.unit)+c;
 }
 /* Hotfix 7.1.5: Overview-Kacheln und die Kennzahl, die sie ersetzt ([Kennung, true = Vergleichswert "gestern"]) */
 const OV_KEYS=['hour','diamondsYesterday','active','activeYesterday','newCreators','goLive','validGoLive','validActive','liveNow','total'];
 const OV_REPLACE={diamondsYesterday:['agency_income_diamond_cnt_f0d0htn',true],active:['agency_live_ucnt_f0d0htn',false],activeYesterday:['agency_live_ucnt_f0d0htn',true],newCreators:['agency_new_increase_anchor_ucnt_f0d0htn',false],goLive:['agency_live_rate_f0d0htn',false],validGoLive:['agency_valid_live_rate_f0d0htn',false],validActive:['agency_valid_live_ucnt_f0d0htn',false]};
 function dayBoard(b,h){
 const d=b?b.day:null,M=d?d.metrics:[],dia=pick(M,'diamonds'),wk=pick(M,'dayVsLastWeek');
 const I=h&&h.indicators,items=I&&I.state==='ok'?I.items||[]:[],inc=items.find(i=>i.heroOnly);
 const stand=d&&d.diamondsAt?'Stand '+bhm(Date.parse(d.diamondsAt)):/* Hotfix U6: eigene Messzeit des Tageswerts */dia&&typeof dia.note==='string'&&/^Stand \d\d:\d\d/.test(dia.note)?dia.note.slice(0,11):d&&d.measuredAt?'Stand '+bhm(Date.parse(d.measuredAt)):'Stand unbekannt';
 /* Tageswert und Kennzahlen alle zehn Minuten, Overview-Kacheln stündlich (geprüft 25.12.: scraped_at der letzten
    48 h, Abstand im Median 60 Min. je Markt; kein 30-Minuten-Takt). */
 /* REGEL-0646 (Bauleitung 25.12.): Tageswerte kommen im 10-Min.-Takt. Bis 12 Min. normale Anzeige; über 12 bis
    einschließlich 25 Min. steht das Alter deutlich daneben (kein Echtzeit-Eindruck); über 25 Min. "veraltet".
    Fehlende oder unplausible Messzeit (mehr als 2 Min. in der Zukunft) ist sofort markiert. Eine laufende
    Aktualisierung ergänzt nur "wird aktualisiert" und verdeckt keine dieser Markierungen mehr. */
 const DAY_AGE_MS=12*60000,DAY_OLD_MS=25*60000,DAY_FUTURE_MS=2*60000,REFRESHING=!!(result&&result.refreshing);
 const dayState=t=>{if(!Number.isFinite(t))return 'missing';const a=Date.now()-t;return a<-DAY_FUTURE_MS?'future':a>DAY_OLD_MS?'old':a>DAY_AGE_MS?'age':'ok'};
 const dayMin=t=>Math.floor((Date.now()-t)/60000);
 // Codex-P2 (REGEL-0646): Alter aus derselben Quelle wie die angezeigte Uhrzeit. Stammt sie nur aus der Notiz,
 // ist kein Zeitstempel belegt -> "Alter unbekannt" statt der Overview-Zeit.
 const noteStand=!(d&&d.diamondsAt)&&dia&&typeof dia.note==='string'&&/^Stand \d\d:\d\d/.test(dia.note);
 const diaAt=d&&d.diamondsAt?Date.parse(d.diamondsAt):noteStand?NaN:d&&d.measuredAt?Date.parse(d.measuredAt):NaN,diaS=dayState(diaAt),diaOld=diaS==='old';
 const upd=REFRESHING?'<em class="kind">wird aktualisiert …</em>':'';
 const diaTag=(!dia||dia.state==='missing'?'<em class="kind k-old">Tageswert fehlt</em>':'')+(diaS==='old'?'<em class="kind k-old">veraltet</em>'+upd:diaS==='future'?'<em class="kind k-old">Messzeit unplausibel</em>':diaS==='missing'?(/^Stand \d\d:\d\d$/.test(stand)?'<em class="kind k-old">Alter unbekannt</em>':'<em class="kind k-old">Messzeit fehlt</em>'):diaS==='age'?'<em class="kind k-age">vor '+dayMin(diaAt)+' Min.</em>'+upd:'');
 const wkTxt=wk?(wk.value==null?'– · '+esc(wk.note||'kein Vergleich'):(wk.value>0?'+':'')+mval(wk)):'– · noch kein Verlauf';
 const hero=`<div class="hero u7-hero"><span>${stone()} Diamanten heute <em class="kind k-ist" title="${esc(d?dayLabel(d,Date.now()):'')}">${esc(stand)}</em>${diaTag}${dia&&dia.state==='rounded'?'<em class="kind k-round">gerundet</em>':''}</span><strong>${mval(dia)}</strong>${/* Hotfix 7.1.4: Vorwochenzeile nur mit echtem Wert */wk&&wk.value!=null?`<span class="u7-cmp"><b>Gegen Vorwoche</b> ${wkTxt}</span>`:''}${inc&&inc.same!=null?'<span class="u7-cmp">'+esc(vsYesterday(inc))+'</span>':''}</div>`;
 const ind=items.filter(i=>!i.heroOnly);
 /* Hotfix 7.1.5 (A2 kompakt, Oberchat 14:10): EIN Kennzahlen-Block mit EINER Zeitangabe. Die Overview-Kacheln,
    die die Kennzahlen doppeln (aktive/neue Creator, Quoten), entfallen, sobald Kennzahlen da sind.
    "Letzte Stunde" nur mit Wert. Zeit = juengste Messung; aeltere Kennzahlen werden extra genannt. */
 const tAt=x=>x?Date.parse(x):NaN,iT=I&&Number.isFinite(I.at)?I.at:NaN;
 const overviewAt=tAt(d&&d.measuredAt);
 const overviewStale=d&&(d.stale||!Number.isFinite(overviewAt)||Date.now()-overviewAt>90*60000);
 const keep=m=>m&&!(m.key==='hour'&&m.value==null);
 // Die Team-Liste hat eine eigene Messzeit. Bei Ergänzungen bleibt der Hinweis auf beide Quellen erhalten.
 const LIVE_OLD_MS=15*60000;
 const mark=m=>{
   if(m.key!=='liveNow'||m.state==='missing')return m;
   const team=Number.isFinite(m.teamMeasuredAt),at=team?m.teamMeasuredAt:overviewAt;
   if(!Number.isFinite(at)||Date.now()-at<LIVE_OLD_MS)return m;
   const stand=team&&m.note?m.note:'Stand '+bhm(at);
   return {...m,old:true,note:stand+' · älter als 15 Min.'};
 };
 const tilesFor=keys=>keys.map(k=>pick(M,k)).filter(keep).map(mark).map(mtile).join('');
 /* POSTFACHDESIGN-2224: "Jetzt LIVE" als kompakte Zeile mit eigener Messzeit statt einer einzelnen
    kleinen Kachel; Kennzeichnungen (Art, veraltet ab 15 Min., Grund bei fehlendem Wert) bleiben. */
 const liveRow=m=>{if(!m)return '';const team=Number.isFinite(m.teamMeasuredAt),at=team?m.teamMeasuredAt:overviewAt;
   const note=m.old||m.state==='missing'||team&&m.note?(m.note||m.period):'Stand\u00a0'+(Number.isFinite(at)?bhm(at):'unbekannt');
   return `<button type="button" data-a="go-own" class="u7-liverow open-team${m.state==='missing'?' miss':''}" title="${esc(m.source+' · '+m.period)}"><small>${esc(m.label)}</small><strong>${mval(m)}</strong><span class="tags">${mtag(m)}${m.old?'<em class="kind k-old">veraltet</em>':''}</span><small class="why">${esc(note)}</small>${ic('ChevronRight',18)}</button>`};
 const liveNowRow=d?liveRow([pick(M,'liveNow')].filter(keep).map(mark)[0]):'';
 if(I&&I.state!=='ok'||!ind.length){
   const indHtml=I&&I.state!=='ok'?`<div class="srcline">Tageskennzahlen: ${I.state==='not_connected'?'nicht verbunden':I.state==='none'?'noch kein Stand':'nicht lesbar'} · ${esc(I.reason||'')}</div>`:I&&I.reason?`<div class="srcline">Tageskennzahlen: ${esc(I.reason)}</div>`:'';
   if(!d)return hero+indHtml;
   // Codex-P2 (B3/B4): auch ohne Kennzahlen steht Jetzt LIVE als Zeile mit eigener Messzeit
   return hero+indHtml+srcLine({...d,stale:overviewStale},'Backstage Tageskarte '+b.market)+`<div class="tiles">${tilesFor(OV_KEYS.filter(k=>k!=='liveNow'))}</div>`+liveNowRow;
 }
 /* Pruefauftrag Handy-Fotos 26.12.: Backstage meldet teils mehr gueltige als gesamte LIVEs (gleiche Messung).
    Werte bleiben unveraendert; an den Kacheln steht ein Hinweis, damit der Widerspruch erklaert ist. */
 const kv=k=>{const x=ind.find(i=>i.key===k);return x&&typeof x.value==='number'?x.value:null};
 const gtCnt=kv('agency_valid_live_ucnt_f0d0htn')!=null&&kv('agency_live_ucnt_f0d0htn')!=null&&kv('agency_valid_live_ucnt_f0d0htn')>kv('agency_live_ucnt_f0d0htn');
 const gtRate=kv('agency_valid_live_rate_f0d0htn')!=null&&kv('agency_live_rate_f0d0htn')!=null&&kv('agency_valid_live_rate_f0d0htn')>kv('agency_live_rate_f0d0htn');
 const gtNote=k=>(gtCnt&&(k==='agency_live_ucnt_f0d0htn'||k==='agency_valid_live_ucnt_f0d0htn'))||(gtRate&&(k==='agency_live_rate_f0d0htn'||k==='agency_valid_live_rate_f0d0htn'))?'<small class="why gt">Backstage zählt gültige LIVEs getrennt (gültig größer als gesamt gemeldet)</small>':'';
 const kpis=ind.map(i=>`<div class="tile" role="listitem"><small>${esc(i.label)}</small><strong>${esc(uval(i.value,i.unit))}</strong><small class="why" title="${esc(vsYesterday(i))}">${/* Hotfix 7.1.4: nur der Wert von gestern, keine Prozent-Veraenderung */i.same!=null?'gestern '+esc(uval(i.same,i.unit)):i.value==null?'kein Wert in der Messung':'gestern: –'}</small>${/* B4 (AUFTEILUNG-2212): Quelle und Messzeit am Wert; Warnungen (REGEL-0646) bleiben in der Zeile darunter */''}${gtNote(i.key)}<small class="why src">Backstage · Stand&nbsp;${Number.isFinite(iT)?esc(bhm(iT)):'unbekannt'}</small></div>`).join('');
 /* Codex-P2: eine Overview-Kachel entfaellt nur, wenn die Kennzahl sie mit Wert ersetzt; uebrige Kacheln
    behalten ihre eigene (aeltere) Messzeit samt Veraltet-Hinweis */
 const byKey=Object.fromEntries(items.map(i=>[i.key,i]));
 const replaced=k=>{const r=OV_REPLACE[k];if(!r)return false;const i=byKey[r[0]];return !!i&&(r[1]?i.same!=null:i.value!=null)};
const restKeys=OV_KEYS.filter(k=>!replaced(k)&&k!=='liveNow'),rest=d?tilesFor(restKeys):'';
 const kT=Math.max(...[tAt(d&&d.diamondsAt),iT].filter(Number.isFinite),-Infinity);
 const older=Number.isFinite(iT)&&Number.isFinite(kT)&&kT-iT>2*60000?' · Kennzahlen Stand '+esc(bhm(iT)):'';
 /* REGEL-0646: gleiche Stufen für die Kennzahlen (Messzeit iT) */
 const iS=dayState(iT),iOld=iS==='old'||iS==='future';
 const iTxt=iS==='old'?' · <b>veraltet, letzter verlässlicher Stand</b>'+(REFRESHING?' · wird aktualisiert …':''):iS==='future'?' · <b>Messzeit unplausibel</b>':iS==='missing'?' · <b>Messzeit fehlt</b>':iS==='age'?' · <b>vor '+dayMin(iT)+' Min.</b>'+(REFRESHING?' · wird aktualisiert …':''):'';
 /* POSTFACHDESIGN-2224: Die Messzeit steht an jedem Wert. Die Sammelzeile bleibt nur bei Warnungen (Alter, veraltet,
    unplausibel, fehlt; REGEL-0646) oder wenn Tageswert und Kennzahlen verschiedene Messzeiten haben. */
 const showSrc=iS!=='ok'||!!older;
 /* TEAMCHECK B7/R6: Bedeutung von "gestern" bleibt sichtbar. Ob Backstage den ganzen Vortag oder dieselbe Uhrzeit
    meint, ist dort nicht angegeben (day-value.ts); deshalb ehrlich so benannt. */
 const cmpNote=showSrc?'':'<p class="u7-cmpnote">„gestern“ = Vergleichswert laut Backstage (ganzer Vortag oder gleiche Uhrzeit ist dort nicht angegeben)</p>';
 return hero+`<div class="u7-kpis${iOld?' old':''}" role="list">${kpis}</div>`+cmpNote+(showSrc?`<div class="srcline${iOld?' old':''}">Stand ${esc(bhm(kT))}${older}${iTxt} · Backstage · Vergleich = Wert von gestern laut Backstage</div>`:'')+(rest?srcLine({...d,stale:overviewStale},'Backstage Tageskarte '+b.market+' · '+restKeys.map(k=>pick(M,k)).filter(keep).map(m=>m.label).join(', '))+`<div class="tiles">${rest}</div>`:'')+liveNowRow;
 }
 function monthBoard(b){
 const m=b.month,M=m.metrics,cur=pick(M,'monthDiamonds'),vs=pick(M,'monthVsPrev');
 if(!m.valid)return `<div class="hero"><span>${stone()} Diamanten im Monat</span><strong>–</strong><span>${esc(m.reason||'Monatsquelle fehlt')}</span></div>`;
 const pots=['stufen','aktivitaet','inkrementell','regional'];
 const B=m.bonus,F=m.forecast,ist=pick(B,'bonusIst'),pro=pick(F,'bonusPrognose');
 return `<div class="hero"><span>${stone()} Diamanten ${esc(m.monthLabel||'im Monat')} <em class="kind k-ist">Ist</em></span><strong>${mval(cur)}</strong><span>Stand zum Vormonat · ${mval(vs)}${vs&&vs.note?' · '+esc(vs.note):''}</span></div>
 ${srcLine(m,'Backstage Monatsabruf '+b.market)}
 <div class="tiles">${['monthPrev','monthActive','monthRate'].map(k=>mtile(pick(M,k))).concat(mtile(pick(F,'diamondsPrognose'))).join('')}</div>
 <div class="section"><h2>Bonusarten</h2></div>
 <div class="pots" role="table" aria-label="Bonusarten Ist und Prognose"><div class="pothead" role="row"><span role="columnheader">Anreiz</span><span role="columnheader">Ist</span><span role="columnheader">Prognose</span></div>
 ${pots.map(k=>{const a=pick(B,'pot_'+k),f=pick(F,'fpot_'+k);return `<div role="row"><span role="cell">${esc(a?.label||k)}</span><span role="cell">${pcell(a)}</span><span role="cell" class="prog">${pcell(f)}</span></div>`}).join('')}
 <div role="row" class="potsum"><span role="cell">Bonus gesamt</span><span role="cell">${pcell(ist)}</span><span role="cell" class="prog">${pcell(pro)}</span></div></div>
 <small class="why">Ist und Prognose kommen beide aus Backstage. Die Prognose ist die Hochrechnung von Backstage bis Monatsende, kein erreichter Wert. Vormonat = gleicher Zeitraum im Vormonat.</small>`
 }
 /* ZOE-1.4 D2: unvollständige oder unklare LIVE-Liste ehrlich anzeigen */
 /* Paket 118: Stand des Team-LIVE-Lesers je Markt (gewählter Markt zuerst): Zeit des letzten gültigen Stands,
    Alter in Minuten (Serverzeit der Antwort) und bei Einschränkung ein ruhiger Hinweis in Klartext. Keine Codes. */
 const TEAM_STAND_TEXT={teilstand:'einzelne Zeilen nicht lesbar',unvollstaendig:'seitdem nicht vollständig lesbar',
  fehler:'seitdem Abruf fehlgeschlagen',alt:'seitdem keine neue Lesung'};
 function teamStandLines(){
  const l=(Array.isArray(result?.teamStand)?result.teamStand:[]).filter(x=>x&&(x.market==='DE'||x.market==='FR'));
  if(!l.length)return '';
  l.sort((a,b)=>(b.market===market)-(a.market===market));
  // ageMin gilt beim Abruf. Bei einem Ausfall nur die belegten Uhrzeiten behalten.
  const warn=stale?'Stand veraltet':bgFailed?'Aktualisierung fehlgeschlagen':'';
  return '<div class="u7-teamstand" role="note" aria-label="Team-LIVE-Stand je Markt">'+
    (warn?'<p class="u7-stand"><strong>'+warn+'</strong></p>':'')+l.map(x=>{
   /* Codex p118: ohne gültigen Stand den bekannten Grund der letzten Lesung trotzdem nennen */
   if(!Number.isFinite(x.at))return '<p class="u7-stand"><b>'+esc(x.market)+'</b>: noch kein gültiger Stand'+
    (x.state==='unvollstaendig'?' · letzte Lesung nicht vollständig lesbar':x.state==='fehler'?' · letzter Abruf fehlgeschlagen':'')+'</p>';
   const age=!warn&&Number.isSafeInteger(x.ageMin)&&x.ageMin>=0?(x.ageMin<1?' · gerade eben':' · vor '+fmt(x.ageMin)+' Min.'):'';
   const head=warn?'letzter Stand ':x.state==='ok'?'vollständiger Stand ':x.state==='teilstand'?'Stand ':'letzter gültiger Stand ';
   const why=TEAM_STAND_TEXT[x.state];
   return '<p class="u7-stand"><b>'+esc(x.market)+'</b>: '+head+esc(bhm(x.at))+age+(why?' · '+esc(why):'')+'</p>'}).join('')+'</div>';
 }
 function liveHint(b){const l=b&&pick(b.day.metrics,'liveNow');return l&&l.note&&/geladen|unklar|nicht lesbar/.test(l.note)?`<div class="srcline old">${esc(l.note)}</div>`:''}
 /* Update 7 · Dashboard "Heute" (Vorgabe Nesip 22.12., Reihenfolge verbindlich):
    1 Metriken · 2 Anreize · 3 Jetzt LIVE · 4 Heute im Fokus · 5 Backstage · 6 Scouting-Kurzblick.
    Desktop zwei Spalten (ca. 60/40: 1, 2, 4 links; 3, 5, 6 rechts), mobil eine Spalte in genau
    dieser Reihenfolge (CSS order). Jeder Bereich hat einen eigenen Zustand; fehlt eine Quelle,
    steht "nicht verbunden" mit Grund, nie eine 0. Nichts wird gesendet. */
 let moreOpen=false,leadQ=null,leadToken=0,leadTimer,leadLimit,leadCtl;
 function stopLeadRead(){
   ++leadToken;clearTimeout(leadTimer);clearTimeout(leadLimit);
   leadCtl?.abort();leadCtl=null
 }
 const TT=/^https:\/\/www\.tiktok\.com\/@[a-z0-9._]{1,64}$/;
 function sec(id,ord,title,extra,body){return `<section class="u7-sec" id="u7-${id}" style="order:${ord}"><div class="section"><h2>${title}</h2>${extra||''}</div>${body}</section>`}
 const xstate=X=>X.state==='not_connected'?'Nicht verbunden':X.state==='none'?'Noch kein Stand':'Nicht lesbar';
 function anreize(h){
 const X=h&&h.extras;
 if(!X||X.state!=='ok')return '<p class="u7-off">'+(X?xstate(X)+(X.reason?' · '+esc(X.reason):''):'Nicht verbunden')+'</p>';
 const I=X.data.incentive;
 if(!I||!I.rows.length)return '<p class="u7-off">Keine Anreizdaten im aktuellen Backstage-Stand.</p>';
 return '<div class="u7-inc">'+I.rows.map(r=>`<div class="u7-incrow"><div class="u7-inchead"><strong>${esc(r.label)}</strong><b>${esc(uval(r.ist,r.unit))}</b></div><small>Ziel ${esc(uval(r.ziel,r.unit))} · Rest ${esc(uval(r.rest,r.unit))}${r.pct==null?'':' · '+esc(uval(r.pct,'percent'))}</small>${r.pct==null?'':`<i class="u7-bar" role="progressbar" aria-label="${esc(r.label)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${esc(r.pct)}"><u style="width:${Math.max(0,Math.min(100,Number(r.pct)||0))}%"></u></i>`}<small class="why">${esc(r.note)}</small></div>`).join('')+'</div>'+
  `<div class="srcline${I.fresh?'':' old'}">Backstage Anreize ${esc(market)} · Stand ${esc(bhm(I.at))}${I.fresh?'':' · <b>veraltet, letzter verlässlicher Stand</b>'}</div>`;
 }
 function focusAction(t){
 if(!t.action)return '';
 // ZOE-Patch: Nur das bekannte Akademieziel um die aktive Marktflagge ergänzen.
 if(t.action==='/portal/admin/akademie'){
  if(market!=='DE'&&market!=='FR')return '';
  return `<a class="u7-act" href="/portal/admin/akademie${chosenMarket===market?'?markt='+market:''}">${esc(t.actionLabel)}</a>`;
 }
 if(/^\/portal\/admin\/[a-z\/-]+$/.test(t.action))return `<a class="u7-act" href="${esc(t.action)}">${esc(t.actionLabel)}</a>`;
 if(/^(go-(live|own|mine|today)|leads|notices|abnormal|alerts|month|anreize)$/.test(t.action))return `<button type="button" data-a="${esc(t.action)}" class="u7-act">${esc(t.actionLabel)}</button>`;
 return '';
 }
 // Nur feste Kalendererinnerungen sind durch Typ und Tag eindeutig. Bei Summen
 // und Events fehlen Vorgangs-IDs: dieselbe Zahl kann neue Vorgänge enthalten.
 let hiddenSnapshot=new WeakSet();
 function focusDayKey(h,t){
   if(!h?.viewer||!h.day||!['geschenkegalerie','yang','push-anfragen','monatsabschluss'].includes(t.key))return null;
   return 'zoe.fokus.hidden.v2:'+h.viewer+':'+market+':'+h.day+':'+t.key;
 }
 function focusHidden(h,t){
   const key=focusDayKey(h,t);
   if(!key)return hiddenSnapshot.has(t);
   try{return window.localStorage.getItem(key)==='1'}catch{return false}
 }
 function focusItem(t,big,h){
 const label=focusDayKey(h,t)?'Heute ausblenden':'Diesen Stand ausblenden';
 const event=t.key==='events';
 const prefix=event||t.key==='anreiz'?'':'Frist: ';
 const due=t.key==='push-ruecklauf'?String(t.due||'').replace(/^Frist +/,''):t.due;
 const value=t.value!=null?`<b class="num">${fmt(t.value)}</b> ${esc(t.unit)}`:event?'Anzahl unbekannt':'Erinnerung';
 return `<div class="u7-task${big?' big':''}"><div class="u7-taskmain"><strong>${esc(t.title)}</strong><span class="u7-val">${value}</span><small class="why">${prefix}${esc(due)}</small></div><div class="u7-taskbtns">${focusAction(t)}<button type="button" data-a="fokus-hide" data-k="${esc(t.key)}" data-i="${h?.focus.indexOf(t)}" class="u7-done" aria-label="${label} – ${esc(t.title)}">${label}</button></div></div>`;
 }
 function fokus(h){
 if(!h)return '<p class="u7-off">Aufgaben nicht verbunden.</p>';
 // Wie im LIVE-Raster dürfen alte Hinweise nicht als aktuelle Aufgaben stehen bleiben.
 const tasks=h.focus||[];
 // Bei einem Feed-Ausfall fehlen LIVE-Aufgaben bereits in der Serverantwort.
 const liveMissing=stale||bgFailed||result.feedOK===false||result.sourceOK===false;
 const available=liveMissing?tasks.filter(t=>t.key!=='supporter'&&t.key!=='scouting'):tasks;
 const open=[],hidden=[];
 for(const t of available)(focusHidden(h,t)?hidden:open).push(t);
 const restore=hidden.map(t=>`<button type="button" class="u7-done" data-a="fokus-restore" data-i="${tasks.indexOf(t)}" data-k="${esc(t.key)}">${esc(t.title)} wieder einblenden</button>`).join('');
 const hint=liveMissing?'<p class="u7-off">LIVE-Stand unklar. Ob LIVE-Aufgaben anstehen, lässt sich gerade nicht prüfen.</p>':'';
 if(!open.length)return (hint+restore)||'<p class="u7-off">Heute ist nichts fällig.</p>';
 const [first,...more]=open;
 return hint+focusItem(first,true,h)+(more.length?`<details class="u7-more" id="u7-more"${moreOpen?' open':''}><summary>Weitere (${fmt(more.length)})</summary>${more.map(t=>focusItem(t,false,h)).join('')}</details>`:'')+restore;
 }
 function backstage(h){
 const X=h&&h.extras;
 if(!X||X.state!=='ok'||!X.data){
  const reason=X?xstate(X)+(X.reason?' · '+esc(X.reason):''):'Nicht verbunden';
  const notice='<p class="u7-off">Backstage-Zusatzdaten (Zur Überprüfung, Achtung Creator) · '+reason+'. Die Kennzahlen oben sind davon nicht betroffen.</p>';/* TEAMCHECK B7/R8 */
  // Die Lead-Liste hat eine eigene Quelle und bleibt unabhängig erreichbar.
  const leads=h?.leads;
  if(!leads||!api.leads)return notice;
  const summary=leads.total!=null?fmt(leads.total)+(leads.total===1?' Lead':' Leads'):esc(leads.reason||'Anzahl unbekannt');
  return notice+'<div class="rows">'+line('leads','UsersRound','Lead-Liste öffnen',summary)+'</div>';
 }
 const x=X.data,names=x.applicants.slice(0,3).map(a=>'@'+esc(a.handle)).join(', ');
 const n=x.notices,unread=n&&Number.isFinite(n.unread)?n.unread:null;
 const ab=x.abnormal,L=h.leads;
 return `<div class="rows">`+
  `<button type="button" data-a="leads" class="line">${ic('UsersRound',21)}<div><strong>Zur Überprüfung <b class="num u7-count">${x.review==null?'–':fmt(x.review)}</b></strong><small>${x.review==null?'Eintrag fehlt im Backstage-Stand':names?'Neueste'+(x.applicantsAt?' (Stand '+esc(berlin(new Date(x.applicantsAt).toISOString()))+')':' (Stand unbekannt)')+': '+names:'keine Namen im Stand'}${L&&L.total!=null?' · Lead-Liste '+fmt(L.total):L&&L.reason?' · '+esc(L.reason):''}</small></div><span class="u7-all">Alle ansehen</span>${ic('ChevronRight',18)}</button>`+
  `<button type="button" data-a="notices" class="line">${ic('Bell',21)}<div><strong>Benachrichtigungen von Backstage ${unread?`<b class="u7-red" aria-label="${fmt(unread)} ungelesen">${fmt(unread)}</b>`:''}</strong><small>${n?(unread==null?'Anzahl ungelesen fehlt':fmt(unread)+' ungelesen')+(n.total!=null?' · '+fmt(n.total)+' gesamt':''):'nicht im Backstage-Stand'}</small></div>${ic('ChevronRight',18)}</button>`+
  (ab&&ab.total!=null?`<button type="button" data-a="abnormal" class="line">${ic('Eye',21)}<div><strong>Achtung Creator <b class="num u7-count">${fmt(ab.total)}</b></strong><small>Auffälligkeiten laut Backstage</small></div>${ic('ChevronRight',18)}</button>`:'')+
  `</div><div class="srcline${x.stale?' old':''}">Backstage ${esc(market)} · Stand ${esc(bhm(x.at))}${x.stale?' · <b>veraltet, letzter verlässlicher Stand</b>':''}</div>`;
 }
 // Der letzte Raumbeleg kann vor dem nächsten regulären Abruf veralten.
 // Nur den angezeigten Verbindungsstand anpassen. Treffer und Einstellungen bleiben erhalten.
 function currentAlertState(elapsed){
 const st=result?.alertState,data=result?.euler;
 if(st?.roomWs!=='ok'||!Array.isArray(data?.markets))return st;
 const own=data.markets.filter(row=>row?.market===market);
 return own.length===1&&eulerExpired(data,own[0],elapsed)?{...st,roomWs:'stale'}:st;
 }
 let todayRoom;
 function scoutShort(){
 const fresh=!stale&&!bgFailed&&result.feedOK===true&&result.sourceOK!==false;
 const active=fresh&&result.alertState?.state==='aktiv';
 todayRoom=currentAlertState(Math.max(0,Date.now()-lastOk))?.roomWs;
 const available=active&&todayRoom==='ok'&&Array.isArray(result.alerts)&&result.supportState!=='missing';
 const status=!fresh?(result.alertHistory?.length&&result.alertState?.state==='aktiv'?'Stand veraltet · '+esc(staleCauses().join(' · ')||'Ursache unbekannt')+' · Frühere Treffer ansehen':'LIVE-Stand unklar · Hinweise ansehen'):
   !active?(result.alertState?.state==='nicht_scharf'?'Alarme nicht aktiv':'Alarmstatus unbekannt'):available?'Alarme aktiv · Raum verbunden':'Alarme aktiv · Erfassung prüfen';
 const saved=api.demo?'':'<a class="line" href="/portal/admin/scouting#supporter-watchlist">'+ic('Star',21)+'<div><strong>Meine Supporter-Liste</strong><small>Öffnet die Scouting-Verwaltung</small></div>'+ic('ChevronRight',18)+'</a>';
 const hints=api.demo?'':saved+line('alerts','Bell','Supporter-Hinweise',status);
 const hits=api.demo||(fresh&&Array.isArray(result.alerts)&&result.supportState!=='missing')
   ?line('showwatch','Gift','Geschenke von Supportern',api.demo||available||result.counts.watch>0?fmt(result.counts.watch)+(result.counts.watch===1?' Profil':' Profile')+' mit Geschenken':'Geschenke ansehen'):'';
 return `<div class="rows">${line('go-live','Radar','Scouting öffnen',(stale||bgFailed?'LIVE-Stand unklar':result.counts.live==null?'Stand unklar'+(result.liveReason?' · '+esc(result.liveReason):''):result.feedOK===false?'LIVE-Stand unklar':fmt(result.counts.live)+(result.counts.live===1?' freies LIVE-Profil':' freie LIVE-Profile')))}${hints}${hits}${line('go-mine','Bookmark','Meine Auswahl',fmt(result.counts.mine)+' zugeordnet')}</div>`;
 }
 function today(){
 const s=result.summary,b=s.board,h=result.heute;
 const left=b||h?(month&&b?monthBoard(b):dayBoard(b,h)):`<div class="hero"><span>${stone()} Diamanten ${month?'im Monat':'heute'}</span><strong>${fmt(month?s.month:s.today)}</strong><span>${month?'Bonus bisher · '+(s.bonus==null?'–':fmt(s.bonus)+' $'):'Letzte Stunde · '+(s.growth==null?'–':'+'+fmt(s.growth))}</span></div>
 <div class="kpis"><div><small>${month?'Prognose':'Gestern'}</small><strong>${month?(s.forecast==null?'–':fmt(s.forecast)+' $'):fmt(s.yesterday)}</strong></div><div><small>Aktiv</small><strong>${fmt(s.active)}</strong></div><div><small>Gültig live</small><strong>${s.rate==null?'–':fmt(s.rate)+' %'}</strong></div><div><small>Jetzt live</small><strong>${fmt(stale||bgFailed||result.teamOK===false?null:result.counts.own)}</strong></div></div>`;
 const live=`<section class="u7-sec" id="u7-live" style="order:3"><div class="section"><h2><button type="button" data-a="go-own">Jetzt LIVE</button></h2>${btn('go-own','Alle ansehen','link')}</div><p class="u7-stand">Team-Liste Stand&nbsp;${esc(result.teamAsOf||'unbekannt')}</p>${teamStandLines()}${liveHint(b)}<div class="rows">${result.items.slice(0,3).map(p=>row(p,true)).join('')||'<p>'+ownStatus()+'</p>'}</div></section>`;
 const period=(a,label,selected)=>`<button type="button" data-a="${a}" class="${selected?'on':''}" aria-pressed="${selected}">${label}</button>`;
 return head('<div class="switch">'+period('day','Tag',!month)+period('month','Monat',month)+'</div>')+`<div class="sub">${esc(market)} · ${/* TEAMCHECK B5/R1: jede Uhrzeit benennen */(t=>(month?'Monatsabruf':'Backstage-Übersicht')+(/\d\d:\d\d/.test(t)?' Stand '+esc(t):': '+(t?esc(t):'Stand unbekannt')))(String(month&&b?.month?.measuredAt?berlin(b.month.measuredAt):s.asOf??''))}</div>
 <div class="day u7">
 <div class="daycol">${sec('metrics',1,'Metriken','',left)}${sec('anreize',2,'Anreize','',anreize(h))}${sec('fokus',4,'Heute im Fokus','',fokus(h))}</div>
 <div class="daycol">${live}${sec('backstage',5,'Backstage','',backstage(h))}${sec('scout',6,'Scouting','',scoutShort())}</div>
 </div>`
 }/* ZOE-1.1 U3 + ZOE-1.4 D1 + Update 7: sechs Bereiche; "Stand fehlt" ≠ "Niemand live" */
 // Update 7: Lead-Liste "Zur Überprüfung" (vollständig, durchsuchbar, seitenweise à 50, neueste zuerst)
 function leadSearchInvalid(q){
 const value=(q.search||'').trim();
 return !!value&&!/[a-z0-9._]/.test(value.toLowerCase());
 }
 function leadList(){
 if(leadSearchInvalid(leadQ))return '<p role="status">Bitte gib einen Teil des Handles ein.</p>';
 const q=leadQ,d=q.data;
 if(q.err){
  const back=api.leads&&q.page>0?btn('leads-prev','Zur vorherigen Seite','filter'):'';
  return `<p role="alert" class="u7-off">${esc(q.err)}</p>`+back+(api.leads?btn('leads-retry','Erneut versuchen','filter'):'');
 }
 const list=!d?'<p role="status">Lead-Liste wird geladen …</p>':!d.items.length?`<p class="u7-off">${q.search?'Keine Treffer.':'Keine Leads gespeichert.'}</p>`:
  '<div class="rows">'+d.items.map((l,i)=>`<button type="button" class="line" data-a="lead" data-k="${i}"><div><strong>@${esc(l.handle)}</strong><small>${l.appliedAt?'beworben '+esc(berlin(new Date(l.appliedAt).toISOString())):'Bewerbungszeit unbekannt'}${l.gone?' · <b class="u7-gone">nicht mehr in Backstage</b>':''}</small></div>${ic('ChevronRight',18)}</button>`).join('')+'</div>';
 if(!d)return list;
 const prev=d.page>0?icon('leads-prev','ChevronLeft','Zurück','square'):'';
 const more=d.hasMore??((d.page+1)*d.pageSize<d.total);
 const next=more?icon('leads-next','ChevronRight','Weiter','square'):'';
 const pager=d.total==null?`<div class="pages">${prev}Seite ${fmt(d.page+1)} · Gesamtzahl unbekannt${next}</div>`:
  d.total>d.pageSize?`<div class="pages">${prev}${fmt(d.page*d.pageSize+1)}–${fmt(d.page*d.pageSize+d.items.length)} von ${fmt(d.total)}${next}</div>`:`<small class="why">${fmt(d.total)} Leads</small>`;
 const run=d.runKnown===false?'Letzter vollständiger Abgleich nicht lesbar.':d.fullAt?`Letzter vollständiger Abgleich ${esc(berlin(new Date(d.fullAt).toISOString()))}`:'Noch kein vollständiger Abgleich: „nicht mehr in Backstage“ ist noch nicht bestimmbar.';
 return list+pager+`<small class="why">${run}</small>`;
 }
 function leadsSheet(){
 return bar('Zur Überprüfung')+`<label class="search">${ic('Search')}<input id="leadfind" type="search" autocomplete="off" placeholder="Handle suchen" aria-label="Lead suchen" value="${esc(leadQ.search)}"></label><div id="u7-leadlist">${leadList()}</div>`;
 }
 function openLeads(){leadQ=leadQ&&leadQ.market===market?{...leadQ,data:null,err:null}:{market,search:'',page:0,data:null,err:null};show(leadsSheet(),'u7-leads');loadLeads()}
 async function loadLeads(){
 stopLeadRead();
 if(disposed||!dialog.open||dialog.className!=='u7-leads'||!leadQ||leadQ.market!==market)return;
 if(leadSearchInvalid(leadQ))return paintLeads();
 if(!api.leads){leadQ={...leadQ,err:'Lead-Liste ist noch nicht angebunden.',data:null};return paintLeads()}
 const my=leadToken,{search,page}=leadQ,m=market;
 leadCtl=typeof AbortController==='function'?new AbortController():null;
 leadLimit=setTimeout(()=>{
   if(my!==leadToken||m!==market)return;
   stopLeadRead();
   leadQ={...leadQ,data:null,err:'Die Lead-Liste hat nach '+QUERY_LIMIT_MS/1000+' Sekunden nicht geantwortet.'};
   paintLeads()
 },QUERY_LIMIT_MS);
 try{
   const r=await api.leads({market:m,search,page,signal:leadCtl?.signal});
   if(my!==leadToken||m!==market)return;
   if(page>0&&!r.items.length&&(r.total==null||page*r.pageSize>=r.total)){
     leadQ={...leadQ,page:0,data:null,err:null};return loadLeads()
   }
   leadQ={...leadQ,data:r,err:null}
 }
 catch(e){if(my!==leadToken||m!==market)return;leadQ={...leadQ,data:null,err:typeof e?.zoe==='string'?e.zoe:'Lead-Liste nicht lesbar.'}}
 finally{if(my===leadToken){clearTimeout(leadLimit);leadCtl=null}}
 paintLeads();
 }
 function paintLeads(){
 if(!dialog.open||dialog.className!=='u7-leads')return;
 const box=dialog.querySelector('#u7-leadlist');
 if(box)box.innerHTML=leadList();
 }
 function leadDetail(l){
 // Auch ein Teillauf aktualisiert lastSeen, aber nur ein Komplettlauf setzt fullAt.
 const run=leadQ?.data;
 const presence=run?.runKnown===false||!Number.isFinite(run?.fullAt)?'unbekannt (kein vollständiger Abgleich belegt)':
  !Number.isFinite(l.lastSeen)?'unbekannt (Zeitpunkt der letzten Sichtung fehlt)':
  l.lastSeen<run.fullAt?'nicht mehr in Backstage':
  l.lastSeen>run.fullAt?'nach dem letzten vollständigen Abgleich gesehen':'ja (letzter vollständiger Abgleich)';
 const d=t=>t?esc(berlin(new Date(t).toISOString())):'–';
 const yn=v=>v==null?'–':v?'ja':'nein';
 const rows=[['Beworben',d(l.appliedAt)],['Zuerst gesehen',d(l.firstSeen)],['Zuletzt gesehen',d(l.lastSeen)],['In Backstage',presence],['Der Agentur beigetreten',yn(l.joined)],['Beworben laut Backstage',yn(l.applied)],['Einladungsprüfung (Code)',l.inviteStatus==null?'–':esc(String(l.inviteStatus))]];
 return bar('@'+esc(l.handle))+`<div class="stats">${rows.map(([k,v])=>`<div><small>${k}</small><strong>${v}</strong></div>`).join('')}</div>`+
  (TT.test(l.profileUrl||'')?`<a class="u7-act" href="${esc(l.profileUrl)}" target="_blank" rel="noopener noreferrer" title="Externe Seite (TikTok)">Profil öffnen · extern ${ic('ExternalLink',14)}</a>`:'<small>Kein gültiger Profil-Link.</small>')+
  btn('leads-back',ic('ChevronLeft',16)+'Zur Liste','restore');
 }
 async function openBell(){
   if(!result)return;
   if(view!=='today'&&!result.heute?.extras){
     const navigation=go('today'),request=token;
     await navigation;
     if(disposed||request!==token||view!=='today'||!result||dialog.open)return;
   }
   openBackstage('u7-notices');
 }
 function backstageSheet(kind){
   const X=result?.heute?.extras;
   const hint=X?.state==='ok'&&(bgFailed||X.data?.stale)?'<p class="u7-off">Letzter bekannter Stand · Daten nicht aktuell.</p>':'';
   return kind==='u7-notices'?noticesSheet(hint):abnormalSheet(hint);
 }
 function openBackstage(kind){
   const html=backstageSheet(kind);
   show(html,kind);
   backstageMarkup=html;
 }
 function paintBackstage(){
   if(!dialog.open||!['u7-notices','u7-abnormal'].includes(dialog.className))return;
   const html=backstageSheet(dialog.className);
   if(html===backstageMarkup)return;
   const y=dialog.scrollTop,focusClose=dialog.querySelector('[data-a="close"]:focus');
   dialog.innerHTML=backstageMarkup=html;
   if(focusClose)dialog.querySelector('[data-a="close"]')?.focus?.({preventScroll:true});
   dialog.scrollTop=y;
 }
 function noticesSheet(hint=''){
 const X=result?.heute?.extras,n=X?.state==='ok'?X.data?.notices:null;
 if(!X||(X.state==='ok'&&!X.data))return bar('Benachrichtigungen von Backstage')+'<p class="u7-off">Backstage-Daten nicht verfügbar.</p>';
 if(!n)return bar('Benachrichtigungen von Backstage')+hint+'<p class="u7-off">'+(X&&X.state!=='ok'?xstate(X)+(X.reason?' · '+esc(X.reason):''):'Keine Benachrichtigungen im Backstage-Stand.')+'</p>';
 return bar('Benachrichtigungen von Backstage')+hint+`<p>${n.unread==null?'Ungelesen: –':fmt(n.unread)+' ungelesen'}${n.total!=null?' · '+fmt(n.total)+' gesamt':''} · Stand ${esc(bhm(X.data.at))}</p>`+
  (n.items.length?'<div class="rows">'+n.items.map(i=>`<div class="u7-notice"><strong>${esc(i.text)}</strong>${i.translated?(i.original?`<small>Original: ${esc(i.original)}</small>`:''):'<small class="why">nicht übersetzt</small>'}${i.linkText?`<small>${esc(i.linkText)}</small>`:''}<small>${i.at?esc(berlin(new Date(i.at).toISOString())):'Zeit unbekannt'}</small></div>`).join('')+'</div>':'<p class="u7-off">Keine Einträge im Stand.</p>')+
  '<small class="why">Feste deutsche Texte je Nachrichtentyp, sonst Original. Keine automatische Übersetzung.</small>';
 }
 function abnormalSheet(hint=''){
 const X=result?.heute?.extras,a=X?.state==='ok'?X.data?.abnormal:null;
 if(!X||X.state!=='ok'||!X.data)return bar('Achtung Creator')+'<p class="u7-off">'+(X&&X.state!=='ok'?xstate(X)+(X.reason?' · '+esc(X.reason):''):'Backstage-Daten nicht verfügbar.')+'</p>';
 if(!a)return bar('Achtung Creator')+hint+'<p class="u7-off">Nicht im Backstage-Stand.</p>';
 return bar('Achtung Creator')+hint+`<div class="stats">${[['Beziehung läuft ab',a.expiring],['Ungewöhnlicher Rückgang',a.decrease],['Publikum und Umsatz',a.audience]].map(([k,v])=>`<div><small>${k}</small><strong>${fmt(v)}</strong></div>`).join('')}</div><small class="why">Anzahlen laut Backstage, Stand ${esc(bhm(X.data.at))}. Details nur in Backstage.</small>`;
 }
 function push(){
 if(!api.readSlots||!api.saveSlots)return head()+'<p>Die Push-Planung ist noch nicht angebunden.</p>';
 return head()+`<div class="sub">Mittwoch bis Sonntag · lokale Zeit · Entwurf</div><div class="rows">${line('request','MessageSquareText','Zeiten anfragen','Erinnerung für Samstag kopieren')}${line('plan','CalendarClock','Plan für Yang','Aus eingetragenen Zeiten erstellen')}</div><h2>Rückmeldungen</h2><div class="rows">${result.items.map(p=>`<div data-id="${esc(p.id)}">${line('edit','Clock3','@'+esc(p.handle),esc(slotMap[p.id]?.join(' · ')||'Zeiten eintragen'))}</div>`).join('')}</div>`
 }
 const weekdays=['Mi','Do','Fr','Sa','So'];
 function edit(p){
 show(bar('@'+esc(p.handle))+'<p>Pro Tag eine Startzeit für die kommende Push-Woche.</p><form data-id="'+esc(p.id)+'">'+weekdays.map(d=>`<label class="slot">${d}<input aria-label="${d}" type="time" value="${esc(slotMap[p.id]?.find(s=>s.startsWith(d))?.slice(3)||'')}"></label>`).join('')+'<button class="primary" type="submit">Entwurf speichern</button></form>');
 }
 function textSheet(title,str){show(bar(title)+'<textarea readonly>'+esc(str)+'</textarea>'+btn('copy',ic('Copy',17)+'Text kopieren','primary'))}
 /* 2212: true, solange ein Abruf laeuft (Knopf zeigt das, kein zweiter manueller Abruf) */
 let busy=false,refreshQueued=false;
 /* Nr. 29: Eine hängende Abfrage endete erst mit dem Zeitlimit der Plattform. Nach QUERY_LIMIT_MS endet das Warten
    als gestörte Quelle (nie als leere Liste oder 0); api.query bekommt ein AbortSignal. Die Server-Action selbst
    läuft auf dem Server ggf. weiter, ihre späte Antwort wird verworfen. Kein automatischer Neuversuch. */
 const QUERY_LIMIT_MS=30000;let queryCtl=null;
 /* FEHLERABSCHLUSS-0559: Beobachter des Aktualisieren-Platzhalters (einmal je Montage) */
 let slotObs=null;
 /* KLICKSCHUTZ 25.12.: Neuzeichnen des Kopfs zwischen Drücken und Loslassen nimmt den Knopf kurz aus dem DOM,
    dann entsteht kein click. Solange ein Zeiger auf dem Platzhalter gedrückt ist, wird der Kopf erst danach gezeichnet. */
 let slotHeld=false,headerDue=false,slotPointer=null,slotLimit=0;
 const markBusy=on=>{const el=$('header .reload');if(el&&el.classList&&el.classList.toggle)el.classList.toggle('busy',on)};
 async function refresh(quiet=false){
 if(disposed)return;
 // Sortieren oder Aktualisieren vor Ablauf der Suchpause benutzt bereits den neuen Text.
 clearTimeout(throttle);
 refreshQueued=false;
 const now=++token;
 busy=true;markBusy(true);
 if(waitingForHints())paintSupporterHints();
 // Erstantwort bleibt aus. Nur Hilfe anzeigen, keinen zweiten Aufruf starten.
 let limitTimer=null,timeoutErr=null;/* Nr. 29: Zeitablauf dieser Runde, vor dem Abbruch festgehalten */
 const slow=result?null:setTimeout(()=>{
   if(!disposed&&token===now&&!result){
     /* FEHLERABSCHLUSS-0559: kein Neustart-Knopf, solange der erste Abruf läuft (sonst zwei Abrufe gleichzeitig).
        Scheitert der Abruf, zeigt der Fehlerweg "Erneut versuchen". */
     $('#body').innerHTML='<p role="status">Das Laden dauert länger. Der Abruf läuft weiter, die Ansicht erscheint von selbst.</p>';
   }
 },12000);
 try{
 // Der Server filtert die eigene LIVE-Liste vor der Seiteneinteilung.
 const source=view==='own'&&liveOnly?'today':view;
 const q=view==='today'?{view:source,market,search,order,only,support,offset,limit,dash:true}:{view:source,market,search,order,only,support,offset,limit};/* Update 7: dash nur für das Dashboard */
 // Nr. 29: ältere Abfrage (z. B. nach Ansichtswechsel) abbrechen, eigene Frist setzen
 queryCtl?.abort();const ctl=typeof AbortController==='function'?new AbortController():null;queryCtl=ctl;
 // Eine Frist für den ganzen Datenabruf dieser Runde (Abfrage und ggf. Push-Zeiten)
 // Codex-P2 (00): erst den Zeitablauf festhalten und limitP verwerfen, dann abbrechen. Reagiert api.query sofort
 // mit AbortError, bleibt trotzdem der Störungshinweis und keine Folgeabfrage (siehe catch).
 const limitP=new Promise((_,reject)=>{limitTimer=setTimeout(()=>{
   timeoutErr=Object.assign(new Error('query_timeout'),{timeout:true,zoe:'Keine Antwort nach '+QUERY_LIMIT_MS/1000+' Sekunden. Die Abfrage wurde abgebrochen, die Quelle gilt als gestört.'});
   reject(timeoutErr);ctl?.abort()},QUERY_LIMIT_MS)});
 limitP.catch(()=>{});
 const res=await Promise.race([api.query(q,ctl?{signal:ctl.signal}:undefined),limitP]);
 if(token!==now)return;
 if(res.total<=offset&&offset){offset=0;return refresh()}
 if(view==='push'&&api.readSlots){
 const slots=await Promise.race([Promise.all(res.items.map(async p=>[p.id,await api.readSlots(p.id)])),limitP]);/* Nr. 29: gleiche Frist */
 if(token!==now)return;slotMap=Object.fromEntries(slots)
 }
 const dialogId=dialog.open&&dialog.querySelector('[data-id]')?.dataset.id;
 const prior=dialogId&&result?.items.find(i=>i.id===dialogId);
 result=res;
 hiddenSnapshot=new WeakSet(); // Auch bei wiederverwendeten Objekten zählt die neue Lieferung.
 lastOk=Date.now();stale=false;bgFailed=false;/* Codex P2 (Abgleich 1.7): vor dem Profil-Neuaufbau */
 if(prior){
   const next=res.items.find(i=>i.id===dialogId);
   if(!next||['session','live','version','eligible','status','hidden','market','handle','own','videoKey','takeRoom','backstageRoomId'].some(k=>next[k]!==prior[k])){
     close();toast('LIVE oder Verfügbarkeit geändert. Bitte Profil neu öffnen.')
   }else if(dialog.className==='room-test-dialog'){
     if(!testURL(next)||next.backstageRoomId!==prior.backstageRoomId)close();
   }else if(dialog.querySelector('.bigperson')&&!api.demo){
     const restore=rememberFocus(),y=dialog.scrollTop;profile(next);dialog.scrollTop=y;restore?.()
   }
 }
 busy=false;paint(quiet);
 }catch(e){if(token!==now)return;busy=false;markBusy(false);
 // Nr. 29: nach einem Zeitablauf gilt immer der Störungshinweis, gleich welcher Fehler das Rennen gewonnen hat,
 // und keine vorgemerkte automatische Folgeabfrage gegen die gestörte Quelle
 if(timeoutErr){e=timeoutErr;refreshQueued=false}
 /* ZOE-Patch P6: misslungener Hintergrund-Refresh laesst den letzten Stand stehen und meldet es */
 if(quiet&&result){if(dialog.className==='room-test-dialog')close();bgFailed=true;
   /* Codex P2 (Abgleich 1.7): offenes Profil ohne veralteten LIVE-Link neu zeichnen */
   const oid=dialog.open&&dialog.querySelector('.bigperson')&&!api.demo&&dialog.querySelector('[data-id]')?.dataset.id;
   const op=oid&&result.items.find(i=>i.id===oid);if(op){const restore=rememberFocus(),y=dialog.scrollTop;profile(op);dialog.scrollTop=y;restore?.()}
   checkStale(true);return}
 // Bei ausstehender Erstantwort bleibt der geöffnete Listenweg auch im Fehlerfall erreichbar.
 if(waitingForHints())paintSupporterHints();
 else resetView();
 $('#body').innerHTML='<p>'+(typeof e?.zoe==='string'?esc(e.zoe):'Daten konnten nicht geladen werden.')+'</p>'+btn('retry','Erneut versuchen','primary')}/* ZOE-Patch P4 */
 finally{
   if(slow!==null)clearTimeout(slow);
   clearTimeout(limitTimer);
   // Nur die noch aktuelle Ansicht darf eine vorgemerkte Aktualisierung nachholen.
   if(!disposed&&token===now&&refreshQueued&&!pending)void refresh(true);
 }
 }
 // Die offenen Hinweise müssen denselben Stand wie die Glocke zeigen. Keine eigene Abfrage.
 // Browser serialisieren z. B. &#39; als Apostroph. Gleicher Inhalt behält den Tastaturfokus.
 const supporterMarkup=new WeakMap();
 function paintMarkings(){
   if(!dialog.open||dialog.className!=='u7-markings'||!result)return;
   const box=dialog.querySelector('[data-markings]'),status=dialog.querySelector('[data-markings-state]');
   if(!box||!status)return;
   const warning=stale?'Stand veraltet. Neuere Besuche und Geschenke können fehlen.':
     bgFailed?'Aktualisierung fehlgeschlagen. Letzter geladener Stand.':'';
   if(status.textContent!==warning)status.textContent=warning;
   const html=markingList(result);
   if(supporterMarkup.get(box)===html)return;
   const restore=rememberFocus();
   box.innerHTML=html;
   supporterMarkup.set(box,html);
   restore?.();
 }
 function waitingForHints(){return !result&&!api.demo&&dialog.open&&dialog.className==='u7-supporter'}
 function paintSupporterHints(){
   if(!dialog.open||dialog.className!=='u7-supporter'||(!result&&api.demo))return;
   const box=dialog.querySelector('[data-supporter-body]');
   if(!box)return;
   const elapsed=Math.max(0,Date.now()-lastOk);
   const html=!result?(busy?'<p role="status">Supporter-Hinweise werden geladen …</p>':
     '<p role="alert">Supporter-Hinweise konnten nicht geladen werden.</p>'+btn('retry','Erneut versuchen','primary'))+watchlistLink:
    api.demo?'<p>'+fmt(result.counts.watch)+(result.counts.watch===1?' freies LIVE-Profil':' freie LIVE-Profile')+' mit markierten Supportern in '+market+'.</p>'+btn('showwatch','Treffer ansehen','primary'):
    eulerStand(result.euler,stale||bgFailed,elapsed)+
    supporterPanel(result.alerts,market,liveUnavailable(),currentAlertState(elapsed),result.alertHistory,result.feedLastSuccessAt,staleCauses(),{
      settingsFresh:!stale&&!bgFailed&&(result.feedState==='stale'||result.feedState==='unreachable'),
      historyState:result.alertHistoryState,asOf:result.alertHistoryAt,elapsed
    });
   if(supporterMarkup.get(box)===html)return;
   const restore=rememberFocus();
   box.innerHTML=html;
   supporterMarkup.set(box,html);
   restore?.();
 }
 function paint(quiet){
 if(disposed||!result)return;
 const restore=quiet?rememberFocus():null;
 removeTiles();header();paintSupporterHints();paintMarkings();paintBackstage();
 const expanded=$('#notice details')?.open;
 $('#notice').innerHTML=(typeof result.notice==='string'?esc(result.notice):'')+(typeof result.noticeMore==='string'&&result.noticeMore?`<details class="more-notice"><summary>Diagnose anzeigen</summary>${esc(result.noticeMore)}</details>`:'');/* ZOE-Patch P3; B3: lange Diagnose einklappbar */
 if(expanded&&$('#notice details'))$('#notice details').open=true;
 /* ZOE-Patch P6: Alter des Stands sichtbar */
 $('#stale').innerHTML=stale||bgFailed?esc((stale?'Stand veraltet · '+staleCauses().join(' · ')+' · zuletzt ':'Aktualisierung fehlgeschlagen · Stand ')+hhmm(lastOk)+(stale?' · LIVE-Angaben unklar':'')):'';/* Paket 101 I2: Ursache im Kopf */
 shell.classList.toggle('stale',stale);
 const body=$('#body');
 if(view==='today'){const m=$('#u7-more');if(m)moreOpen=m.open;body.innerHTML=today()}/* Update 7: "Weitere" bleibt beim stillen Refresh offen */
 else if(view==='push')body.innerHTML=push();
 else{
 /* ZOE-Patch P5: still = Kopf, Supporter-Zaehler und Liste neu, Suchfeld unangetastet */
 if(!quiet||!$('#results')||!$('#top'))body.innerHTML=page();
 else{$('#top').innerHTML=top();const w=$('[data-a="watch"]');if(w)w.innerHTML=watchInner()}
 $('#results').innerHTML=listing();bindTiles()}
 restore?.();
 restoreListOrigin();
 }
 /* ZOE-Patch P6: Alter des letzten erfolgreichen Abrufs regelmaessig pruefen */
 function checkStale(force=false){
 if(disposed||!result)return;
 const s=Date.now()-lastOk>staleAfter;
 if(s!==stale||force){stale=s;if(s&&dialog.open&&dialog.querySelector('[data-id]'))close();paint(true)}
 else if(!s&&!bgFailed&&result.euler&&!api.demo){
   if(view==='today'&&todayRoom!==currentAlertState(Math.max(0,Date.now()-lastOk))?.roomWs)paint(true);
   else paintSupporterHints();
 }
 }
 const staleTimer=setInterval(()=>checkStale(),15000);
 function resetView(){
 removeTiles();close();result=null;undo=undefined;clearTimeout(notice);$('.toast').hidden=true;
 stale=false;bgFailed=false;$('#notice').innerHTML='';$('#stale').innerHTML='';shell.classList.remove('stale');
 $('#body').innerHTML='<p role="status">Daten werden geladen …</p>';header()
 }
 function go(v,watch=false,write=true){
 v=NO_MASTER(v);
 /* 00 (Codex-P2 B1): Ansichtswechsel beendet das automatische Bestaetigen */
 // Auch vor der ersten Antwort kann der Browser bereits die Ansicht wechseln.
 const waiting=!!autoTake&&v!==view;
 if(v!==view)stopAuto();
 if(v==='push'&&!api.demo){
   if(market!=='DE')return toast('Push-Zeiten sind nur für Deutschland verfügbar.');
   return window.location.assign('/portal/admin/planung');
 }
 if(v==='own'&&view!=='own')liveOnly=!api.demo;
 clearTimeout(throttle);view=v;address(write);offset=0;only=false;support='all';search='';month=false;order='diamonds';resetView();
 if(waiting)toast('Ansicht gewechselt. Automatische Bestätigung beendet.');
 if(watch){if(api.demo)only=true;else support='gift'}window.scrollTo(0,0);return refresh()}
 // Abbruch beendet das Warten, nicht die bereits gesendete Serveraktion.
 // Nur bis zur ursprünglichen Wartefrist vormerken. Danach entscheidet
 // bei erneutem Nutzerdruck die Datenbank unter dem Creator-Lock (0106).
 const laufendeZuordnungen=new Map();
 function zuordnungOffen(id){
   const now=Date.now();
   for(const [key,job] of laufendeZuordnungen){
     if(now-job.t0>=AUTO_MAX_MS_U715)laufendeZuordnungen.delete(key)
   }
   return laufendeZuordnungen.has(id)
 }
 function hinweisZuordnung(){
   close();toast('Zuordnung für dieses Profil bereits gesendet. Weitere Änderung nicht gespeichert. Bitte Status prüfen. Die Wartefrist beträgt insgesamt höchstens 25 Minuten.')
 }
 async function decide(p,state,reverse=false,confirm){
 if(pending||!p)return;
 if(zuordnungOffen(p.id))return hinweisZuordnung();
 /* ANZEIGE-0632: kein Bestaetigungsweg (auch keine automatische Wiederholung) ohne Freischaltung */
 if(state==='mine'&&mineGesperrt(p))return toast('Bestätigung noch nicht freigeschaltet.');
 stopAuto();/* Hotfix 7.1.5: jede neue Entscheidung beendet ein laufendes automatisches Bestaetigen */
 const gen=autoGen;
 if(stale||bgFailed)return toast('Stand veraltet. Bitte zuerst aktualisieren.');
 pending=true;
 try{
 /* ZOE 1.4: confirm nur aus dem Dialog "Ja, global aktivieren" (Server verlangt ihn) */
 /* B1 (Codex-P2 0731): jedes "mine" (Erstklick und Rückgängig) bindet sich an Raum und Sitzung des Profils; fehlt sie, lehnt der Server ab */
 const bind=state==='mine'?{expectRoom:p.takeRoom,expectSession:p.session}:{};
 const rc=await api.decide(confirm?{id:p.id,state,version:p.version,confirm}:{id:p.id,state,version:p.version,...bind});
 undo={id:p.id,version:rc.revision,previous:rc.previous,takeRoom:p.takeRoom,session:p.session,handle:p.handle,market:p.market,...(p.bestaetigung?{bestaetigung:p.bestaetigung}:{})};/* Codex-P2: Warten nach Rueckgaengig braucht den Handle */
 /* ZOE-1.1 U4: globales Aktivieren ohne Rückgängig-Knopf (Rückgängig wäre sonst nur persönliches Ausblenden) */
 const global=state==='active'&&p.status==='off'&&!p.hidden;
 close();await refresh();toast(reverse?'Änderung rückgängig gemacht':global?'Global wieder aktiv':({off:'Für dich ausgeblendet',mine:'Dir zugeordnet',active:p.hidden?'Wieder eingeblendet':'Wieder aktiv'})[state],!reverse&&!global);
 }catch(e){
 if(state==='mine'&&(e?.retry==='pruefung'||e?.retry==='platz')&&!confirm){if(gen!==autoGen)return;close();await refresh();pending=false;if(gen!==autoGen)return;return startAuto(p.id,p.version,p,e.retry)}
 close();await refresh();toast(typeof e?.zoe==='string'?e.zoe:'Änderung nicht bestätigt. Bitte Status prüfen.')}/* ZOE-Patch P4 (toast escaped selbst) */
 finally{pending=false}
 }
 function startAuto(id,version,original,grund){
 stopAuto();
 if(nichtBestaetigbar(original))return;/* ANZEIGE-0632: keine automatische Wiederholung */
 const t0=Date.now(), target=market, job={id,version,t0,timer:0};
 autoTake=job;
 const current=()=>!disposed&&autoTake===job&&market===target;
 const showWait=(text,cancel=true)=>{
   const el=$('#take-status');
   el.hidden=false;
   el.innerHTML='<div class="sub"><strong>@'+esc(original.handle)+'</strong> · '+esc(text)+(cancel?' '+btn('cancel-take','Abbrechen','filter'):'')+'</div>';
 };
 /* 00 (Oberchat 23.12.): ehrlich, solange die Fristen nicht angepasst sind (Fenster heute 0 s) */
 const waiting='Prüfung angefordert. Noch nicht reserviert. Das kann mehr als 10 Minuten dauern. App offen lassen und in dieser Ansicht bleiben. Eine andere Entscheidung, ein Ansichts- oder Marktwechsel beendet das Warten.';
 const capacity='Warte auf einen freien Prüfplatz. Keine neue Prüfung angefordert und nichts reserviert. Diese Ansicht offen lassen. Die App versucht es alle 30 Sekunden, bis zu 25 Minuten insgesamt.';
 let blocked=grund==='platz';
 showWait(blocked?capacity:waiting);
 toast(blocked?'Warte auf einen freien Prüfplatz …':'Wird geprüft … Noch nicht reserviert.');
 const expired=()=>Date.now()-t0>=AUTO_MAX_MS_U715;
 const finish=msg=>{stopAuto();toast(msg)};
 const remaining=()=>Math.max(0,AUTO_MAX_MS_U715-(Date.now()-t0));
 const later=()=>{if(current())job.timer=setTimeout(step,Math.min(AUTO_GAP_MS_U715,remaining()))};
 const step=async()=>{
   if(!current())return;
   if(expired())return finish(blocked?'Kein Prüfplatz frei geworden. Nichts reserviert. Bitte erneut bestätigen.':'Prüfung kam nicht rechtzeitig. Bitte erneut bestätigen.');
   if(pending)return later();
   // Only the requested profile, independent of the current list, page and filters.
   // Eine verspätete Leseantwort darf niemals eine Entscheidung auslösen.
   // Die Server-Action kann weiterlaufen, daher bei Zeitablauf nicht automatisch erneut anfragen.
   const waitMs=Math.min(remaining(),QUERY_LIMIT_MS),end=Date.now()+waitMs;
   const elapsed=Symbol('elapsed');
   const readLimit=new Promise(resolve=>{
     job.cancelRead=()=>resolve(elapsed);
     job.timer=setTimeout(job.cancelRead,waitMs);
   });
   let page,failed=false;
   try{
     page=await Promise.race([api.query({view:'live',market:target,search:original.handle,order:'name',only:false,support:'all',offset:0,limit:48}),readLimit]);
   }catch{failed=true}
   if(!current())return;
   clearTimeout(job.timer);job.cancelRead=null;
   if(expired())return finish(blocked?'Kein Prüfplatz frei geworden. Nichts reserviert. Bitte erneut bestätigen.':'Prüfung kam nicht rechtzeitig. Bitte erneut bestätigen.');
   if(page===elapsed||Date.now()>=end)return finish('Profilabruf dauerte zu lange. Bitte erneut bestätigen.');
   if(failed){
     if(remaining()<=AUTO_GAP_MS_U715)return finish('Abruf fehlgeschlagen. Bitte erneut bestätigen.');
     showWait('Abruf fehlgeschlagen. Noch nicht reserviert. Neuer Versuch in 30 Sekunden.');return later()
   }
   if(pending||page.feedOK===false||page.sourceOK===false)return later();
   const p=page.items.find(i=>i.id===id&&i.market===target);
   /* 00 (Codex-P2 B1): nicht gelistet heisst Pruefung abgelaufen ODER von jemand anderem reserviert. Jeden
      zweiten Durchgang fragt der Server (zoeDecide prueft Version und Frische): reserviert -> Abbruch mit
      Grund, sonst weiter warten. Bestaetigt wird nur, wenn der Server die frische Pruefung belegt. */
   if(!p){job.misses=(job.misses||0)+1;if(job.misses%2){showWait(blocked?capacity:'Warte auf aktuelle LIVE- und Agenturprüfung. Noch nicht reserviert.');return later()}}
   else{
   /* ANZEIGE-0632 (Codex P2-2): neu geladenes Profil nicht freigeschaltet -> Wiederholung endet */
   if(nichtBestaetigbar(p))return finish('Bestätigung noch nicht freigeschaltet. Nichts bestätigt.');
   if(p.status!=='active'||p.hidden||p.own||p.live!==true||p.eligible!=='free')return finish('Nicht mehr verfügbar. Nichts bestätigt.');
   if(p.version!==version||p.takeRoom!==original.takeRoom||p.session!==original.session||p.handle!==original.handle)
     return finish('Status hat sich geändert. Nichts bestätigt, bitte neu entscheiden.');
   }
   if(expired())return finish('Wartezeit abgelaufen. Bitte Status prüfen.');
   // Die automatische Anfrage besitzt ihren eigenen Abbruch. Navigation und
   // neue Entscheidungen bleiben auch bei hängender Serverantwort möglich.
   showWait('Bestätigung wird geprüft. Abbrechen beendet nur das Warten. Die Anfrage kann noch abgeschlossen werden.');
   // Die Serveranfrage kann bereits geschrieben haben. Bei unklarem Ausgang
   // nie erneut senden. Späte Antworten dürfen weder UI noch Undo ändern.
   const uncertain='Wartezeit abgelaufen. Anfrage bereits gesendet. Bitte Status prüfen.';
   let cancelled=false;
   const limit=new Promise(resolve=>{
     job.cancelDecision=()=>{cancelled=true;resolve(elapsed)};
     job.timer=setTimeout(()=>resolve(elapsed),remaining());
   });
   let rc,err,failedDecision=false;
   try{
     const request=api.decide({id,state:'mine',version,expectRoom:original.takeRoom,expectSession:original.session});
     laufendeZuordnungen.set(id,job);
     rc=await Promise.race([Promise.resolve(request).finally(()=>{
       if(laufendeZuordnungen.get(id)===job)laufendeZuordnungen.delete(id)
     }),limit]);
   }catch(e){err=e;failedDecision=true}
   if(cancelled||!current())return;
   clearTimeout(job.timer);job.cancelDecision=null;
   pending=true;
   try{
     if(rc===elapsed||expired())return finish(uncertain);
     if(failedDecision){
       if(err?.retry==='pruefung'||err?.retry==='platz'){
         blocked=err.retry==='platz';showWait(blocked?capacity:waiting);later()
       }else{stopAuto();await refresh();toast(typeof err?.zoe==='string'?err.zoe:'Änderung nicht bestätigt. Bitte Status prüfen.')}
       return;
     }
     if(!rc)return finish('Antwort unklar. Bitte Status prüfen.');
     stopAuto();undo={id,version:rc.revision,previous:rc.previous,takeRoom:original.takeRoom,session:original.session,handle:original.handle,market:original.market};await refresh();toast('Dir zugeordnet',true);
   }finally{pending=false}
 };
 later();
 }
 function click(e){
 const b=e.target.closest('[data-a]');
 if(b&&autoTake?.cancelDecision){
   const action=b.dataset.a;
   if(action==='cancel-take'){
     stopAuto();return toast('Warten abgebrochen. Anfrage bereits gesendet. Bitte Status prüfen.')
   }
   if(action==='mine'&&b.closest('[data-id]')?.dataset.id===autoTake.id&&zuordnungOffen(autoTake.id)){
     close();return toast('Anfrage bereits gesendet. Bitte Antwort abwarten oder Warten abbrechen.')
   }
   if(['off','mine','active','undo','global-active','confirm-off'].includes(action)||
      (action.startsWith('market-')&&action!=='market-'+market)||(action.startsWith('go-')&&action!=='go-'+view)){
     stopAuto();toast('Warten beendet. Anfrage bereits gesendet. Bitte Status prüfen.')
   }
 }
 /* Hotfix 7.1.5 (Codex-P2): jede Entscheidung beendet ein automatisches Bestaetigen, auch waehrend eines Versuchs */
 if(b&&['off','mine','active','undo','global-active','confirm-off'].includes(b.dataset.a))stopAuto();
 if(!b||pending)return;
 const a=b.dataset.a,id=b.closest('[data-id]')?.dataset.id,p=result?.items.find(i=>i.id===id);
 if(a==='cancel-take'){stopAuto();return toast('Automatische Bestätigung abgebrochen.')}
 if(a==='retry'&&!result){if(busy)return;/* FEHLERABSCHLUSS-0559: nie parallel zum laufenden Abruf */
   if(waitingForHints())$('#body').innerHTML='<p role="status">Daten werden geladen …</p>';
   else resetView();
   return refresh()}
 if(a==='reload'){if(!busy)refresh(true);return}/* 2212: sofort aktualisieren */
 if(a.startsWith('go-'))return go(a.slice(3));
 if(a==='market-DE'||a==='market-FR'){
   if(market===a.slice(-2)&&chosenMarket===market)return;
   const stopped=!!autoTake&&market!==a.slice(-2);
   if(stopped)stopAuto();
   market=chosenMarket=a.slice(-2);
   if(!api.demo){try{window.sessionStorage.setItem('zoe:market',market)}catch{}}
   try{opts.onMarket?.(market)}catch{};
   const navigation=go(view);
   if(stopped)toast('Markt gewechselt. Automatische Bestätigung beendet.');
   return navigation
 }/* ZOE-1.1 U6 + 1.3: veraltete Anfragen verwirft token in refresh() */
 if((a==='profile'||a==='mine')&&p&&p.scoutUntil!=null&&Date.now()>=p.scoutUntil){close();refresh(true);return toast('Prüfung abgelaufen. Daten werden neu geladen.')}
 if(a==='profile'&&p&&(stale||bgFailed))return toast('Stand veraltet. Bitte zuerst aktualisieren.');
 if(a==='room-test'&&p&&testURL(p)){
   return show(bar('LIVE-Ansicht')+roomTestMarkup(p,testURL(p),liveURL(p)),'room-test-dialog');
 }
 if(a==='profile'&&p)return profile(p);
 /* ZOE-1.1 U4 (Codex P1): eigene Bestätigung für das globale Aktivieren */
 if(a==='confirm-active'&&p)return show(bar('Global aktivieren')+`<div data-id="${esc(p.id)}"><p>@${esc(p.handle)} ist global ausgeschlossen. Aktivieren hebt den Ausschluss für alle Nutzer auf.</p>${btn('global-active',ic('RotateCcw',16)+'Ja, global aktivieren','primary')}</div>`);
 if(a==='global-active'&&p)return decide(p,'active',false,'GLOBAL:reactivate:'+p.id);
 /* ZOE 1.4: globales Deaktivieren mit Bestätigungsdialog und Pflicht-Begründung (3–200 Zeichen) */
 if(a==='confirm-off'&&p&&api.global)return show(bar('Global deaktivieren')+`<form data-id="${esc(p.id)}" data-global="deactivate"><p>@${esc(p.handle)} wird für alle Nutzer ausgeschlossen. Nur „Global aktivieren …“ hebt das wieder auf. Persönliche Auswahl und Ausblendungen bleiben unberührt.</p><label>Begründung<textarea name="reason" minlength="3" maxlength="200" required placeholder="z. B. bereits bei anderer Agentur"></textarea></label><button class="primary" type="submit">Ja, global deaktivieren</button></form>`);
 if(['off','mine','active'].includes(a))return decide(p,a);
 if(a==='undo'&&undo)return decide(undo,undo.previous,true);
 if(a==='close')return close();
 if((a==='grid'||a==='list')&&result){
   layout=a;
   for(const control of root.querySelectorAll('.tools .switch [data-a]')){
     const selected=control.dataset.a===layout;
     control.classList.toggle('on',selected);
     control.setAttribute('aria-pressed',String(selected));
   }
   removeTiles();$('#results').innerHTML=listing();bindTiles();return
 }
 if(a==='own-now'||a==='own-all'){liveOnly=a==='own-now';offset=0}
 if(a==='watch'){if(api.demo){only=!only;offset=0}else{
   show(bar('Supporter · Markierungen und Filter')+supportSheet(result,only?'gift':support,''),'u7-markings');
   return paintMarkings()
 }}
 if(a.startsWith('sup-')){support=a.slice(4);only=false;offset=0;close()}
 if((a==='day'||a==='month')&&result){month=a==='month';$('#body').innerHTML=today();$('#body .switch [data-a="'+a+'"]')?.focus?.();return}
 /* Update 7: Dashboard-Aktionen (nur lesen, kein Versand) */
 if((a==='fokus-hide'||a==='fokus-restore')&&result?.heute){
   const h=result.heute,i=Number(b.dataset.i),t=h.focus?.[i],hide=a==='fokus-hide';
   if(!t||t.key!==b.dataset.k)return;
   const key=focusDayKey(h,t);
   if(key){
     try{if(hide)window.localStorage.setItem(key,'1');else window.localStorage.removeItem(key)}
     catch{return toast('Nicht geändert (Browser-Speicher gesperrt).')}
   }else if(hide)hiddenSnapshot.add(t);else hiddenSnapshot.delete(t);
   const m=$('#u7-more');if(m)moreOpen=m.open;
   $('#body').innerHTML=today();
   const target=$('#u7-fokus [data-i="'+i+'"]');
   const group=target?.closest?.('details');if(group)group.open=moreOpen=true;
   target?.focus?.();
   return toast(!hide?'Wieder eingeblendet.':key?'Für heute in diesem Browser ausgeblendet.':'Bis zur nächsten Aktualisierung ausgeblendet.')
 }
 if(a==='anreize'){root.querySelector('#u7-anreize')?.scrollIntoView?.({behavior:'smooth',block:'start'});return}
 if(a==='leads'&&result)return openLeads();
 if(a==='leads-retry'&&leadQ?.err&&api.leads){
   leadQ={...leadQ,data:null,err:null};paintLeads();return loadLeads()
 }
 if((a==='leads-prev'||a==='leads-next')&&leadQ){leadQ={...leadQ,page:Math.max(0,leadQ.page+(a==='leads-next'?1:-1)),data:null,err:null};paintLeads();return loadLeads()}
 if(a==='lead'&&leadQ?.data){const l=leadQ.data.items[Number(b.dataset.k)];if(l){dialog.innerHTML=leadDetail(l);dialog.scrollTop=0;dialog.querySelector('[data-a=leads-back]')?.focus?.()}return}
 if(a==='leads-back'&&leadQ){dialog.innerHTML=leadsSheet();dialog.querySelector('#leadfind')?.focus?.();return}
 if(a==='notices'&&result)return openBackstage('u7-notices');
 /* Hotfix 7.1.5: Kopf-Glocke oeffnet die Nachrichten (Daten aus dem Dashboard, sonst erst dorthin) */
 if(a==='bell')return openBell();
 if(a==='abnormal'&&result)return openBackstage('u7-abnormal');
 if(a==='clear')return go(view);
 if(a==='prev'||a==='next'){offset+=a==='next'?limit:-limit;window.scrollTo(0,0)}
 if(a==='help')return show(bar('Design-Test')+`<p>Alle Profile, Bilder und LIVE-Werte sind Beispiele. Entscheidungen bleiben in diesem Browser.</p><p>Rot deaktiviert, Grün ordnet dir ein Profil zu. Prüfe den Ausschluss unter Masterliste mit „Import testen“.</p><p>50.000 simulierte Profile einschließlich der eigenen Creator, auf DE und FR verteilt. Kein Versand und keine Verbindung zu TikTok.</p>`);
 if(a==='menu'||a==='more'){
 /* ZOE-1.1 U2/U5: Navigation und Rückwege */
 show(bar('Menü')+line('go-today','LayoutDashboard','Dashboard','')+line('go-live','Radar','LIVE-Scouting','')+line('go-mine','Bookmark','Meine Auswahl','')+line('go-own','UsersRound','Meine Creator','Lives und Profile')+(pushVisible()?line('go-push','CalendarClock','Push-Planung','Deutschland · Mittwoch bis Sonntag'):'')+line('go-hidden','Eye','Für mich ausgeblendet',fmt(result?.counts?.hidden)+' Profile')+line('go-off','UserRoundMinus','Deaktiviert','Globale Ausschlüsse')+links.map(linkLine).join('')+(api.demo?line('help','Info','Design-Test','Beispieldaten'):''));
 return}
 if(a==='alerts'&&api.demo&&!result)return;
 if(a==='alerts'){
   hintsFromCard=!!b.closest('#body');
   show(bar('Supporter-Hinweise')+'<div data-supporter-body></div>','u7-supporter');
   return paintSupporterHints()
 }
 if(a==='showwatch')return go('live',true);
 if(a==='reimport'&&api.demo){api.importAgain().then(async r=>{await refresh();toast(fmt(r.total)+' Testprofile · '+fmt(r.off)+' deaktiviert')});return}
 if(a==='edit'&&p)return edit(p);
 if(a==='request')return textSheet('Erinnerung',market==='DE'?'Bitte schick mir bis Sonntagabend deine gewünschten Push-Zeiten für Mittwoch bis Sonntag mit Tag und Uhrzeit. Vielen Dank!':'Envoie-moi tes créneaux de promotion du mercredi au dimanche avant dimanche soir, avec le jour et l’heure. Merci !');
 if(a==='plan'){
 const rows=weekdays.flatMap(day=>result.items.flatMap(p=>(slotMap[p.id]||[]).filter(s=>s.startsWith(day)).map(s=>s+' · @'+p.handle)).sort());
 return rows.length?textSheet('Plan für Yang','Hi Yang, hier sind die gewünschten Push-Zeiten für '+market+' für die kommende Woche.\n\n'+rows.join('\n')):toast('Bitte zuerst Zeiten eintragen.')
 }
 if(a==='copy'){const box=$('textarea');box.select();navigator.clipboard?.writeText(box.value).then(()=>b.textContent='Kopiert').catch(()=>b.textContent='Bitte Auswahl kopieren');return}
 refresh()
 }
 const bindings=new AbortController();
 if(navURL)window.addEventListener('popstate',()=>{
   if(disposed)return;
   if(routeView()!==view)go(routeView(),false,false);
 },{signal:bindings.signal});
 const listen=(name,fn)=>root.addEventListener(name,fn,{signal:bindings.signal});
 if(navURL){
   listen('click',rememberListOrigin);
   // Eigene Eingaben haben beim langsamen Erstabruf Vorrang. Beim Zurückgehen
   // aus dem Seitencache sind Dialog, Fokus und Position bereits vorhanden.
   const cancel=()=>{origin=null};
   for(const name of ['pointerdown','keydown','wheel','touchstart'])
     window.addEventListener(name,cancel,{passive:true,signal:bindings.signal});
   window.addEventListener('pageshow',e=>{
     if(e.persisted){cancel();try{window.sessionStorage.removeItem(returnKey)}catch{}}
   },{signal:bindings.signal});
 }
 listen('click',click);
 /* POSTFACHDESIGN-2224: Tastaturfokus mobil nie hinter der festen Fußleiste. Liegt das fokussierte Element (teilweise)
    unter der Leiste, um den fehlenden Betrag nach oben scrollen. Am Desktop ist die Leiste ausgeblendet (top 0). */
 listen('focusin',e=>{const t=e.target,bar=$('nav');if(!t||!t.getBoundingClientRect||!bar||!bar.getBoundingClientRect||t.closest&&t.closest('nav'))return;
   const top=bar.getBoundingClientRect().top,r=t.getBoundingClientRect();if(top>0&&top<innerHeight&&r.bottom>top&&window.scrollBy)window.scrollBy(0,r.bottom-top+8)});
 // Klickschutz: Drücken auf dem Aktualisieren-Platzhalter merken, nach dem Loslassen (nach click) nachzeichnen
 // Nur der drückende Zeiger gibt frei; höchstens 1,5 s Aufschub, auch bei Fokusverlust oder verborgenem Tab.
 const releaseSlot=()=>{clearTimeout(slotLimit);if(!slotHeld)return;slotHeld=false;slotPointer=null;if(headerDue){headerDue=false;setTimeout(()=>{if(!disposed)header()},0)}};
 if(root.addEventListener)root.addEventListener('pointerdown',e=>{if(slotHeld||!(e.target&&e.target.closest&&e.target.closest('[data-refresh-slot]')))return;slotHeld=true;slotPointer=e.pointerId;clearTimeout(slotLimit);slotLimit=setTimeout(releaseSlot,1500)},{capture:true,signal:bindings.signal});
 // Ohne Browserumgebung (Node-Tests) keine globalen Listener
 if(typeof window!=='undefined'&&window.addEventListener){
  for(const n of ['pointerup','pointercancel'])window.addEventListener(n,e=>{if(slotHeld&&(slotPointer===null||e.pointerId===slotPointer))releaseSlot()},{capture:true,signal:bindings.signal});
  window.addEventListener('blur',releaseSlot,{signal:bindings.signal});
 }
 if(typeof document!=='undefined'&&document.addEventListener)document.addEventListener('visibilitychange',()=>{if(document.hidden)releaseSlot()},{signal:bindings.signal});
 listen('input',e=>{if(e.target.id==='leadfind'&&leadQ){stopLeadRead();leadQ={...leadQ,search:e.target.value,page:0,data:null,err:null};paintLeads();clearTimeout(leadTimer);leadTimer=setTimeout(loadLeads,250);return}if(e.target.id==='find'){++token;search=e.target.value;offset=0;clearTimeout(throttle);throttle=setTimeout(()=>refresh(true),160)}});
 listen('change',e=>{if(e.target.tagName==='SELECT'){order=e.target.value;offset=0;refresh()}});
 listen('submit',async e=>{e.preventDefault();
 /* ZOE 1.4: globales Deaktivieren (eigene Admin-Aktion), Fehlertext vom Server anzeigen */
 if(e.target.dataset.global==='deactivate'){stopAuto();if(pending)return;const id=e.target.dataset.id;if(zuordnungOffen(id))return hinweisZuordnung();const p=result?.items.find(i=>i.id===id),reason=(e.target.querySelector('textarea')?.value||'').trim();if(!p||reason.length<3||reason.length>200){toast('Bitte eine Begründung mit 3 bis 200 Zeichen eingeben.');return}pending=true;try{await api.global({id:p.id,action:'deactivate',version:p.version,confirm:'GLOBAL:deactivate:'+p.id,reason});close();await refresh();toast('Global deaktiviert',false)}catch(err){close();await refresh();toast(typeof err?.zoe==='string'?err.zoe:'Nicht geändert. Bitte Status prüfen.')}finally{pending=false}return}
 const inputs=[...e.target.querySelectorAll('input')];try{await api.saveSlots(e.target.dataset.id,inputs.flatMap((f,i)=>f.value?[weekdays[i]+' '+f.value]:[]));close();await refresh();toast('Zeiten gespeichert')}catch{close();toast('Nicht gespeichert')}});
 dialog.addEventListener('cancel',e=>{e.preventDefault();close()});
 dialog.addEventListener('click',e=>{if(e.target===dialog&&e.clientX<dialog.getBoundingClientRect().left)close()});
 // Eine spaete Antwort nicht durch jeden Timer oder Tabwechsel entwerten.
 const reload=()=>{
   if(disposed||pending)return;
   if(busy){refreshQueued=true;return}
   refresh(true)
 };/* ZOE-Patch P6: auch bei offenem Dialog/Suchfeld; Dialog bleibt offen */
 // Zeitstempel des Aktualisieren-Knopfs aus anderen Tabs sind keine neuen Fachdaten.
 const onStorage=e=>{if(!e.key?.startsWith('zoe.refresh.auto.v1.'))reload()};
 window.addEventListener('storage',onStorage);
 const unsubscribe=api.subscribe?.(reload);
 /* ZOE-1.5 M1: Menü und Kopf sofort, Daten folgen */
 header();$('#body').innerHTML='<p class="loading" role="status">Daten werden geladen …</p>';
 refresh();
 return {refresh:reload,destroy(){disposed=true;stopAuto();laufendeZuordnungen.clear();clearTimeout(slotLimit);slotObs?.disconnect();queryCtl?.abort();bindings.abort();removeTiles();++token;close();clearTimeout(notice);clearTimeout(throttle);clearTimeout(leadTimer);++leadToken;clearInterval(staleTimer);unsubscribe?.();window.removeEventListener('storage',onStorage);brandCtl.dispose();root.innerHTML='';window.dispatchEvent(new Event('zoe:refresh-slot'));}};
}
window.ZoeUI={mount};
