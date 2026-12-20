// Pure local reconciliation. A handle never supplies a missing stable identity.
function zoeInboxEngine(market) {
  if (!['DE','FR'].includes(market)) throw Error('Land fehlt.');
  const sources = ['highlights','dardan'];
  const validID = id => typeof id === 'string' && /^[A-Za-z0-9_-]{6,160}$/.test(id);
  function handle(raw) {
    if (typeof raw !== 'string' || raw.length > 1024) return '';
    const match = raw.trim().match(/^(?:https:\/\/(?:www\.|m\.)?tiktok\.com\/@|@?)([a-z0-9_.]{1,24})(?:\/?(?:\?[^\s]*)?)?$/i);
    if (!match || match[1].endsWith('.') || match[1].includes('..')) return '';
    return match[1].toLowerCase();
  }
  let cards = [], master = null;
  function clean(r, ix, isMaster) {
    const name=handle(r?.handle);
    if (!name || r.market !== market || (isMaster && !validID(r.sec_uid))
      || (r.sec_uid != null && !validID(r.sec_uid)) || (!isMaster && !sources.includes(r.source)))
      throw Error('Eintrag '+(ix+1)+' prüfen. Land, Profil, Quelle oder stabile ID ungültig.');
    return {market, handle:name, sec_uid:r.sec_uid??null, ...(isMaster?{}:{source:r.source})};
  }
  function importRows(rows, kind='cards') {
    const isMaster = kind==='master';
    if (!Array.isArray(rows) || !rows.length || rows.length>(isMaster?100000:5000)
        || (!isMaster && cards.length+rows.length>5000))
      throw Error('Bitte eine Liste mit 1 bis '+(isMaster?'100.000 Profilen':'5.000 Karten insgesamt')+' laden.');
    const cleanRows=rows.map((r,i)=>clean(r,i,isMaster));
    if (isMaster) {
      const byId = new Map(), byHandle = new Map();
      for (const r of cleanRows) {
        if (byId.has(r.sec_uid) && byId.get(r.sec_uid)!==r.handle ||
            byHandle.has(r.handle) && byHandle.get(r.handle)!==r.sec_uid)
          throw Error('Die Masterliste enthält widersprüchliche Zuordnungen. Bisheriger Stand bleibt erhalten.');
        byId.set(r.sec_uid,r.handle); byHandle.set(r.handle,r.sec_uid);
      }
      master={byId,byHandle};
    } else cards=cards.concat(cleanRows);
  }
  function summary() {
    const grouped = new Map(), idsByHandle = new Map();
    for (const [i,c] of cards.entries()) {
      const key=c.sec_uid||('unknown:'+i);
      if (!grouped.has(key)) grouped.set(key,{sec_uid:c.sec_uid, names:new Set(), sources:new Set(),count:0});
      const g=grouped.get(key);
      g.names.add(c.handle); g.sources.add(c.source); g.count++;
      if (c.sec_uid) {
        if (!idsByHandle.has(c.handle)) idsByHandle.set(c.handle,new Set());
        idsByHandle.get(c.handle).add(c.sec_uid);
      }
    }
    const items = Array.from(grouped.values(), g=>{
      const names=[...g.names], id=g.sec_uid;
      const conflict=names.some(n=>idsByHandle.get(n)?.size>1 ||
        (master?.byHandle.has(n) && master.byHandle.get(n)!==id));
      const official=master?.byId.get(id);
      const status=!id?'missing':conflict?'conflict':official?'match':
        names.length>1?'rename':!master?'unchecked':'new';
      return {market,sec_uid:id,handle:official||names[0],aliases:names.filter(n=>n!==(official||names[0])),
        sources:[...g.sources].sort(),count:g.count,status};
    });
    return {items,received:cards.length,duplicates:cards.length-items.length,master:master?.byId.size??null,
      matched:items.filter(i=>i.status==='match').length};
  }
  return {importRows,summary,add(text,source) {
    if (typeof text!=='string'||text.length>64000) throw Error('Eingabe zu lang.');
    importRows(text.split(/\r?\n/).map(s=>s.trim()).filter(Boolean).map(handle=>({handle,market,source})));
  }, clear(){cards=[];master=null},
  review(){return summary().items.filter(i=>i.status==='match').map(({market,sec_uid,handle,sources})=>
    ({market,sec_uid,handle,sources,action:'review_only'}))}};
}
