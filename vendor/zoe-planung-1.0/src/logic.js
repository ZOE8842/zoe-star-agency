const Plan = (() => {
  const pad=x=>String(x).padStart(2,'0');
  const iso=d=>d.toISOString().slice(0,10);
  const add=(date,n)=>iso(new Date(Date.parse(date+'T12:00Z')+86400000*n));
  const short=d=>d.slice(8)+'.'+d.slice(5,7)+'.';
  const date=d=>short(d)+d.slice(0,4);
  const days=['Mi','Do','Fr','Sa','So'];
  function week(day) {
    const dow=new Date(day+'T12:00Z').getUTCDay();
    return add(day, (3-dow)+(dow===0 || dow>=6 ? (dow===0?0:7):0));
  }
  function roster(data,market) {
    if(!['DE','FR'].includes(market)) throw Error('Markt fehlt');
    const map=new Map(), conflicts=new Set(), names=new Map();
    const groups=data.groups.filter(g=>g.market===market && g.current===true);
    for(const c of data.people) {
      if(c.market!==market)continue;
      if(typeof c.id!=='string'||!c.id.trim()||!/^[a-zA-Z0-9._]{1,24}$/.test(c.handle)) throw Error('Profil prüfen');
      if(c.active!==true||c.blocked===true)conflicts.add(c.id);
      if(map.has(c.id)&&map.get(c.id).handle!==c.handle)conflicts.add(c.id);
      if(names.has(c.handle.toLowerCase())&&names.get(c.handle.toLowerCase())!==c.id)throw Error('Doppelter Name. Zuordnung prüfen.');
      names.set(c.handle.toLowerCase(),c.id);
      if(groups.some(g=>g.ids.includes(c.id))||c.extra===true)map.set(c.id,c);
    }
    return [...map.values()].filter(c=>!conflicts.has(c.id));
  }
  function slots(a){
    if(!Array.isArray(a)||a.length!==5||a.some(t=>t!==''&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(t)))throw Error('Zeit prüfen');
    return a;
  }
  function yang(rows,start,get,market){
    const lines=rows.flatMap(c=>slots(get(c)).flatMap((t,i)=>t?[{d:add(start,i),t,h:c.handle}]:[]));
    if(!lines.length)return '';
    lines.sort((a,b)=>(a.d+a.t+a.h).localeCompare(b.d+b.t+b.h));
    /* ZOE-Patch P1: Format wie Yang-DM 12.10.2026 (handle+TT.MM.JJJJ+HH:MM) */
    return ['Hallo Yang, hier sind die TikTok-Push-Zeiten für diese Woche, Mittwoch bis Sonntag ('+short(start)+'–'+date(add(start,4))+', Ortszeit '+(market==='DE'?'Berlin':'Paris')+'). Vielen Dank für deine Unterstützung! ⭐','',...lines.map(x=>x.h+'+'+date(x.d)+'+'+x.t)].join('\n');
  }
  const next=(c,lessons)=>!Array.isArray(c.sent)?undefined:lessons.find(l=>!c.sent.includes(l.id))??null;
  const key=(market,start,id)=>JSON.stringify([market,start,id]);
  return {pad,add,short,date,days,week,roster,slots,yang,next,key};
})();
if(typeof module!=='undefined')module.exports=Plan;
