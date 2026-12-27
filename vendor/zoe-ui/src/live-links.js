// One current LIVE page, opened only after an explicit click. No session forwarding.
// Agent 04 (Abgleich 1.7/1.6): kein zweiter Link-Bau im Browser. Der Server liefert p.liveUrl
// (lib/live/view.ts tiktokLiveUrl). Hier nur die Sperrregeln und der exakte Abgleich mit dem Handle.
function directLiveURL(p,market){
 if(!p||p.live!==true||p.market!==market||p.hidden||p.status==='taken'||p.status==='off')return '';
 if(!p.own && p.eligible!=='free')return '';
 const name=typeof p.handle==='string'?p.handle.trim().replace(/^@/,''):'';
 if(!/^[a-zA-Z0-9._]{2,24}$/.test(name)||(p.own!==true&&name.startsWith('.'))||name.endsWith('.'))return '';
 const url='https://www.tiktok.com/@'+name.toLowerCase()+'/live';
 return typeof p.liveUrl==='string'&&p.liveUrl===url?url:'';
}
function liveLink(url,handle){
 if(!url)return '';
 return '<a class="zoe-live-link" href="'+esc(url)+'" target="_blank" rel="noopener noreferrer" aria-label="LIVE von '+esc(handle)+' auf TikTok öffnen">TikTok LIVE '+ic('ExternalLink',16)+'</a>';
}
function roomTestURL(p,publicURL){
 if(!publicURL)return '';
 // Agent 04 (Hinweis 00): fremde Profile (Scout) nie einbetten. www.tiktok.com ist per CSP
 // ueberall gesperrt; dort bleibt nur "LIVE auf TikTok oeffnen".
 if(!p.own)return '';
 // Only supplied by an authorized server-side adapter for the selected team.
 return typeof p.backstageRoomId==='string' && /^[1-9][0-9]{0,19}$/.test(p.backstageRoomId)
  ? 'https://live-backstage.tiktok.com/portal/anchor/live/room?id='+p.backstageRoomId+'&enter_from=live_list':'';
}
function roomTestMarkup(p,url,external){
 return '<div class="room-test" data-id="'+esc(p.id)+'"><p>Backstage · @'+esc(p.handle)+'</p>'+
   '<p class="room-help">Kein Bild? Öffne das LIVE direkt auf TikTok.</p>'+liveLink(external,p.handle)+
   '<iframe title="Backstage LIVE" src="'+esc(url)+'" referrerpolicy="no-referrer" sandbox="allow-scripts allow-same-origin" allowfullscreen></iframe>'+
   btn('profile','Zurück zum Profil','restore')+'</div>';
}
