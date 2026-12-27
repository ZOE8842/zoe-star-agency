// Paket 112: Teilstand des Team-LIVE-Lesers in der Kachel "Jetzt LIVE".
// Ohne Präfix "Teilstand:" bleibt alles wie bisher; mit Präfix nur Zahlen aus der Notiz,
// und nur wenn die Notiz zu genau der gezeigten Team-Messung gehört.
const {test}=require('node:test')
const {readFileSync}=require('node:fs')
const {stripTypeScriptTypes}=require('node:module')
const assert=require('node:assert/strict')
const server=readFileSync('lib/zoe-ui/server.ts','utf8').replace(/\r\n/g,'\n')   // Zeilenenden vereinheitlichen

// teamTeilstand samt Regel aus dem Quelltext lösen (wie die übrigen Quelltests)
const a=server.indexOf('const TEILSTAND_RE')
const b=server.indexOf('\n}\n',server.indexOf('export function teamTeilstand('))
assert.ok(a>=0&&b>a,'teamTeilstand im Server gefunden')
const teamTeilstand=new Function(stripTypeScriptTypes(server.slice(a,b+3).replace('export function','function'))+';return teamTeilstand')()

// teamTileSource wie im Server, mit fester Zeitformatierung
const c=server.indexOf('function teamTileSource(')
const d=server.indexOf('\n}\n',c)
const teamTileSource=new Function('formatLocal','TZ',stripTypeScriptTypes(server.slice(c,d+3))+';return teamTileSource')(s=>s,'Europe/Berlin')

const at=Date.parse('2026-12-27T05:08:16.010Z')
const daten=(note,{markt='DE',zeit=at,zeilen=1}={})=>({
  health:Array.from({length:zeilen},()=>({service:'backstage_team_live',market:markt,lastSuccessAt:zeit})),
  healthNotes:Array.from({length:zeilen},()=>({service:'backstage_team_live',market:markt,roomsSeen:4,note})),
})

test('ohne Präfix kein Hinweis, Kachel unverändert "vollständige Team-Liste"',()=>{
  for(const note of ['Jetzt LIVE Detail (netz): 2 von 2, Diamanten 5','',null,' Teilstand: 4 von 5, 1 Zeile unlesbar','teilstand: 4 von 5, 1 Zeile unlesbar']){
    assert.equal(teamTeilstand(daten(note),'DE',at),null,String(note))
  }
  assert.equal(teamTileSource({teamAt:at},null).note,'vollständige Team-Liste, Stand '+new Date(at).toISOString())
  assert.equal(teamTileSource({teamAt:at}).source,'Backstage Jetzt LIVE (Team, alle Seiten)')
})

test('mit Präfix: Hinweis aus den Zahlen, nicht mehr "vollständig"',()=>{
  const t=teamTeilstand(daten('Teilstand: 4 von 5, 1 Zeile unlesbar (handle_form), Diamanten 12'),'DE',at)
  assert.equal(t,'Teilstand: 4 von 5 gelesen, 1 Zeile unlesbar')
  const k=teamTileSource({teamAt:at},t)
  assert.equal(k.note,'Teilstand: 4 von 5 gelesen, 1 Zeile unlesbar · Team-Liste, Stand '+new Date(at).toISOString())
  assert.equal(k.source,'Backstage Jetzt LIVE (Team, Teilstand)')
  assert.doesNotMatch(k.note,/vollständig/)
  // Mehrere Zeilen, ohne Codeklammer, Satzende
  assert.equal(teamTeilstand(daten('Teilstand: 7 von 10, 3 Zeile unlesbar'),'DE',at),'Teilstand: 7 von 10 gelesen, 3 Zeilen unlesbar')
  // Ergänzte Übersicht behält ihren Text, der Teilstand wird angehängt
  assert.match(teamTileSource({teamAt:at,pageOneAt:at},t).note,/ergänzt aus Team-Liste, Stand .* · Teilstand: 4 von 5 gelesen, 1 Zeile unlesbar$/)
})

test('kein Hinweis bei fremder Messung, anderem Markt, mehrdeutigen Zeilen oder unplausiblen Zahlen',()=>{
  const note='Teilstand: 4 von 5, 1 Zeile unlesbar (handle_form)'
  assert.equal(teamTeilstand(daten(note,{zeit:at-1}),'DE',at),null,'andere Messzeit')
  assert.equal(teamTeilstand(daten(note,{markt:'FR'}),'DE',at),null,'anderer Markt')
  assert.equal(teamTeilstand(daten(note,{zeilen:2}),'DE',at),null,'zwei Zeilen')
  assert.equal(teamTeilstand(daten(note),'DE',undefined),null,'ohne Messzeit')
  assert.equal(teamTeilstand(daten('Teilstand: 5 von 5, 1 Zeile unlesbar'),'DE',at),null,'k+v>n')
  assert.equal(teamTeilstand(daten('Teilstand: 4 von 5, 0 Zeile unlesbar'),'DE',at),null,'v=0')
  assert.equal(teamTeilstand(daten('Teilstand: 4 von 5, 1 Zeile unlesbar (<b>x</b>)'),'DE',at),null,'fremde Zeichen im Code')
  assert.equal(teamTeilstand(daten('Teilstand: 4 von 5, 1 Zeile unlesbar @anna'),'DE',at),null,'Zusatztext ohne Komma')
})

test('Kachel ruft den Teilstand mit Markt und Messzeit der gezeigten Team-Liste ab',()=>{
  assert.equal(server.split('...teamTileSource(teamed, teamTeilstand(data, req.market, teamed.teamAt))').length,2)
})
