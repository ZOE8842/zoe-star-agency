import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
// Paket 1.8 events16, Tests unverändert gegen lib/events/rechner.ts
const src = readFileSync(new URL('../lib/events/rechner.ts', import.meta.url), 'utf8');
const { shortChallenge, liveFest } = await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(src)).toString('base64'));

const opts = { creatorId:'demo', start:'2026-11-02', end:'2026-11-11', zone:'Europe/Berlin',
  asOf:'2026-11-12T00:00:00+01:00', complete:true };
function run(sessions, other={}) {return shortChallenge({...opts,sessions,...other});}
function session(id, startedAt, minutes) {
  return {id, creatorId:'demo', startedAt,
    endedAt:new Date(Date.parse(startedAt)+minutes*60000).toISOString()};
}
const day = (i,m) => session('s'+i, '2026-11-0'+i+'T10:00:00+01:00', m);
const eight = Array.from({length:8},(_,i)=>day(i+2,150));
test('Genau 20 Stunden und 8 Tage, andere Creator und Dubletten zählen nicht',()=>{
  const x = run([...eight, eight[0],{...eight[1],creatorId:'other'}]);
  assert.equal(x.status,'erreicht');
  assert.equal(x.result.elapsedMs,72000000);
  assert.equal(x.result.validDays,8);
  assert.equal(x.duplicates,1);
});
test('Stunden und Tage sind unabhängig',()=>{
  assert.equal(run(eight.slice(1).map((_,i)=>day(i+2,180))).status,'verfehlt');
  assert.equal(run(eight.map((_,i)=>day(i+2,61))).status,'verfehlt');
});
test('Zwei einzelne Abschnitte zählen zeitlich, aber nicht als ein langer Stream',()=>{
  const x=run([day(2,30),session('b','2026-11-02T10:30:00+01:00',31),day(3,60),day(4,61)]);
  assert.deepEqual(x.result.validDates,['2026-11-04']);
  assert.equal(x.result.elapsedMs,182*60000);
});
test('Keine Doppelzeit durch Überlappungen',()=>{
  const x=run([day(2,50),session('b','2026-11-02T10:15:00+01:00',50)]);
  assert.equal(x.result.elapsedMs,65*60000);
  assert.equal(x.result.validDays,0);
});
test('Zeitraum an beiden lokalen Grenzen beschneiden',()=>{
  const x=run([session('a','2026-11-01T22:30:00Z',91),
    session('b','2026-11-11T22:15:00Z',120)],{asOf:'2026-11-13T00:00:00Z'});
  assert.equal(x.result.elapsedMs,106*60000);
  assert.deepEqual(x.result.validDates,['2026-11-02']);
});
test('Sommer- und Winterzeit mit 23 bzw. 25 Stunden',()=>{
  for (const [date,h] of [['2026-03-29',23],['2026-10-25',25]]) {
    const x=run([session('dst',date+'T00:00:00+03:00',27*60)],{start:date,end:date});
    assert.equal(x.result.elapsedMs,h*3600000);
  }
});
test('Laufende und künftige Runden ohne Endurteil',()=>{
  assert.equal(run([],{asOf:'2026-11-01T23:00:00Z'}).status,'laufend');
  assert.equal(run([],{asOf:'2026-10-31T23:00:00Z'}).status,'geplant');
});
test('Unklare oder fehlende Angaben bleiben erkennbar',()=>{
  for(const item of [{complete:false},{zone:'?/?'},{start:'2026-11-31'},{asOf:'2026-11-05T12:00'},{sessions:null}])
    assert.equal(run([] ,item).status,'unklar');
  assert.equal(run([{...day(2,90),endedAt:null}]).status,'unklar');
  const conflict=run([day(2,90),day(2,80)]);
  assert.equal(conflict.status,'unklar');
  assert.equal(conflict.result.elapsedMs,0);
  assert.equal(run([]).status,'verfehlt');
});
const official={source:'Backstage · interne Grafik', asOf:'2026-12-18T22:52:00+01:00',
  league:'Global Bronze',rank:165,total:1242863,diamondPoints:1243338,milestonePoints:0,
  above:{rank:164,total:1251012,gap:8149}, below:{rank:166,total:1241265,gap:1598},
  milestone:{diamonds:1243338,target:5119972,remaining:3876634,reward:4700000}};
test('ZOE-Grafik vom 18.12. enthält eine Abweichung von 475 Punkten',()=>{
  const x=liveFest(official);
  assert.equal(x.status,'widersprüchlich');
  assert.equal(x.conflicts.length,1);
  assert.equal(x.total,1242863);
  assert.equal(x.diamondPoints-x.total,475);
  assert.equal(x.behind,8149);
  assert.equal(x.lead,1598);
  assert.equal(x.milestone.remaining,3876634);
  assert.equal(x.milestonePoints,0);
});
test('Lücken bleiben leer, widersprüchliche Ränge und Abstände werden markiert',()=>{
  assert.equal(liveFest().status,'unvollständig');
  assert.equal(liveFest().total,null);
  assert.equal(liveFest({...official,above:{rank:162,total:2000000}}).behind,null);
  assert.equal(liveFest({...official,below:{...official.below,gap:60}}).lead,null);
  assert.equal(liveFest({...official,diamondPoints:official.total}).status,'plausibel');
});
