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
const icon=(a,k,title,cls='',size=19)=>`<button data-a="${a}" class="${cls}" title="${esc(title)}" aria-label="${esc(title)}">${ic(k,size)}</button>`;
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
 root.innerHTML=`<style>${styles}</style><div class="shell"><aside></aside><div class="main"><header></header><div id="notice" role="note"></div><div id="stale" role="status"></div><div id="take-status" role="status" hidden></div><div id="take-warn" role="alert" hidden></div><section id="body"></section></div><nav></nav><dialog></dialog><div class="toast" role="status" hidden></div></div>`;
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
 /* ENTWURF 0088 (Codex B1-0831): genau diesen Auftrag abbrechen. Fehler sichtbar melden (nicht verschlucken);
    ein nicht abgebrochener Auftrag reserviert trotzdem nichts, weil nur diese Oberflaeche ihn abschliesst. */
 const CANCEL_UNCONFIRMED='Abbruch nicht bestätigt. Bitte Meine Auswahl prüfen.';
 /* Pruefer-2 P2 (11fa54a): Warnung zu einem nicht bestaetigten Abbruch bleibt stehen, bis der Nutzer sie
    bestaetigt. Spaetere Meldungen (Toasts) koennen sie nicht ueberschreiben. */
 function showCancelWarn(){
   const el=$('#take-warn');
   if(!el)return;
   el.hidden=false;
   el.innerHTML='<div class="sub"><strong>'+esc(CANCEL_UNCONFIRMED)+'</strong> '+btn('warn-ok','Verstanden','filter')+'</div>';
 }
 /* liefert true (bestaetigt) / false (nicht bestaetigt, bereits gemeldet) */
 function cancelOrder(order){
   if(!Number.isSafeInteger(order)||order<1||!api.takeCancel)return Promise.resolve(true);
   return Promise.resolve().then(()=>api.takeCancel({order})).then(()=>true,()=>{
     /* Codex B1-0845: neutral melden. Ist die Ansicht schon weg, Hinweis fuer das naechste Oeffnen merken */
     if(!disposed){toast(CANCEL_UNCONFIRMED);showCancelWarn()}
     else try{window.sessionStorage.setItem('zoe:abbruch-offen','1')}catch{}
     return false;
   });
 }
 function stopAuto(){autoGen++;if(autoTake){clearTimeout(autoTake.timer);/* ENTWURF 0088: offener Auftrag wird abgebrochen */if(autoTake.order)cancelOrder(autoTake.order);autoTake=null;$('#take-status').hidden=true}}
 let view=Object.hasOwn(modes,opts.start)?NO_MASTER(opts.start):'live',market=opts.market==='FR'?'FR':'DE',order='diamonds',only=false,offset=0,search='',layout='grid',result,token=0,undo,notice,throttle,month=false,pending=false,slotMap={},cleanVideo,lastOk=0,stale=false,bgFailed=false,support='all';/* ZOE-Patch P6, S1 */
 if(!api.demo){
   try{const saved=/(?:^|; *)zoe_admin_region=(DE|FR)(?:;|$)/.exec(document.cookie)?.[1];if(saved)market=saved}catch{}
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
 /* ZOE-1.1 U1/U2: Land und Modus sofort setzen, noch bevor Inhalte gezeichnet werden */
 const brandCtl=bindBrand(shell,market);
 /* ZOE-1.1 U5: nur Pfade der eigenen Herkunft */
 const links=Array.isArray(opts.links)?opts.links.filter(l=>l&&typeof l.href==='string'&&/^\/(?!\/)[A-Za-z0-9._\/?=&-]*$/.test(l.href)&&typeof l.label==='string').slice(0,10):[];
 const linkLine=l=>`<a class="line" href="${esc(l.href)}">${ic(l.icon||'ChevronLeft',21)}<div><strong>${esc(l.label)}</strong><small>${esc(l.sub||'')}</small></div>${ic('ChevronRight',18)}</a>`;
 const staleAfter=Number.isFinite(api.staleAfterMs)&&api.staleAfterMs>0?api.staleAfterMs:180000;
 const hhmm=t=>new Date(t).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'});
 const limit=24;
 const photo=p=>p.photo!=null&&api.demo?`<span class="portrait" style="--x:${p.photo%4*100/3}%;--y:${Math.floor(p.photo/4)*50}%"></span>`:p.avatar&&/^https:\/\//.test(p.avatar)?`<img class="portrait" src="${esc(p.avatar)}" alt="" referrerpolicy="no-referrer">`:`<span class="portrait placeholder">${esc(p.handle.slice(0,2).toUpperCase())}</span>`;
 const avatar=p=>`<span class="avatar">${photo(p)}</span>`;
 const label=p=>p.status==='off'?'Deaktiviert':p.status==='mine'?'Mir zugeordnet':p.status==='taken'?'Reserviert':({own:'Agentur',bound:'Gebunden',free:'Frei',unknown:'Prüfung offen'})[p.eligible]||'Prüfung offen';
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
 /* Klickfenster: Serverzeit = serverNow der Antwort + vergangene Zeit (performance.now, nie rueckwaerts).
    Eine verstellte oder nachtraeglich geaenderte Browseruhr wirkt damit nicht. */
 let perfLast=-Infinity;
 /* Folgecommit 0ad025b (Pruefer B P3-1): laeuft performance.now rueckwaerts, gilt die Zeitbasis als verloren
    (srvBase verworfen -> grau bis zu neuen Serverdaten), statt sie einzufrieren */
 /* Folgecommit 479e701 (Codex P3): jeder Rueckschritt zaehlt hoch; eine Antwort setzt nur dann eine Basis, wenn sich
    der Zaehler seit dem Anfragestart nicht geaendert hat (auch wenn die Uhr bis zum Eingang wieder steigt) */
 let perfGen=0;
 const perfNow=()=>{const v=typeof performance!=='undefined'&&typeof performance.now==='function'?performance.now():NaN;if(!Number.isFinite(v))return NaN;if(v<perfLast){srvBase=null;srvLo=null;perfLast=v;perfGen++;return NaN}perfLast=v;return v};
 /* Folgecommit 479e701 (Pruefer B P2): steht performance.now im Ruhezustand still, laeuft die Browseruhr weiter.
    Waechst die Browseruhr seit der letzten Messung um mehr als 2 s staerker als performance.now, gilt die Basis
    als verloren (grau bis zu neuen Serverdaten). Nur Differenzen der Browseruhr, ihr Versatz wirkt nicht. */
 let wallMark=null;
 function schlafPruefen(){const w=Date.now(),v=perfNow();if(wallMark&&Number.isFinite(v)&&Number.isFinite(w)&&(w-wallMark.w)-(v-wallMark.v)>2000){srvBase=null;srvLo=null;perfGen++}wallMark=Number.isFinite(v)&&Number.isFinite(w)?{w,v}:null}
 /* Folgecommit 479e701: zwei Schaetzungen der Serverzeit. srvBase (oben, Anker = Anfragestart) ueberschaetzt die
    vergangene Zeit -> 180-s-Grenze konservativ; srvLo (unten, Anker = Eingang der Antwort) unterschaetzt sie ->
    Zukunftspruefung streng. Vorab-Daten setzen nie einen Anker (Weg A, Oberchat): genau ein stiller Startabruf. */
 let srvBase=null,srvLo=null,startAbruf=0;/* 0 = keiner, 1 = laeuft, 2 = gescheitert, 3 = erledigt */
 const srvAt=w=>{const v=perfNow();const b=w==='lo'?srvLo:srvBase;return b&&Number.isFinite(v)?b.t+(v-b.p):NaN};
 const srvNow=()=>srvAt('hi');
 const srvLow=()=>srvAt('lo');
 /* Hinweis, wenn "Bestätigen" wegen zu alter, zukuenftiger oder fehlender Sichtung ruht; null = Knopf aktiv. Nur bei takeWindow. */
 function takeShut(p){
  if(!result||result.takeWindow!==true||!p)return null;
  schlafPruefen();/* Folgecommit f20535e: auch im Klickweg (kein Warten auf den Takt) */
  const v=perfNow();/* Folgecommit 479e701: einmal lesen, n und lo aus demselben Wert */
  const n=srvBase&&Number.isFinite(v)?srvBase.t+(v-srvBase.p):NaN,lo=srvLo&&Number.isFinite(v)?srvLo.t+(v-srvLo.p):NaN;
  if(!Number.isFinite(n)||!Number.isFinite(lo))return startAbruf===1?'Stand wird aktualisiert …':'Aktueller Stand fehlt noch. Bestätigen geht nach der nächsten Aktualisierung.';
  if(!p.takeRoom||!Number.isFinite(p.takeUntil)||!Number.isFinite(p.seenAt)||p.seenAt>lo)return 'LIVE-Sichtung fehlt. Bestätigen geht erst nach der nächsten Sichtung.';
  if(n>p.takeUntil)return 'Zuletzt vor '+Math.max(0,Math.floor((n-p.seenAt)/60000))+' Min. LIVE gesehen. Bestätigen geht erst nach der nächsten Sichtung.';
  return null;
 }
 /* Ablauf der Pruefung (scoutUntil): Serverzeit bei takeWindow, sonst wie bisher die Browseruhr */
 /* 30-min-Hinweis (Oberchat 23.12.): Zeitbasis wie scoutAbgelaufen, Uhrzeit in Berlin. Nur Hinweistext, kein Knopf
    ruht. Ohne gueltigen Beleg und solange recheckFrom noch bevorsteht: neue Pruefung voraussichtlich ab.
    Folgecommit 76c05e5 (Pruefer B P2): gueltiger Beleg = positive Pruefung (checkedAt), nicht aelter als eine
    neuere Pruefung und hoechstens TAKE_BELEG_MS alt; videoKey ist dafuer kein Kennzeichen. */
 const TAKE_BELEG_MS=180000;/* = live_take_beleg_frist() in 0088 (Test vergleicht) */
 function jetztSrv(){return result?.takeWindow===true&&Number.isFinite(srvNow())?srvNow():Date.now()}
 function uhrBerlin(ms){return new Date(ms).toLocaleTimeString('de-DE',{timeZone:'Europe/Berlin',hour:'2-digit',minute:'2-digit'})}
 function recheckOffen(p){if(!p||p.own||!Number.isFinite(p.recheckFrom)||!Number.isFinite(p.lastCheckAt))return false;const n=jetztSrv();if(!Number.isFinite(n))return false;
  if(Number.isFinite(p.checkedAt)&&p.checkedAt>=p.lastCheckAt&&n-p.checkedAt<=TAKE_BELEG_MS)return false;
  return n>=p.lastCheckAt&&n<p.recheckFrom}
 function scoutAbgelaufen(p){return p.scoutUntil!=null&&(result?.takeWindow===true&&Number.isFinite(srvNow())?srvNow():Date.now())>=p.scoutUntil}
 function toast(msg,allow=false){if(disposed)return;clearTimeout(notice);let t=$('.toast');t.hidden=false;t.innerHTML=esc(msg)+(allow?btn('undo','Rückgängig'):'');notice=setTimeout(()=>t.hidden=true,5200)}
 function close(){if(dialog.open)dialog.close();cleanVideo?.();cleanVideo=null;dialog.innerHTML=''}
 function show(html,cl=''){
 close();dialog.className=cl;dialog.innerHTML=html;dialog.showModal();dialog.scrollTop=0;
 }
 const bar=t=>`<div class="modalbar"><h2>${t}</h2>${icon('close','X','Schließen','square')}</div>`;
 /* Hotfix 7.1.5 (A8): Kopf-Glocke = Backstage-Benachrichtigungen, rot mit Anzahl ungelesen (letzter
    bekannter Stand je Markt aus dem Dashboard). Supporter-Hinweise nur noch als eigenes Symbol, wenn es welche gibt. */
 const unreadSeen={};
 function bellButton(c){
   const X=result?.heute?.extras,n=X&&X.state==='ok'?X.data.notices:null;
   if(n&&Number.isFinite(n.unread))unreadSeen[market]=n.unread;
   const u=unreadSeen[market];
   const bell=`<button data-a="bell" class="bell u7-bell" title="Benachrichtigungen von Backstage" aria-label="${u?esc(fmt(u)+' ungelesene Benachrichtigungen von Backstage'):'Benachrichtigungen von Backstage'}">${ic('Bell',21)}${u?`<b class="u7-bellnum">${fmt(u)}</b>`:''}</button>`;
   return (c.watch?icon('alerts','HeartHandshake','Supporter-Hinweise','bell dot',21):'')+bell;
 }
 function header(){
 address(false);
 /* ZOE-1.5 M1: Kopf und Menü auch ohne Daten (vor dem ersten Abruf, bei Ausfall) */
 const c=result?.counts||{};
 const nav=(v,k,t,n)=>btn('go-'+v,ic(k,20)+t+(n?'<b class="num">'+fmt(n)+'</b>':''),'navitem '+on(view,v));
 /* ZOE-1.1 U1/U5: Seitenleiste mit Originalmarke, Rückwege statt zweiter Leiste */
 $('aside').innerHTML=brand()+`<div class="navset">${nav('today','LayoutDashboard','Dashboard')}${nav('own','UsersRound','Meine Creator')}${(pushVisible()?nav('push','CalendarClock','Push-Planung'):'')}</div><small>RECRUITING</small><div class="navset">${nav('live','Radar','LIVE-Scouting',c.live)}${nav('mine','Bookmark','Meine Auswahl',c.mine)}${nav('off','UserRoundMinus','Deaktiviert',c.off)}${nav('hidden','Eye','Ausgeblendet',c.hidden)}${btn('more',ic('Menu',20)+'Menü','navitem')}</div>${links.length?'<small>WEITERE</small><div class="navset">'+links.map(l=>`<a class="navitem" href="${esc(l.href)}">${ic(l.icon||'ChevronLeft',20)}${esc(l.label)}</a>`).join('')+'</div>':''}<div class="account"><b>N</b><div><strong>Nesip</strong><small>Administrator</small></div></div>`;
 /* ZOE-1.1: EINE kompakte Kopfzeile (Marke, Land, Glocke). Die Marke steht mobil hier, am Desktop in der Seitenleiste. */
 const refreshHost=$('header [data-refresh-slot]')||document.createElement('span');
 refreshHost.dataset.refreshSlot='';
 $('header').innerHTML=`${icon('more','Menu','Menü öffnen','menu-open',22)}${brand()}<div class="crumb">${['today','own','push'].includes(view)?'Agentur':'Recruiting'} ${ic('ChevronRight',15)} <strong>${modes[view]}</strong></div><div class="right">${api.demo?btn('help','Demo','demo'):''}${marketSwitch(market)/* ZOE-1.5: Flaggen statt DE/FR-Text */}${appearanceButton()}${icon('reload','RefreshCw','Jetzt aktualisieren','reload'+(busy?' busy':''),21)/* 2212: Aktualisieren neben Hell/Dunkel */}${bellButton(c)}</div>`;
 $('header .appearance').after(refreshHost);
 window.dispatchEvent(new Event('zoe:refresh-slot'));
 brandCtl.update(market);
 const bell=$('header .bell');
 if(bell)bell.disabled=!result;
 $('nav').innerHTML=[['today','LayoutDashboard','Dashboard'],['own','UsersRound','Creator'],['live','Radar','Scouting'],['mine','Bookmark','Auswahl'],['more','Menu','Mehr']].map(([v,k,t])=>btn(v==='more'?'more':'go-'+v,ic(k,22)+t,on(view,v)||v==='more'&&['push','master','off','hidden'].includes(view)?'on':'')).join('');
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
 return `<div class="decisions ${wide?'wide':''}" data-id="${id}">${/* R2: bei eigener Reservierung kein Ausblenden, nur Zurück */mine?'':`<button data-a="off" class="no" aria-label="@${esc(p.handle)} für mich ausblenden" title="Ablehnen (nur für mich)">${ic('X',21)}<span>Ablehnen</span></button>`}${wide?'':icon('profile','Info','Profil von @'+p.handle,'info',19)}${/* Klickfenster: Hinweis statt Knopf, eigene Auswahl ("Zurück") bleibt */!mine&&p.eligible==='free'&&takeShut(p)?`<div class="blocked">${esc(takeShut(p))}</div>`:mine||p.eligible==='free'?`<button data-a="${mine?'active':'mine'}" class="yes" title="${mine?'Freigeben':'Mir zuordnen'}" aria-label="@${esc(p.handle)} ${mine?'freigeben':'mir zuordnen'}">${ic(mine?'RotateCcw':'Check',21)}<span>${mine?'Zurück':'Bestätigen'}</span></button>${/* 30-min-Hinweis */!mine&&recheckOffen(p)?'<div class="sub">Kürzlich geprüft. Neue Prüfung voraussichtlich ab '+esc(uhrBerlin(p.recheckFrom))+' Uhr.</div>':''}`:wide?'<div class="blocked">Zusage erst nach Prüfung</div>':''/* 22.12.: Status steht auf der Karte */}</div>`;
 }
 const watch=p=>p.watch?`<span class="watch">${ic('Star',14)} ${esc(p.watch)}</span>`:'';
 function liveURL(p){
   if(api.demo||stale||bgFailed||(p.own?result.teamOK===false:result.feedOK===false||result.sourceOK===false))return '';
   /* ZOE 1.7 + 1.6 zusammengefuehrt (Agent 04): EIN Linkweg. Quelle = serverseitig gebauter
      p.liveUrl (tiktokLiveUrl), hier nur die Sperrregeln aus 1.7 und der Abgleich mit dem Handle. */
   return directLiveURL(p,market);
 }
 function testURL(p){return opts.roomTest===true?roomTestURL(p,liveURL(p)):''}
 function tile(p){
 return `<article data-id="${esc(p.id)}"><button class="cover" data-a="profile" aria-label="Details @${esc(p.handle)}">${photo(p)}<span class="preview"></span><div class="shade"></div>${api.demo?'':'<span class="missing">Kein Videobild</span>'}<div class="badges"><span class="live">${stale?'unklar':'<i></i>LIVE'}</span><span class="viewer">${ic('Eye',15)}${fmt(p.eyes)}</span></div><div class="cardtext">${watch(p)}<strong>@${esc(p.handle)}</strong><div class="facts">${stone()}${fmt(p.diamonds)}<em></em>${ic('Clock3',15)}${time(p.minutes)}</div></div></button>${decisions(p)}${/* ZOE 1.6: neuer Tab, Scroll und Filter bleiben hier erhalten; Einbetten blockiert */liveURL(p)?`<a class="ttlink" href="${esc(liveURL(p))}" target="_blank" rel="noopener noreferrer">LIVE auf TikTok öffnen ${ic('ExternalLink',14)}</a>`:''}</article>`;
 }
 function row(p,compact=false){
 return `<div class="row" data-id="${esc(p.id)}"><button class="person" data-a="profile">${avatar(p)}<div><strong>@${esc(p.handle)}</strong><small class="${cls(p)}">${/* Hotfix 7.1.5: eigene Creator ohne "Agentur · –"; Startzeit nur, wenn belegt */p.own&&p.live?(stale?'LIVE unklar':'<i class="red"></i>LIVE')+(Number.isFinite(p.seitCa)||Number.isFinite(p.minutes)?(Number.isFinite(p.seitCa)?' · seit ca. '/* 7.1.9: Messzeit minus gemessene Backstage-Dauer */:' · seit ')+esc(new Date(Number.isFinite(p.seitCa)?p.seitCa:Date.now()-p.minutes*60000).toLocaleTimeString('de-DE',{timeZone:'Europe/Berlin',hour:'2-digit',minute:'2-digit'})):''):`${p.live?(stale?'LIVE unklar · ':'<i class="red"></i>LIVE · '):''}${label(p)}${p.live&&Number.isFinite(p.minutes)?' · '+time(p.minutes):''}`}</small></div></button>${p.live?`<span class="stat">${stone()}${fmt(p.diamonds)}</span>`:''}${!compact&&!p.own?decisions(p):icon('profile','ChevronRight','Profil')}</div>`
 }
 function head(extra=''){
 return `<div class="heading"><h1>${modes[view]}</h1>${extra}</div>`;
 }
 function tools(){
 const c=result.counts;
 return `<div class="tools"><label class="search">${ic('Search')}<input id="find" type="search" autocomplete="off" placeholder="Creator suchen" aria-label="Creator suchen" value="${esc(search)}"></label>${['live','master','own'].includes(view)?btn('watch',watchInner(),'filter '+(only||support!=='all'?'chosen':'')):''}<div class="grow"></div><label class="sort">${ic('ArrowDownWideNarrow',18)}<select aria-label="Sortieren">${Object.entries({diamonds:'Diamanten',eyes:'Zuschauer',minutes:'Dauer',name:'Name A–Z'}).map(([v,k])=>`<option value="${v}" ${order===v?'selected':''}>${k}</option>`).join('')}</select>${ic('ChevronDown',15)}</label>${view==='own'?'<div class="switch">'+icon('grid','LayoutGrid','Kacheln',on(layout,'grid'))+icon('list','List','Listenansicht',on(layout,'list'))+'</div>':''}</div>`;
 }
 const watchInner=()=>ic('Star',17)+(support==='gift'?'Geschenke':support==='visit'?'Besuche':'Supporter')+(view==='live'&&support==='all'&&result.counts.watch?'<b>'+fmt(result.counts.watch)+'</b>':'');
 /* ZOE-Patch P5: Kopfbereich getrennt von Suchfeld/Werkzeugen, damit der stille Refresh ihn erneuern kann */
 function page(){return `<div id="top">${top()}</div>`+tools()+`<div id="results"></div>`}
 function top(){
 const c=result.counts,live=view==='live',master=view==='master';
 let extras=live?(stale||bgFailed||result.feedOK===false&&c.live!=null?'<span class="pill">Stand veraltet</span>':(c.live==null?`<span class="pill" title="${esc(result.liveReason||'')}">Stand unklar${result.liveReason?' · '+esc(result.liveReason):''}</span>`/* B3: keine 0 ohne aktuelle Quelle */:`<span class="pill"><i class="red"></i>${fmt(c.live)} live</span>`))/* ZOE-Patch P1/P6 */:master&&api.demo?btn('reimport',ic('RefreshCw',15)+'Import testen','filter'):'';
 return head(extras)+`<div class="sub">${/* ZOE-1.1: c.master ist KEINE Masterlisten-Groesse, sondern Masterprofile, die im 6-h-Fenster in Raeumen gesichtet wurden ("52") */''}${live?'Nur geprüft freie LIVEs'+(Number.isSafeInteger(c.pruefung)&&c.pruefung>0?' · '+fmt(c.pruefung)+' für dich noch ungeprüft'/* Hotfix 7.1.6 (P1-1): keine Abholung belegt, deshalb nicht "in Prüfung" */:'')+' · Ablehnen gilt dauerhaft nur für dich':master?masterSub():view==='mine'?'Nur deine Reservierungen':view==='off'?'Globale Ausschlüsse (alter roter Knopf), bleiben bis zum bestätigten Aktivieren.':view==='hidden'?'Nur für dich ausgeblendet. Alle anderen sehen diese Profile weiter.':ownStatus()}${live?' · '+esc(result.summary.asOf):view==='own'&&result.teamOK!==false?' · '+esc(result.teamAsOf||result.summary.asOf):''}</div>`+
 (view==='own'&&!api.demo?'<div class="tabs">'+btn('own-now','Jetzt LIVE',liveOnly?'on':'')+btn('own-all','Alle Creator',liveOnly?'':'on')+'</div>':'')+
 (master||view==='off'||view==='hidden'?`<div class="tabs">${btn('go-hidden',tag('Ausgeblendet',c.hidden),on(view,'hidden'))}${btn('go-off',tag('Global aus',c.off),on(view,'off'))}</div>`:'');
 }
 // Scout 22.12. (Vorgabe Nesip): kein Videospieler fuer fremde LIVEs mehr (Medien-Schnittstelle entfernt).
 // 0078: belegte Profildaten aus der Masterliste (Haupt-PC). Nur vorhandene Werte, mit Quelle und Stand.
 // Diamanten im Monat gibt es fuer fremde Creator in keiner Quelle und werden nicht angezeigt.
 // Update 7: Pruefung und Herkunft im Detail (nur belegte Werte)
 function pruefPanel(p){
   const at=Number.isFinite(p.checkedAt)?new Date(p.checkedAt).toLocaleTimeString('de-DE',{timeZone:'Europe/Berlin',hour:'2-digit',minute:'2-digit'})+' Uhr':'–';
   const seen=Number.isFinite(p.seenAt)?new Date(p.seenAt).toLocaleTimeString('de-DE',{timeZone:'Europe/Berlin',hour:'2-digit',minute:'2-digit'})+' Uhr':'–';
   const rows=[['Status',p.eligible==='free'?'geprüft frei':p.eligible==='bound'?'nicht frei':'Prüfung offen'],['Geprüft um',at],
     ['Einladungsart (Prüfung)',p.invitation==='premium'?'Premium':p.invitation==='regular'?'Regulär':'nicht gemeldet'],['Quelle',quelleText(p)==='Master'?'Masterliste':quelleText(p)==='neu'?'neu aus dem Feed':'Backstage-Vorschlag'],
     ['Zuletzt gesichtet',seen],['LIVE',liveSeit(p)]];
   const b=p.beobachtet,bSeit=b&&Number.isFinite(b.seit)?new Date(b.seit).toLocaleDateString('de-DE',{timeZone:'Europe/Berlin',day:'2-digit',month:'2-digit'}):'';
   rows.push(['Beobachtet'+(bSeit?' seit '+bSeit:''),b?fmt(b.lives)+' LIVEs · Ø '+(b.avgZuschauer==null?'–':fmt(b.avgZuschauer))+' Zuschauer (Stichprobe)':'nicht belegt'],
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
    btn('clear','Filter löschen','link')+'</div>';
 return info+(result.total?listingRows():'');
 }
 function listingRows(){
 const {total,items}=result;
 /* ZOE-Patch MC1: Meine Creator → Jetzt LIVE als Tabelle mit Listenzustand */
 if(view==='live'&&(result.feedOK===false||result.sourceOK===false||stale||bgFailed))return '<div class="empty"><strong>Aktuelle LIVE-Daten fehlen</strong><p>'+esc(result.emptyText||'Die Quelle hat keinen aktuellen Stand geliefert.')+'</p>'+btn('retry','Erneut laden','primary')+'</div>';
 if(support!=='all'&&result.supportState==='missing')return '<div class="empty"><strong>Supporter-Daten nicht verfügbar</strong>'+btn('clear','Filter löschen','primary')+'</div>';
 if(view==='own'&&liveOnly&&!api.demo&&result.ownList&&(!search&&support==='all'||total>0)){
   if(stale||bgFailed||result.teamOK===false||result.ownList.state==='unclear')
     return '<div class="empty"><strong>LIVE-Stand unklar</strong><p>Die aktuelle Liste lässt sich gerade nicht bestätigen.</p>'+btn('retry','Erneut laden','primary')+btn('own-all','Alle Creator','restore')+'</div>';
   const available=items.filter(p=>p.own&&p.market===market&&p.live===true);
   return ownBanner(result.ownList)+(available.length?'<div class="ownrows '+(layout==='grid'?'room-grid':'')+'">'+available.map(p=>ownRow(p,testURL(p),liveURL(p))).join('')+'</div>':'');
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
   if(p.eligible==='free')return ['frei','frei · '+(p.invitation==='premium'?'Premium':p.invitation==='regular'?'Regulär':'Typ unbekannt')];
   if(p.eligible==='bound')return ['bound','nicht frei'];
   return ['offen','Prüfung fehlt'];
 }
 // Update 7: eine Zeile je Creator. Tippen oeffnet das Detail, dort LIVE öffnen / Bestätigen / Ablehnen.
 function quelleText(p){return p.quelle==='backstage'?'Backstage':p.quelle==='neu'?'neu':'Master'}
 function typText(p){
   if(p.invitation==='premium')return 'Premium';if(p.invitation==='regular')return 'Regulär';
   const t=p.masterProfile?.creatorType;return t==='Premium'?'Premium*':t==='Regular'?'Regulär*':'Typ ?';
 }
 function liveSeit(p){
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
   return `<button class="scout-row" role="listitem" data-a="profile" data-id="${esc(p.id)}" aria-label="Details @${esc(p.handle)}">`+
    `<span class="sr-flag" aria-label="${esc(p.market)}">${f}</span><strong>@${esc(p.handle)}</strong>`+
    `<span class="sr-meta"><span class="chip q-${esc(p.quelle||'master')}">${quelleText(p)}</span><span class="chip">${typText(p)}</span><span>${esc(liveSeit(p))}${/* 00: V1-0630 Vorcheck-Grund, aus dem Patch in die Quelle uebernommen */view==='live'&&p.scoutReasons?.length?' &middot; '+esc(p.scoutReasons.join(' / ')):''}${/* 00: V2 nur Hinweis, ohne Einfluss auf Reihenfolge */view==='live'&&p.scoutHints?.length?' &middot; Prüfen: '+esc(p.scoutHints.join(' / ')):''}</span></span>${ic('ChevronRight',18)}</button>`;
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
 function profile(p){
 profilStand={id:p.id,shut:!!takeShut(p),hint:recheckOffen(p)};/* PROFIL-1904: gezeichneter Fensterstand */
 let stats=[[p.own&&!p.diamondsCalc?'Diamanten':'Diamanten (berechnet)'/* 7.1.9: Raumwert = Geschenke × Katalogpreis, kein Messwert */,fmt(p.live?p.diamonds:null)],[p.measuredDuration?'Dauer bei Messung':'Dauer',p.live?time(p.minutes):'–'],['Zuschauer',p.live&&p.eyes!=null?fmt(p.eyes):p.own&&p.live?'aktuell nicht gemessen'/* 7.1.9: viewers_now fehlt */:'–'],['Zuschauer gesamt',p.live&&p.views!=null?fmt(p.views):p.live&&Number.isFinite(p.viewsEst)?'ca. '+fmt(Math.round(p.viewsEst))+' (Schätzung laut Backstage)'/* 7.1.9: nie Messwert */:'–'],['Ø Zuschauer',p.live&&p.average!=null?fmt(p.average):p.live&&Number.isFinite(p.averageEst)?'ca. Ø '+fmt(Math.round(p.averageEst))+' (Schätzung laut Backstage)':'–'],['Aufrufe',fmt(p.live?p.plays:null)],['Likes',fmt(p.live?p.likes:null)],['Liga',esc(p.league||p.detail?.official?.league||'–')]];
 show(`<div data-id="${esc(p.id)}">${bar('Creator-Profil')}<div class="bigperson">${avatar(p)}<div><h2>@${esc(p.handle)}</h2><small>${p.market==='FR'?'Frankreich':'Deutschland'} · ${label(p)} ${p.live?'· LIVE':''}</small></div></div>
 ${p.live?`${p.own?'<div id="preview"></div>':''/* 22.12.: kein Video-Platzhalter fuer fremde LIVEs */}${api.demo?'<small>Beispielprofil · simulierte LIVE-Daten</small>':(liveURL(p)?`<a href="${esc(liveURL(p))}" target="_blank" rel="noopener noreferrer" title="Externe Seite (TikTok)">LIVE öffnen · extern ${ic('ExternalLink',16)}</a>`:'<small>Kein gültiger TikTok-Link (Handle ungeprüft oder Stand unklar).</small>')+(testURL(p)?btn('room-test','LIVE ansehen','restore'):'')}`:''}
 ${/* Hotfix 7.1.5: Felder ohne Wert ausblenden (kompakt) */(stats=stats.filter(([,v])=>v!=='–'&&v!=='')).length?`<div class="stats">${stats.map(([txt,val])=>`<div><small>${txt}</small><strong>${val}</strong></div>`).join('')}</div>`:''}
 ${p.watch?`<div class="highlight">${ic('Star')}<div><strong>${esc(p.watch)}</strong><small>${p.gift?esc(p.gift.name)+' · '+fmt(p.gift.amount)+' '+esc(p.gift.unit):'Markierter Supporter · Geschenk unbestätigt'}</small></div></div>`:''}
 ${api.demo?'':supportBlock(p,result?.supportState,result?.supportRoomWs)}
 ${!p.own?pruefPanel(p)+(p.masterProfile?masterProfilePanel(p.masterProfile):''):''}
 ${creatorDetailPanel(p.detail,result?.supportState,result?.supportRoomWs)}
 ${!p.own?`<div class="foot">${decisions(p,true)}${/* ZOE 1.4: globales Deaktivieren nur in der Masterliste, eigene Admin-Aktion mit Begründung */view==='master'&&api.global&&p.status==='active'&&!p.hidden?btn('confirm-off',ic('X',16)+'Global deaktivieren …','restore'):''}<small>${p.status==='off'?'Globaler Ausschluss. Nur manuelles Aktivieren hebt ihn auf.':p.status==='mine'?'Gib das Profil zuerst frei, bevor du es persönlich ausblendest.':p.status==='taken'?'Von jemand anderem reserviert.':'„Ablehnen“ gilt nur für dich, alle anderen sehen das Profil weiter. „Bestätigen“ reserviert es für dich allein.'}</small></div>`:''}</div>`);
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
 const mtile=m=>{if(!m)return '';const inner=`<small>${esc(m.label)}</small><strong>${mval(m)}</strong><span class="tags">${mtag(m)}</span><small class="why">${esc(m.note||m.period)}</small>`,cl=`tile${m.state==='missing'?' miss':''}`,t=esc(m.source+' · '+m.period);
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
 const bhm=t=>Number.isFinite(t)?new Date(t).toLocaleTimeString('de-DE',{timeZone:'Europe/Berlin',hour:'2-digit',minute:'2-digit'}):'–';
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
 /* Hotfix 7.1.6: alte Werte klar als veraltet zeigen (Tageswert/Kennzahlen aelter als 20 Min.) */
 /* Hotfix 7.1.9 (A3, Oberchat): Hintergrundtakt 10 Min. -> "veraltet" erst nach 12 Min. ohne neuen Wert;
    laeuft ein Aktualisierungsauftrag, "wird aktualisiert" statt "veraltet" */
 const DAY_OLD_MS=12*60000,REFRESHING=!!(result&&result.refreshing),diaAt=d&&d.diamondsAt?Date.parse(d.diamondsAt):d&&d.measuredAt?Date.parse(d.measuredAt):NaN,diaOld=Number.isFinite(diaAt)&&Date.now()-diaAt>DAY_OLD_MS;
 const wkTxt=wk?(wk.value==null?'– · '+esc(wk.note||'kein Vergleich'):(wk.value>0?'+':'')+mval(wk)):'– · noch kein Verlauf';
 const hero=`<div class="hero u7-hero"><span>${stone()} Diamanten heute <em class="kind k-ist" title="${esc(d?dayLabel(d,Date.now()):'')}">${esc(stand)}</em>${diaOld?(REFRESHING?'<em class="kind">wird aktualisiert …</em>':'<em class="kind k-old">veraltet</em>'):''}${dia&&dia.state==='rounded'?'<em class="kind k-round">gerundet</em>':''}</span><strong>${mval(dia)}</strong>${/* Hotfix 7.1.4: Vorwochenzeile nur mit echtem Wert */wk&&wk.value!=null?`<span class="u7-cmp"><b>Gegen Vorwoche</b> ${wkTxt}</span>`:''}${inc&&inc.same!=null?'<span class="u7-cmp">'+esc(vsYesterday(inc))+'</span>':''}</div>`;
 const ind=items.filter(i=>!i.heroOnly);
 /* Hotfix 7.1.5 (A2 kompakt, Oberchat 14:10): EIN Kennzahlen-Block mit EINER Zeitangabe. Die Overview-Kacheln,
    die die Kennzahlen doppeln (aktive/neue Creator, Quoten), entfallen, sobald Kennzahlen da sind.
    "Letzte Stunde" nur mit Wert. Zeit = juengste Messung; aeltere Kennzahlen werden extra genannt. */
 const tAt=x=>x?Date.parse(x):NaN,iT=I&&Number.isFinite(I.at)?I.at:NaN;
 const keep=m=>m&&!(m.key==='hour'&&m.value==null);
 const tilesFor=keys=>keys.map(k=>pick(M,k)).filter(keep).map(mtile).join('');
 if(I&&I.state!=='ok'||!ind.length){
   const indHtml=I&&I.state!=='ok'?`<div class="srcline">Tageskennzahlen: ${I.state==='not_connected'?'nicht verbunden':I.state==='none'?'noch kein Stand':'nicht lesbar'} · ${esc(I.reason||'')}</div>`:I&&I.reason?`<div class="srcline">Tageskennzahlen: ${esc(I.reason)}</div>`:'';
   if(!d)return hero+indHtml;
   /* Codex-P2: auch ohne Kennzahlen gilt die 20-Min.-Regel fuer die Overview-Kacheln */
   return hero+indHtml+srcLine({...d,stale:d.stale||Number.isFinite(tAt(d.measuredAt))&&Date.now()-tAt(d.measuredAt)>DAY_OLD_MS},'Backstage Tageskarte '+b.market)+`<div class="tiles">${tilesFor(OV_KEYS)}</div>`;
 }
 const kpis=ind.map(i=>`<div class="tile" role="listitem"><small>${esc(i.label)}</small><strong>${esc(uval(i.value,i.unit))}</strong><small class="why" title="${esc(vsYesterday(i))}">${/* Hotfix 7.1.4: nur der Wert von gestern, keine Prozent-Veraenderung */i.same!=null?'gestern '+esc(uval(i.same,i.unit)):i.value==null?'kein Wert in der Messung':'gestern: –'}</small></div>`).join('');
 /* Codex-P2: eine Overview-Kachel entfaellt nur, wenn die Kennzahl sie mit Wert ersetzt; uebrige Kacheln
    behalten ihre eigene (aeltere) Messzeit samt Veraltet-Hinweis */
 const byKey=Object.fromEntries(items.map(i=>[i.key,i]));
 const replaced=k=>{const r=OV_REPLACE[k];if(!r)return false;const i=byKey[r[0]];return !!i&&(r[1]?i.same!=null:i.value!=null)};
 const restKeys=OV_KEYS.filter(k=>!replaced(k)),rest=d?tilesFor(restKeys):'';
 const kT=Math.max(...[tAt(d&&d.diamondsAt),iT].filter(Number.isFinite),-Infinity);
 const older=Number.isFinite(iT)&&Number.isFinite(kT)&&kT-iT>2*60000?' · Kennzahlen Stand '+esc(bhm(iT)):'';
 const iOld=Number.isFinite(iT)&&Date.now()-iT>DAY_OLD_MS;
 return hero+`<div class="u7-kpis${iOld?' old':''}" role="list">${kpis}</div><div class="srcline${iOld?' old':''}">Stand ${esc(bhm(kT))}${older}${iOld?(REFRESHING?' · wird aktualisiert …':' · <b>veraltet, letzter verlässlicher Stand</b>'):''} · Backstage · Vergleich = Wert von gestern laut Backstage</div>`+(rest?srcLine({...d,stale:d.stale||Number.isFinite(tAt(d.measuredAt))&&Date.now()-tAt(d.measuredAt)>DAY_OLD_MS},'Backstage Tageskarte '+b.market+' (übrige Kacheln)')+`<div class="tiles">${rest}</div>`:'');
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
 function liveHint(b){const l=b&&pick(b.day.metrics,'liveNow');return l&&l.note&&/geladen|unklar|nicht lesbar/.test(l.note)?`<div class="srcline old">${esc(l.note)}</div>`:''}
 /* Update 7 · Dashboard "Heute" (Vorgabe Nesip 22.12., Reihenfolge verbindlich):
    1 Metriken · 2 Anreize · 3 Jetzt LIVE · 4 Heute im Fokus · 5 Backstage · 6 Scouting-Kurzblick.
    Desktop zwei Spalten (ca. 60/40: 1, 2, 4 links; 3, 5, 6 rechts), mobil eine Spalte in genau
    dieser Reihenfolge (CSS order). Jeder Bereich hat einen eigenen Zustand; fehlt eine Quelle,
    steht "nicht verbunden" mit Grund, nie eine 0. Nichts wird gesendet. */
 let moreOpen=false,leadQ=null,leadToken=0,leadTimer;
 const TT=/^https:\/\/www\.tiktok\.com\/@[a-z0-9._]{1,64}$/;
 const doneKey=(h,k)=>'zoe.fokus.done.v1:'+h.viewer+':'+market+':'+h.day+':'+k;
 function isDone(h,k){try{return window.localStorage.getItem(doneKey(h,k))==='1'}catch{return false}}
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
 if(/^\/portal\/admin\/[a-z\/-]+$/.test(t.action))return `<a class="u7-act" href="${esc(t.action)}">${esc(t.actionLabel)}</a>`;
 if(/^(go-(live|own|mine|today)|leads|notices|abnormal|alerts|month|anreize)$/.test(t.action))return `<button type="button" data-a="${esc(t.action)}" class="u7-act">${esc(t.actionLabel)}</button>`;
 return '';
 }
 function focusItem(t,big){
 return `<div class="u7-task${big?' big':''}"><div class="u7-taskmain"><strong>${esc(t.title)}</strong>${t.value!=null?`<span class="u7-val"><b class="num">${fmt(t.value)}</b> ${esc(t.unit)}</span>`:'<span class="u7-val">Erinnerung</span>'}<small class="why">Frist: ${esc(t.due)}</small></div><div class="u7-taskbtns">${focusAction(t)}<button type="button" data-a="fokus-done" data-k="${esc(t.key)}" class="u7-done" aria-label="${esc(t.title)} als erledigt markieren">Erledigt</button></div></div>`;
 }
 function fokus(h){
 if(!h)return '<p class="u7-off">Aufgaben nicht verbunden.</p>';
 const open=(h.focus||[]).filter(t=>!isDone(h,t.key));
 if(!open.length)return '<p class="u7-off">Heute ist nichts fällig.</p>';
 const [first,...more]=open;
 return focusItem(first,true)+(more.length?`<details class="u7-more" id="u7-more"${moreOpen?' open':''}><summary>Weitere (${fmt(more.length)})</summary>${more.map(t=>focusItem(t,false)).join('')}</details>`:'');
 }
 function backstage(h){
 const X=h&&h.extras;
 if(!X||X.state!=='ok')return '<p class="u7-off">'+(X?xstate(X)+(X.reason?' · '+esc(X.reason):''):'Nicht verbunden')+'</p>';
 const x=X.data,names=x.applicants.slice(0,3).map(a=>'@'+esc(a.handle)).join(', ');
 const n=x.notices,unread=n&&Number.isFinite(n.unread)?n.unread:null;
 const ab=x.abnormal,L=h.leads;
 return `<div class="rows">`+
  `<button type="button" data-a="leads" class="line">${ic('UsersRound',21)}<div><strong>Zur Überprüfung <b class="num u7-count">${x.review==null?'–':fmt(x.review)}</b></strong><small>${x.review==null?'Eintrag fehlt im Backstage-Stand':names?'Neueste'+(x.applicantsAt?' (Stand '+esc(berlin(new Date(x.applicantsAt).toISOString()))+')':' (Stand unbekannt)')+': '+names:'keine Namen im Stand'}${L&&L.total!=null?' · Lead-Liste '+fmt(L.total):L&&L.reason?' · '+esc(L.reason):''}</small></div><span class="u7-all">Alle ansehen</span>${ic('ChevronRight',18)}</button>`+
  `<button type="button" data-a="notices" class="line">${ic('Bell',21)}<div><strong>Benachrichtigungen von Backstage ${unread?`<b class="u7-red" aria-label="${fmt(unread)} ungelesen">${fmt(unread)}</b>`:''}</strong><small>${n?(unread==null?'Anzahl ungelesen fehlt':fmt(unread)+' ungelesen')+(n.total!=null?' · '+fmt(n.total)+' gesamt':''):'nicht im Backstage-Stand'}</small></div>${ic('ChevronRight',18)}</button>`+
  (ab&&ab.total!=null?`<button type="button" data-a="abnormal" class="line">${ic('Eye',21)}<div><strong>Achtung Creator <b class="num u7-count">${fmt(ab.total)}</b></strong><small>Auffälligkeiten laut Backstage</small></div>${ic('ChevronRight',18)}</button>`:'')+
  `</div><div class="srcline${x.stale?' old':''}">Backstage ${esc(market)} · Stand ${esc(bhm(x.at))}${x.stale?' · <b>veraltet, letzter verlässlicher Stand</b>':''}</div>`;
 }
 function scoutShort(){
 return `<div class="rows">${line('go-live','Radar','Scouting öffnen',(stale||bgFailed?'LIVE-Stand unklar':result.counts.live==null?'Stand unklar'+(result.liveReason?' · '+esc(result.liveReason):''):result.feedOK===false?'LIVE-Stand unklar':fmt(result.counts.live)+' freie LIVE-Profile'))}${!api.demo&&(!Array.isArray(result.alerts)||stale||bgFailed||result.feedOK!==true||result.supportState==='missing')?line('alerts','Bell','Supporter-Hinweise','Verfügbarkeit prüfen'):line('showwatch','Gift','Markierte Supporter',fmt(result.counts.watch)+' Profile mit Geschenken')}${line('go-mine','Bookmark','Meine Auswahl',fmt(result.counts.mine)+' zugeordnet')}</div>`;
 }
 function today(){
 const s=result.summary,b=s.board,h=result.heute;
 const left=b||h?(month&&b?monthBoard(b):dayBoard(b,h)):`<div class="hero"><span>${stone()} Diamanten ${month?'im Monat':'heute'}</span><strong>${fmt(month?s.month:s.today)}</strong><span>${month?'Bonus bisher · '+(s.bonus==null?'–':fmt(s.bonus)+' $'):'Letzte Stunde · '+(s.growth==null?'–':'+'+fmt(s.growth))}</span></div>
 <div class="kpis"><div><small>${month?'Prognose':'Gestern'}</small><strong>${month?(s.forecast==null?'–':fmt(s.forecast)+' $'):fmt(s.yesterday)}</strong></div><div><small>Aktiv</small><strong>${fmt(s.active)}</strong></div><div><small>Gültig live</small><strong>${s.rate==null?'–':fmt(s.rate)+' %'}</strong></div><div><small>Jetzt live</small><strong>${fmt(stale?null:result.counts.own)}</strong></div></div>`;
 const live=`<section class="u7-sec" id="u7-live" style="order:3"><div class="section"><h2><button type="button" data-a="go-own">Jetzt LIVE</button></h2>${btn('go-own','Alle ansehen','link')}</div>${liveHint(b)}<div class="rows">${result.items.slice(0,3).map(p=>row(p,true)).join('')||'<p>'+ownStatus()+'</p>'}</div></section>`;
 return head('<div class="switch">'+btn('day','Tag',month?'':'on')+btn('month','Monat',month?'on':'')+'</div>')+`<div class="sub">${esc(market)} · ${esc(month&&b?.month?.measuredAt?berlin(b.month.measuredAt):s.asOf)}</div>
 <div class="day u7">
 <div class="daycol">${sec('metrics',1,'Metriken','',left)}${sec('anreize',2,'Anreize','',anreize(h))}${sec('fokus',4,'Heute im Fokus','',fokus(h))}</div>
 <div class="daycol">${live}${sec('backstage',5,'Backstage','',backstage(h))}${sec('scout',6,'Scouting','',scoutShort())}</div>
 </div>`
 }/* ZOE-1.1 U3 + ZOE-1.4 D1 + Update 7: sechs Bereiche; "Stand fehlt" ≠ "Niemand live" */
 // Update 7: Lead-Liste "Zur Überprüfung" (vollständig, durchsuchbar, seitenweise à 50, neueste zuerst)
 function leadList(){
 const q=leadQ,d=q.data;
 const list=q.err?`<p class="u7-off">${esc(q.err)}</p>`:!d?'<p role="status">Lead-Liste wird geladen …</p>':!d.items.length?`<p class="u7-off">${q.search?'Keine Treffer.':'Keine Leads gespeichert.'}</p>`:
  '<div class="rows">'+d.items.map((l,i)=>`<button type="button" class="line" data-a="lead" data-k="${i}"><div><strong>@${esc(l.handle)}</strong><small>${l.appliedAt?'beworben '+esc(berlin(new Date(l.appliedAt).toISOString())):'Bewerbungszeit unbekannt'}${l.gone?' · <b class="u7-gone">nicht mehr in Backstage</b>':''}</small></div>${ic('ChevronRight',18)}</button>`).join('')+'</div>';
 const pager=d&&d.total>d.pageSize?`<div class="pages">${d.page>0?icon('leads-prev','ChevronLeft','Zurück','square'):''}${fmt(d.page*d.pageSize+1)}–${fmt(d.page*d.pageSize+d.items.length)} von ${fmt(d.total)}${(d.page+1)*d.pageSize<d.total?icon('leads-next','ChevronRight','Weiter','square'):''}</div>`:d?`<small class="why">${fmt(d.total)} Leads</small>`:'';
 return list+pager+(d&&d.fullAt?`<small class="why">Letzter vollständiger Abgleich ${esc(berlin(new Date(d.fullAt).toISOString()))}</small>`:d?'<small class="why">Noch kein vollständiger Abgleich: „nicht mehr in Backstage“ ist noch nicht bestimmbar.</small>':'');
 }
 function leadsSheet(){
 return bar('Zur Überprüfung')+`<label class="search">${ic('Search')}<input id="leadfind" type="search" autocomplete="off" placeholder="Handle suchen" aria-label="Lead suchen" value="${esc(leadQ.search)}"></label><div id="u7-leadlist">${leadList()}</div>`;
 }
 function openLeads(){leadQ=leadQ&&leadQ.market===market?{...leadQ}:{market,search:'',page:0,data:null,err:null};show(leadsSheet(),'u7-leads');loadLeads()}
 async function loadLeads(){
 if(!api.leads){leadQ={...leadQ,err:'Lead-Liste ist noch nicht angebunden.',data:null};return paintLeads()}
 const my=++leadToken,{search,page}=leadQ,m=market;
 try{const r=await api.leads({market:m,search,page});if(my!==leadToken||m!==market)return;leadQ={...leadQ,data:r,err:null}}
 catch(e){if(my!==leadToken)return;leadQ={...leadQ,data:null,err:typeof e?.zoe==='string'?e.zoe:'Lead-Liste nicht lesbar.'}}
 paintLeads();
 }
 function paintLeads(){
 if(!dialog.open||dialog.className!=='u7-leads')return;
 const box=dialog.querySelector('#u7-leadlist');
 if(box)box.innerHTML=leadList();
 }
 function leadDetail(l){
 const d=t=>t?esc(berlin(new Date(t).toISOString())):'–';
 const yn=v=>v==null?'–':v?'ja':'nein';
 const rows=[['Beworben',d(l.appliedAt)],['Zuerst gesehen',d(l.firstSeen)],['Zuletzt gesehen',d(l.lastSeen)],['In Backstage',l.gone?'nicht mehr in Backstage':(leadQ&&leadQ.data&&leadQ.data.fullAt&&leadQ.data.runKnown!==false)?'ja (letzter vollständiger Abgleich)':'unbekannt (kein vollständiger Abgleich belegt)'],['Der Agentur beigetreten',yn(l.joined)],['Beworben laut Backstage',yn(l.applied)],['Einladungsprüfung (Code)',l.inviteStatus==null?'–':esc(String(l.inviteStatus))]];
 return bar('@'+esc(l.handle))+`<div class="stats">${rows.map(([k,v])=>`<div><small>${k}</small><strong>${v}</strong></div>`).join('')}</div>`+
  (TT.test(l.profileUrl||'')?`<a class="u7-act" href="${esc(l.profileUrl)}" target="_blank" rel="noopener noreferrer" title="Externe Seite (TikTok)">Profil öffnen · extern ${ic('ExternalLink',14)}</a>`:'<small>Kein gültiger Profil-Link.</small>')+
  btn('leads-back',ic('ChevronLeft',16)+'Zur Liste','restore');
 }
 function noticesSheet(){
 const X=result?.heute?.extras,n=X&&X.state==='ok'?X.data.notices:null;
 if(!n)return bar('Benachrichtigungen von Backstage')+'<p class="u7-off">'+(X&&X.state!=='ok'?xstate(X)+(X.reason?' · '+esc(X.reason):''):'Keine Benachrichtigungen im Backstage-Stand.')+'</p>';
 return bar('Benachrichtigungen von Backstage')+`<p>${n.unread==null?'Ungelesen: –':fmt(n.unread)+' ungelesen'}${n.total!=null?' · '+fmt(n.total)+' gesamt':''} · Stand ${esc(bhm(X.data.at))}</p>`+
  (n.items.length?'<div class="rows">'+n.items.map(i=>`<div class="u7-notice"><strong>${esc(i.text)}</strong>${i.translated?(i.original?`<small>Original: ${esc(i.original)}</small>`:''):'<small class="why">nicht übersetzt</small>'}${i.linkText?`<small>${esc(i.linkText)}</small>`:''}<small>${i.at?esc(berlin(new Date(i.at).toISOString())):'Zeit unbekannt'}</small></div>`).join('')+'</div>':'<p class="u7-off">Keine Einträge im Stand.</p>')+
  '<small class="why">Feste deutsche Texte je Nachrichtentyp, sonst Original. Keine automatische Übersetzung.</small>';
 }
 function abnormalSheet(){
 const X=result?.heute?.extras,a=X&&X.state==='ok'?X.data.abnormal:null;
 if(!a)return bar('Achtung Creator')+'<p class="u7-off">Nicht im Backstage-Stand.</p>';
 return bar('Achtung Creator')+`<div class="stats">${[['Beziehung läuft ab',a.expiring],['Ungewöhnlicher Rückgang',a.decrease],['Publikum und Umsatz',a.audience]].map(([k,v])=>`<div><small>${k}</small><strong>${fmt(v)}</strong></div>`).join('')}</div><small class="why">Anzahlen laut Backstage, Stand ${esc(bhm(X.data.at))}. Details nur in Backstage.</small>`;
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
 let busy=false;
 const markBusy=on=>{const el=$('header .reload');if(el&&el.classList&&el.classList.toggle)el.classList.toggle('busy',on)};
 async function refresh(quiet=false){
 if(disposed)return;
 const now=++token;
 busy=true;markBusy(true);
 // Erstantwort bleibt aus. Nur Hilfe anzeigen, keinen zweiten Aufruf starten.
 const slow=result?null:setTimeout(()=>{
   if(!disposed&&token===now&&!result){
     $('#body').innerHTML='<p role="status">Die Antwort dauert länger. Du kannst warten oder die Daten erneut abrufen.</p>'+btn('retry','Erneut versuchen','primary');
   }
 },12000);
 try{
 // Der Server filtert die eigene LIVE-Liste vor der Seiteneinteilung.
 const source=view==='own'&&liveOnly?'today':view;
 schlafPruefen();const reqPerf=perfNow(),reqGen=perfGen,reqWall=Date.now();/* Folgecommit f20535e: Schlaf vor und waehrend der Anfrage erkennen *//* Klickfenster: Zeitanker ab Start der Anfrage (serverNow entsteht danach -> konservativ) */
 const res=await api.query(view==='today'?{view:source,market,search,order,only,support,offset,limit,dash:true}:{view:source,market,search,order,only,support,offset,limit});/* Update 7: dash nur für das Dashboard */
 if(token!==now)return;
 if(res.total<=offset&&offset){offset=0;return refresh()}
 if(view==='push'&&api.readSlots){
 const slots=await Promise.all(res.items.map(async p=>[p.id,await api.readSlots(p.id)]));
 if(token!==now)return;slotMap=Object.fromEntries(slots)
 }
 const dialogId=dialog.open&&dialog.querySelector('[data-id]')?.dataset.id;
 const prior=dialogId&&result?.items.find(i=>i.id===dialogId);
 result=res;
 /* Folgecommit 479e701: Vorab-Daten (Adapter, vorab:true) setzen keinen Anker. Sonst oben = Anfragestart, unten =
    Eingang; ist performance.now seit dem Anfragestart zurueckgelaufen, setzt die Antwort keine Zeitbasis. */
 const recvPerf=perfNow(),gueltig=res&&res.vorab!==true&&Number.isFinite(res.serverNow)&&Number.isFinite(reqPerf)&&Number.isFinite(recvPerf)&&recvPerf>=reqPerf&&perfGen===reqGen
  /* Folgecommit f20535e (Codex P2): Schlaf waehrend der Anfrage (Browseruhr laeuft > 2 s weiter als performance.now) */
  &&Number.isFinite(reqWall)&&(Date.now()-reqWall)-(recvPerf-reqPerf)<=2000;
 srvBase=gueltig?{t:res.serverNow,p:reqPerf}:null;srvLo=gueltig?{t:res.serverNow,p:recvPerf}:null;
 if(gueltig&&startAbruf!==0)startAbruf=3;
 if(gueltig)wallMark={w:Date.now(),v:recvPerf};
 /* Folgecommit 479e701 (Pruefer A P3-2): Antwort ohne gueltige Basis beendet "wird aktualisiert" */
 else if(startAbruf===1&&res&&res.vorab!==true)startAbruf=2;
 const startNoetig=res&&res.vorab===true&&res.takeWindow===true&&startAbruf===0;if(startNoetig)startAbruf=1;
 takeKey=takeShutKey();hintKey=recheckKey();
 lastOk=Date.now();stale=false;bgFailed=false;/* Codex P2 (Abgleich 1.7): vor dem Profil-Neuaufbau */
 if(prior){
   const next=res.items.find(i=>i.id===dialogId);
   if(!next||['session','live','version','eligible','status','hidden','market','handle','own','videoKey','takeRoom','backstageRoomId'].some(k=>next[k]!==prior[k])){
     close();toast('LIVE oder Verfügbarkeit geändert. Bitte Profil neu öffnen.')
   }else if(dialog.className==='room-test-dialog'){
     if(!testURL(next)||next.backstageRoomId!==prior.backstageRoomId)close();
   }else if(dialog.querySelector('.bigperson')&&!api.demo&&!pending){
     const y=dialog.scrollTop;profile(next);dialog.scrollTop=y
   }else if(dialog.querySelector('.bigperson')&&!api.demo&&pending){profilStand=null}/* Folgecommit f20535e (Pruefer B P3-4): neue Daten nach pending nachholen */
 }
 busy=false;paint(quiet);
 /* Weg A: genau ein stiller Startabruf je Mount, nur bei Vorab-Daten und takeWindow; ein schon laufender
    regulaerer Abruf zaehlt (er erhoeht token, die Startantwort wird dann verworfen) */
 if(startNoetig&&!disposed)Promise.resolve().then(()=>{if(!disposed&&!busy)refresh(true);else if(startAbruf===1&&!busy)startAbruf=2});
 }catch(e){if(token!==now)return;busy=false;markBusy(false);
 if(startAbruf===1){startAbruf=2;takeKey='';}/* Weg A: Startabruf gescheitert, keine Wiederholung */
 /* ZOE-Patch P6: misslungener Hintergrund-Refresh laesst den letzten Stand stehen und meldet es */
 if(quiet&&result){if(dialog.className==='room-test-dialog')close();bgFailed=true;
   /* Codex P2 (Abgleich 1.7): offenes Profil ohne veralteten LIVE-Link neu zeichnen */
   const oid=dialog.open&&dialog.querySelector('.bigperson')&&!api.demo&&dialog.querySelector('[data-id]')?.dataset.id;
   const op=oid&&result.items.find(i=>i.id===oid);if(op){const y=dialog.scrollTop;profile(op);dialog.scrollTop=y}
   checkStale(true);return}
 resetView();$('#body').innerHTML='<p>'+(typeof e?.zoe==='string'?esc(e.zoe):'Daten konnten nicht geladen werden.')+'</p>'+btn('retry','Erneut versuchen','primary')}/* ZOE-Patch P4 */
 finally{if(slow!==null)clearTimeout(slow)}
 }
 function paint(quiet){
 if(disposed||!result)return;
 removeTiles();header();
 const expanded=$('#notice details')?.open;
 $('#notice').innerHTML=(typeof result.notice==='string'?esc(result.notice):'')+(typeof result.noticeMore==='string'&&result.noticeMore?`<details class="more-notice"><summary>Diagnose anzeigen</summary>${esc(result.noticeMore)}</details>`:'');/* ZOE-Patch P3; B3: lange Diagnose einklappbar */
 if(expanded&&$('#notice details'))$('#notice details').open=true;
 /* ZOE-Patch P6: Alter des Stands sichtbar */
 $('#stale').innerHTML=stale||bgFailed?esc((stale?'Stand veraltet · zuletzt ':'Aktualisierung fehlgeschlagen · Stand ')+hhmm(lastOk)+(stale?' · LIVE-Angaben unklar':'')):'';
 shell.classList.toggle('stale',stale);
 const body=$('#body');
 if(view==='today'){const m=$('#u7-more');if(m)moreOpen=m.open;body.innerHTML=today()}/* Update 7: "Weitere" bleibt beim stillen Refresh offen */
 else if(view==='push')body.innerHTML=push();
 else{
 /* ZOE-Patch P5: still = Kopf, Supporter-Zaehler und Liste neu, Suchfeld unangetastet */
 if(!quiet||!$('#results')||!$('#top'))body.innerHTML=page();
 else{$('#top').innerHTML=top();const w=$('[data-a="watch"]');if(w)w.innerHTML=watchInner()}
 $('#results').innerHTML=listing();bindTiles()}
 }
 /* ZOE-Patch P6: Alter des letzten erfolgreichen Abrufs regelmaessig pruefen */
 function checkStale(force=false){
 if(disposed||!result)return;
 const s=Date.now()-lastOk>staleAfter;
 if(s!==stale||force){stale=s;if(s&&dialog.open&&dialog.querySelector('[data-id]'))close();paint(true)}
 }
 /* Klickfenster: Schluessel der ruhenden Karten; aendert er sich, Liste und ggf. offenes Profil neu zeichnen */
 let takeKey='',profilStand=null,hintKey='';
 function recheckKey(){return result&&Array.isArray(result.items)?result.items.filter(i=>recheckOffen(i)).map(i=>i.id).join(','):''}
 /* PROFIL-1904: jedes Zuruecksetzen von pending holt checkTake nach (nicht nach dem Schliessen der Ansicht) */
 function pendingAus(){pending=false;if(!disposed)checkTake()}
 function takeShutKey(){return result&&result.takeWindow===true&&Array.isArray(result.items)?result.items.filter(i=>!i.own&&takeShut(i)).map(i=>i.id).join(','):''}
 function checkTake(){
  if(disposed||!result)return;
  schlafPruefen();
  /* Liste sofort neu, wenn sich die Menge ruhender Karten aendert (auch waehrend pending) */
  const k=takeShutKey(),h=recheckKey();if(k!==takeKey||h!==hintKey){takeKey=k;hintKey=h;paint(true)}
  /* PROFIL-1904: offenes Profil (.bigperson, nicht Demo) neu, sobald sein gezeichneter Stand nicht mehr stimmt und
     nichts laeuft; sonst beim naechsten Aufruf (pendingAus ruft checkTake). Scrollposition bleibt. */
  if(pending||!dialog.open||api.demo||!dialog.querySelector('.bigperson'))return;
  const id=dialog.querySelector('[data-id]')?.dataset?.id,p=id&&result.items.find(i=>i.id===id);
  if(p&&(!profilStand||profilStand.id!==id||profilStand.shut!==!!takeShut(p)||profilStand.hint!==recheckOffen(p))){const y=dialog.scrollTop;profile(p);dialog.scrollTop=y}
 }
 const staleTimer=setInterval(()=>{checkStale();checkTake()},15000);
 function resetView(){
 removeTiles();close();result=null;undo=undefined;clearTimeout(notice);$('.toast').hidden=true;
 stale=false;bgFailed=false;$('#notice').innerHTML='';$('#stale').innerHTML='';shell.classList.remove('stale');
 $('#body').innerHTML='<p role="status">Daten werden geladen …</p>';header()
 }
 function go(v,watch=false,write=true){
 v=NO_MASTER(v);
 /* 00 (Codex-P2 B1): Ansichtswechsel beendet das automatische Bestaetigen */
 /* ENTWURF 0088 (Pruefer-P3 c82fdfc): auch waehrend einer ausstehenden Klick-Antwort (popstate) beenden */
 if(v!==view){if(autoTake)toast('Ansicht gewechselt. Automatische Bestätigung beendet.');stopAuto()}
 if(v==='push'&&!api.demo){
   if(market!=='DE')return toast('Push-Zeiten sind nur für Deutschland verfügbar.');
   return window.location.assign('/portal/admin/planung');
 }
 if(v==='own'&&view!=='own')liveOnly=!api.demo;
 clearTimeout(throttle);view=v;address(write);offset=0;only=false;support='all';search='';month=false;order='diamonds';resetView();if(watch){if(api.demo)only=true;else support='gift'}window.scrollTo(0,0);return refresh()}
 async function decide(p,state,reverse=false,confirm){
 /* Klickfenster: gegen das aktuelle Profil aus den Serverdaten pruefen - das gespeicherte undo-Objekt traegt
    kein takeUntil (sonst waere "Rückgängig" immer gesperrt). Abgelaufen -> nichts an den Server. */
 const cur=state==='mine'&&p&&Array.isArray(result?.items)?result.items.find(i=>i.id===p.id)||p:p;
 /* Folgecommit 0ad025b: "Rückgängig" (reverse) bleibt frei, auch wenn das Fenster inzwischen abgelaufen ist */
 if(state==='mine'&&!reverse&&cur&&takeShut(cur)){toast(takeShut(cur));return}
 if(pending||!p)return;
 stopAuto();/* Hotfix 7.1.5: jede neue Entscheidung beendet ein laufendes automatisches Bestaetigen */
 const gen=autoGen;
 if(stale||bgFailed)return toast('Stand veraltet. Bitte zuerst aktualisieren.');
 pending=true;
 try{
 /* ZOE 1.4: confirm nur aus dem Dialog "Ja, global aktivieren" (Server verlangt ihn) */
 /* B1 (Codex-P2 0731): jedes "mine" (Erstklick und Rückgängig) bindet sich an Raum und Sitzung des Profils; fehlt sie, lehnt der Server ab */
 const bind=state==='mine'?{expectRoom:p.takeRoom,expectSession:p.session}:{};
 const rc=await api.decide(confirm?{id:p.id,state,version:p.version,confirm}:{id:p.id,state,version:p.version,...bind});
 undo={id:p.id,version:rc.revision,previous:rc.previous,takeRoom:p.takeRoom,session:p.session,handle:p.handle,market:p.market};/* Codex-P2: Warten nach Rueckgaengig braucht den Handle */
 /* ZOE-1.1 U4: globales Aktivieren ohne Rückgängig-Knopf (Rückgängig wäre sonst nur persönliches Ausblenden) */
 const global=state==='active'&&p.status==='off'&&!p.hidden;
 close();await refresh();toast(reverse?'Änderung rückgängig gemacht':global?'Global wieder aktiv':({off:'Für dich ausgeblendet',mine:'Dir zugeordnet',active:p.hidden?'Wieder eingeblendet':'Wieder aktiv'})[state],!reverse&&!global);
 }catch(e){
 /* ENTWURF 0088: Klick wurde gebundener Auftrag, Abschluss nur ueber takeStatus */
 if(state==='mine'&&e?.retry==='auftrag'&&!confirm){
   const order=Number.isSafeInteger(e?.order)&&e.order>0?e.order:null;
   /* ohne gueltige Kennung kann nichts abgeschlossen werden: nicht warten, klar melden */
   if(order===null){if(disposed)return;close();await refresh();return toast('Auftrag ohne gültige Kennung. Nicht reserviert. Bitte Status prüfen.')}
   /* Codex B1-0831: Ansicht abgebaut oder andere Entscheidung waehrend der Antwort -> genau diesen Auftrag abbrechen */
   if(disposed)return cancelOrder(order);
   if(gen!==autoGen){cancelOrder(order);return toast('Auswahl durch eine andere Aktion beendet. Nicht reserviert.')}
   close();await refresh();pendingAus();
   if(disposed)return cancelOrder(order);
   if(gen!==autoGen){cancelOrder(order);return toast('Auswahl durch eine andere Aktion beendet. Nicht reserviert.')}
   return startOrder(p,order,e.expiresAt,e?.recheckFrom,e?.recheckIn)}
 if(state==='mine'&&e?.retry==='pruefung'&&!confirm){close();await refresh();pendingAus();if(gen!==autoGen)return;return startAuto(p.id,p.version,p)}
 close();await refresh();toast(typeof e?.zoe==='string'?e.zoe:'Änderung nicht bestätigt. Bitte Status prüfen.')}/* ZOE-Patch P4 (toast escaped selbst) */
 finally{pendingAus()}
 }
 /* ENTWURF 0088: Warten auf den Abschluss genau eines Auftrags. Abfragen verlaengern nichts; reserviert
    wird nur, wenn der Server (live_take_finish) alles belegt. Abbruch, andere Entscheidung, Ansichts- oder
    Marktwechsel brechen den Auftrag ab (stopAuto -> takeCancel). */
 function startOrder(p,orderId,expiresAt,recheckFrom,recheckIn){
 stopAuto();
 const target=market,job={id:p.id,order:orderId,timer:0};
 autoTake=job;
 const current=()=>!disposed&&autoTake===job&&market===target;
 const until=Number.isFinite(expiresAt)?uhrBerlin(expiresAt):'';/* Folgecommit 76c05e5: gleiche Zeitzone wie der Hinweis */
 const wait='Ausgewählt (bei Auswahl LIVE). Prüfung läuft, noch nicht reserviert'+(until?'. Frist bis '+until+' Uhr':'')+'. Seite bitte offen lassen, bis das Ergebnis da ist. Wird sie geschlossen, endet der Auftrag ohne Reservierung. Abbrechen, eine andere Entscheidung, ein Ansichts- oder Marktwechsel beendet ihn ebenfalls.';
 const show=(text,cancel=true)=>{
   const el=$('#take-status');
   el.hidden=false;
   el.innerHTML='<div class="sub"><strong>@'+esc(p.handle)+'</strong> · '+esc(text)+(cancel?' '+btn('cancel-take','Abbrechen','filter'):'')+'</div>';
 };
 /* 30-min-Hinweis: vor recheckFrom nicht "Prüfung läuft", sondern Uhrzeit und Frist; liegt recheckFrom nach der
    Frist, ehrlich dazusagen. Ohne bekannte Pruefzeit der heutige Text. */
 /* Folgecommit 76c05e5 (Codex P2): nur Serverwerte; Restdauer gegen die eigene Uhr (Versatz der Browseruhr wirkt nicht) */
 /* Folgecommit c57a209 (Codex P2): Restdauer monoton ueber performance.now (Uhrspruenge der Browseruhr wirken nicht);
    nur ohne performance.now die Browseruhr */
 const recheckOk=Number.isFinite(recheckFrom)&&Number.isFinite(recheckIn)&&recheckIn>0,recheckP0=perfNow(),recheckW0=Date.now();
 /* Folgecommit 57a52f4 (Codex P2): fail-closed - geht die Zeitbasis verloren (Rueckschritt oder erkannter Schlaf,
    perfGen aendert sich) oder ist die Restdauer abgelaufen, endet der Hinweis endgueltig (kein Wiederauftauchen) */
 const recheckGen=perfGen;let recheckAus=!recheckOk;
 const vorRecheck=()=>{if(recheckAus)return false;const v=perfNow();
   const weiter=perfGen===recheckGen&&(Number.isFinite(recheckP0)?Number.isFinite(v)&&v-recheckP0<recheckIn:Date.now()-recheckW0<recheckIn);
   if(!weiter)recheckAus=true;return weiter};
 const zusatz=()=>' Neue Prüfung voraussichtlich ab '+uhrBerlin(recheckFrom)+' Uhr'+(until?', Frist bis '+until+' Uhr':'')
   +(Number.isFinite(expiresAt)&&recheckFrom>=expiresAt?'. Die neue Prüfung liegt voraussichtlich nach der Frist, in diesem Auftrag ist dann keine Reservierung zu erwarten':'')+'.';
 const waitText=()=>{
   if(!vorRecheck())return wait;
   return 'Ausgewählt, noch nicht reserviert.'+zusatz()
     +' Seite bitte offen lassen, bis das Ergebnis da ist. Wird sie geschlossen, endet der Auftrag ohne Reservierung. Abbrechen, eine andere Entscheidung, ein Ansichts- oder Marktwechsel beendet ihn ebenfalls.';
 };
 show(waitText());
 toast('Ausgewählt. Noch nicht reserviert.');
 const later=()=>{if(current())job.timer=setTimeout(step,AUTO_GAP_MS_U715)};
 const step=async()=>{
   if(!current())return;
   if(pending||!api.takeStatus)return later();
   pending=true;
   try{
     const r=await api.takeStatus({order:orderId});
     if(r&&r.done){
       /* reserviert ist reserviert: auch nach Ansichtswechsel melden (Pruefer-P3 B1) */
       if(autoTake===job)job.order=0;
       if(autoTake===job)stopAuto();
       undo={id:p.id,version:r.revision,previous:'active'};await refresh();toast('Dir zugeordnet',true);return;
     }
     if(!current())return;
     /* 0088 v6: Wartegruende des Servers verstaendlich zeigen */
     const why=r&&r.reason;
     /* Folgecommit 76c05e5 (Codex P2): Wartegrund des Servers behaelt den Hinweis */
     const grund=(why==='live_nicht_frisch'||why==='wartet_sichtung_fehlt'?'Warte auf neue LIVE-Sichtung nach der Prüfung. Noch nicht reserviert.'
       :why==='wartet_sichtung_fuer_anforderung'?'Warte auf frische LIVE-Sichtung, um die Prüfung anzufordern. Noch nicht reserviert.'
       :why==='beleg_alt'?'Prüfergebnis zu alt. Noch nicht reserviert.'
       :why==='status_unklar'?'LIVE-Status gerade unklar. Noch nicht reserviert.'
       :why==='kein_pruefbudget'?'Prüfbudget gerade ausgeschöpft, Prüfung wird nachgeholt. Noch nicht reserviert.'
       :why==='anforderung_erneuert'?'Prüfung wurde neu angefordert, warte auf das neue Ergebnis. Noch nicht reserviert.'
       :why==='wartet_anderer_raum'||why==='wartet_beleg_ungueltig'?'Prüfergebnis passt noch nicht zu diesem LIVE. Noch nicht reserviert.'
       :why==='anforderung_unklar'?'Prüfanforderung gerade unklar. Noch nicht reserviert.':null);
     show(grund?grund+(vorRecheck()?zusatz():''):waitText());
     later();
   }catch(e){
     if(current()){
       const msg=typeof e?.zoe==='string'?e.zoe:'Status unklar. Bitte Meine Auswahl prüfen.';
       /* Pruefer-P2 (9a7ca39): vom Server geschlossen -> nichts abbrechen, nur den Grund melden */
       /* 30-min-Hinweis: Fristende nennt die voraussichtliche neue Pruefung, solange sie bevorsteht */
       const zus=e?.closed&&e?.reason==='frist'&&vorRecheck()?' Neue Prüfung voraussichtlich ab '+uhrBerlin(recheckFrom)+' Uhr.':'';
       if(e?.closed){job.order=0;stopAuto();await refresh();return toast(msg+zus)}
       /* Statusfehler: Auftrag nicht verwaisen lassen. Abbruch ABWARTEN; scheitert er, bleibt die neutrale
          Warnung stehen (Codex P2 9a7ca39), sonst der Grund */
       job.order=0;stopAuto();
       const mine=autoGen;
       const ok=await cancelOrder(orderId);
       await refresh();
       /* Pruefer-1 P3 (11fa54a): nicht die Meldung eines inzwischen neuen Auftrags ueberschreiben */
       if(disposed||autoGen!==mine)return;
       toast(ok?'Statusabfrage fehlgeschlagen, Auswahl abgebrochen. Nicht reserviert.':CANCEL_UNCONFIRMED);
     }
   }finally{pendingAus()}
 };
 later();
 }
 function startAuto(id,version,original){
 stopAuto();
 const t0=Date.now(), target=market, job={id,version,t0,timer:0};
 autoTake=job;
 const current=()=>!disposed&&autoTake===job&&market===target;
 const showWait=(text,cancel=true)=>{
   const el=$('#take-status');
   el.hidden=false;
   el.innerHTML='<div class="sub"><strong>@'+esc(original.handle)+'</strong> · '+esc(text)+(cancel?' '+btn('cancel-take','Abbrechen','filter'):'')+'</div>';
 };
 /* 00 (Oberchat 23.12.): ehrlich, solange die Fristen nicht angepasst sind (Fenster heute 0 s) */
 const waiting='Prüfung angefordert. Noch nicht reserviert. Das kann mehr als 10 Minuten dauern und gelingt mit den aktuellen Prüffristen oft nicht. App offen lassen und in dieser Ansicht bleiben. Eine andere Entscheidung, ein Ansichts- oder Marktwechsel beendet das Warten.';
 showWait(waiting);
 toast('Wird geprüft … Noch nicht reserviert.');
 const expired=()=>Date.now()-t0>=AUTO_MAX_MS_U715;
 const finish=msg=>{stopAuto();toast(msg)};
 const later=()=>{if(current())job.timer=setTimeout(step,AUTO_GAP_MS_U715)};
 const step=async()=>{
   if(!current())return;
   if(expired())return finish('Prüfung kam nicht rechtzeitig. Bitte erneut bestätigen.');
   if(pending)return later();
   // Only the requested profile, independent of the current list, page and filters.
   let page;
   try{
     page=await api.query({view:'live',market:target,search:original.handle,order:'name',only:false,support:'all',offset:0,limit:48});
   }catch{if(current())showWait('Abruf fehlgeschlagen. Noch nicht reserviert. Neuer Versuch in 30 Sekunden.');return later()}
   if(!current())return;
   if(expired())return finish('Prüfung kam nicht rechtzeitig. Bitte erneut bestätigen.');
   if(pending||page.feedOK===false||page.sourceOK===false)return later();
   const p=page.items.find(i=>i.id===id&&i.market===target);
   /* 00 (Codex-P2 B1): nicht gelistet heisst Pruefung abgelaufen ODER von jemand anderem reserviert. Jeden
      zweiten Durchgang fragt der Server (zoeDecide prueft Version und Frische): reserviert -> Abbruch mit
      Grund, sonst weiter warten. Bestaetigt wird nur, wenn der Server die frische Pruefung belegt. */
   if(!p){job.misses=(job.misses||0)+1;if(job.misses%2){showWait('Warte auf aktuelle LIVE- und Agenturprüfung. Noch nicht reserviert.');return later()}}
   else{
   if(p.status!=='active'||p.hidden||p.own||p.live!==true||p.eligible!=='free')return finish('Nicht mehr verfügbar. Nichts bestätigt.');
   if(p.version!==version||p.takeRoom!==original.takeRoom||p.session!==original.session||p.handle!==original.handle)
     return finish('Status hat sich geändert. Nichts bestätigt, bitte neu entscheiden.');
   }
   pending=true;
   showWait('Bestätigung wird geprüft …',false);
   try{
     /* 00 (Codex/Pruefer-P2): Server prueft gedrueckten Raum und Sitzung, auch ohne gefundenen Eintrag */
     const rc=await api.decide({id,state:'mine',version,expectRoom:original.takeRoom,expectSession:original.session});
     stopAuto();undo={id,version:rc.revision,previous:rc.previous,takeRoom:original.takeRoom,session:original.session,handle:original.handle,market:original.market};await refresh();toast('Dir zugeordnet',true);
   }catch(e){
     if(e?.retry==='pruefung'&&current()){showWait(waiting);later()}
     else if(e?.retry==='auftrag'&&Number.isSafeInteger(e?.order)){stopAuto();/* Pruefer-P3: keine Waise */await refresh();if(await cancelOrder(e.order))toast('Auswahl abgebrochen. Nicht reserviert.')}
     else{stopAuto();await refresh();toast(typeof e?.zoe==='string'?e.zoe:'Änderung nicht bestätigt. Bitte Status prüfen.')}
   }finally{pendingAus()}
 };
 later();
 }
 function click(e){
 const b=e.target.closest('[data-a]');
 /* Pruefer-2 P3 (11fa54a): Doppeltipp auf "Bestaetigen" bricht die eigene Auswahl nicht ab */
 if(b?.dataset.a==='mine'){const did=b.closest('[data-id]')?.dataset.id;if(pending||(autoTake&&autoTake.id===did))return toast('Auswahl läuft bereits. Noch nicht reserviert.')}
 if(b?.dataset.a==='warn-ok'){const w=$('#take-warn');if(w){w.hidden=true;w.innerHTML=''}return}
 /* Hotfix 7.1.5 (Codex-P2): jede Entscheidung beendet ein automatisches Bestaetigen, auch waehrend eines Versuchs */
 /* Klickfenster: abgelaufenes "Bestätigen" vor stopAuto abfangen (bricht sonst einen laufenden Auftrag ab) */
 if(b?.dataset.a==='mine'){const did=b.closest('[data-id]')?.dataset.id,q=result?.items.find(i=>i.id===did);
  /* Oberchat 18:59: abgelaufene Pruefung vor stopAuto abweisen (gleiche Zeitquelle wie unten, scoutAbgelaufen) */
  if(q&&scoutAbgelaufen(q)){close();refresh(true);return toast('Prüfung abgelaufen. Daten werden neu geladen.')}
  const w=q&&takeShut(q);if(w)return toast(w)}
 if(b&&['off','mine','active','undo','global-active','confirm-off'].includes(b.dataset.a))stopAuto();
 /* ENTWURF 0088 (Pruefer-P2 7054c37): Abbrechen wirkt auch waehrend einer laufenden Abfrage */
 if(b?.dataset.a==='cancel-take'){stopAuto();return toast('Automatische Bestätigung abgebrochen.')}
 if(!b||pending)return;
 const a=b.dataset.a,id=b.closest('[data-id]')?.dataset.id,p=result?.items.find(i=>i.id===id);
 if(a==='cancel-take'){stopAuto();return toast('Automatische Bestätigung abgebrochen.')}
 if(a==='retry'&&!result){resetView();return refresh()}
 if(a==='reload'){if(!busy)refresh(true);return}/* 2212: sofort aktualisieren */
 if(a.startsWith('go-'))return go(a.slice(3));
 if(a==='market-DE'||a==='market-FR'){
   if(market===a.slice(-2))return;
   if(autoTake){stopAuto();toast('Markt gewechselt. Automatische Bestätigung beendet.')}
   market=a.slice(-2);
   if(!api.demo){try{window.sessionStorage.setItem('zoe:market',market)}catch{}}
   try{opts.onMarket?.(market)}catch{};
   return go(view)
 }/* ZOE-1.1 U6 + 1.3: veraltete Anfragen verwirft token in refresh() */
 /* Klickfenster: Ablauf der Pruefung ueber die Serverzeit, solange bekannt (nicht ueber die Browseruhr) */
 if((a==='profile'||a==='mine')&&p&&scoutAbgelaufen(p)){close();refresh(true);return toast('Prüfung abgelaufen. Daten werden neu geladen.')}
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
 if((a==='grid'||a==='list')&&result){layout=a;removeTiles();$('#results').innerHTML=listing();bindTiles();return}
 if(a==='own-now'||a==='own-all'){liveOnly=a==='own-now';offset=0}
 if(a==='watch'){if(api.demo){only=!only;offset=0}else return show(bar('Supporter · Markierungen und Filter')+supportSheet(result,only?'gift':support))}
 if(a.startsWith('sup-')){support=a.slice(4);only=false;offset=0;close()}
 if((a==='day'||a==='month')&&result){month=a==='month';$('#body').innerHTML=today();return}
 /* Update 7: Dashboard-Aktionen (nur lesen, kein Versand) */
 if(a==='fokus-done'&&result?.heute&&b.dataset.k){try{window.localStorage.setItem(doneKey(result.heute,b.dataset.k),'1')}catch{return toast('Nicht gespeichert (Browser-Speicher gesperrt).')}const m=$('#u7-more');if(m)moreOpen=m.open;$('#body').innerHTML=today();return toast('Für heute erledigt')}
 if(a==='anreize'){root.querySelector('#u7-anreize')?.scrollIntoView?.({behavior:'smooth',block:'start'});return}
 if(a==='leads'&&result)return openLeads();
 if((a==='leads-prev'||a==='leads-next')&&leadQ){leadQ={...leadQ,page:Math.max(0,leadQ.page+(a==='leads-next'?1:-1)),data:null};paintLeads();return loadLeads()}
 if(a==='lead'&&leadQ?.data){const l=leadQ.data.items[Number(b.dataset.k)];if(l){dialog.innerHTML=leadDetail(l);dialog.scrollTop=0}return}
 if(a==='leads-back'&&leadQ){dialog.innerHTML=leadsSheet();return}
 if(a==='notices'&&result)return show(noticesSheet());
 /* Hotfix 7.1.5: Kopf-Glocke oeffnet die Nachrichten (Daten aus dem Dashboard, sonst erst dorthin) */
 if(a==='bell'){if(result?.heute?.extras?.state==='ok')return show(noticesSheet());return go('today')}
 if(a==='abnormal'&&result)return show(abnormalSheet());
 if(a==='clear')return go(view);
 if(a==='prev'||a==='next'){offset+=a==='next'?limit:-limit;window.scrollTo(0,0)}
 if(a==='help')return show(bar('Design-Test')+`<p>Alle Profile, Bilder und LIVE-Werte sind Beispiele. Entscheidungen bleiben in diesem Browser.</p><p>Rot deaktiviert, Grün ordnet dir ein Profil zu. Prüfe den Ausschluss unter Masterliste mit „Import testen“.</p><p>50.000 simulierte Profile einschließlich der eigenen Creator, auf DE und FR verteilt. Kein Versand und keine Verbindung zu TikTok.</p>`);
 if(a==='menu'||a==='more'){
 /* ZOE-1.1 U2/U5: Navigation und Rückwege */
 show(bar('Menü')+line('go-today','LayoutDashboard','Dashboard','')+line('go-live','Radar','LIVE-Scouting','')+line('go-mine','Bookmark','Meine Auswahl','')+line('go-own','UsersRound','Meine Creator','Lives und Profile')+(pushVisible()?line('go-push','CalendarClock','Push-Planung','Deutschland · Mittwoch bis Sonntag'):'')+line('go-hidden','Eye','Für mich ausgeblendet',fmt(result?.counts?.hidden)+' Profile')+line('go-off','UserRoundMinus','Deaktiviert','Globale Ausschlüsse')+links.map(linkLine).join('')+(api.demo?line('help','Info','Design-Test','Beispieldaten'):''));
 return}
 if(a==='alerts'&&!result)return;
 if(a==='alerts')return show(bar('Supporter-Hinweise')+(api.demo?'<p>'+fmt(result.counts.watch)+' freie LIVE-Profile mit markierten Supportern in '+market+'.</p>'+btn('showwatch','Treffer ansehen','primary'):supporterPanel(result.alerts,market,stale||bgFailed||result.feedOK===false,result.alertState)));/* ZOE-Patch S3 */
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
 /* Klickfenster: nach Ruhezustand oder Tabwechsel sofort neu bewerten (kein Datenabruf) */
 window.addEventListener?.('focus',()=>checkTake(),{signal:bindings.signal});
 window.addEventListener?.('pageshow',()=>checkTake(),{signal:bindings.signal});
 if(typeof document!=='undefined'&&typeof document.addEventListener==='function')document.addEventListener('visibilitychange',()=>{if(document.visibilityState!=='hidden')checkTake()},{signal:bindings.signal});
 if(navURL)window.addEventListener('popstate',()=>{
   if(disposed)return;
   if(routeView()!==view)go(routeView(),false,false);
 },{signal:bindings.signal});
 const listen=(name,fn)=>root.addEventListener(name,fn,{signal:bindings.signal});
 listen('click',click);
 listen('input',e=>{if(e.target.id==='leadfind'&&leadQ){leadQ={...leadQ,search:e.target.value,page:0};clearTimeout(leadTimer);leadTimer=setTimeout(loadLeads,250);return}if(e.target.id==='find'){search=e.target.value;offset=0;clearTimeout(throttle);throttle=setTimeout(()=>refresh(true),160)}});
 listen('change',e=>{if(e.target.tagName==='SELECT'){order=e.target.value;offset=0;refresh()}});
 listen('submit',async e=>{e.preventDefault();
 /* ZOE 1.4: globales Deaktivieren (eigene Admin-Aktion), Fehlertext vom Server anzeigen */
 if(e.target.dataset.global==='deactivate'){stopAuto();if(pending)return;const id=e.target.dataset.id,p=result?.items.find(i=>i.id===id),reason=(e.target.querySelector('textarea')?.value||'').trim();if(!p||reason.length<3||reason.length>200){toast('Bitte eine Begründung mit 3 bis 200 Zeichen eingeben.');return}pending=true;try{await api.global({id:p.id,action:'deactivate',version:p.version,confirm:'GLOBAL:deactivate:'+p.id,reason});close();await refresh();toast('Global deaktiviert',false)}catch(err){close();await refresh();toast(typeof err?.zoe==='string'?err.zoe:'Nicht geändert. Bitte Status prüfen.')}finally{pendingAus()}return}
 const inputs=[...e.target.querySelectorAll('input')];try{await api.saveSlots(e.target.dataset.id,inputs.flatMap((f,i)=>f.value?[weekdays[i]+' '+f.value]:[]));close();await refresh();toast('Zeiten gespeichert')}catch{close();toast('Nicht gespeichert')}});
 dialog.addEventListener('cancel',e=>{e.preventDefault();close()});
 dialog.addEventListener('click',e=>{if(e.target===dialog&&e.clientX<dialog.getBoundingClientRect().left)close()});
 const reload=()=>{if(!pending)refresh(true)};/* ZOE-Patch P6: auch bei offenem Dialog/Suchfeld; Dialog bleibt offen */
 window.addEventListener('storage',reload);
 const unsubscribe=api.subscribe?.(reload);
 /* ZOE-1.5 M1: Menü und Kopf sofort, Daten folgen */
 header();$('#body').innerHTML='<p class="loading" role="status">Daten werden geladen …</p>';
 refresh();
 /* Codex B1-0845: beim letzten Schliessen nicht bestaetigter Abbruch -> jetzt sichtbar melden */
 try{if(!api.demo&&window.sessionStorage.getItem('zoe:abbruch-offen')){window.sessionStorage.removeItem('zoe:abbruch-offen');toast(CANCEL_UNCONFIRMED);showCancelWarn()}}catch{}
 return {refresh:reload,destroy(){disposed=true;stopAuto();bindings.abort();removeTiles();++token;close();clearTimeout(notice);clearTimeout(throttle);clearTimeout(leadTimer);++leadToken;clearInterval(staleTimer);unsubscribe?.();window.removeEventListener('storage',reload);brandCtl.dispose();root.innerHTML='';window.dispatchEvent(new Event('zoe:refresh-slot'));}};
}
window.ZoeUI={mount};
