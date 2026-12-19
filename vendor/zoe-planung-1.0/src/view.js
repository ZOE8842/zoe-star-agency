const icon=(name,size=18)=>'<svg width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+svgIcons[name]+'</svg>';
const esc=s=>String(s??'').replace(/[<>"'&]/g,k=>({'<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;','&':'&amp;'}[k]));
const button=(id,label,cls='',title='')=>'<button type="button" class="'+cls+'" data-action="'+id+'" '+(title?'aria-label="'+esc(title)+'" title="'+esc(title)+'"':'')+'>'+label+'</button>';
const number=x=>x==null?'–':Number(x).toLocaleString('de-DE');
const hours=m=>m==null?'–':Math.floor(m/60)+' h '+Plan.pad(m%60);
const tag=(t,ok)=>'<span class="tag '+(ok?'good':'')+'">'+esc(t)+'</span>';
const {week,add,short,date,days}=Plan;
function mount(el,data){
 const root=el.shadowRoot||el.attachShadow({mode:'open'});
 root.innerHTML='<style>'+css+'</style><div class="page"><div id="view"></div><dialog></dialog><div class="toast" role="status" hidden></div></div>';
 const $=s=>root.querySelector(s), view=$('#view'), modal=$('dialog');
 const modes=[['Push-Zeiten','CalendarClock'],['Creator','UsersRound'],['Akademie','BookOpen']];
 /* ZOE-Patch P2: FR nur mit data.allowFR===true (Nesip 19.12.: FR keine Pushes) */
 const allowFR=data.allowFR===true;
 let hint=false; /* ZOE-Patch P3: Gruppenhinweis standardmäßig aus */
 let mode=0,market=allowFR&&data.market==='FR'?'FR':'DE',start=week(data.today),q='',filter=false,rows=[],pending=false,timer,selected;
 const plans=data.plans;
 const get=c=>Plan.slots(plans[Plan.key(market,start,c.id)]??Array(5).fill(''));
 const done=c=>get(c).some(Boolean);
 const next=c=>Plan.next(c,data.lessons);
 const ready=c=>c.days>=8&&c.minutes>=1200;
 const focus=c=>[!done(c),!ready(c),!!next(c)][mode];
 const toast=t=>{clearTimeout(timer);$('.toast').hidden=false;$('.toast').textContent=t;timer=setTimeout(()=>$('.toast').hidden=true,2800)};
 const person=(c,i)=>'<div class="who"><b class="pic p'+i%4+'">'+esc(c.handle.slice(0,2).toUpperCase())+'</b><div><strong>@'+esc(c.handle)+'</strong><small>'+esc(mode===0?c.extra?'Direktliste':data.groups.filter(g=>g.market===market&&g.current===true&&g.ids.includes(c.id)).map(g=>g.label).join(' · '):c.tier)+'</small></div></div>';
 const range=()=>short(start)+' – '+date(add(start,4));
 function header(){
   const nav=modes.map(([label,im],i)=>button('tab'+i,icon(im,20)+label,mode===i?'on':'')).join('');
   return '<header><div class="brand">'+(data.logo?'<img src="'+esc(data.logo)+'" alt="ZOE STAR Agency" height="30">':'ZOE<span>✦</span>')+'</div><nav>'+nav+'</nav><div class="tools">'+(data.demo?button('reset','Demo '+icon('RotateCcw',14),'reset','Demo zurücksetzen'):'')+(allowFR?'<div class="switch">'+['DE','FR'].map(m=>button(m,'<i class="'+m+'"></i>'+m,market===m?'active':'')).join('')+'</div>':'<div class="switch"><span class="active fixed"><i class="DE"></i>DE</span></div>')+'</div></header>';
 }
 function top(){
   const n=rows.length,count=rows.filter(done).length,active=rows.filter(ready).length,open=rows.filter(c=>next(c)).length;
   const schedule=days.map((d,i)=>rows.filter(c=>get(c)[i]).length);
   const actions=[button('ask',icon('MessageSquareText')+'Abfrage vorbereiten','btn')+button('yang',icon('Copy')+'Liste für Yang','primary'),button('goPush',icon('CalendarClock')+'Push planen','primary'),button('lesson',icon('BookOpen')+'Schulung vorbereiten','primary')];
   const subtitle=mode===0?'Mittwoch bis Sonntag · '+(market==='DE'?'Berlin':'Paris'):'Monatsstand '+esc(data.asOf);
   const heading='<div class="heading"><div><small>'+subtitle+'</small><h1>'+modes[mode][0]+'</h1></div><div class="actions">'+actions[mode]+'</div></div>';
   const summary=mode===0?'<div class="progress"><div class="ring" style="--pct:'+Math.round(100*count/(n||1))+'%"><b>'+count+'/'+n+'</b></div><div><strong>Rückmeldungen</strong><small>'+(n-count)+' offen · '+schedule.reduce((a,b)=>a+b,0)+' Zeiten</small></div></div><div class="days">'+schedule.map((v,i)=>'<div><b>'+v+'</b><span style="height:'+(3+35*v/Math.max(1,...schedule))+'px"></span><small>'+days[i]+'</small></div>').join('')+'</div>':
    (mode===1?[[n,'Creator'],[active,'Ziel erreicht'],[n-active,'Ziel prüfen']]:[[open,'Nächste Lektion'],[rows.filter(c=>next(c)===null).length,'Abgeschlossen'],[rows.filter(c=>next(c)===undefined).length,'Verlauf fehlt']]).map(([a,b])=>'<div class="metric"><b>'+a+'</b><small>'+b+'</small></div>').join('');
   const dates=mode===0?'<div class="dates">'+button('prev',icon('ChevronLeft'),'','Vorwoche')+'<strong>'+range()+'</strong>'+button('next',icon('ChevronRight'),'','Folgewoche')+'</div>':'';
   const due=mode===0?'<div class="due">'+icon('Clock3')+'<div><strong>Rückmeldung bis So, '+short(add(start,-3))+'</strong><small>Mo, '+short(add(start,-2))+' mittags nachfassen</small></div></div>':'';
   /* ZOE-Patch P7: gesperrt (Liste fehlt/veraltet/leer) -> keine Nullwerte */
   const sum=data.locked?'<p class="empty">'+esc(data.lockedText||'Creator-Liste nicht verbunden')+'</p>':summary;
   return heading+'<section class="summary">'+sum+due+'</section><div class="bar">'+dates+'<div class="filters">'+button('filter',filter?icon('Check')+['Offen','Ziel prüfen','Fällig'][mode]:icon('ListFilter')+['Nur offen','Ziel prüfen','Nur fällig'][mode],filter?'on':'btn')+'<label>'+icon('Search')+'<input type="search" aria-label="Creator suchen" placeholder="Creator suchen" value="'+esc(q)+'"></label></div></div>';
 }
 function list(){
   const found=rows.map((c,i)=>({c,i})).filter(({c})=>(!filter||focus(c))&&c.handle.toLowerCase().includes(q.trim().replace(/^@/,'').toLowerCase()));
   let titles=[['Creator',...days.map((d,i)=>d+' '+short(add(start,i))),'Status'],['Creator','Gültige Tage','LIVE-Zeit','Diamanten','Agenturanteil','Monatsziel'],['Creator','Versandverlauf','Nächste Schulung','Status']][mode];
   const head='<div class="row labels">'+titles.map(x=>'<span>'+x+'</span>').join('')+'<span></span></div>';
   const items=found.map(({c,i})=>{
    const cells=mode===0?get(c).map((t,j)=>'<span class="slot '+(t?'filled':'')+'"><small>'+days[j]+'</small>'+(t||'–')+'</span>').join('')+tag(done(c)?'Erfasst':'Offen',done(c)):
    mode===1?'<span>'+number(c.days)+' / 8<small>Tage</small></span><span>'+hours(c.minutes)+'<small>LIVE-Zeit</small></span><span>'+number(c.diamonds)+'<small>Diamanten</small></span><span>'+number(c.agency)+(c.agency!=null?' $':'')+'<small>Agentur</small></span>'+tag(ready(c)?'Erreicht':'Prüfen',ready(c)):
    '<span>'+(Array.isArray(c.sent)?data.lessons.filter(l=>c.sent.includes(l.id)).length+' / '+data.lessons.length:'Unbekannt')+'</span><span>'+esc(next(c)?.title??'–')+'</span>'+tag(next(c)?'Fällig':next(c)===null?'Fertig':'Prüfen',next(c)===null);
    return button('row'+i,person(c,i)+cells+icon('ChevronRight',16),'row item');
   }).join('');
   $('#items').innerHTML=items?head+items:'<p class="empty">Keine passenden Creator.</p>';
 }
 function render(){
    try{
      rows=Plan.roster(data,market);
      view.innerHTML=header()+'<main class="m'+mode+'">'+top()+'<section id="items"></section><footer>'+ (data.demo?'Beispieldaten · Änderungen nur in dieser Vorschau · ':'')+'Kein automatischer Versand'+(data.note?' · '+esc(data.note):'')+(mode===1?' · Ziel 8 gültige Tage und 20 Stunden':'')+'</footer></main>';
      list();
    }catch{view.innerHTML='<p class="empty">Daten unvollständig. Gruppen und Profile prüfen.</p>'}
 }
 function show(title,html){
    modal.innerHTML='<div class="dialogtitle"><h2>'+esc(title)+'</h2>'+button('close',icon('X'),'','Schließen')+'</div>'+html;
    if(!modal.open)modal.showModal();
 }
 function draft(title,body,hint){
   show(title,'<p>'+esc(hint)+'</p>'+(body?'<textarea aria-label="Entwurf" readonly>'+esc(body)+'</textarea>'+button('copy',icon('Copy')+'Text kopieren','primary wide'):'<p>Keine passenden Einträge.</p>'));
 }
 function edit(c,i){
   selected=c;
   if(mode===0)show('@'+c.handle,'<p>'+range()+' · '+market+'</p>'+get(c).map((t,j)=>'<label class="time">'+days[j]+' '+short(add(start,j))+'<input aria-label="'+days[j]+'" type="time" value="'+t+'"></label>').join('')+'<p>Leere Tage bleiben frei.</p>'+(data.locked?'<p>'+esc(data.lockedText||'')+'</p>':button('save','Zeiten speichern','primary wide')));
   if(mode===1)show('@'+c.handle,'<p>'+esc(c.tier)+' · '+esc(data.asOf)+'</p>'+[['Gültige LIVE-Tage',number(c.days)+' / 8'],['LIVE-Zeit',hours(c.minutes)],['Noch offen',c.days==null||c.minutes==null?'Daten fehlen':Math.max(0,8-c.days)+' Tage · '+hours(Math.max(0,1200-c.minutes))],['Diamanten',number(c.diamonds)],['Agenturanteil',c.agency==null?'Unbekannt':number(c.agency)+' $']].map(([l,x])=>'<p class="line">'+l+'<b>'+x+'</b></p>').join('')+button('editPush','Push-Zeiten öffnen','primary wide'));
   if(mode===2)show('@'+c.handle,'<p>Versandverlauf</p>'+data.lessons.map(l=>'<p class="line">'+esc(l.title)+tag(!Array.isArray(c.sent)?'Unbekannt':c.sent.includes(l.id)?'Gesendet':'Offen',!!c.sent?.includes(l.id))+'</p>').join(''));
 }
 function ask(){
   const names=rows.filter(c=>!filter||!done(c));
   const until=short(add(start,-3));
   const tx=data.texts&&data.texts[market]||{};
   /* ZOE-Patch P3b: Textvorlagen gelten nur für die Woche, für die sie erzeugt wurden (Codex P2) */
   if(tx.personal&&start!==week(data.today))return show('Push-Zeiten abfragen','<p>Textvorlagen gibt es nur für die aktuelle Planungswoche '+short(week(data.today))+' – '+date(add(week(data.today),4))+'.</p>');
   if(tx.personal){
     const gs=data.groups.filter(g=>g.market===market&&g.current===true);
     const txt=filter?(tx.followUp||tx.personal):tx.personal;
     return show(filter?'Gezielt nachfassen':'Push-Zeiten abfragen','<p>'+(filter?'Nur offene Rückmeldungen · einzeln':'Einzeln an jede Person')+'</p><textarea aria-label="Nachricht" readonly>'+esc(txt)+'</textarea><details><summary>'+names.length+' einzelne Empfänger anzeigen</summary><p>'+names.map(c=>'@'+esc(c.handle)).join(', ')+'</p></details>'
       +(tx.group?button('hint',hint?icon('Check')+'Gruppenhinweis an':'Gruppenhinweis aus',hint?'on':'btn')+(hint?'<p>Zusätzlich je Gruppe ('+gs.map(g=>esc(g.label)).join(', ')+'):</p><textarea aria-label="Gruppenhinweis" readonly>'+esc(tx.group)+'</textarea>':''):'')
       +'<p>Nur Textvorlage. Nichts wird gesendet. Die Suche schränkt die Empfänger nicht ein.</p>'+button('copy',icon('Copy')+'Text kopieren','primary wide'));
   }
   const body=market==='DE'?'Hallo! Schick mir bitte bis Sonntagabend, '+until+', deine gewünschten Push-Zeiten für '+range()+'. Bitte gib für jeden gewünschten Tag von Mittwoch bis Sonntag die Uhrzeit an. Danke!':'Bonjour ! Envoie-moi tes horaires de push souhaités avant dimanche soir ('+until+'), pour la période du '+short(start)+' au '+date(add(start,4))+'. Précise le jour et l’heure du mercredi au dimanche. Merci !';
   const groups=data.groups.filter(g=>g.market===market&&g.current===true);
   show('Push-Zeiten abfragen','<p>'+(filter?'Nur offene Rückmeldungen':groups.length+' Gruppen · '+groups.map(g=>esc(g.label)).join(', '))+'</p><textarea aria-label="Nachricht" readonly>'+esc(body)+'</textarea><details><summary>'+names.length+' einzelne Empfänger anzeigen</summary><p>'+names.map(c=>'@'+esc(c.handle)).join(', ')+'</p></details><p>Nur Textvorlage. Die Suche schränkt die Empfänger nicht ein.</p>'+button('copy',icon('Copy')+'Text kopieren','primary wide'));
 }
 async function click(e){
   const b=e.target.closest('button');
   if(!b||pending)return;
   const a=b.dataset.action;
   if(a==='close')return modal.close();
   if(a==='copy'){
     const ta=$('textarea');ta.focus();ta.select();
     try{await navigator.clipboard.writeText(ta.value);b.textContent='Kopiert'}catch{b.textContent='Text markiert · bitte kopieren'}return;
   }
   if(a==='hint'){hint=!hint;return ask()}
   if(a==='ask')return ask();
   if(data.locked&&(a==='yang'||a==='save'||a==='lesson'))return toast(data.lockedText||'Deaktiviert');
   if(a==='yang')return draft('Liste für Yang',Plan.yang(rows,start,get,market),'Alle erfassten Zeiten für '+market+' · '+range()+' · unabhängig vom Filter');
   if(a==='lesson')return draft('Schulungsplan · '+market,rows.filter(c=>next(c)).map(c=>'@'+c.handle+' · '+next(c).title).join('\n'),'Alle fälligen Creator mit bekanntem Verlauf. Der Z Fold erhält in dieser Vorschau keinen Auftrag.');
   if(a.startsWith('row'))return edit(rows[+a.slice(3)],+a.slice(3));
   if(a==='editPush'){mode=0;filter=false;q='';render();return edit(selected)}
   if(a==='save'){
     const inputs=[...root.querySelectorAll('input[type=time]')];if(inputs.some(x=>!x.reportValidity()))return;
     const times=Plan.slots(inputs.map(x=>x.value)),k=Plan.key(market,start,selected.id);
     pending=true;b.disabled=true;
     try{await data.save(k,times);plans[k]=times;modal.close();render();toast(data.savedText||'Zeiten übernommen')}
     catch{b.textContent='Fehler · erneut speichern';b.disabled=false}
     finally{pending=false}return;
   }
   if(a==='reset')return data.reset();
   if(a==='filter'){filter=!filter;render();return}
   if(a==='prev'||a==='next')start=add(start,a==='prev'?-7:7);
   if(a==='DE'||(a==='FR'&&allowFR))market=a;
   if(a.startsWith('tab')||a==='goPush')mode=a==='goPush'?0:+a.slice(3);
   filter=false;q='';render();
 }
 const search=e=>{if(e.target.type==='search'){q=e.target.value;list()}};
 const cancel=e=>{if(pending)e.preventDefault()};
 root.addEventListener('click',click);root.addEventListener('input',search);modal.addEventListener('cancel',cancel);render();
 return {destroy(){clearTimeout(timer);root.removeEventListener('click',click);root.removeEventListener('input',search);modal.close();root.replaceChildren()}};
}
window.ZoePlan={mount,logic:Plan};
