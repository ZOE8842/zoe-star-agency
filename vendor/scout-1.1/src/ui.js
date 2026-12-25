/* ZOE Scout 1.1 · lokale Patches (Aura, 19.12.2026), markiert mit "ZOE-Patch":
   S1 kein Browser-Speicher: kein Lauschen auf "storage"-Ereignisse (Original reagierte auf localStorage anderer Tabs)
   S2 kein Demo-Modus: alle DEMO-Zweige fest aus (keine Portraet-Sprites, kein "Import testen", keine Beispieltexte)
   S3 Zahlen aus der Serverantwort nur ueber fmt()/time() ins HTML (keine rohe Verkettung)
   S4 Quellenzustand (ausserhalb Scout-Fenster / pausiert / Ausfall), "n Zeilen uebersprungen",
      Umfang der Profilliste (scope, escaped) – Entscheidungen Nesip 19.12.2026
   S7 Anlaufzeit (feedSince, "Fenster seit HH:MM") bzw. naechster Fensterbeginn (feedNext) bei "Außerhalb Scout-Fenster", Berliner Zeit (20.12.2026)
   S6 Einladbarkeit: Pruefdatum und Alter der juengsten Pruefung (checkedAt, checkSource) bei
      frei / gebunden / offen, ohne Datum "ohne Prüfung"; eigene Stufe free_old "Frei, Prüfung alt"
      (Freigabe aelter als 14 Tage, kein Scout-Treffer, Zaehler counts.freeOld) – Regel Nesip 19.12.2026
   ZOE 1.1 (Aura, 19.12.2026), markiert mit "ZOE-1.1": U1 Originalmarke je Land (brand.js aus vendor/zoe-ui),
   U2 Darstellung in der Kopfzeile, U5 Rückwege (opts.links), U6 Land speichern (opts.onMarket). */
const fmt=n=>n==null||!Number.isFinite(Number(n))?'–':Number(n).toLocaleString('de-DE');/* ZOE-Patch S3 */
const esc=x=>String(x??'').replace(/[<>"'&]/g,k=>({'<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;','&':'&amp;'}[k]));
const ic=(k,s=19)=>`<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${svgIcons[k]||''}</svg>`;
const icon=(a,k,title,cls='',size=19)=>`<button data-a="${a}" class="${cls}" title="${esc(title)}" aria-label="${esc(title)}">${ic(k,size)}</button>`;
const btn=(a,html,cls='')=>`<button data-a="${a}" class="${cls}">${html}</button>`;
const tag=(name,n)=>`<span>${name}</span><b class="num">${fmt(n)}</b>`;
const time=n=>n==null||!Number.isSafeInteger(n)||n<0?'–'/* ZOE-Patch S3 */:n<60?n+' min':Math.floor(n/60)+'h '+String(n%60).padStart(2,'0')+'m';
const stone=()=>'<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24"><path fill="#50D8FF" d="M1 9 6 3H18L23 9 12 22Z"/><path fill="#A4F5FF" d="M1 9H23L18 3H6Z"/><path fill="#459BF6" d="M1 9H7L12 22ZM23 9H17L12 22Z"/><path fill="#FBFFFF" d="M7 9 12 3 17 9Z"/></svg>';
/* ZOE-Patch S6: nur feste Texte und Zahlen, Datum Europe/Berlin, Alter gegen die Browser-Uhr */
const checkNote=p=>{if(p.own||!['free','free_old','bound','unknown'].includes(p.eligible))return '';const t=p.checkedAt;if(!Number.isSafeInteger(t)||t<=0)return 'ohne Prüfung';const m=Math.floor(Math.max(0,Date.now()-t)/60000);return 'geprüft '+new Date(t).toLocaleDateString('de-DE',{timeZone:'Europe/Berlin',day:'2-digit',month:'2-digit'})+' · vor '+(m<60?m+' min':m<1440?Math.floor(m/60)+' h':Math.floor(m/1440)+' T')};
const checkFrom=p=>({master:'Masterliste',talentsuche:'Talentsuche',pruefdienst:'Prüfdienst'})[p.checkSource]||'';
const modes={live:'LIVE-Scouting',master:'Masterliste',mine:'Meine Auswahl',off:'Deaktiviert',own:'Meine Creator',today:'Dashboard',push:'Push-Planung'};
function mount(el,api,opts={}){
 if(!api?.query||!api.decide)throw Error('ZOE adapter required');
 const DEMO=false;/* ZOE-Patch S2: Demo-Modus fest aus, unabhaengig vom Adapter */
 const root=el.shadowRoot||el.attachShadow({mode:'open'});
 root.innerHTML=`<style>${styles}</style><div class="shell"><aside></aside><div class="main"><header></header><section id="body"></section></div><nav></nav><dialog></dialog><div class="toast" role="status" hidden></div></div>`;
 const $=s=>root.querySelector(s), on=(x,v)=>x===v?'on':'';
 const shell=$('.shell'),dialog=$('dialog');
 if(DEMO&&opts.portraits)shell.style.setProperty('--sheet','url("'+new URL(opts.portraits,document.baseURI).href+'")');
 let removeTiles=()=>{},disposed=false;
 let view=Object.hasOwn(modes,opts.start)?opts.start:'live',market=opts.market==='FR'?'FR':'DE',order='diamonds',only=false,offset=0,search='',layout='grid',result,token=0,undo,notice,throttle,month=false,pending=false,slotMap={},cleanVideo;
 const limit=24;
 const photo=p=>p.photo!=null&&DEMO?`<span class="portrait" style="--x:${p.photo%4*100/3}%;--y:${Math.floor(p.photo/4)*50}%"></span>`:p.avatar&&/^https:\/\//.test(p.avatar)?`<img class="portrait" src="${esc(p.avatar)}" alt="" referrerpolicy="no-referrer">`:`<span class="portrait placeholder">${esc(p.handle.slice(0,2).toUpperCase())}</span>`;
 const avatar=p=>`<span class="avatar">${photo(p)}</span>`;
 const label=p=>p.status==='off'?'Deaktiviert':p.status==='mine'?'Mir zugeordnet':p.pruefung?.status==='positiv'&&p.eligible!=='free'?'Positiv geprüft · kein Frei-Kandidat'/* ANZEIGE-0632 */:({own:'Agentur',bound:'Gebunden',free:'Frei',free_old:'Frei, Prüfung alt'/* ZOE-Patch S6 */,unknown:'Prüfung offen'})[p.eligible]||'Prüfung offen';
 const cls=p=>p.eligible==='free'&&p.status==='active'?'green':'';
 /* ZOE-1.1 U1: Originalmarke je Land (brand.js), kein generierter Stern */
 const brandCtl=bindBrand(shell,market);
 const brand=()=>agencyHome(market);
 /* ZOE-1.1 U5: Rueckwege statt zweiter Leiste (nur eigene Pfade) */
 const links=Array.isArray(opts.links)?opts.links.filter(l=>l&&typeof l.href==='string'&&/^\/(?!\/)[A-Za-z0-9._\/?=&-]*$/.test(l.href)&&typeof l.label==='string').slice(0,4):[];
 const linkLine=l=>`<a class="line" href="${esc(l.href)}">${ic(l.icon||'ChevronLeft',21)}<div><strong>${esc(l.label)}</strong><small>${esc(l.sub||'')}</small></div>${ic('ChevronRight',18)}</a>`;
 function toast(msg,allow=false){if(disposed)return;clearTimeout(notice);let t=$('.toast');t.hidden=false;t.innerHTML=esc(msg)+(allow?btn('undo','Rückgängig'):'');notice=setTimeout(()=>t.hidden=true,5200)}
 function close(){if(dialog.open)dialog.close();cleanVideo?.();cleanVideo=null;dialog.innerHTML=''}
 function show(html,cl=''){
 close();dialog.className=cl;dialog.innerHTML=html;dialog.showModal();dialog.scrollTop=0;
 }
 const bar=t=>`<div class="modalbar"><h2>${t}</h2>${icon('close','X','Schließen','square')}</div>`;
 function header(){
 /* ZOE-1.5 M1: Kopf und Menü auch ohne Daten */
 const c=result?.counts||{};
 const nav=(v,k,t,n)=>btn('go-'+v,ic(k,20)+t+(n?'<b class="num">'+fmt(n)+'</b>':''),'navitem '+on(view,v));
 $('aside').innerHTML=brand()+`<div class="navset">${nav('today','LayoutDashboard','Dashboard')}${nav('own','UsersRound','Meine Creator')}${market==='DE'?nav('push','CalendarClock','Push-Planung'):''}</div><small>RECRUITING</small><div class="navset">${nav('live','Radar','LIVE-Scouting',c.live)}${nav('mine','Bookmark','Meine Auswahl',c.mine)}${nav('master','ListChecks','Masterliste')}${nav('off','UserRoundMinus','Deaktiviert',c.off)}${btn('more',ic('Menu',20)+'Menü','navitem')/* ZOE-1.1 U2: Darstellung auch am Desktop */}</div>${links.length?'<small>WEITERE</small><div class="navset">'+links.map(l=>`<a class="navitem" href="${esc(l.href)}">${ic(l.icon||'ChevronLeft',20)}${esc(l.label)}</a>`).join('')+'</div>':''}<div class="account"><b>N</b><div><strong>Nesip</strong><small>Administrator</small></div></div>`;
 $('header').innerHTML=`${icon('more','Menu','Menü öffnen','menu-open',22)}${brand()}<div class="crumb">${['today','own','push'].includes(view)?'Agentur':'Recruiting'} ${ic('ChevronRight',15)} <strong>${modes[view]}</strong></div><div class="right">${DEMO?btn('help','Demo','demo'):''}${marketSwitch(market)/* ZOE-1.5: Flaggen statt DE/FR-Text */}${appearanceButton()}${icon('reload','RefreshCw','Jetzt aktualisieren','reload'+(busy?' busy':''),21)/* 2212: Aktualisieren neben Hell/Dunkel */}${icon('alerts','Bell','Supporter-Hinweise','bell '+(c.watch?'dot':''),21)}</div>`;
 brandCtl.update(market);
 const bell=$('header .bell');
 if(bell)bell.disabled=!result;
 $('nav').innerHTML=[['today','LayoutDashboard','Dashboard'],['live','Radar','Scouting'],['mine','Bookmark','Auswahl'],['master','ListChecks','Liste'],['more','Menu','Mehr']].map(([v,k,t])=>btn(v==='more'?'more':'go-'+v,ic(k,22)+t,on(view,v)||v==='more'&&['push','own','off'].includes(view)?'on':'')).join('');
 }
 function decisions(p,wide=false){
 if(p.own||!p.id)return '';
 if(result.readOnly)return wide?'<small>Nur Ansicht · Änderungen sind gesperrt</small>':'';
 const off=p.status==='off',mine=p.status==='mine',id=esc(p.id);
 if(off)return btn('active',ic('RotateCcw',16)+'Aktivieren','restore');
 return `<div class="decisions ${wide?'wide':''}" data-id="${id}"><button data-a="off" class="no" aria-label="@${esc(p.handle)} deaktivieren" title="Aus Masterliste deaktivieren">${ic('X',21)}<span>Raus</span></button>${wide?'':icon('profile','Info','Profil von @'+p.handle,'info',19)}${/* ANZEIGE-0632: ohne Freischaltung (aktueller Raum nicht in der Masterliste) kein "Zu mir" */!mine&&p.bestaetigung==='nicht_freigeschaltet'?'<div class="blocked">Bestätigung noch nicht freigeschaltet</div>':mine||(p.live&&p.eligible==='free')?`<button data-a="${mine?'active':'mine'}" class="yes" title="${mine?'Freigeben':'Mir zuordnen'}" aria-label="@${esc(p.handle)} ${mine?'freigeben':'mir zuordnen'}">${ic(mine?'RotateCcw':'Check',21)}<span>${mine?'Zurück':'Zu mir'}</span></button>`:'<div class="blocked">'+(p.eligible==='free_old'?'Prüfung alt':'Prüfung offen')/* ZOE-Patch S6 */+'</div>'}</div>`;
 }
 const watch=p=>p.watch?`<span class="watch">${ic('Star',14)} ${esc(p.watch)}</span>`:'';
 function liveURL(p){
   if(DEMO||(p.own?result.teamOK===false:result.feedOK===false||result.sourceOK===false))return '';
   return directLiveURL(p,market);
 }
 function testURL(p){return opts.roomTest===true?roomTestURL(p,liveURL(p)):''}
 function tile(p){
 return `<article data-id="${esc(p.id)}"><button class="cover" data-a="profile" aria-label="Details @${esc(p.handle)}">${photo(p)}<span class="preview"></span><div class="shade"></div>${DEMO?'':'<span class="missing">Vorschau fehlt</span>'}<div class="badges"><span class="live"><i></i>LIVE</span><span class="viewer">${ic('Eye',15)}${fmt(p.eyes)}</span></div><div class="cardtext">${watch(p)}<strong>@${esc(p.handle)}</strong>${checkNote(p)?'<div><small>'+esc(checkNote(p))+'</small></div>':''/* ZOE-Patch S6 */}<div class="facts">${stone()}${fmt(p.diamonds)}<em></em>${ic('Clock3',15)}${time(p.minutes)}</div></div></button>${liveLink(liveURL(p),p.handle)}${decisions(p)}</article>`;
 }
 function row(p,compact=false){
 return `<div class="row" data-id="${esc(p.id)}"><button class="person" data-a="profile">${avatar(p)}<div><strong>@${esc(p.handle)}</strong><small class="${cls(p)}">${p.live?'<i class="red"></i>LIVE · ':''}${label(p)}${checkNote(p)?' · '+esc(checkNote(p)):''/* ZOE-Patch S6 */}${p.live?' · '+time(p.minutes):''}</small></div></button>${p.live?`<span class="stat">${stone()}${fmt(p.diamonds)}</span>`:''}${!compact&&!p.own?decisions(p):icon('profile','ChevronRight','Profil')}</div>`
 }
 function head(extra=''){
 return `<div class="heading"><h1>${modes[view]}</h1>${extra}</div>`;
 }
 function tools(){
 const c=result.counts;
 return `<div class="tools"><label class="search">${ic('Search')}<input id="find" type="search" autocomplete="off" placeholder="Creator suchen" aria-label="Creator suchen" value="${esc(search)}"></label>${view==='live'?btn('watch',ic('Star',17)+'Supporter'+(c.watch?'<b>'+fmt(c.watch)+'</b>'/* ZOE-Patch S3 */:''),'filter '+(only?'chosen':'')):''}<div class="grow"></div><label class="sort">${ic('ArrowDownWideNarrow',18)}<select aria-label="Sortieren">${Object.entries({diamonds:'Diamanten',eyes:'Zuschauer',minutes:'Dauer',name:'Name A–Z'}).map(([v,k])=>`<option value="${v}" ${order===v?'selected':''}>${k}</option>`).join('')}</select>${ic('ChevronDown',15)}</label>${['live','own'].includes(view)?'<div class="switch">'+icon('grid','LayoutGrid','Kacheln',on(layout,'grid'))+icon('list','List','Listenansicht',on(layout,'list'))+'</div>':''}</div>`;
 }
 /* ZOE-Patch S4: Quellenzustand (feste Texte), uebersprungene Feed-Zeilen, Umfang der Profilliste */
 /* ZOE-Patch S7 (20.12.2026): naechster Fensterbeginn in Berliner Zeit, nur Zahl aus der Serverantwort */
 const hm=t=>Number.isSafeInteger(t)&&t>0?new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(t)):null;
 const nextAt=()=>hm(result.feedNext),sinceAt=()=>hm(result.feedSince);
 const feedLabel=()=>result.feedState==='outside_window'&&sinceAt()?'Fenster seit '+sinceAt()+', erster Lauf folgt':result.feedState==='outside_window'&&nextAt()?'Außerhalb Scout-Fenster · nächstes ab '+nextAt():({outside_window:'Außerhalb Scout-Fenster',paused:'Scout pausiert',failure:'Feed-Ausfall'})[result.feedState]||'Stand fehlt';
 const skippedNote=()=>result.feedSkipped>0?'<small> · '+fmt(result.feedSkipped)+' Zeilen übersprungen</small>':'';
 const scopeText=()=>typeof result.scope==='string'&&result.scope?esc(result.scope):'gelistet';
 function page(){
 const c=result.counts,live=view==='live',master=view==='master';
 let extras=live&&result.feedOK===false?'<span class="pill">'+feedLabel()+'</span>'/* ZOE-Patch S4 */:live?`<span class="pill"><i class="red"></i>${fmt(c.live)} live</span>`/* ZOE-Patch S3 */:master&&DEMO?btn('reimport',ic('RefreshCw',15)+'Import testen','filter'):'';
 return head(extras)+(result.readOnly?'<small>Nur Ansicht</small>':'')/* ZOE-Patch S6 */+(live?skippedNote():'')/* ZOE-Patch S4 */+`<div class="sub">${live?'Nur freie Lives · '+fmt(c.master)+' '+scopeText():master?'Aktiv in der Masterliste · '+fmt(c.master)+(result.scope?' · '+scopeText():''):view==='mine'?'Dir zugeordnete Profile':view==='off'?'Vom Scouting ausgeschlossen, auch nach einem Import.':result.teamOK===false?'Stand veraltet':fmt(c.own)+' gerade live'/* ZOE-Patch S3 */}${live||view==='own'?' · '+esc(result.summary.asOf):''}</div>`+
 (master||view==='off'?`<div class="tabs">${btn('go-master',tag('Aktiv',c.master),on(view,'master'))}${btn('go-off',tag('Deaktiviert',c.off),on(view,'off'))}</div>`:'')+tools()+`<div id="results"></div>`;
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
 if(result.sourceOK===false&&view==='live')return result.feedState==='outside_window'&&sinceAt()?'<p>Scout-Fenster seit '+sinceAt()+' Uhr, der erste Lauf folgt. Kein Ausfall.</p>'/* ZOE-Patch S7 */:result.feedState==='outside_window'?'<p>Außerhalb des Scout-Fensters (07–12, 14–16, 18–00, 02–03 Uhr). Kein Ausfall, der Feed läuft im nächsten Fenster wieder'+(nextAt()?' (ab '+nextAt()+' Uhr)':'')/* ZOE-Patch S7 */+'.</p>':result.feedState==='paused'?'<p>Scout ist pausiert. Keine aktuellen Sichtungen.</p>':'<p>LIVE-Quelle fehlt oder ist veraltet. Die Liste wird automatisch neu geprüft.</p>';/* ZOE-Patch S4 */
 if(!total)return `<div class="empty">${ic('Inbox',32)}<strong>${search||only?'Keine Treffer':view==='off'?'Keine deaktivierten Profile':view==='mine'?'Deine Auswahl ist leer':view==='live'?'Gerade keine bestätigten Lives':'Keine Profile'}</strong>${/* ZOE 1.6: gleicher Fall wie ZOE-Ansicht (scoutEmptyText): LIVE ohne frische Prüfung nie als leere Null */view==='live'&&!search&&!only&&result.counts?.pending>0?'<p>'+fmt(result.counts.pending)+' LIVE aus der Masterliste ohne frische Einladbarkeitsprüfung. Sie erscheinen erst nach einer positiven Prüfung.</p>':''}${btn(search||only?'clear':'go-'+(view==='live'?'master':'live'),search||only?'Filter löschen':view==='live'?'Masterliste öffnen':'Zum Scouting','primary')}</div>`;
 let grid=layout==='grid'&&(view==='live'||view==='own');
 let data=view==='live'?items.filter(p=>p.live===true&&p.eligible==='free'&&!p.own&&!p.hidden&&p.status==='active'&&p.market===market):grid?items.filter(p=>p.live):items;
 if(view==='live'&&(result.feedOK===false||result.sourceOK===false))return '<p>LIVE-Quelle fehlt oder ist veraltet.</p>';
 if(view==='live'&&!data.length&&total<=limit)return '<p>Gerade keine bestätigten freien LIVEs.</p>';
 return `<div class="${grid?'grid':'rows'}">${data.map(p=>grid?tile(p):row(p)).join('')}</div>`+(grid&&view==='own'?`<h2>Weitere Creator</h2><div class="rows">${items.filter(p=>!p.live).map(p=>row(p)).join('')}</div>`:'')+(total>limit?`<div class="pages">${offset?icon('prev','ChevronLeft','Zurück','square'):''}${fmt(offset+1)}–${fmt(offset+items.length)} von ${fmt(total)}${offset+limit<total?icon('next','ChevronRight','Weiter','square'):''}</div>`:'');
 }
 function profile(p){
 let stats=[['Diamanten',fmt(p.live?p.diamonds:null)],['Dauer',p.live?time(p.minutes):'–'],['Zuschauer',fmt(p.live?p.eyes:null)],['Aufrufe',fmt(p.live?p.views:null)],['Likes',fmt(p.live?p.likes:null)],['Liga',esc(p.league||'–')]];
 show(`<div data-id="${esc(p.id)}">${bar('Creator-Profil')}<div class="bigperson">${avatar(p)}<div><h2>@${esc(p.handle)}</h2><small>${p.market==='FR'?'Frankreich':'Deutschland'} · ${label(p)} ${p.live?'· LIVE':''}${checkNote(p)?' · '+esc(checkNote(p))+(checkFrom(p)?' ('+esc(checkFrom(p))+')':''):''/* ZOE-Patch S6 */}</small></div></div>
 ${p.live?`<div id="preview"></div>${DEMO?'<small>Beispielprofil · simulierte LIVE-Daten</small>':liveLink(liveURL(p),p.handle)+(testURL(p)?btn('room-test','Einbettung testen','restore'):'')}`:''}
 <div class="stats">${stats.map(([txt,val])=>`<div><small>${txt}</small><strong>${val}</strong></div>`).join('')}</div>
 ${p.watch?`<div class="highlight">${ic('Star')}<div><strong>${esc(p.watch)}</strong><small>${p.gift?esc(p.gift.name)+' · '+fmt(p.gift.amount)+' '+esc(p.gift.unit):'Markierter Supporter · Geschenk unbestätigt'}</small></div></div>`:''}
 <h3>Letzte Lives</h3><small>${fmt(p.sessions)} Streams an ${fmt(p.days)} Tagen · letzte 30 Tage</small>
 ${(p.history||[]).map(h=>`<div class="history"><span>${esc(h.date)}</span><span>${time(h.minutes)}</span><b>${stone()}${fmt(h.diamonds)}</b></div>`).join('')}
 ${!p.own?`<div class="foot">${decisions(p,true)}<small>${result.readOnly?'':p.status==='off'?'Nur manuelles Aktivieren hebt den Ausschluss auf.':'„Raus“ deaktiviert das Profil auch für künftige Importe.'}</small></div>`:''}</div>`);
 if(p.live&&api.attachPreview)cleanVideo=api.attachPreview($('#preview'),p);
 }
 const line=(a,k,title,sub)=>btn(a,`${ic(k,21)}<div><strong>${title}</strong><small>${sub}</small></div>${ic('ChevronRight',18)}`,'line');
 function today(){
 const s=result.summary;
 if(result.teamOK===false)return head()+'<p>Backstage fehlt oder ist veraltet. Letzter Stand · '+esc(s.asOf)+'</p>';
 return head('<div class="switch">'+btn('day','Tag',month?'':'on')+btn('month','Monat',month?'on':'')+'</div>')+`<div class="sub">${market} · ${esc(s.asOf)}</div>
 <div class="today">
 <div class="hero"><span>${stone()} Diamanten ${month?'im Monat':'heute'}</span><strong>${fmt(month?s.month:s.today)}</strong><span>${month?'Bonus bisher · '+(s.bonus==null?'–':fmt(s.bonus)+' $'):'Letzte Stunde · '+(s.growth>0?'+':'')+fmt(s.growth)}</span></div>
 <div class="kpis"><div><small>${month?'Bonusprognose':'Gestern'}</small><strong>${month?(s.forecast==null?'–':fmt(s.forecast)+' $'):fmt(s.yesterday)}</strong></div><div><small>Aktiv heute</small><strong>${fmt(s.active)}</strong></div><div><small>Gültig heute</small><strong>${fmt(s.rate)} %</strong></div><div><small>Jetzt live</small><strong>${fmt(result.counts.own)}</strong></div></div></div>
 <div class="columns"><div><div class="section"><h2>Jetzt live</h2>${btn('go-own','Alle ansehen','link')}</div><div class="rows">${result.items.slice(0,6).map(p=>row(p,true)).join('')||'<p>Keine Lives gemeldet</p>'}</div></div>
 <div><div class="section"><h2>Heute im Fokus</h2></div><div class="rows">${market==='DE'?line('go-push','CalendarClock','Push-Zeiten sammeln','Mittwoch bis Sonntag'):''}${line('go-live','Radar','Scouting öffnen',result.feedOK===false?'Feed veraltet':fmt(result.counts.live)+' freie LIVE-Profile')}${line('go-mine','Bookmark','Meine Auswahl',fmt(result.counts.mine)+' zugeordnet')}</div></div></div>`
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
 // Sortieren oder Aktualisieren vor Ablauf der Suchpause benutzt bereits den neuen Text.
 clearTimeout(throttle);
 const now=++token;
 busy=true;markBusy(true);
 const focused=quiet&&root.activeElement?.id==='find';
 const oldField=focused?$('#find'):null;
 try{
 const res=await api.query({view,market,search,order,only,offset,limit});
 if(token!==now)return;
 if(res.total<=offset&&offset){offset=0;return refresh()}
 if(view==='push'&&api.readSlots){
 const slots=await Promise.all(res.items.map(async p=>[p.id,await api.readSlots(p.id)]));
 if(token!==now)return;slotMap=Object.fromEntries(slots)
 }
 removeTiles();
 const detail=dialog.open&&(dialog.className==='room-test-dialog'||dialog.querySelector('.bigperson'))?dialog.querySelector('[data-id]')?.dataset.id:null;
 const prior=detail&&result?.items.find(i=>i.id===detail);
 busy=false;result=res;header();
 if(prior){
 const next=res.items.find(i=>i.id===detail);
 if(!next||next.session!==prior.session||next.live!==prior.live||next.version!==prior.version||next.eligible!==prior.eligible||['status','hidden','market','handle','own','backstageRoomId'].some(k=>next[k]!==prior[k])){
 close();toast('LIVE oder Verfügbarkeit geändert. Liste aktualisiert.')
 }else if(dialog.className==='room-test-dialog'){if(!testURL(next))close()}else if(!DEMO){const y=dialog.scrollTop;profile(next);dialog.scrollTop=y}
 }
 const body=$('#body');
 if(view==='today')body.innerHTML=today();
 else if(view==='push')body.innerHTML=push();
 else{const pos=oldField?.selectionStart;
 body.innerHTML=page();
 if(oldField){const f=$('#find');f.focus({preventScroll:true});if(pos!=null)f.setSelectionRange(pos,pos)}
 $('#results').innerHTML=listing();bindTiles()}
 }catch(e){if(token!==now)return;busy=false;markBusy(false);resetView();$('#body').innerHTML='<p>Daten konnten nicht geladen werden.</p>'+btn('retry','Erneut versuchen','primary')}
 }
 function resetView(){
 removeTiles();close();result=null;undo=undefined;clearTimeout(notice);$('.toast').hidden=true;

 $('#body').innerHTML='<p role="status">Daten werden geladen …</p>';header()
 }
 function go(v,watch=false){
 const home=links.find(l=>l.href==='/portal/admin/zoe/heute');
 if(v==='today'&&home)return window.location.assign(home.href);
 if(v==='push'&&!DEMO){
  if(market!=='DE')return toast('Push-Zeiten sind nur für Deutschland verfügbar.');
  return window.location.assign('/portal/admin/planung')
 }
 clearTimeout(throttle);view=v;offset=0;only=false;search='';month=false;order='diamonds';resetView();if(watch){only=true}window.scrollTo(0,0);return refresh()}
 async function decide(p,state,reverse=false){
 if(pending||!p||result?.readOnly)return;
 pending=true;
 try{
 const rc=await api.decide({id:p.id,state,version:p.version,market:p.market||market,session:p.session??null});
 undo={id:p.id,market:p.market||market,session:p.session??null,version:rc.revision,previous:rc.previous,...(p.bestaetigung?{bestaetigung:p.bestaetigung}:{})};/* ANZEIGE-0632: Sperre bleibt auch ohne Listeneintrag */
 close();await refresh();toast(reverse?'Änderung rückgängig gemacht':({off:'Profil deaktiviert',mine:'Dir zugeordnet',active:'Wieder aktiv'})[state],!reverse);
 }catch(e){close();await refresh();toast('Änderung nicht bestätigt. Bitte Status prüfen.')}
 finally{pending=false}
 }
 /* ANZEIGE-0632: gesperrt, wenn das Profil selbst oder sein aktuell geladener Stand nicht freigeschaltet ist */
 function gesperrt(p){const cur=result?.items?.find(i=>i.id===p?.id);return p?.bestaetigung==='nicht_freigeschaltet'||cur?.bestaetigung==='nicht_freigeschaltet'}
 function click(e){
 const b=e.target.closest('[data-a]');if(!b||pending)return;
 const a=b.dataset.a,id=b.closest('[data-id]')?.dataset.id,p=result?.items.find(i=>i.id===id);
 if(a==='reload'){if(!busy)refresh(true);return}/* 2212: sofort aktualisieren */
 if(a.startsWith('go-'))return go(a.slice(3));
 if(a.startsWith('market-')){const next=a.slice(-2);if(next!=='DE'&&next!=='FR')return;market=next;try{window.sessionStorage.setItem('zoe:market',market)}catch{};try{opts.onMarket?.(market)}catch{};return go(view)}/* ZOE-1.1 U6 */
 if(a==='room-test'&&p&&testURL(p)){
   return show(bar('LIVE-Ansicht')+roomTestMarkup(p,testURL(p),liveURL(p)),'room-test-dialog');
 }
 if(a==='profile'&&p)return profile(p);
 if(a==='mine'&&gesperrt(p))return;/* ANZEIGE-0632 */
 if(['off','mine','active'].includes(a))return decide(p,a);
 /* ANZEIGE-0632 (Codex P2-3): Rueckgaengig zu "mine" prueft den aktuell geladenen Profilzustand */
 if(a==='undo'&&undo){if(undo.previous==='mine'&&gesperrt(undo))return;return decide(undo,undo.previous,true)}
 if(a==='close')return close();
 if(a==='grid'||a==='list')layout=a;
 if(a==='watch'){only=!only;offset=0}
 if(a==='day'||a==='month')month=a==='month';
 if(a==='clear')return go(view);
 if(a==='prev'||a==='next'){offset+=a==='next'?limit:-limit;window.scrollTo(0,0)}
 if(a==='help')return show(bar('Design-Test')+`<p>Alle Profile, Bilder und LIVE-Werte sind Beispiele. Entscheidungen bleiben in diesem Browser.</p><p>Rot deaktiviert, Grün ordnet dir ein Profil zu. Prüfe den Ausschluss unter Masterliste mit „Import testen“.</p><p>50.000 simulierte Profile einschließlich der eigenen Creator, auf DE und FR verteilt. Kein Versand und keine Verbindung zu TikTok.</p>`);
 if(a==='more'){/* ZOE-1.1 U2/U5: Rueckwege und Darstellung */
 show(bar('Menü')+line('go-today','LayoutDashboard','Dashboard','')+line('go-live','Radar','LIVE-Scouting','')+line('go-mine','Bookmark','Meine Auswahl','')+line('go-master','ListChecks','Masterliste','')+line('go-own','UsersRound','Meine Creator','Lives und Profile')+(market==='DE'?line('go-push','CalendarClock','Push-Planung','Mittwoch bis Sonntag'):'')+line('go-off','UserRoundMinus','Deaktiviert','Profile verwalten')+links.map(linkLine).join('')+(DEMO?line('help','Info','Design-Test','Beispieldaten'):''));
 return}
 if(a==='alerts'&&!result)return;/* Codex P2 */
 if(a==='alerts'&&result?.feedOK===false)return toast('Scout-Feed fehlt oder ist veraltet.');
 if(a==='alerts'&&!result)return;
 if(a==='alerts')return show(bar('Supporter-Hinweise')+'<p>'+fmt(result.counts.watch)+' freie LIVE-Profile mit markierten Supportern in '+market+'.</p>'+btn('showwatch','Treffer ansehen','primary'));
 if(a==='showwatch')return go('live',true);
 if(a==='reimport'&&DEMO){api.importAgain().then(async r=>{await refresh();toast(fmt(r.total)+' Testprofile · '+fmt(r.off)+' deaktiviert')});return}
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
 const listen=(name,fn)=>root.addEventListener(name,fn,{signal:bindings.signal});
 listen('click',click);
 listen('input',e=>{if(e.target.id==='find'){++token;search=e.target.value;offset=0;clearTimeout(throttle);throttle=setTimeout(()=>refresh(true),160)}});
 listen('change',e=>{if(e.target.tagName==='SELECT'){order=e.target.value;offset=0;refresh()}});
 listen('submit',async e=>{e.preventDefault();const inputs=[...e.target.querySelectorAll('input')];try{await api.saveSlots(e.target.dataset.id,inputs.flatMap((f,i)=>f.value?[weekdays[i]+' '+f.value]:[]));close();await refresh();toast('Zeiten gespeichert')}catch{close();toast('Nicht gespeichert')}});
 dialog.addEventListener('cancel',e=>{e.preventDefault();close()});
 dialog.addEventListener('click',e=>{if(e.target===dialog&&e.clientX<dialog.getBoundingClientRect().left)close()});
 const reload=()=>{if(!pending&&(!dialog.open||dialog.className==='room-test-dialog'||dialog.querySelector('.bigperson')))refresh(true)};
 /* ZOE-Patch S1: kein window 'storage'-Listener */
 const unsubscribe=api.subscribe?.(reload);
 header();/* ZOE-1.5 M1: Menü vor dem Datenabruf */
 refresh();
 return {refresh:reload,destroy(){disposed=true;bindings.abort();removeTiles();++token;close();clearTimeout(notice);clearTimeout(throttle);unsubscribe?.();/* ZOE-Patch S1 */brandCtl.dispose();root.innerHTML='';}};
}
window.ZoeUI={mount};
