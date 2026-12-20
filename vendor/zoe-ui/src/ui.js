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
   MC2 entfallen (ZOE 1.7): Backstage-Test nur noch ueber "Einbettung testen" im Profil (room-test). */
const fmt=n=>n==null?'–':Number(n).toLocaleString('de-DE');
const esc=x=>String(x??'').replace(/[<>"'&]/g,k=>({'<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;','&':'&amp;'}[k]));
const ic=(k,s=19)=>`<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${svgIcons[k]||''}</svg>`;
const icon=(a,k,title,cls='',size=19)=>`<button data-a="${a}" class="${cls}" title="${esc(title)}" aria-label="${esc(title)}">${ic(k,size)}</button>`;
const btn=(a,html,cls='')=>`<button data-a="${a}" class="${cls}">${html}</button>`;
const tag=(name,n)=>`<span>${name}</span><b class="num">${fmt(n)}</b>`;
const time=n=>n==null?'–':n<60?n+' min':Math.floor(n/60)+'h '+String(n%60).padStart(2,'0')+'m';
const stone=()=>'<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24"><path fill="#50D8FF" d="M1 9 6 3H18L23 9 12 22Z"/><path fill="#A4F5FF" d="M1 9H23L18 3H6Z"/><path fill="#459BF6" d="M1 9H7L12 22ZM23 9H17L12 22Z"/><path fill="#FBFFFF" d="M7 9 12 3 17 9Z"/></svg>';
const modes={live:'LIVE-Scouting',master:'Masterliste',mine:'Meine Auswahl',off:'Deaktiviert',hidden:'Für mich ausgeblendet'/* ZOE-1.1 U4 */,own:'Meine Creator',today:'Dashboard',push:'Push-Planung'};
function mount(el,api,opts={}){
 if(!api?.query||!api.decide)throw Error('ZOE adapter required');
 const root=el.shadowRoot||el.attachShadow({mode:'open'});
 root.innerHTML=`<style>${styles}</style><div class="shell"><aside></aside><div class="main"><header></header><div id="notice" role="note"></div><div id="stale" role="status"></div><section id="body"></section></div><nav></nav><dialog></dialog><div class="toast" role="status" hidden></div></div>`;
 const $=s=>root.querySelector(s), on=(x,v)=>x===v?'on':'';
 const shell=$('.shell'),dialog=$('dialog');
 if(api.demo&&opts.portraits)shell.style.setProperty('--sheet','url("'+new URL(opts.portraits,document.baseURI).href+'")');
 let removeTiles=()=>{},disposed=false;
 let view=Object.hasOwn(modes,opts.start)?opts.start:'live',market=opts.market==='FR'?'FR':'DE',order='diamonds',only=false,offset=0,search='',layout='grid',result,token=0,undo,notice,throttle,month=false,pending=false,slotMap={},cleanVideo,lastOk=0,stale=false,bgFailed=false,support='all';/* ZOE-Patch P6, S1 */
 if(!api.demo){
   try{const saved=window.sessionStorage.getItem('zoe:market');if(saved==='FR'||saved==='DE')market=saved}catch{}
 }
 /* ZOE-1.1 U1/U2: Land und Modus sofort setzen, noch bevor Inhalte gezeichnet werden */
 const brandCtl=bindBrand(shell,market);
 const inboxByMarket = new Map();
 /* ZOE-1.1 U5: nur Pfade der eigenen Herkunft */
 const links=Array.isArray(opts.links)?opts.links.filter(l=>l&&typeof l.href==='string'&&/^\/(?!\/)[A-Za-z0-9._\/?=&-]*$/.test(l.href)&&typeof l.label==='string').slice(0,4):[];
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
   if(stale||count==null)return 'LIVE-Stand unklar';
   if(count===0)return 'Gerade niemand live';
   if(!search&&(view==='today'||liveOnly)&&count!==result.total)
     return fmt(result.total)+' von '+fmt(count)+' LIVE-Profilen verfügbar';
   return fmt(count)+' gerade live';
 }
 function toast(msg,allow=false){if(disposed)return;clearTimeout(notice);let t=$('.toast');t.hidden=false;t.innerHTML=esc(msg)+(allow?btn('undo','Rückgängig'):'');notice=setTimeout(()=>t.hidden=true,5200)}
 let cancelTake=null,invitation='all';
 function close(){cancelTake?.();if(dialog.open)dialog.close();cleanVideo?.();cleanVideo=null;dialog.innerHTML=''}
 function show(html,cl=''){
 close();dialog.className=cl;dialog.innerHTML=html;dialog.showModal();dialog.scrollTop=0;
 }
 const bar=t=>`<div class="modalbar"><h2>${t}</h2>${icon('close','X','Schließen','square')}</div>`;
 function header(){
 /* ZOE-1.5 M1: Kopf und Menü auch ohne Daten (vor dem ersten Abruf, bei Ausfall) */
 const c=result?.counts||{};
 const nav=(v,k,t,n)=>btn('go-'+v,ic(k,20)+t+(n?'<b class="num">'+fmt(n)+'</b>':''),'navitem '+on(view,v));
 /* ZOE-1.1 U1/U5: Seitenleiste mit Originalmarke, Rückwege statt zweiter Leiste */
 $('aside').innerHTML=brand()+`<div class="navset">${nav('today','LayoutDashboard','Dashboard')}${nav('own','UsersRound','Meine Creator')}${(pushVisible()?nav('push','CalendarClock','Push-Planung'):'')}</div><small>RECRUITING</small><div class="navset">${nav('live','Radar','LIVE-Scouting',c.live)}${nav('mine','Bookmark','Meine Auswahl',c.mine)}${nav('master','ListChecks','Masterliste')}${btn('inbox12',ic('Inbox',20)+'Inbox','navitem')}${nav('off','UserRoundMinus','Deaktiviert',c.off)}${nav('hidden','Eye','Ausgeblendet',c.hidden)}${btn('more',ic('Menu',20)+'Menü','navitem')}</div>${links.length?'<small>WEITERE</small><div class="navset">'+links.map(l=>`<a class="navitem" href="${esc(l.href)}">${ic(l.icon||'ChevronLeft',20)}${esc(l.label)}</a>`).join('')+'</div>':''}<div class="account"><b>N</b><div><strong>Nesip</strong><small>Administrator</small></div></div>`;
 /* ZOE-1.1: EINE kompakte Kopfzeile (Marke, Land, Glocke). Die Marke steht mobil hier, am Desktop in der Seitenleiste. */
 $('header').innerHTML=`${icon('more','Menu','Menü öffnen','menu-open',22)}${brand()}<div class="crumb">${['today','own','push'].includes(view)?'Agentur':'Recruiting'} ${ic('ChevronRight',15)} <strong>${modes[view]}</strong></div><div class="right">${api.demo?btn('help','Demo','demo'):''}${marketSwitch(market)/* ZOE-1.5: Flaggen statt DE/FR-Text */}${appearanceButton()}${icon('alerts','Bell','Supporter-Hinweise','bell '+(c.watch?'dot':''),21)}</div>`;
 brandCtl.update(market);
 const bell=$('header .bell');
 if(bell)bell.disabled=!result;
 $('nav').innerHTML=[['today','LayoutDashboard','Dashboard'],['live','Radar','Scouting'],['mine','Bookmark','Auswahl'],['master','ListChecks','Liste'],['more','Menu','Mehr']].map(([v,k,t])=>btn(v==='more'?'more':'go-'+v,ic(k,22)+t,on(view,v)||v==='more'&&['push','own','off','hidden'].includes(view)?'on':'')).join('');
 }
 function decisions(p,wide=false){
 if(p.own||!p.id)return '';
 const off=p.status==='off',mine=p.status==='mine',id=esc(p.id);
 /* ZOE-1.1 U4: persönlich ausgeblendet → nur persönlich wieder einblenden */
 if(mine&&!p.hidden)return '<div data-id="'+id+'">'+btn('active',ic('RotateCcw',16)+'Freigeben','restore')+'</div>';
 if(p.hidden)return btn('active',ic('RotateCcw',16)+'Wieder einblenden','restore');
 /* ZOE-1.1 U4 (Codex P1): globaler Ausschluss nur mit ausdrücklicher Bestätigung aufheben */
 if(off)return btn('confirm-active',ic('RotateCcw',16)+'Global aktivieren …','restore');
 /* ZOE-1.1 U4: von jemand anderem reserviert → keine Aktion, nur Hinweis */
 if(p.status==='taken')return '<div class="blocked">Reserviert</div>';
 /* ZOE-1.1 U4: Rot blendet nur für mich aus (keine globale Deaktivierung) */
 return `<div class="decisions ${wide?'wide':''}" data-id="${id}"><button data-a="off" class="no" aria-label="@${esc(p.handle)} für mich ausblenden" title="Für mich ausblenden">${ic('X',21)}<span>Ausblenden</span></button>${wide?'':icon('profile','Info','Profil von @'+p.handle,'info',19)}${mine||p.eligible==='free'?`<button data-a="${mine?'active':'mine'}" class="yes" title="${mine?'Freigeben':'Mir zuordnen'}" aria-label="@${esc(p.handle)} ${mine?'freigeben':'mir zuordnen'}">${ic(mine?'RotateCcw':'Check',21)}<span>${mine?'Zurück':'Zu mir'}</span></button>`:'<div class="blocked">Prüfung offen</div>'}</div>`;
 }
 const watch=p=>p.watch?`<span class="watch">${ic('Star',14)} ${esc(p.watch)}</span>`:'';
 function liveURL(p){
   if(api.demo||stale||bgFailed||(p.own?result.teamOK===false:result.feedOK===false||result.sourceOK===false))return '';
   /* ZOE 1.7 + 1.6 zusammengefuehrt (Agent 04): EIN Linkweg. Quelle = serverseitig gebauter
      p.liveUrl (tiktokLiveUrl), hier nur die Sperrregeln aus 1.7 und der Abgleich mit dem Handle. */
   return directLiveURL(p,market);
 }
 function testURL(p){return opts.roomTest===true?roomTestURL(p,liveURL(p)):''}
 function scoutUnavailable(){return stale||bgFailed||result?.feedOK===false||result?.sourceOK===false}
 function scoutStatus(){
   const a=result.scoutInfo,c=result.diagnose?.coverage;
   const percentage=(n,d)=>d>0&&n>=0&&n<=d?(100*n/d).toLocaleString('de-DE',{maximumFractionDigits:2})+' %':'–';
   const scope=a?'Raumstatus für '+percentage(a.checked,a.active)+' der aktiven Kandidaten. LIVE vor der Prüfung.':
     'Stichprobe · '+percentage(c?.seenToday,c?.masterTotal)+' seit Tagesbeginn, höchstens 6 Stunden.';
   const updated=c?.masterAt?' Masterliste vom '+new Date(c.masterAt).toLocaleString('de-DE',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Berlin'})+' Uhr.':'';
   const facts=a?[['Masterliste',c?.masterTotal],['Aktiv im Abgleich',a.active],['Mit Raumstatus',a.checked],['Unbekannt',a.unknown],['LIVE gesichtet',a.live]]:
    [['Masterliste',c?.masterTotal],['Gesichtet · bis 6 h',c?.seenToday],['Frisch geprüft',c?.checkedFresh]];
   return '<div class="scope">'+facts.map(([k,n])=>'<div><small>'+esc(k)+'</small><strong>'+fmt(n??null)+'</strong></div>').join('')+
    icon('retry','RefreshCw','Jetzt aktualisieren','square')+'</div><small class="scope-note">'+
    (scoutUnavailable()?'Quelle unklar. Die letzte Sichtung belegt keinen aktuellen Stream.':esc(scope))+esc(updated)+'</small>';
 }
 function inviteTag(p){
   if(p.own||p.eligible!=='free'||scoutUnavailable())return '';
   const premium=p.invitation==='premium', txt=premium?'Premium':p.invitation==='regular'?'Regulär':'Typ unbekannt';
   return '<span class="invite-tag'+(premium?' premium':'')+'">'+txt+'</span>';
 }
 function tile(p){
 return `<article data-id="${esc(p.id)}"><button class="cover" data-a="profile" aria-label="Details @${esc(p.handle)}">${photo(p)}<span class="preview"></span><div class="shade"></div>${api.demo||!p.avatar?'':'<span class="missing">Profilbild</span>'}<div class="badges"><span class="live">${stale?'unklar':'<i></i>LIVE'}</span><span class="viewer">${ic('Eye',15)}${fmt(p.eyes)}</span></div><div class="cardtext">${inviteTag(p)}${watch(p)}<strong>@${esc(p.handle)}</strong><div class="facts">${stone()}${fmt(p.diamonds)}<em></em>${ic('Clock3',15)}${time(p.minutes)}</div></div></button>${decisions(p)}${/* ZOE 1.6: neuer Tab, Scroll und Filter bleiben hier erhalten; Einbetten blockiert */liveURL(p)?`<a class="ttlink" href="${esc(liveURL(p))}" target="_blank" rel="noopener noreferrer">LIVE auf TikTok öffnen · extern ${ic('ExternalLink',14)}</a>${view==='live'?btn('side-live','Im Nebenfenster','side-live'):''}`:''}</article>`;
 }
 function row(p,compact=false){
 return `<div class="row" data-id="${esc(p.id)}"><button class="person" data-a="profile">${avatar(p)}<div><strong>@${esc(p.handle)}</strong>${inviteTag(p)}<small class="${cls(p)}">${p.live?(stale?'LIVE unklar · ':'<i class="red"></i>LIVE · '):''}${label(p)}${p.live?' · '+time(p.minutes):''}</small></div></button>${p.live?`<span class="stat">${stone()}${fmt(p.diamonds)}</span>`:''}${!compact&&!p.own?decisions(p):icon('profile','ChevronRight','Profil')}</div>`
 }
 function head(extra=''){
 return `<div class="heading"><h1>${modes[view]}</h1>${extra}</div>`;
 }
 function tools(){
 const c=result.counts;
 return `<div class="tools"><label class="search">${ic('Search')}<input id="find" type="search" autocomplete="off" placeholder="Creator suchen" aria-label="Creator suchen" value="${esc(search)}"></label>${['live','master','own'].includes(view)?btn('watch',watchInner(),'filter '+(only||support!=='all'?'chosen':'')):''}<div class="grow"></div><label class="sort">${ic('ArrowDownWideNarrow',18)}<select aria-label="Sortieren">${Object.entries({diamonds:'Diamanten',eyes:'Zuschauer',minutes:'Dauer',name:'Name A–Z'}).map(([v,k])=>`<option value="${v}" ${order===v?'selected':''}>${k}</option>`).join('')}</select>${ic('ChevronDown',15)}</label>${['live','own'].includes(view)?'<div class="switch">'+icon('grid','LayoutGrid','Kacheln',on(layout,'grid'))+icon('list','List','Listenansicht',on(layout,'list'))+'</div>':''}</div>`;
 }
 const watchInner=()=>ic('Star',17)+'Supporter'+(result.counts.watch?'<b>'+fmt(result.counts.watch)+'</b>':'');
 /* ZOE-Patch P5: Kopfbereich getrennt von Suchfeld/Werkzeugen, damit der stille Refresh ihn erneuern kann */
 function page(){return `<div id="top">${top()}</div>`+tools()+`<div id="results"></div>`}
 function top(){
 const c=result.counts,live=view==='live',master=view==='master';
 let extras=live?((stale||scoutUnavailable()||c.live==null)?'<span class="pill">Stand unklar</span>':`<span class="pill"><i class="red"></i>${fmt(c.live)} frei</span>`)/* ZOE-Patch P1/P6 */:master&&api.demo?btn('reimport',ic('RefreshCw',15)+'Import testen','filter'):'';
 return head(extras)+`<div class="sub">${/* ZOE-1.1: c.master ist KEINE Masterlisten-Groesse, sondern Masterprofile, die im 6-h-Fenster in Raeumen gesichtet wurden ("52") */''}${live?'Geprüft und frei · '+market:master?'Master-Kandidaten im Datenstand (Räume der letzten 6 h und Entscheidungen) · '+fmt(c.master):view==='mine'?'Nur deine Reservierungen':view==='off'?'Globale Ausschlüsse (alter roter Knopf), bleiben bis zum bestätigten Aktivieren.':view==='hidden'?'Nur für dich ausgeblendet. Alle anderen sehen diese Profile weiter.':ownStatus()}${live||view==='own'?' · '+esc(result.summary.asOf):''}</div>`+
 (live&&!api.demo?scoutStatus()+'<div class="tabs invite-filter" role="group" aria-label="Einladungsart">'+
    [['all','Alle'],['regular','Regulär'],['premium','Premium']].map(([key,title])=>btn('type-'+key,title,on(invitation,key))).join('')+'</div>':'')+
 (view==='own'&&!api.demo?'<div class="tabs">'+btn('own-now','Jetzt LIVE',liveOnly?'on':'')+btn('own-all','Alle Creator',liveOnly?'':'on')+'</div>':'')+
 (master||view==='off'||view==='hidden'?`<div class="tabs">${btn('go-master',tag('Kandidaten',c.master),on(view,'master'))}${btn('go-hidden',tag('Ausgeblendet',c.hidden),on(view,'hidden'))}${btn('go-off',tag('Global aus',c.off),on(view,'off'))}</div>`:'');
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
 if(profile)players.set(target,api.attachTile(target,profile));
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
 const {total,items}=result;
 if(view==='live'&&scoutUnavailable())return '<div class="empty"><strong>LIVE-Stand unklar</strong><p>Die Quelle fehlt oder ist veraltet. Es werden keine veralteten Profile angeboten.</p>'+btn('retry','Aktualisieren','primary')+'</div>';
 /* ZOE-Patch MC1: Meine Creator → Jetzt LIVE als Tabelle mit Listenzustand */
 if(view==='own'&&liveOnly&&!api.demo&&!search&&result.ownList)return ownTable(result);
 if(!total&&view==='live'&&invitation!=='all')return '<div class="empty"><strong>Keine passenden LIVEs</strong>'+btn('type-all','Alle Einladungsarten','primary')+'</div>';
 if(!total&&view==='own'&&!search)return '<div class="empty"><strong>'+ownStatus()+'</strong>'+btn(liveOnly?'own-all':'retry',liveOnly?'Alle Creator':'Aktualisieren','primary')+'</div>';
 if(!total)return `<div class="empty">${ic('Inbox',32)}<strong>${search||only||support!=='all'?'Keine Treffer':view==='off'?'Keine deaktivierten Profile':view==='hidden'?'Nichts für dich ausgeblendet':view==='mine'?'Deine Auswahl ist leer':view==='live'?'Gerade keine bestätigten Lives':'Keine Profile'}</strong>${/* ZOE 1.4: Grund vom Server (ABNAHME_SCOUT_0003), escaped */view==='live'&&!search&&!only&&support==='all'&&result.emptyText?'<p>'+esc(result.emptyText)+'</p>':''}${btn(search||only||support!=='all'?'clear':'go-'+(view==='live'?'master':'live'),search||only||support!=='all'?'Filter löschen':view==='live'?'Masterliste öffnen':'Zum Scouting','primary')}</div>`;
 let grid=layout==='grid'&&(view==='live'||view==='own');
 let data=view==='live'?items.filter(p=>p.live===true&&p.eligible==='free'&&!p.own&&!p.hidden&&p.status==='active'&&p.market===market):grid?items.filter(p=>p.live):items;

 if(view==='live'&&!data.length&&total<=limit)return '<p>Gerade keine bestätigten freien LIVEs.</p>';
 return `<div class="${grid?'grid':'rows'}">${data.map(p=>grid?tile(p):row(p)).join('')}</div>`+(grid&&view==='own'&&items.some(p=>!p.live)?`<h2>Weitere Creator</h2><div class="rows">${items.filter(p=>!p.live).map(p=>row(p)).join('')}</div>`:'')+(total>items.length?`<div class="pages">${offset?icon('prev','ChevronLeft','Zurück','square'):''}${fmt(offset+1)}–${fmt(offset+items.length)} von ${fmt(total)}${offset+limit<total?icon('next','ChevronRight','Weiter','square'):''}</div>`:'');
 }
 function profile(p){
 let stats=[['Diamanten',fmt(p.live?p.diamonds:null)],['Dauer',p.live?time(p.minutes):'–'],['Zuschauer',fmt(p.live?p.eyes:null)],['Aufrufe',fmt(p.live?p.views:null)],['Likes',fmt(p.live?p.likes:null)],['Liga',esc(p.league||'–')]];
 show(`<div data-id="${esc(p.id)}">${bar('Creator-Profil')}<div class="bigperson">${avatar(p)}<div><h2>@${esc(p.handle)}</h2><small>${p.market==='FR'?'Frankreich':'Deutschland'} · ${label(p)} ${p.live?'· LIVE':''}</small></div></div>
 ${p.live?`<div id="preview"></div>${api.demo?'<small>Beispielprofil · simulierte LIVE-Daten</small>':(liveURL(p)?`<a href="${esc(liveURL(p))}" target="_blank" rel="noopener noreferrer" title="Externe Seite (TikTok), kein Video im Portal">LIVE auf TikTok öffnen · extern ${ic('ExternalLink',16)}</a>`:'<small>Kein gültiger TikTok-Link (Handle ungeprüft oder Stand unklar).</small>')+(testURL(p)?btn('room-test','Einbettung testen','restore'):'')}`:''}
 ${!p.own&&p.eligible==='free'&&!scoutUnavailable()?'<div class="invite-info"><span>Einladungsart</span>'+inviteTag(p)+'</div><small>'+(p.eligibilityAt?'Einladbarkeit geprüft um '+esc(new Date(p.eligibilityAt).toLocaleTimeString('de-DE',{timeZone:'Europe/Berlin'}))+' Uhr. ':'')+'„Zu mir“ löst eine Abschlussprüfung aus.</small>':''}
 <div class="stats">${stats.map(([txt,val])=>`<div><small>${txt}</small><strong>${val}</strong></div>`).join('')}</div>
 ${p.watch?`<div class="highlight">${ic('Star')}<div><strong>${esc(p.watch)}</strong><small>${p.gift?esc(p.gift.name)+' · '+fmt(p.gift.amount)+' '+esc(p.gift.unit):'Markierter Supporter · Geschenk unbestätigt'}</small></div></div>`:''}
 ${api.demo?'':supportBlock(p,result?.supportState)}
 ${/* ZOE 1.5 (03/09): Profilindex eigener Creator aus creator-detail.js, sonst bisherige Historie */p.sightings?'<h3>Weitere Räume · letzte 6 Stunden</h3>'+(p.sightings.length?p.sightings.map(h=>'<div class="history"><span>'+esc(new Date(h.at).toLocaleString('de-DE',{timeZone:'Europe/Berlin',dateStyle:'short',timeStyle:'short'}))+'</span><b>'+stone()+fmt(h.diamonds)+'</b></div>').join(''):'<small>Keine weitere Sichtung im Datenstand.</small>'):p.detail?creatorDetailPanel(p.detail):`<h3>Letzte Lives</h3><small>${fmt(p.sessions)} Streams an ${fmt(p.days)} Tagen · letzte 30 Tage</small>
 ${(p.history||[]).map(h=>`<div class="history"><span>${esc(h.date)}</span><span>${time(h.minutes)}</span><b>${stone()}${fmt(h.diamonds)}</b></div>`).join('')}`}
 ${!p.own?`<div class="foot">${decisions(p,true)}${/* ZOE 1.4: globales Deaktivieren nur in der Masterliste, eigene Admin-Aktion mit Begründung */view==='master'&&api.global&&p.status==='active'&&!p.hidden?btn('confirm-off',ic('X',16)+'Global deaktivieren …','restore'):''}<small>${p.status==='off'?'Globaler Ausschluss. Nur manuelles Aktivieren hebt ihn auf.':p.status==='taken'?'Von jemand anderem reserviert.':'„Ausblenden“ gilt nur für dich. Alle anderen sehen das Profil weiter. „Zu mir“ reserviert es für dich allein.'}</small></div>`:''}</div>`);
 if(p.live&&api.attachPreview)cleanVideo=api.attachPreview($('#preview'),p);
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
 /* ZOE-1.6.3 H1: Aura-Historie. Nur Belegtes: Vergleich gleicher Wochentage bis zur gleichen Uhrzeit,
    Korridor, stärkste Stunde. Zu wenig Historie wird genannt, keine Chancen in Prozent. Mobil aufklappbar. */
 function histBlock(h){
 if(!h)return '';
 const c=h.compare,hr=h.hour,n=v=>v==null?'–':Number(v).toLocaleString('de-DE');
 const head=c.ok?`${esc(c.weekday)} bis ${esc(c.untilLocal)} · ${c.pct==null?'–':(c.pct>0?'+':'')+c.pct.toLocaleString('de-DE')+' %'} zum Schnitt`:esc(c.reason||'Kein Vergleich');
 const rows=c.ok?`<div class="pots" role="table" aria-label="Vergleich gleicher Wochentage"><div class="pothead" role="row"><span role="columnheader">Tag</span><span role="columnheader">Stand</span><span role="columnheader">Uhrzeit</span></div>${c.samples.map(x=>`<div role="row"><span role="cell">${esc(x.day)}</span><span role="cell">${c.approx?'≈ ':''}${n(x.value)}</span><span role="cell" class="prog">${esc(x.at)}</span></div>`).join('')}<div role="row" class="potsum"><span role="cell">Korridor</span><span role="cell">${n(c.min)} – ${n(c.max)}</span><span role="cell" class="prog">Ø ${n(c.avg)}</span></div></div>`:'';
 const best=hr.ok?`Stärkste Stunde heute: ${esc(hr.from)}–${esc(hr.at)} · ${hr.approx?'≈ ':''}+${n(hr.gain)} Diamanten`:'Stärkste Stunde heute: '+esc(hr.reason||'–');
 return `<details class="hist"><summary><span>Vergleich und Verlauf <em class="kind k-bezug">Vergleich</em></span><small>${head}</small></summary>
 ${rows}<small class="why">${best}</small>
 <small class="why">Tagesgrenze laut Backstage ${c.dayStart?esc(berlin(c.dayStart)):'–'} · Messzeit ${c.measuredAt?esc(berlin(c.measuredAt)):'–'} · ${c.samples.length} frühere ${esc(c.weekday)}e mit Stand bis zur gleichen Uhrzeit${c.approx?' · Werte laut Karte gerundet':''}. Eigene Auswertung der gespeicherten Stände, keine Prognose.</small></details>`
 }
 function stageBlock(st){
 if(!st)return '';
 const n=v=>v==null?'–':Number(v).toLocaleString('de-DE');
 if(!st.ok)return `<div class="srcline">Nächste Anreizstufe: – · ${esc(st.reason||'')}</div>`;
 return `<div class="section"><h2>Inkrementeller Anreiz</h2></div><div class="tiles">
 <div class="tile"><small>Erreicht</small><strong>${st.reached?esc(st.reached.label):'–'}</strong><span class="tags"><em class="kind k-bezug">Eigene Berechnung</em></span><small class="why">${st.reached?'ab '+st.reached.rate+' % des Bezugswerts':'unter 70 % des Bezugswerts'}</small></div>
 <div class="tile"><small>Bis nächste Stufe</small><strong>${st.next?n(st.next.gap):'–'}</strong><span class="tags"><em class="kind k-bezug">Eigene Berechnung</em></span><small class="why">${st.next?esc(st.next.label)+' bei '+st.next.rate+' % = '+n(st.next.threshold)+' Diamanten':'höchste Stufe erreicht'}</small></div>
 </div><small class="why">Bezugswert ${esc(st.month)}: ${n(st.reference)} Diamanten. ${esc(st.source)}. Keine Backstage-Prognose.</small>`
 }
 function dayBoard(b){
 const d=b.day,M=d.metrics,dia=pick(M,'diamonds'),hr=pick(M,'hour');
 return `<div class="hero"><span>${stone()} Diamanten heute <em class="kind k-ist">Ist</em>${dia&&dia.state==='rounded'?'<em class="kind k-round">gerundet</em>':''}</span><strong>${mval(dia)}</strong><span>Letzte Stunde · ${mval(hr)}${hr&&hr.note?' · '+esc(hr.note):''}</span></div>
 ${srcLine(d,'Backstage Tageskarte '+b.market)}
 <div class="tiles">${['diamondsYesterday','active','activeYesterday','newCreators','goLive','validGoLive','validActive','liveNow','total'].map(k=>mtile(pick(M,k))).join('')}</div>
 ${histBlock(result.summary.history)}`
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
 <small class="why">Ist und Prognose kommen beide aus Backstage. Die Prognose ist die Hochrechnung von Backstage bis Monatsende, kein erreichter Wert. Vormonat = gleicher Zeitraum im Vormonat.</small>
 ${stageBlock(result.summary.history?.stage)}`
 }
 /* ZOE-1.4 D2: unvollständige oder unklare LIVE-Liste ehrlich anzeigen */
 function liveHint(b){const l=b&&pick(b.day.metrics,'liveNow');return l&&l.note&&/geladen|unklar|nicht lesbar/.test(l.note)?`<div class="srcline old">${esc(l.note)}</div>`:''}
 function today(){
 const s=result.summary,b=s.board;
 const left=b?(month?monthBoard(b):dayBoard(b)):`<div class="hero"><span>${stone()} Diamanten ${month?'im Monat':'heute'}</span><strong>${fmt(month?s.month:s.today)}</strong><span>${month?'Bonus bisher · '+(s.bonus==null?'–':fmt(s.bonus)+' $'):'Letzte Stunde · '+(s.growth==null?'–':'+'+fmt(s.growth))}</span></div>
 <div class="kpis"><div><small>${month?'Prognose':'Gestern'}</small><strong>${month?(s.forecast==null?'–':fmt(s.forecast)+' $'):fmt(s.yesterday)}</strong></div><div><small>Aktiv</small><strong>${fmt(s.active)}</strong></div><div><small>Gültig live</small><strong>${s.rate==null?'–':fmt(s.rate)+' %'}</strong></div><div><small>Jetzt live</small><strong>${fmt(stale?null:result.counts.own)}</strong></div></div>`;
 return head('<div class="switch">'+btn('day','Tag',month?'':'on')+btn('month','Monat',month?'on':'')+'</div>')+`<div class="sub">${market} · ${esc(s.asOf)}</div>
 <div class="day">
 <div class="daycol">${left}
 <div class="section"><h2>Heute im Fokus</h2></div><div class="rows">${(pushVisible()?line('go-push','CalendarClock','Push-Zeiten anfragen','Mittwoch bis Sonntag'):'')}${line('go-live','Radar','Scouting öffnen',(scoutUnavailable()||result.counts.live==null)?'Stand unklar':fmt(result.counts.live)+' freie LIVE-Profile')}${line('showwatch','Gift','Markierte Supporter',fmt(result.counts.watch)+' Hinweise im Scouting')}${line('go-mine','Bookmark','Meine Auswahl',fmt(result.counts.mine)+' zugeordnet')}</div>
 </div>
 <div class="daycol"><div class="section"><h2><button type="button" data-a="go-own">Jetzt LIVE</button></h2>${btn('go-own','Alle ansehen','link')}</div>${liveHint(b)}<div class="rows">${result.items.slice(0,6).map(p=>row(p,true)).join('')||'<p>'+ownStatus()+'</p>'}</div></div>
 </div>`
 }/* ZOE-1.1 U3 + ZOE-1.4 D1: Tageszahlen + Fokus links, Jetzt live rechts; "Stand fehlt" ≠ "Niemand live" */
 function push(){
 if(!api.readSlots||!api.saveSlots)return head()+'<p>Die Push-Planung ist noch nicht angebunden.</p>';
 return head()+`<div class="sub">Mittwoch bis Sonntag · lokale Zeit · Entwurf</div><div class="rows">${line('request','MessageSquareText','Zeiten anfragen','Erinnerung für Samstag kopieren')}${line('plan','CalendarClock','Plan für Yang','Aus eingetragenen Zeiten erstellen')}</div><h2>Rückmeldungen</h2><div class="rows">${result.items.map(p=>`<div data-id="${esc(p.id)}">${line('edit','Clock3','@'+esc(p.handle),esc(slotMap[p.id]?.join(' · ')||'Zeiten eintragen'))}</div>`).join('')}</div>`
 }
 const weekdays=['Mi','Do','Fr','Sa','So'];
 function edit(p){
 show(bar('@'+esc(p.handle))+'<p>Pro Tag eine Startzeit für die kommende Push-Woche.</p><form data-id="'+esc(p.id)+'">'+weekdays.map(d=>`<label class="slot">${d}<input aria-label="${d}" type="time" value="${esc(slotMap[p.id]?.find(s=>s.startsWith(d))?.slice(3)||'')}"></label>`).join('')+'<button class="primary" type="submit">Entwurf speichern</button></form>');
 }
 function textSheet(title,str){show(bar(title)+'<textarea readonly>'+esc(str)+'</textarea>'+btn('copy',ic('Copy',17)+'Text kopieren','primary'))}
 async function refresh(quiet=false){
 if(disposed)return;
 const now=++token;
 try{
 // Der Server filtert die eigene LIVE-Liste vor der Seiteneinteilung.
 const source=view==='own'&&liveOnly?'today':view;
 const res=await api.query({view:source,market,search,order,only,support,invitation,offset,limit});
 if(token!==now)return;
 if(res.total<=offset&&offset){offset=Math.floor(Math.max(0,res.total-1)/limit)*limit;return refresh()}
 if(view==='push'&&api.readSlots){
 const slots=await Promise.all(res.items.map(async p=>[p.id,await api.readSlots(p.id)]));
 if(token!==now)return;slotMap=Object.fromEntries(slots)
 }
 const dialogId=dialog.open&&dialog.querySelector('[data-id]')?.dataset.id;
 const prior=dialogId&&result?.items.find(i=>i.id===dialogId);
 result=res;
 lastOk=Date.now();stale=false;bgFailed=false;/* Codex P2 (Abgleich 1.7): vor dem Profil-Neuaufbau */
 if(prior){
   const next=res.items.find(i=>i.id===dialogId);
   if(!next||['session','scoutSession','live','version','eligible','status','hidden','market','handle','own','backstageRoomId'].some(k=>next[k]!==prior[k])){
     close();toast('LIVE oder Verfügbarkeit geändert. Bitte Profil neu öffnen.')
   }else if(dialog.className==='room-test-dialog'){
     if(!testURL(next))close();
   }else if(dialog.querySelector('.bigperson')&&!api.demo){
     const y=dialog.scrollTop;profile(next);dialog.scrollTop=y
   }
 }
 paint(quiet);
 }catch(e){if(token!==now)return;
 /* ZOE-Patch P6: misslungener Hintergrund-Refresh laesst den letzten Stand stehen und meldet es */
 if(quiet&&result){if(dialog.className==='room-test-dialog')close();bgFailed=true;
   /* Codex P2 (Abgleich 1.7): offenes Profil ohne veralteten LIVE-Link neu zeichnen */
   const oid=dialog.open&&dialog.querySelector('.bigperson')&&!api.demo&&dialog.querySelector('[data-id]')?.dataset.id;
   const op=oid&&result.items.find(i=>i.id===oid);if(op){const y=dialog.scrollTop;profile(op);dialog.scrollTop=y}
   checkStale(true);return}
 resetView();$('#body').innerHTML='<p>'+(typeof e?.zoe==='string'?esc(e.zoe):'Daten konnten nicht geladen werden.')+'</p>'+btn('retry','Erneut versuchen','primary')}/* ZOE-Patch P4 */
 }
 function paint(quiet){
 if(disposed||!result)return;
 removeTiles();header();
  const message=typeof result.notice==='string'?esc(result.notice):'';
  /* B3: lange Diagnose bleibt einklappbar, jetzt innerhalb von "Datenquelle und Abdeckung" */
  const more=typeof result.noticeMore==='string'&&result.noticeMore?`<details class="more-notice"><summary>Diagnose anzeigen</summary>${esc(result.noticeMore)}</details>`:'';
  const expanded=$('#notice').querySelector?.('details')?.open;/* auch ohne vollstaendiges DOM (Tests, alte Browser) */
  $('#notice').innerHTML=message&&['live','master','mine','off','hidden'].includes(view)?
   '<details'+(expanded?' open':'')+'><summary>Datenquelle und Abdeckung · '+market+'</summary>'+message+more+'</details>':message+more;
 /* ZOE-Patch P6: Alter des Stands sichtbar */
 $('#stale').innerHTML=stale||bgFailed?esc((stale?'Stand veraltet · zuletzt ':'Aktualisierung fehlgeschlagen · Stand ')+hhmm(lastOk)+(stale?' · LIVE-Angaben unklar':'')):'';
 shell.classList.toggle('stale',stale);
 const body=$('#body');
 if(view==='today')body.innerHTML=today();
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
 const staleTimer=setInterval(()=>checkStale(),15000);
 function resetView(){
 removeTiles();close();result=null;undo=undefined;clearTimeout(notice);$('.toast').hidden=true;
 stale=false;bgFailed=false;$('#notice').innerHTML='';$('#stale').innerHTML='';shell.classList.remove('stale');
 $('#body').innerHTML='<p role="status">Daten werden geladen …</p>';header()
 }
 function go(v,watch=false){
 if(v==='push'&&!api.demo){
   if(market!=='DE')return toast('Push-Zeiten sind nur für Deutschland verfügbar.');
   return window.location.assign('/portal/admin/planung');
 }
 if(v==='own'&&view!=='own')liveOnly=!api.demo;
 clearTimeout(throttle);view=v;offset=0;invitation='all';only=false;support='all';search='';month=false;order='diamonds';resetView();if(watch){if(api.demo)only=true;else support='gift'}window.scrollTo(0,0);return refresh()}
 // Only a typed pre-commit verification response permits another attempt.
 // Never retry a network failure or a write with unknown outcome.
 async function commitChoice(p,state,confirm){
   const request={id:p.id,state,version:p.version,...(confirm?{confirm}:{}),...(state==='mine'&&p.scoutSession?{scoutSession:p.scoutSession}:{})};
   const country=market;let ticket;
   for(let i=0;;i++){
     try{return await api.decide(request,ticket)}
     catch(e){
       if(!e?.retryCheck||!request.scoutSession||i>=8||disposed||document.hidden||country!==market||scoutUnavailable())throw e;
       ticket=e.ticket??ticket;if(!ticket)throw e;
       show(bar('Verfügbarkeit prüfen')+'<p role="status">@'+esc(p.handle)+' wird nach Bestätigung automatisch für dich reserviert.</p>'+btn('abort-take','Abbrechen','restore'),'take-wait');
       const proceed=await new Promise(resolve=>{
         const timer=setTimeout(()=>{cancelTake=null;resolve(true)},3000);
         cancelTake=()=>{clearTimeout(timer);cancelTake=null;resolve(false)}
       });
       if(!proceed||!dialog.open||disposed||document.hidden||country!==market||scoutUnavailable())throw {zoe:'Prüfung abgebrochen. Keine Reservierung.'};
       dialog.innerHTML='<p role="status">Antwort wird geprüft …</p>';
     }
   }
 }
 async function decide(p,state,reverse=false,confirm){
 if(pending||!p)return;
 if(stale||bgFailed||(state==='mine'&&scoutUnavailable()))return toast('Stand veraltet. Bitte zuerst aktualisieren.');
 pending=true;
 try{
 /* ZOE 1.4: confirm nur aus dem Dialog "Ja, global aktivieren" (Server verlangt ihn) */
 const rc=await commitChoice(p,state,confirm);
 undo={id:p.id,version:rc.revision,previous:rc.previous};
 /* ZOE-1.1 U4: globales Aktivieren ohne Rückgängig-Knopf (Rückgängig wäre sonst nur persönliches Ausblenden) */
 const global=state==='active'&&p.status==='off'&&!p.hidden;
 close();await refresh();toast(reverse?'Änderung rückgängig gemacht':global?'Global wieder aktiv':({off:'Für dich ausgeblendet',mine:'Dir zugeordnet',active:p.hidden?'Wieder eingeblendet':'Wieder aktiv'})[state],!reverse&&!global&&rc.previous!=='mine');
 }catch(e){close();await refresh();toast(typeof e?.zoe==='string'?e.zoe:'Änderung nicht bestätigt. Bitte Status prüfen.')}/* ZOE-Patch P4 (toast escaped selbst) */
 finally{pending=false}
 }
 function click(e){
 const b=e.target.closest('[data-a]');if(!b)return;
 if(pending){if(cancelTake&&['close','abort-take'].includes(b.dataset.a))close();return}
 const a=b.dataset.a,id=b.closest('[data-id]')?.dataset.id,p=result?.items.find(i=>i.id===id);
 if(a==='side-live'&&p&&view==='live'){
   const url=liveURL(p);if(url)window.open(url,'_blank','popup,noopener,noreferrer,width=450,height=810');
   return;
 }
 if(a.startsWith('go-'))return go(a.slice(3));
 if(a==='market-DE'||a==='market-FR'){
   market=a.slice(-2);
   if(!api.demo){try{window.sessionStorage.setItem('zoe:market',market)}catch{}}
   try{opts.onMarket?.(market)}catch{};
   return go(view)
 }/* ZOE-1.1 U6 + 1.3: veraltete Anfragen verwirft token in refresh() */
 if(a==='profile'&&p&&stale)return toast('Stand veraltet. Bitte zuerst aktualisieren.');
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
 if(['type-all','type-regular','type-premium'].includes(a)&&view==='live'){
   invitation=a.slice(5);offset=0;return refresh()
 }
 if(a==='clear')return go(view);
 if(a==='prev'||a==='next'){offset+=a==='next'?limit:-limit;window.scrollTo(0,0)}
 if(a==='help')return show(bar('Design-Test')+`<p>Alle Profile, Bilder und LIVE-Werte sind Beispiele. Entscheidungen bleiben in diesem Browser.</p><p>Rot deaktiviert, Grün ordnet dir ein Profil zu. Prüfe den Ausschluss unter Masterliste mit „Import testen“.</p><p>50.000 simulierte Profile einschließlich der eigenen Creator, auf DE und FR verteilt. Kein Versand und keine Verbindung zu TikTok.</p>`);
 if(a==='inbox12'){
   if(!inboxByMarket.has(market))inboxByMarket.set(market,zoeInboxEngine(market));
   show(bar('Inbox')+'<div class="ib"></div>','ib-dialog');
   zoeInboxView(dialog.querySelector('.ib'),inboxByMarket.get(market),market);
   return;
 }
 if(a==='menu'||a==='more'){
 /* ZOE-1.1 U2/U5: Navigation und Rückwege */
 show(bar('Menü')+line('go-today','LayoutDashboard','Dashboard','')+line('go-live','Radar','LIVE-Scouting','')+line('go-mine','Bookmark','Meine Auswahl','')+line('go-master','ListChecks','Masterliste','')+line('inbox12','Inbox','Inbox','Geteilte Profile')+line('go-own','UsersRound','Meine Creator','Lives und Profile')+(pushVisible()?line('go-push','CalendarClock','Push-Planung','Deutschland · Mittwoch bis Sonntag'):'')+line('go-hidden','Eye','Für mich ausgeblendet',fmt(result?.counts?.hidden)+' Profile')+line('go-off','UserRoundMinus','Deaktiviert','Globale Ausschlüsse')+links.map(linkLine).join('')+(api.demo?line('help','Info','Design-Test','Beispieldaten'):''));
 return}
 if(a==='alerts'&&!result)return;
 if(a==='alerts')return show(bar('Supporter-Hinweise')+(api.demo?'<p>'+fmt(result.counts.watch)+' freie LIVE-Profile mit markierten Supportern in '+market+'.</p>'+btn('showwatch','Treffer ansehen','primary'):supporterPanel(result.alerts,market,stale)));/* ZOE-Patch S3 */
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
 if(typeof document!=='undefined')document.addEventListener('visibilitychange',()=>{if(document.hidden)cancelTake?.()},{signal:bindings.signal});
 const listen=(name,fn)=>root.addEventListener(name,fn,{signal:bindings.signal});
 listen('click',click);
 listen('input',e=>{if(e.target.id==='find'){search=e.target.value;offset=0;clearTimeout(throttle);throttle=setTimeout(()=>refresh(true),160)}});
 listen('change',e=>{if(e.target.tagName==='SELECT'){order=e.target.value;offset=0;refresh()}});
 listen('submit',async e=>{e.preventDefault();
 /* ZOE 1.4: globales Deaktivieren (eigene Admin-Aktion), Fehlertext vom Server anzeigen */
 if(e.target.dataset.global==='deactivate'){if(pending)return;const id=e.target.dataset.id,p=result?.items.find(i=>i.id===id),reason=(e.target.querySelector('textarea')?.value||'').trim();if(!p||reason.length<3||reason.length>200){toast('Bitte eine Begründung mit 3 bis 200 Zeichen eingeben.');return}pending=true;try{await api.global({id:p.id,action:'deactivate',version:p.version,confirm:'GLOBAL:deactivate:'+p.id,reason});close();await refresh();toast('Global deaktiviert',false)}catch(err){close();await refresh();toast(typeof err?.zoe==='string'?err.zoe:'Nicht geändert. Bitte Status prüfen.')}finally{pending=false}return}
 const inputs=[...e.target.querySelectorAll('input')];try{await api.saveSlots(e.target.dataset.id,inputs.flatMap((f,i)=>f.value?[weekdays[i]+' '+f.value]:[]));close();await refresh();toast('Zeiten gespeichert')}catch{close();toast('Nicht gespeichert')}});
 dialog.addEventListener('cancel',e=>{e.preventDefault();close()});
 dialog.addEventListener('click',e=>{if(e.target===dialog&&e.clientX<dialog.getBoundingClientRect().left)close()});
 const reload=()=>{if(!pending)refresh(true)};/* ZOE-Patch P6: auch bei offenem Dialog/Suchfeld; Dialog bleibt offen */
 window.addEventListener('storage',reload);
 const unsubscribe=api.subscribe?.(reload);
 /* ZOE-1.5 M1: Menü und Kopf sofort, Daten folgen */
 header();$('#body').innerHTML='<p class="loading" role="status">Daten werden geladen …</p>';
 refresh();
 return {refresh:reload,destroy(){inboxByMarket.clear();disposed=true;bindings.abort();removeTiles();++token;close();clearTimeout(notice);clearTimeout(throttle);clearInterval(staleTimer);unsubscribe?.();window.removeEventListener('storage',reload);brandCtl.dispose();root.innerHTML='';}};
}
window.ZoeUI={mount};
