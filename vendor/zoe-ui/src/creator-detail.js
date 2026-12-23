// Uses the shell's esc(), fmt() and time() helpers. Dates are source timestamps.
function creatorDetailPanel(detail,sourceState,roomWs) {
  if (!detail) return '';
  const clock = new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
  const instant = stamp => esc(clock.format(stamp));
  const flag = v => v == null ? '–' : v ? 'Ja' : 'Nein';
  const fact = (name, value) => '<div><dt>'+name+'</dt><dd>'+esc(value)+'</dd></div>';
  const o = detail.official;
  const official = detail.own===false ? '' : o ? '<h3>Entwicklung · '+esc(o.month)+'</h3><small>Backstage · '+instant(o.at)+' Uhr</small>'+
    '<dl>'+fact('LIVE-Zeit',time(o.liveMinutes))+fact('Diamanten (Monat)',fmt(o.diamonds))+fact('Agenturanteil USD',o.revenueUsd==null?'–':Number(o.revenueUsd).toLocaleString('de-DE',{minimumFractionDigits:2,maximumFractionDigits:2}))+fact('Gültige Tage',fmt(o.validDays))+
    fact('Liga',o.league || '–')+fact('Star Creator',flag(o.starCreator))+
    fact('LIVE Pro',flag(o.livePro))+fact('Graduierungen',fmt(o.graduations))+'</dl>'+(o.league==null&&o.starCreator==null&&o.livePro==null&&o.graduations==null?'<small>Liga, Star Creator, LIVE Pro und Graduierung fehlen noch (Teamliste mit stabiler ID offen).</small>':'') :
    '<small>Monatswerte und Status aus Backstage fehlen noch.</small>';
  const rows = detail.history.map(r => {
    const state = r.state==='ended'?'Ende gemeldet':r.state==='live'?'LIVE gemeldet':'Status unklar';
    return '<li><div><b>'+(r.start==null?'Start unbekannt':'Start '+instant(r.start))+'</b>'+
      (r.minutesAtObservation==null?'':'<span>'+time(r.minutesAtObservation)+' bis zur Meldung</span>')+'</div>'+
      '<small>'+esc(r.source)+' · '+state+' · '+instant(r.at)+'</small>'+
      (r.diamonds==null?'':'<small>'+fmt(r.diamonds)+' Diamanten berechnet (Geschenke × Katalogpreis)'/* 7.1.9: kein Messwert */+(r.partial?' (Teilwert)':'')+' · '+instant(r.measured)+'</small>')+'</li>';
  });
  // H2: Belegte Geschenke bleiben sichtbar, bei Ausfall ist eine Null nicht belastbar.
  const total = detail.support?.giftTotal;
  const visits=detail.support?.visitTotal, room=detail.support?.inRoomTotal;
  const counts=[
    total?fmt(total)+(total===1?' Geschenkereignis':' Geschenkereignisse')+(sourceState==='inactive'?' (unvollständig)':'')+' an den Creator':'',
    visits?fmt(visits)+(visits===1?' Eintritt':' Eintritte'):'',
    room?fmt(room)+(room===1?' Geschenkereignis':' Geschenkereignisse')+' im Raum (Empfänger offen)':'',
    sourceState==='inactive'?'Erfassung '+esc(supWhy(roomWs).k):''
  ].filter(Boolean);
  const summary=sourceState==='missing'?'Daten fehlen':counts.join(' · ')||'0 Geschenkereignisse';
  const tips = (!detail.connected?'Raumdaten nicht verbunden.':detail.ambiguous?'Widersprüchliche Einträge ausgeblendet.':rows.length?'':'Kein bestätigter Raum im geladenen Zeitraum.');
  return '<section class="creator-detail" aria-label="Creator-Entwicklung">'+official+
    (detail.support?'<details><summary>Supporter-Historie · 30 Tage · '+summary+'</summary>'+supportBlock({supporter:detail.support},sourceState,roomWs)+'</details>':'')+
    '<h3>Raummeldungen · '+(detail.days===30?'letzte 30 Tage':'aktueller Ausschnitt')+'</h3><small>Berliner Zeit · Ausschnitt aus dem Feed</small>'+
    (tips?'<p>'+tips+'</p>':'')+(rows.length?'<ul>'+rows.slice(0,3).join('')+'</ul>':'')+
    (rows.length>3?'<details><summary>Weitere Meldungen ('+(rows.length-3)+')</summary><ul>'+rows.slice(3).join('')+'</ul></details>':'')+'</section>';
}
