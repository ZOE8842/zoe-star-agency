function zoeInboxView(root, engine, market) {
  const sources={highlights:'ZOE★ Highlights',dardan:'Dardan'};
  const labels={match:'In Masterliste',missing:'ID fehlt',conflict:'ID-Konflikt',unchecked:'Ohne Abgleich',rename:'Name prüfen',new:'Nicht gelistet'};
  root.innerHTML=`
    <div class="ib-note"><b>${market} · Lokaler Abgleich</b> Nur für diese Sitzung. Kein Zugriff auf Chats und kein automatischer Kontakt.</div>
    <div class="ib-totals"></div>
    <div class="ib-import">
      <button type="button" class="ib-cards">Profilkarten laden</button>
      <button type="button" class="ib-master">Masterliste laden</button>
      <input hidden type="file" accept=".json,application/json" aria-label="Profilkarten JSON">
      <input hidden type="file" accept=".json,application/json" aria-label="Masterliste JSON">
    </div>
    <p class="ib-caption"></p>
    <details><summary>Profil-Link oder @Name einfügen</summary>
      <div class="ib-source"><button aria-pressed="true" data-source="highlights">ZOE★ Highlights</button><button aria-pressed="false" data-source="dardan">Dardan</button></div>
      <textarea maxlength="64000" rows="2" placeholder="Ein Profil pro Zeile" aria-label="Geteilte Profile"></textarea>
      <button type="button" class="ib-add">Zur Klärung aufnehmen</button>
    </details>
    <div role="status" class="ib-info"></div>
    <div class="ib-controls"><input type="search" aria-label="Inbox durchsuchen" placeholder="Profil suchen"><button type="button" class="ib-toggle" aria-pressed="false">Nur offen</button></div>
    <div class="ib-list"></div>
    <button class="ib-next">Weitere anzeigen</button>
    <div class="ib-actions"><button class="ib-download">Prüfliste speichern</button><button class="ib-clear">Leeren</button></div>
    <p class="ib-foot"></p>`;
  const el=s=>root.querySelector(s), info=el('.ib-info');
  let limit=30,openOnly=false,source='highlights',state;
  function paint() {
    const term=el('input[type=search]').value.toLowerCase().trim().replace(/^@/,'');
    const rows=state.items.filter(i=>(!openOnly||i.status!=='match')&&[i.handle,...i.aliases].some(n=>n.includes(term)));
    el('.ib-list').innerHTML=rows.slice(0,limit).map(i=>`
      <div class="ib-row">
        <div><b>@${esc(i.handle)}</b><small>${i.sources.map(s=>sources[s]).join(' · ')}${i.count>1?' · '+fmt(i.count)+' Karten':''}</small>
        ${i.aliases.length?'<small>Auch als @'+i.aliases.map(esc).join(', @')+'</small>':''}</div>
        <span class="${i.status==='match'?'ib-ok':''}">${labels[i.status]}</span>
      </div>`).join('') || '<p>'+(state.received?'Keine passenden Einträge.':'Lade Profilkarten als JSON oder füge einen Profil-Link ein.')+'</p>';
    el('.ib-next').hidden=rows.length<=limit;
  }
  function update(message=''){
    state=engine.summary();
    el('.ib-totals').innerHTML=[[state.received,'Karten'],[state.duplicates,'Doppelt'],[state.matched,'Zugeordnet'],[state.items.length-state.matched,'Offen']]
      .map(([n,label])=>'<div><strong>'+fmt(n)+'</strong>'+label+'</div>').join('');
    el('.ib-caption').textContent=state.master===null?'JSON · Noch keine Masterliste geladen':fmt(state.master)+' Einträge in der Masterliste · '+market;
    el('.ib-download').disabled=!state.matched;
    el('.ib-clear').disabled=!state.received&&state.master===null;
    el('.ib-foot').textContent='Export aller '+fmt(state.matched)+' per ID zugeordneten Profile als JSON. Einladbarkeit und LIVE-Status müssen separat geprüft werden.';
    info.textContent=message;
    limit=30;paint();
  }
  const inputs=root.querySelectorAll('input[type=file]');
  for(const [index,kind] of ['cards','master'].entries()){
    const b=el('.ib-'+kind), file=inputs[index];
    b.onclick=()=>file.click();
    file.onchange=async()=>{
      const f=file.files[0];file.value='';if(!f)return;
      if(f.size>20*1024*1024){info.textContent='Datei zu groß. Maximal 20 MB.';return}
      b.disabled=true;
      try{
        const data=JSON.parse(await f.text());
        if (!root.isConnected) return;
        engine.importRows(data,kind);
        update(kind==='cards'?'Karten eingelesen.':'Masterliste abgeglichen.');
      }catch(e){info.textContent=e instanceof SyntaxError?'Ungültige JSON-Datei.':e.message}
      finally{b.disabled=false}
    };
  }
  for(const choice of root.querySelectorAll('[data-source]')) choice.onclick=()=>{
    source=choice.dataset.source;
    for(const c of root.querySelectorAll('[data-source]'))c.setAttribute('aria-pressed',String(c===choice));
  };
  el('.ib-add').onclick=()=>{
    try{engine.add(el('textarea').value,source);el('textarea').value='';el('details').open=false;
      update('Ohne stabile ID bleibt das Profil offen.')}
    catch(e){info.textContent=e.message}
  };
  el('.ib-toggle').onclick=()=>{openOnly=!openOnly;el('.ib-toggle').setAttribute('aria-pressed',String(openOnly));limit=30;paint()};
  el('input[type=search]').oninput=()=>{limit=30;paint()};
  el('.ib-next').onclick=()=>{limit+=30;paint()};
  el('.ib-clear').onclick=()=>{
    if(!window.confirm('Lokale Karten und Masterliste für '+market+' aus dieser Sitzung entfernen?'))return;
    engine.clear();el('textarea').value='';el('input[type=search]').value='';update('Lokale Ansicht geleert.');
  };
  el('.ib-download').onclick=()=>{
    const records=engine.review();if(!records.length)return;
    const href=URL.createObjectURL(new Blob([JSON.stringify(records,null,2)],{type:'application/json'}));
    const a=document.createElement('a');a.href=href;a.download='ZOE-Inbox-'+market+'.json';a.click();
    setTimeout(()=>URL.revokeObjectURL(href),30000);
  };
  update();
}
