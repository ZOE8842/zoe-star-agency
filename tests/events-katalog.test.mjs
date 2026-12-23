// Paket 1.8.1 (16 Events): Pakettests unverändert gegen lib/events/katalog.ts, dazu Adapter-Tests (Aura).
// podium_testfall = Testbeleg mit gerundeten Werten, NIE Live-Quelle.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
const src = readFileSync(new URL('../lib/events/katalog.ts', import.meta.url), 'utf8');
const {catalog, crewPosition, quellenAus, activityIdAusLink} = await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(src)).toString('base64'));
const read=n=>JSON.parse(readFileSync(new URL('fixtures/events/'+n,import.meta.url)));
const e=read('nie_ohne_mein_team.json'),s=read('podium_testfall_2026-12-20.json'),z={id:e.activityId,title:'Short Challenge'},pos=x=>crewPosition(e,x,'ZOE Star');
test('ZOE und TikTok trotz gleicher ID getrennt, zwei Links eine Kampagne',()=>{
 assert.equal(catalog([e,{...e,url:e.url+'&x=1'}],[z]).length,2);
 for(const origin of ['tiktok','zoe'])assert.deepEqual(catalog([e],[z],origin).map(r=>r.origin),[origin]);
});
test('Keine Rundung der 19-stelligen ID, kein fremder Link',()=>{
 for(const r of [{activityId:Number(e.activityId)},{url:e.url.replace('www.tiktok.com','example.org')},{url:e.url+'&activityId=123'}])assert.throws(()=>catalog([{...e,...r}],[]));
});
test('Podium 2/1/3, gerundete Abstände',()=>{
 assert.deepEqual(pos(s),{rank:2,points:1370000,behind:330000,lead:30000,approximate:true,sourceTimestamp:null,observedDate:'2026-12-20'});
});
test('Kein Vermischen von Crew, Creator und anderen Kampagnen',()=>{
 assert.equal(pos({...s,ranking:'creator'}),null);assert.equal(pos({...s,activityId:'123'}),null);
});
test('Fehlende Nachbarn bleiben leer, doppelte Ränge gesperrt',()=>{
 assert.equal(pos({...s,rows:s.rows.slice(0,2)}).lead,null);assert.equal(pos({...s,rows:[...s.rows,s.rows[0]]}),null);
});
test('Keine erfundene Anmeldezeit oder FR-Freigabe',()=>{
 assert.equal(e.registrationDeadline,null);assert(!e.residence.includes('FR'));assert.equal(e.doubleGifts.length,4);
});

test('Adapter: Backstage-Eigenkampagnen zählen als ZOE, Portal-TikTok ohne Kampagnen-ID wird nicht zugeordnet, keine Namenszuordnung', () => {
  const portal = [
    {id: 'a1', title: 'Short Challenge', source: 'agency', registration_url: null},
    {id: 'a2', title: 'Nie ohne mein Team', source: 'tiktok', registration_url: null},
    {id: 'a3', title: 'Link', source: 'tiktok', registration_url: e.url},
  ]
  const bs = [{id: '7600000000000000001', name: 'Short Challenge', herkunft: 'eigen'},
              {id: e.activityId, name: '[LIVE] Team', herkunft: 'tiktok'}]
  const q = quellenAus(portal, bs, [e])
  assert.equal(q.nichtZugeordnet, 1)
  assert.equal(q.tiktok.length, 1) // Regeldatei, Backstage und Portal-Link sind dieselbe Kampagne
  assert.equal(q.tiktok[0].quelle, 'Regeldatei')
  // gleicher Name in Portal und Backstage bleibt getrennt (keine Zuordnung über den Namen)
  assert.equal(q.zoe.length, 2)
  const alle = catalog(q.tiktok, q.zoe)
  assert.deepEqual(alle.map((r) => r.origin), ['tiktok', 'zoe', 'zoe'])
  assert.equal(catalog(q.tiktok, q.zoe, 'zoe').length, 2)
  // Codex P2: Link aus dem Portal bleibt erhalten, wenn die Backstage-Quelle zuerst kommt
  const q2 = quellenAus([portal[2]], [bs[1]], [])
  assert.equal(q2.tiktok.length, 1); assert.equal(q2.tiktok[0].quelle, 'Backstage'); assert.equal(q2.tiktok[0].url, e.url)
  assert.equal(activityIdAusLink('https://www.tiktok.com/x?lang=fr-FR'), null)
  assert.equal(activityIdAusLink('https://example.org/x?activityId=7716897736214301447'), null)
})

test('Leser-Format (exakt, mit Quellzeit und teamId) passt zu crewPosition; andere Kampagne oder Einzelrangliste ergibt nichts', () => {
  const stand = {activityId: e.activityId, ranking: 'crew', rounded: false, sourceTimestamp: '2026-12-20T02:56:48.000Z',
    observedDate: '2026-12-20', rows: [{rank: 1, name: 'A', points: 300, teamId: '1'}, {rank: 2, name: 'ZOE Star', points: 200, teamId: '2'}, {rank: 3, name: 'C', points: 150, teamId: '3'}]}
  const p = crewPosition({...e, origin: 'tiktok'}, stand, 'ZOE Star')
  assert.deepEqual([p.rank, p.points, p.behind, p.lead, p.approximate, p.sourceTimestamp], [2, 200, 100, 50, false, '2026-12-20T02:56:48.000Z'])
  assert.equal(crewPosition({...e, origin: 'tiktok'}, {...stand, ranking: 'creator'}, 'ZOE Star'), null)
  assert.equal(crewPosition({...e, origin: 'tiktok'}, null, 'ZOE Star'), null)
})
