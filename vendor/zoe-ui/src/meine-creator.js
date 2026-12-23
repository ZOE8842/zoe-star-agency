/* Meine Creator 1.4 (Aura, Agent 04, 20.12.2026). Wird von build.cjs nach ui.js in
   dasselbe Bundle gehaengt und nutzt dessen Helfer (esc, fmt, ic, btn, time, stone, avatar).
   - Alle laufenden eigenen LIVEs je Markt, Reihenfolge vom Server (Diamanten je LIVE absteigend).
   - Fehlender Wert = "–" mit Grund (p.notes), nie eine stille 0.
   - Listenzustand sichtbar: unvollstaendig deutlich, 0 nur bei bestaetigt leerer Liste.
   - Backstage-LIVE-Analyse: direkt in der autorisierten Teamliste und im Profil. */

// Kopfzeile ueber der Liste: Zustand der eigenen LIVE-Liste
function ownBanner(list){
 if(!list)return '';
 const cls={complete:'ok',incomplete:'warn',empty:'ok',unclear:'warn'}[list.state]||'warn';
 const head={complete:'Vollständig',incomplete:'Unvollständig',empty:'Niemand LIVE',unclear:'Stand unklar'}[list.state]||'Stand unklar';
 const count=list.total==null?fmt(list.shown)+' geladen, Gesamtzahl unbekannt':fmt(list.shown)+' von '+fmt(list.total);
 return `<div class="ownlist ${cls}" role="status"><strong>${esc(head)} · ${count}</strong><small>${esc(list.note)}</small></div>`;
}

// Karten-Korrektur P2-1: gerundete Backstage-Diamanten nie als exakte Zahl ("ca. 1.200")
function diaVal(p){
 if(p.diamonds==null)return '–';
 return (p.diamondsRounded?'ca. ':'')+fmt(p.diamonds);
}
// Karten-Korrektur P2-1/P2-2: kurze Kennzeichnung neben dem Wert (gerundet, berechnet, Teilwert)
function diaText(p){
 if(p.diamonds==null)return '';
 if(p.diamondsRounded)return 'gerundet';
 if(p.diamondsCalc)return p.diamondsPartial?'berechnet · Teilwert':'berechnet';
 return '';
}
function diaMark(p){
 const t=diaText(p);
 return t?`<em class="dmark">${esc(t)}</em>`:'';
}
// Karten-Korrektur P1-2: Messzeit je Wert in Berliner Zeit (HH:MM). Wert aus der Raumzeile
// statt aus dem Team-Stand wird benannt. Ohne Wert kein Text.
function standText(p,key){
 const s=p&&p.stand&&p.stand[key];
 if(!s)return '';
 const hm=Number.isFinite(s.at)?new Date(s.at).toLocaleTimeString('de-DE',{timeZone:'Europe/Berlin',hour:'2-digit',minute:'2-digit'}):'unbekannt';
 return (s.src==='room'?'aus Raummeldung, Stand ':'Stand ')+hm;
}

// Ein Wert mit Grund, wenn er fehlt oder eingeschraenkt ist
function ownCell(label,value,note){
 return `<div class="owncell"><small>${esc(label)}</small><strong>${value}</strong>${note?`<span class="ownnote">${esc(note)}</span>`:''}</div>`;
}

function ownRow(p,room,url){
 const n=p.notes||{};
 return `<div class="ownrow" data-id="${esc(p.id)}"><button class="person" data-a="profile"><span class="avatar"><span class="portrait placeholder">${esc(String(p.handle).slice(0,2).toUpperCase())}</span></span><div><strong>@${esc(p.handle)}</strong><small>${p.live?'<i class="red"></i>LIVE':p.live===null?'LIVE unklar':'nicht LIVE'}</small></div></button>
 <div class="owncells">${ownCell('Diamanten',stone()+diaVal(p)+(n.diamonds?'':diaMark(p))/* Karten-Korrektur: Grund vom Server nennt "berechnet" schon */,n.diamonds)}${ownCell(p.measuredDuration?'Dauer bei Messung':'Dauer',time(p.minutes),n.minutes)}${ownCell('Zuschauer',fmt(p.eyes),n.eyes)}${ownCell('Zuschauer gesamt',fmt(p.views),n.views)}</div>
 ${url?`<div class="room-actions">${liveLink(url,p.handle)}</div>`:''}</div>`; /* Update 3 (Nesip 20.12.): keine Wiedergabe eigener LIVEs in ZOE, nur externer TikTok-Link */
}
