/* Meine Creator 1.4 (Aura, Agent 04, 20.12.2026). Wird von build.cjs nach ui.js in
   dasselbe Bundle gehaengt und nutzt dessen Helfer (esc, fmt, ic, btn, time, stone, avatar).
   - Alle laufenden eigenen LIVEs je Markt, Reihenfolge vom Server (Diamanten je LIVE absteigend).
   - Fehlender Wert = "–" mit Grund (p.notes), nie eine stille 0.
   - Listenzustand sichtbar: unvollstaendig deutlich, 0 nur bei bestaetigt leerer Liste.
   - Backstage-LIVE-Analyse: ueber das Profil ("Einbettung testen", ZOE 1.7, nur Vorschau). */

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
 return `<div class="ownrow" data-id="${esc(p.id)}"><button class="person" data-a="profile"><span class="avatar"><span class="portrait placeholder">${esc(String(p.handle).slice(0,2).toUpperCase())}</span></span><div><strong>@${esc(p.handle)}</strong><small>${p.live?'<i class="red"></i>LIVE':p.live===null?'LIVE unklar':'nicht LIVE'}</small></div></button>
 <div class="owncells">${ownCell('Diamanten',stone()+fmt(p.diamonds),n.diamonds)}${ownCell('Dauer',time(p.minutes),n.minutes)}${ownCell('Zuschauer',fmt(p.eyes),n.eyes)}${ownCell('Aufrufe',fmt(p.views),n.views)}</div>
 ${p.backstageRoomId?'':'<small class="ownnote">Raum-ID fehlt, keine Backstage-Analyse</small>'}</div>`;
}

function ownTable(res){
 const live=res.items.filter(p=>p.live!==false);
 return ownBanner(res.ownList)+(live.length?`<div class="ownrows">${live.map(ownRow).join('')}</div>`:'');
}
