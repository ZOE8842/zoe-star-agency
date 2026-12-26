/* Meine Creator 1.4 (Aura, Agent 04, 20.12.2026). Wird von build.cjs nach ui.js in
   dasselbe Bundle gehaengt und nutzt dessen Helfer (esc, fmt, ic, btn, time, stone, avatar).
   - Alle laufenden eigenen LIVEs je Markt, Reihenfolge vom Server (Diamanten je LIVE absteigend).
   - Fehlender Wert = "–" mit Grund (p.notes), nie eine stille 0.
   - Listenzustand sichtbar: unvollstaendig deutlich, 0 nur bei bestaetigt leerer Liste.
   - Backstage-LIVE-Analyse: direkt in der autorisierten Teamliste und im Profil. */

// Kopfzeile ueber der Liste: Zustand der eigenen LIVE-Liste
function ownBanner(list,asOf){
 if(!list)return '';
 const cls={complete:'ok',incomplete:'warn',empty:'ok',unclear:'warn'}[list.state]||'warn';
 const head={complete:'Quelle vollständig',incomplete:'Quelle unvollständig',empty:'Niemand LIVE',unclear:'Stand unklar'}[list.state]||'Stand unklar';
 const count=list.total==null?fmt(list.shown)+' geladen, Gesamtzahl unbekannt':fmt(list.shown)+' von '+fmt(list.total);
 // B4 (AUFTEILUNG-2212): Zustand und Zahl stehen schon in der Kopfzeile; die Notiz nur zeigen, wenn sie etwas
 // hinzufuegt (Grund bei unklarem Stand, "bestaetigt" bei leerer Liste). Sonst stand dieselbe Zahl doppelt da.
 const extra=list.state==='unclear'||list.state==='empty'||!/\d+ von \d+/.test(list.note||'');
 return `<div class="ownlist ${cls}" role="status"><strong>${esc(head)} · ${count}${list.state==='complete'?' LIVE':list.state==='incomplete'?' geladen':''}${asOf?' · Stand\u00a0'+esc(asOf):''}</strong>${extra&&list.note?`<small>${esc(list.note)}</small>`:''}</div>`;
}

// Karten-Korrektur P2-1: gerundete Backstage-Diamanten nie als exakte Zahl ("ca. 1.200").
// short = Karte/Zeile: ohne Vorsatz, dort steht "gerundet" als eigene Zeile darunter (diaMark),
// damit .facts und .stat nicht breiter werden (Folgeauftrag P1). Je Stelle nur EINE Kennzeichnung (P6).
function diaVal(p,short=false){
 if(p.diamonds==null)return '–';
 return (p.diamondsRounded&&!short?'ca. ':'')+fmt(p.diamonds);
}
// Karten-Korrektur P2-2: Kennzeichnung berechnet/Teilwert (Profil-Unterzeile). Gerundet steht im
// Profil als "ca." mit Tooltip "gerundet".
function diaText(p){
 if(p.diamonds==null)return '';
 if(p.diamondsCalc&&!p.diamondsRounded)return p.diamondsPartial?'berechnet · Teilwert':'berechnet';
 return '';
}
// Folgeauftrag P1: eigenes Element statt <em> (".facts em" ist der 1-px-Trennstrich), ohne nowrap,
// steht unter dem Wert und traegt nichts zur Breite bei (CSS .dnote, contain:inline-size).
// Karte und Zeile: gerundet, berechnet oder Teilwert
function diaMark(p){
 const t=p.diamonds!=null&&p.diamondsRounded?'gerundet':diaText(p);
 return t?`<small class="dnote">${esc(t)}</small>`:'';
}
// Tooltip fuer Karte und Zeile: Messzeit, ohne neue Zeile
function diaTitle(p){
 return standText(p,'diamonds');
}
// Karten-Korrektur P1-2: Messzeit je Wert in Berliner Zeit (HH:MM). Wert aus der Raumzeile
// statt aus dem Team-Stand wird benannt. Ohne Wert kein Text.
// Komplettcheck 97 S7 / Codex out67: wie hhmm in ui.js Berliner Zeit, ab Tageswechsel mit Datum
function berlinHm(t){const d=new Date(t);if(!Number.isFinite(d.getTime()))return 'unbekannt';const tag=x=>new Date(x).toLocaleDateString('de-DE',{timeZone:'Europe/Berlin'});const hm=d.toLocaleTimeString('de-DE',{timeZone:'Europe/Berlin',hour:'2-digit',minute:'2-digit'});return tag(d)===tag(Date.now())?hm:d.toLocaleDateString('de-DE',{timeZone:'Europe/Berlin',day:'2-digit',month:'2-digit'})+' '+hm}
function standText(p,key){
 const s=p&&p.stand&&p.stand[key];
 if(!s)return '';
 const hm=Number.isFinite(s.at)?berlinHm(s.at):'unbekannt';
 if(s.src==='start')return 'aus Startzeit berechnet';
 // P1-1: Feldwert aus einer aelteren Messzeile als der juengsten des Raums
 return (s.src==='room'?'aus Raummeldung, ':'')+(s.older?'älterer Wert, ':'')+(s.src==='room'?'Stand ':'Stand ')+hm;
}

// Ein Wert mit Grund, wenn er fehlt oder eingeschraenkt ist
function ownCell(label,value,note){
 return `<div class="owncell"><small>${esc(label)}</small><strong>${value}</strong>${note?`<span class="ownnote">${esc(note)}</span>`:''}</div>`;
}

function ownRow(p,room,url){
 const n=p.notes||{};
 return `<div class="ownrow" data-id="${esc(p.id)}"><button class="person" data-a="profile"><span class="avatar"><span class="portrait placeholder">${esc(String(p.handle).slice(0,2).toUpperCase())}</span></span><div><strong>@${esc(p.handle)}</strong><small>${p.live?'<i class="red"></i>LIVE':p.live===null?'LIVE unklar':'nicht LIVE'}</small></div></button>
 <div class="owncells">${ownCell('Diamanten',(p.diamondsRounded&&p.diamonds!=null?'<span title="gerundet">':'<span>')+stone()+diaVal(p)+'</span>'+(n.diamonds||!diaText(p)?'':diaMark(p))/* Karten-Korrektur: Grund vom Server nennt "berechnet" schon */,n.diamonds)}${ownCell(p.measuredDuration?'Dauer bei Messung':'Dauer',time(p.minutes),n.minutes)}${ownCell('Zuschauer',fmt(p.eyes),n.eyes||(p.eyes==null?'nicht geliefert':''))}${ownCell('Zuschauer gesamt',fmt(p.views),n.views||(p.views==null?'nicht geliefert':''))}</div>
 ${url?`<div class="room-actions">${liveLink(url,p.handle)}</div>`:''}</div>`; /* Update 3 (Nesip 20.12.): keine Wiedergabe eigener LIVEs in ZOE, nur externer TikTok-Link */
}
