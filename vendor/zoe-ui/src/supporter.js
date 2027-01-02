/* Supporter 1.4 · Anzeige (Aura, Agent 04, 20.12.2026). Wird von build.cjs nach ui.js
   in dasselbe Bundle gehaengt und nutzt dessen Helfer (esc, fmt, ic, btn).
   Regeln (lib/supporter/events.ts):
   - Geschenk nur angezeigt, wenn es dem Host mit stabiler ID zugeordnet ist.
   - Gast ohne ID / unbekannter Empfaenger: nur als Zahl "nicht zugeordnet".
   - Besuch (nur Eintritt belegt) getrennt vom Geschenk, Agentur nie aus Geschenken abgeleitet.
   - Wert nur als Katalogwert gekennzeichnet, sonst "kein belastbares Feld".
   - Supporter nur als Markierung (Label/Hash), nie mit Klarnamen. */
const supWhen=iso=>{const t=Date.parse(iso);return Number.isFinite(t)?new Date(t).toLocaleString('de-DE',{timeZone:'Europe/Berlin',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'})+' Uhr':'–'};
/* Hotfix 7.1.5: Hinweis auf eine Zeile gekuerzt */
/* Die Erfassung wird ausschließlich vom Status des Euler-Dienstes abgeleitet. */
const supWhy=rw=>rw==='blocked'?{k:'gesperrt',t:'Die Raumerfassung ist angehalten. Der Grund für die Sperre ist hier nicht ersichtlich.'}
 :rw==='stale'?{k:'veraltet',t:'Die letzte Meldung der Raumverbindung ist zu alt.'}
 :rw==='unreachable'||rw==='outside_window'?{k:'unvollständig',t:'Euler bestätigt derzeit keine vollständige Raumerfassung.'}
 :rw==='not_connected'?{k:'noch nicht verbunden',t:'Raumdaten über Euler, noch nicht verbunden.'}
 :{k:'unklar',t:'Der Status der Raumverbindung fehlt.'};
const supInactiveNote=rw=>'<small class="supnote">Erfassung '+esc(supWhy(rw).k)+' · '+esc(supWhy(rw).t)+' Keine bestätigte Null.</small>';
/* AGENTURBELEG (Oberchat 24.12.): Quelle benennen, keine aktuelle Mitgliedschaft behaupten */
const supKnown=k=>k==='team'?'im Teambestand':k==='master'?'Masterliste':'in unseren Listen nicht gefunden · nur Hinweis';
const supFilters={all:'Alle Profile',gift:'Mit Geschenk eines markierten Supporters',visit:'Mit Besuch eines markierten Supporters'};

// Supporter-Block im Creator-Profil
// Korrektur Nesip 20.12.2026: Supporter-Erfassung immer in ALLEN Raeumen, auch eigenen Creatorn.
// Eigene Creator bekommen denselben Block (ohne verbundenen Raum: "nur verbundene Raeume").
function supportBlock(p,sourceState,roomWs){
 const s=p.supporter;
 const head='<h3>Supporter</h3>'+(sourceState==='inactive'?supInactiveNote(roomWs):'');
 if(sourceState==='missing'||s?.state==='missing')return head+'<div class="support"><small>Daten fehlen · Ereignisquelle nicht lesbar. Das heißt nicht, dass niemand geschenkt hat.</small></div>';
 if(!s)return head+'<div class="support"><small>Keine markierten Ereignisse im Datenfenster.</small></div>';
 const gifts=(s.gifts||[]).map(g=>`<div class="supline" data-event="${esc(g.eventId)}"><strong>${esc(g.supporter)} → ${esc(g.recipient)}</strong><small>${esc(g.gift??'Geschenk (Name fehlt)')} · ${fmt(g.count)}× · ${supWhen(g.at)}${g.room?' · Raum '+esc(g.room):''}</small><small>Wert: ${g.value==null?'kein belastbares Feld':fmt(g.value)+' '+esc(g.unit)} · Quelle: ${esc(g.source)}</small></div>`).join('');
 const more=s.giftTotal>(s.gifts||[]).length?`<small>+${fmt(s.giftTotal-s.gifts.length)} ältere Geschenke (hier nicht angezeigt)</small>`:'';
 const u=s.unassigned||{},open=(u.guest||0);/* Weg A: unbekannt/ohne ID stehen unten als "im Raum geschenkt" */
 const inRoom=(s.inRoom||[]).length?`<h4>Im Raum geschenkt · Empfänger nicht belegt</h4>${s.inRoom.map(g=>`<div class="supline" data-event="${esc(g.eventId)}"><strong>${esc(g.supporter)} hat im Raum von ${esc(g.roomHandle)} geschenkt</strong><small>${esc(g.gift??'Geschenk (Name fehlt)')} · ${fmt(g.count)}× · ${supWhen(g.at)} · Raum ${esc(g.room)} · Empfänger nicht belegt</small><small>Quelle: ${esc(g.source)}</small></div>`).join('')}${s.inRoomTotal>s.inRoom.length?`<small>+${fmt(s.inRoomTotal-s.inRoom.length)} ältere</small>`:''}`:'';
 const unassigned=open?`<small class="supnote">${fmt(open)} Geschenk${open===1?'':'e'} markierter Supporter im Raum nicht zugeordnet (an Gäste). Nicht ${p.handle?'@'+esc(p.handle):'diesem Creator'} zugerechnet.</small>`:'';
 const visits=s.visitTotal?`<h4>Besuche (Eintritt, kein Geschenk)</h4>${(s.visits||[]).map(v=>`<div class="supline"><strong>${esc(v.supporter)}</strong><small>Eintritt am ${supWhen(v.at)}</small></div>`).join('')}${s.visitTotal>(s.visits||[]).length?`<small>+${fmt(s.visitTotal-s.visits.length)} weitere</small>`:''}`:'';
 return head+`<div class="support">${gifts?`<h4>Geschenke an diesen Creator · ${fmt(s.supporters)} Supporter</h4>${gifts}${more}`:'<small>Kein zugeordnetes Geschenk eines markierten Supporters.</small>'}${inRoom}${unassigned}${visits}<h4>Agentur</h4><small>${s.agency?'Agentur des Creators: '+esc(s.agency)+'.':'Agentur des Creators: ZOE Star Agency derzeit nicht nachgewiesen.'} Wird nie aus Geschenken abgeleitet.</small><small class="supnote">Ausgewertet ${supWhen(s.checkedAt)}</small></div>`;
}

// Dialog hinter der Schaltflaeche neben der Suche: Filter + Markierungen
// BESUCHE-1201: erfasste Eintritte je Markierung (neueste zuerst, hoechstens 20), eingeklappt
function visitDetails(m){
 const rows=m.visitHistory||[];
 if(!rows.length)return '';
 const size=rows.length<m.visits?fmt(rows.length)+' von '+fmt(m.visits):fmt(rows.length);
 return '<details class="suprec"><summary>Erfasste Eintritte ('+size+')</summary>'+
   rows.map(v=>'<small>'+esc(v.handle||'Host nicht belegt')+' · '+supWhen(v.at)+'</small>').join('')+
   '<small class="supnote">Der Eintritt belegt weder ein Geschenk noch die Aufenthaltsdauer.</small></details>';
}
// Die Auswertung enthält nur Ereignisse. Den Bestand zeigt die getrennte Watchlist.
const watchlistLink='<a class="supwatch" href="/portal/admin/scouting#supporter-watchlist" aria-describedby="supwatch-note">Meine Supporter-Liste öffnen</a><small class="supnote" id="supwatch-note">Öffnet die Scouting-Verwaltung</small>';
function supportSheet(res,current,html=markingList(res)){
 const opts=Object.entries(supFilters).map(([k,t])=>`<button data-a="sup-${k}" class="supopt ${current===k?'on':''}" aria-pressed="${current===k}">${esc(t)}</button>`).join('');
 return `<h3>Filter</h3><div class="supopts">${opts}</div>${watchlistLink}<div role="status" data-markings-state></div><div data-markings tabindex="-1">${html}</div>`;
}
function markingList(res){
 const marks=res.markings||[];
 // Ältere Antworten können für Raumgeschenke nur die Ereigniszahl enthalten.
 const giftSummary=r=>fmt(r.gifts)+(r.gifts===1?' Ereignis':' Ereignisse')+' · '+
   (Number.isSafeInteger(r.units)&&r.units>0?fmt(r.units)+(r.units===1?' Geschenk':' Geschenke'):'Stückzahl unbekannt');
 const list=res.supportState==='missing'?'<p>Daten fehlen · Ereignisquelle nicht lesbar.</p>':marks.length?marks.map(m=>`<div class="supline"><strong>${esc(m.supporter)}</strong>${m.agency?'<small>'+esc(m.agency)+'</small>':''}<small>Geschenke an ${fmt(m.creatorsWithGift)} Creator · ${fmt(m.gifts)} Ereignisse · ${fmt(m.visits)}× eingetreten${m.lastAt?' · zuletzt '+supWhen(m.lastAt):''}</small>${visitDetails(m)}${(m.inRooms||[]).length?`<details class="suprec"><summary>Im Raum geschenkt, Empfänger nicht belegt (${fmt(m.inRooms.length)})</summary>${m.inRooms.map(r=>`<small>im Raum von ${esc(r.handle)} · ${giftSummary(r)} · ${supWhen(r.lastAt)} · ${esc(supKnown(r.known))}</small>`).join('')}</details>`:''}${(m.recipients||[]).length?`<details class="suprec"><summary>Empfänger (${fmt(m.recipients.length)})</summary>${m.recipients.map(r=>`<small>${esc(r.handle)} · ${giftSummary(r)} · ${r.diamonds==null?'Wert unvollständig':fmt(r.diamonds)+' Katalogdiamanten'} · ${supWhen(r.lastAt)} · ${esc(supKnown(r.known))}</small>`).join('')}</details>`:''}</div>`).join(''):'<p>Keine Besuche oder Geschenke markierter Supporter in diesem Zeitraum erfasst.</p>';
 return `<h3>Besuche und Geschenke · ${res.supportDays===30?'30 Tage':'aktueller Ausschnitt'}</h3>${res.supportState==='inactive'?supInactiveNote(res.supportRoomWs):''}<small>Nur verbundene Räume, keine Vollständigkeit für fremde Räume. Gäste ohne ID werden nie dem Host zugerechnet.</small><div class="support">${list}</div>`;
}

// ── Glocke "Supporter-Hinweise" aus CODE_04 (Codex 1.4, 20.12.2026), unverändert übernommen ──
// esc, fmt und btn aus ui.js. Kein Netzwerkzugriff beim Öffnen.
function eulerExpired(data,row,elapsed){
 return row?.state==='ok'&&Number.isSafeInteger(row.success)&&row.success>0&&
   Number.isSafeInteger(data.asOf)&&row.success<=data.asOf&&data.asOf+elapsed-row.success>12*60000;
}
function eulerStand(data,old,elapsed){
 if(!Array.isArray(data?.markets)||!Number.isSafeInteger(data.asOf)||data.asOf<=0||data.asOf>8640000000000000)return '';
 const time=new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',hour:'2-digit',minute:'2-digit'});
 const day=new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',day:'2-digit',month:'2-digit',year:'numeric'});
 const valid=t=>Number.isSafeInteger(t)&&t>0&&t<=data.asOf;
 const stamp=t=>(day.format(t)===day.format(data.asOf)?'':day.format(t)+' ')+time.format(t);
 const lines=['DE','FR'].map(m=>{
   const match=data.markets.filter(x=>x?.market===m);
   const row=match.length===1?match[0]:null;
   const okAt=valid(row?.success),errAt=valid(row?.issueAt);
   const stale=old||!Number.isFinite(elapsed)||elapsed<0||row?.state==='stale'||
     eulerExpired(data,row,elapsed);
   const ok=!stale&&!data.global&&row?.state==='ok'&&okAt;
   const issue=errAt&&row.issue==='room'?'Raum ohne Nachweis':
     errAt&&row.issue==='unconfirmed'?'Prüfung nicht bestätigt':'Störung';
   const status=old?'Stand veraltet':row?.state==='blocked'?'Gesperrt':data.global?'Beide Märkte betroffen':
     stale?'Stand veraltet':ok?'Erfolgreich':row?.state==='not_connected'?'Kein Bericht':
     row?.state==='unreachable'?'Unvollständig':'Stand unklar';
   const note=ok&&row.recovered&&errAt&&row.success>row.issueAt?
     issue+' um '+stamp(row.issueAt)+' · danach wieder erfolgreich':
     stale||data.global||!errAt?'':row.state==='blocked'&&row.issue==='halt'?'Halt gemeldet um '+stamp(row.issueAt):
     row.state==='unreachable'?issue+' um '+stamp(row.issueAt):'';
   return '<div class="sup-market"><strong>'+m+'</strong><div><b class="'+(ok?'sup-success':'sup-warning')+'">'+status+'</b>'+
     '<small>'+(okAt?'Letzter Erfolg '+stamp(row.success):'Kein bestätigter Erfolg')+'</small>'+
     (note?'<small>'+note+'</small>':'')+'</div></div>';
 }).join('');
 return '<section class="sup-euler" aria-label="Euler-Raumverbindung"><div><strong>Euler · Räume</strong>'+
   '<small>Stand '+day.format(data.asOf)+' '+time.format(data.asOf)+' · Berlin</small></div>'+lines+'</section>';
}

function supporterPanel(alerts, market, stale, st, history, feedAt, causes, info={}) {
  if (stale) {
    // Serverzeit des Abrufs plus die seit der Antwort verstrichene Zeit.
    const asOf=Number.isSafeInteger(info.asOf)&&info.asOf>0?info.asOf:Date.now();
    const cutoff=asOf+(info.elapsed||0)-86400000;
    const saved=st?.state==='aktiv'&&Array.isArray(history)?history.filter(a=>a?.handle&&Number.isFinite(a.at)&&a.at<=asOf&&a.at>=cutoff):[];
    const when=new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
    const known=Number.isSafeInteger(feedAt)&&feedAt>0&&feedAt<=asOf;
    // Paket 101 I2: Ursache getrennt nennen (Feed älter als 11 Min., Browser ohne Abruf, Aktualisierung fehlgeschlagen)
    const why=Array.isArray(causes)&&causes.length?causes.join(' · '):'Ursache unbekannt';
    const setting=info.settingsFresh&&st?.state==='aktiv'?'Alarme eingeschaltet. ':'';
    const stand='<p><strong>Stand veraltet</strong> · '+esc(why)+'</p><p>'+setting+'Neue Alarme lassen sich derzeit nicht zuverlässig prüfen. Der LIVE-Status ist unklar.</p>'+
      '<p>Letzter erfolgreicher Scout-Feed · '+esc(market)+' · '+(known?esc(when.format(feedAt))+' Uhr Berliner Zeit':'Zeit unbekannt')+'</p>'+
      (info.historyState==='partial'?'<p>Weitere frühere Treffer können fehlen.</p>':'');
    if(info.historyState==='failed')return stand+'<p>Frühere Treffer sind derzeit nicht lesbar.</p>'+watchlistLink;
    if(!saved.length)return stand+watchlistLink;
    return stand+
      '<p>Frühere Treffer (24 Std.) · bis zu 20 · '+esc(market)+' · Berliner Zeit</p>'+
      '<p>Geschenke markierter Supporter an das jeweilige Host-Profil. Die Uhrzeit gehört zum damaligen Hinweis.</p>'+
      saved.map(a=>'<div class="history"><div style="overflow-wrap:anywhere"><strong>@'+esc(a.handle)+'</strong>'+
        '<small>'+(a.supporter?'Geschenk von '+esc(a.supporter):'Absender nicht verfügbar')+'</small></div><time>'+esc(when.format(a.at))+'</time></div>').join('')+watchlistLink;
  }
  if (st?.state === 'nicht_verbunden') return '<p>LIVE-Daten nicht lesbar. Das heißt nicht, dass niemand geschenkt hat.</p>'+watchlistLink;
  const active=st?.state==='aktiv';
  const status=active?'<p><strong>Alarme aktiv · '+esc(market)+'</strong></p>':'';
  // Ereignisse aus dem Sechs-Stunden-Fenster sind keine aktuellen LIVE-Empfehlungen.
  const gespeichert = [
    Number.isSafeInteger(st?.gifts)&&st.gifts>0?fmt(st.gifts)+(st.gifts===1?' abgeschlossenes Geschenk':' abgeschlossene Geschenke'):'',
    Number.isSafeInteger(st?.visits)&&st.visits>0?fmt(st.visits)+(st.visits===1?' Besuch':' Besuche'):''
  ].filter(Boolean).join(' · ');
  const lage = st?.roomWs === 'ok'
    ? '<small class="supnote">Erfasst in den letzten 6 Std. · '+fmt(st.gifts)+(st.gifts===1?' abgeschlossenes Geschenk':' abgeschlossene Geschenke')+' · '+fmt(st.visits)+(st.visits===1?' Besuch':' Besuche')+' · Raum verbunden</small>'
    : (st?.roomWs==='blocked'?supInactiveNote(st.roomWs)
    : '<p>Erfassung gestört. '+(st?.roomWs?esc(supWhy(st.roomWs).t):'Der Raumstatus fehlt.')+' Besuche und Geschenke können fehlen.</p>')+
      (gespeichert?'<p>Erfasst in den letzten 6 Std. · '+gespeichert+'</p>':'');
  if (st?.state==='nicht_scharf') return '<p>Supporter-Hinweise sind noch nicht freigegeben (nicht scharfgeschaltet). Erfasste Ereignisse stehen im Profil und unter „Supporter“ neben der Suche.</p>'+lage+watchlistLink;
  // Der Verlauf ist kein Freigabekriterium für bereits serverseitig bestätigte Hinweise.
  const luecke=active&&st.roomWs!=='ok';
  if (luecke && (!Array.isArray(alerts)||!alerts.length))
    return status+lage+watchlistLink;
  if (!Array.isArray(alerts)) return status+'<p>Hinweise können gerade nicht geladen werden.</p>'+lage+watchlistLink;
  if (!alerts.length) return status+(st?.roomWs==='ok'?'<p>Aktuell keine bestätigten Geschenke an geprüfte, freie LIVE-Profile in '+esc(market)+'.</p>':'')+lage+watchlistLink;
  const when = new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
  const creators = new Set(alerts.map(a=>a.creatorId)).size;
  const rows = alerts.map(a=>{
    const recipient = esc('@'+a.handle);
    const path = /^[a-z0-9._]{1,23}[a-z0-9_]$/i.test(a.handle)
      ? '<a href="https://www.tiktok.com/@'+encodeURIComponent(a.handle)+'/live" target="_blank" rel="noopener noreferrer">'+recipient+'</a>' : recipient;
    return '<div class="history"><div style="overflow-wrap:anywhere"><strong>'+esc(a.supporter)+'</strong>'+path+
      '<small>'+fmt(a.count)+' × '+esc(a.giftName||'Geschenk')+'</small></div><time>'+esc(when.format(a.at))+'</time></div>';
  }).join('');
  const hinweis=luecke?'<p><strong>Erfassung unvollständig</strong> · Die folgenden Treffer sind bestätigt.</p>':'';
  return status+lage+hinweis+'<p>'+fmt(creators)+(creators===1?' freies LIVE-Profil':' freie LIVE-Profile')+' · '+esc(market)+' · Berliner Zeit</p>'+
    btn('showwatch','Treffer ansehen','primary')+'<p>Bestätigte Geschenke an die Hosts</p>'+rows+watchlistLink;
}
