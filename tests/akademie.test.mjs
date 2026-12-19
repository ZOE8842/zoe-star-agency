import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

const read = p => readFileSync(new URL('../'+p, import.meta.url), 'utf8')
const moduleUrl = ts => 'data:text/javascript;base64,'+Buffer.from(stripTypeScriptTypes(ts)).toString('base64')
const core = moduleUrl(read('lib/planung/core.ts'))
const {academyPreview} = await import(moduleUrl(read('lib/planung/akademie.ts').replace('"./core"',JSON.stringify(core))))
const group = (ids, market='DE', current=true) => ({market,label:'Test',current,ids})
const person = (id, sent=[], opts={}) => ({id,handle:'user_'+id,market:'DE',active:true,sent,...opts})
const dataset = () => ({
  groups:[group(['10001','10002','10003']),group(['10001']),group(['10004'],'DE',false),group(['10005'],'FR')],
  people:[person('10001',['a','c']),person('10002',null),person('10003',['a','b','c']),person('10004'),
    person('10005',[],{market:'FR'}),person('10006',[],{extra:true})],
  lessons:['a','b','c'].map(id=>({id,title:'Kurs '+id})),
})
test('Aktuelle Gruppen, bestätigte Einzelpersonen und nächste fehlende Lektion je ID',()=>{
  const input=dataset(),original=structuredClone(input)
  const p=academyPreview(input,'DE')
  assert.deepEqual([p.due,p.held,p.done],[2,1,1])
  assert.deepEqual(p.batches.map(b=>[b.lessonId,b.recipients.map(r=>r.id)]),[['a',['10006']],['b',['10001']]])
  assert.deepEqual(academyPreview(input,'DE'),p)
  assert.deepEqual(input,original)
})
test('FR-Schulungen unabhängig von der Sperre für französische Push-Zeiten',()=>{
  const p=academyPreview(dataset(),'FR')
  assert.equal(p.due,1)
  assert.equal(p.batches[0].recipients[0].id,'10005')
})
test('Gesperrte, inaktive und widersprüchliche Profile erhalten keine Aufgabe',()=>{
  const input=dataset()
  input.people.push(person('10001',[],{blocked:true}),person('10006',[],{active:false}))
  assert.equal(academyPreview(input,'DE').due,0)
})
test('Unklare Versandhistorien bleiben zurückgestellt, identische Verläufe zählen einmal',()=>{
  const input=dataset()
  input.people.push(person('10001',['c','a','c']),person('10002',[]),person('10006',['a']))
  const p=academyPreview(input,'DE')
  assert.deepEqual([p.due,p.held,p.done],[1,2,1])
  assert.equal(p.batches[0].recipients[0].id,'10001')
})
test('Fehlende oder doppelte Lektionen und Namenskonflikte blockieren die Vorschau',()=>{
  const input=dataset()
  assert.equal(academyPreview({...input,lessons:[]},'DE').ok,false)
  assert.equal(academyPreview({...input,lessons:[...input.lessons,input.lessons[0]]},'DE').ok,false)
  input.people.push(person('10007',[],{handle:'USER_10001'}))
  assert.equal(academyPreview(input,'DE').ok,false)
})
test('Eine aktive ID in beiden Ländern wird in keiner Gruppe doppelt eingeplant',()=>{
  const input=dataset()
  input.people.push(person('10001',[],{market:'FR', extra:true}))
  for(const market of ['DE','FR']){
    const p=academyPreview(input,market)
    assert.equal(p.batches.some(b=>b.recipients.some(r=>r.id==='10001')),false)
  }
})
