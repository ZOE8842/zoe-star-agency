/* Meine Creator 1.4 (Aura, Agent 04, 20.12.2026). Wird von build.cjs nach ui.js in
   dasselbe Bundle gehaengt und nutzt dessen Helfer (esc, fmt, ic, btn, time, stone, avatar).
   - Alle laufenden eigenen LIVEs je Markt, Reihenfolge vom Server (Diamanten je LIVE absteigend).
   - Fehlender Wert = "–" mit Grund (p.notes), nie eine stille 0.
   - Listenzustand sichtbar: unvollstaendig deutlich, 0 nur bei bestaetigt leerer Liste.
   - Backstage-LIVE-Analyse nur fuer einen bewusst gewaehlten eigenen Raum (Raum-ID als Text). */

// TikTok-Raum-IDs beim Import als Text erhalten, nie in Number umwandeln.
function backstageRoomUrl(roomId){
 if(typeof roomId!=='string'||!/^[1-9][0-9]{0,19}$/.test(roomId))return null;
 const url=new URL('https://live-backstage.tiktok.com/portal/anchor/live/room');
 url.searchParams.set('id',roomId);
 url.searchParams.set('enter_from','live_list');
 return url.href;
}

// Kopfzeile ueber der Liste: Zustand der eigenen LIVE-Liste
function ownBanner(list){
 if(!list)return '';
 const cls={complete:'ok',incomplete:'warn',empty:'ok',unclear:'warn'}[list.state]||'warn';
 const head={complete:'Vollständig',incomplete:'Unvollständig',empty:'Niemand LIVE',unclear:'Stand unklar'}[list.state]||'Stand unklar';
 const count=list.total==null?fmt(list.shown)+' geladen, Gesamtzahl unbekannt':fmt(list.shown)+' von '+fmt(list.total);
 return `<div class="ownlist ${cls}" role="status"><strong>${esc(head)} · ${count}</strong><small>${esc(list.note)}</small></div>`;
}

// Ein Wert mit Grund, wenn er fehlt oder eingeschraenkt ist
function ownCell(label,value,note){
 return `<div class="owncell"><small>${esc(label)}</small><strong>${value}</strong>${note?`<span class="ownnote">${esc(note)}</span>`:''}</div>`;
}

function ownRow(p){
 const n=p.notes||{};
 const url=backstageRoomUrl(p.roomId);
 return `<div class="ownrow" data-id="${esc(p.id)}"><button class="person" data-a="profile"><span class="avatar"><span class="portrait placeholder">${esc(String(p.handle).slice(0,2).toUpperCase())}</span></span><div><strong>@${esc(p.handle)}</strong><small>${p.live?'<i class="red"></i>LIVE':p.live===null?'LIVE unklar':'nicht LIVE'}</small></div></button>
 <div class="owncells">${ownCell('Diamanten',stone()+fmt(p.diamonds),n.diamonds)}${ownCell('Dauer',time(p.minutes),n.minutes)}${ownCell('Zuschauer',fmt(p.eyes),n.eyes)}${ownCell('Aufrufe',fmt(p.views),n.views)}</div>
 ${url?btn('bs-open',ic('ChartSpline',16)+'Backstage-Analyse','ownbs'):'<small class="ownnote">Raum-ID fehlt, keine Backstage-Analyse</small>'}</div>`;
}

function ownTable(res){
 const live=res.items.filter(p=>p.live!==false);
 return ownBanner(res.ownList)+(live.length?`<div class="ownrows">${live.map(ownRow).join('')}</div>`:'');
}

// Panel fuer genau einen gewaehlten Raum. Schliessen zuerst, Direktlink als Ausweg.
function backstagePanel(p){
 const url=backstageRoomUrl(p.roomId);
 if(!url)return '<p>Aktuelle Raum-ID fehlt.</p>';
 return `<section class="bspanel" aria-label="Backstage LIVE-Analyse" data-room="${esc(p.roomId)}">
 <div class="bsbar">${btn('close',ic('X',17)+'Schließen','primary')}<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">Direkt in Backstage öffnen ${ic('ExternalLink',15)}</a></div>
 <small>@${esc(p.handle)} · Raum ${esc(p.roomId)}. Ohne Anmeldung bei Backstage in diesem Browser bleibt das Fenster leer oder zeigt den Login.</small>
 <iframe src="${esc(url)}" title="TikTok LIVE-Analyse" referrerpolicy="no-referrer" allowfullscreen></iframe></section>`;
}
