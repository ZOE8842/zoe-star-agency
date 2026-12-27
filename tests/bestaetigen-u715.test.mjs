// Hotfix 7.1.5 · "Bestaetigen" bei aelterer Pruefung: Server fordert frische Pruefung an (retry "pruefung"),
// die Oberflaeche wiederholt den Druck alle 30 s bis zur Bestaetigung. Aufruf: node --test tests/bestaetigen-u715.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')
const settle = () => new Promise((r) => setImmediate(r))

async function mountScout(decideImpl, lookupTarget, clock = Date, extra = []) {
  const nodes = {}, handlers = {}, storage = new Map(), timers = []
  const lookup = (key) => nodes[key] ??= {after() {}, dataset: {}, innerHTML: '', hidden: true, addEventListener() {}, querySelectorAll() { return [] }, querySelector() { return null }, classList: {toggle() {}, remove() {}, add() {}}}
  nodes.dialog = {open: false, innerHTML: '', dataset: {}, addEventListener() {}, showModal() { this.open = true }, close() { this.open = false }, querySelector() { return null }}
  const root = {querySelector: lookup, addEventListener: (k, fn) => handlers[k] = fn}
  const store = {getItem: (k) => storage.get(k), setItem: (k, v) => storage.set(k, v)}
  const window = {sessionStorage: store, localStorage: store, location: {assign() {}}, scrollTo() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() {}}
  const ctx = vm.createContext({window, Date: clock, AbortController, Event, setInterval() {}, clearInterval() {},
    setTimeout: (f, ms) => { timers.push({f, ms}); return timers.length }, clearTimeout: (i) => { if (timers[i - 1]) timers[i - 1].f = null }})
  vm.runInContext(read('public/zoe-ui/zoe.js'), ctx)
  let version = 3
  let room = '123456789'
  // B1 (Codex-P2 0731): Profil traegt Raum (takeRoom) und Sitzung als Bindung
  const item = () => ({id: 'sec1', market: 'DE', handle: 'anna', live: true, eligible: 'free', status: 'active', version, own: false, takeRoom: room, session: 1700000000000})
  const reads = []
  const query = async input => (reads.push(input), lookupTarget && input.search ? lookupTarget(input,item()) : ({total: 1 + extra.length, items: [item(), ...extra.map(row => ({...item(), ...row}))], counts: {own: 0, live: 1, mine: 0, watch: 0}, summary: {asOf: 'Test'}}))
  const calls = []
  const decide = async (args) => { calls.push(args); return decideImpl(calls.length, args) }
  window.ZoeUI.mount({shadowRoot: root}, {query, decide}, {start: 'live', market: 'DE'})
  await settle(); await settle()
  const click = async (a, id = 'sec1') => {
    const button = {dataset: {a}, closest: (s) => s === '[data-id]' ? {dataset: {id}} : null, setAttribute() {}}
    handlers.click({target: {closest: () => button}})
    for (let i = 0; i < 6; i++) await settle()
  }
  // naechsten 30-s-Timer ausfuehren
  const tick = async (ms = 30000) => {
    const t = timers.filter((x) => x.f && x.ms === ms).shift()
    if (!t) return false
    const f = t.f; t.f = null; f()
    for (let i = 0; i < 6; i++) await settle()
    return true
  }
  const pending30 = () => timers.filter((x) => x.f && x.ms === 30000).length
  // Stand aendern und neu laden (wie der 30-s-Abgleich der App)
  const setVersion = (v) => { version = v }
  const setRoom = (r) => { room = r }
  return {click, tick, calls, reads, dialog:nodes.dialog, status: () => lookup('#take-status'), toast: () => lookup('.toast').innerHTML, pending30, setVersion, setRoom}
}

const retryErr = () => Object.assign(new Error('Frische Prüfung angefordert.'), {zoe: 'Frische Prüfung angefordert.', retry: 'pruefung'})

test('Bestaetigen bei aelterer Pruefung: "wird geprueft", dann automatisch bestaetigt', async () => {
  const ui = await mountScout((n) => { if (n < 3) throw retryErr(); return {revision: 4, previous: 'active'} })
  await ui.click('mine')
  assert.equal(ui.calls.length, 1)
  assert.match(ui.toast(), /Wird geprüft/)
  assert.equal(ui.pending30(), 1)
  await ui.tick()                       // 2. Versuch: weiter Pruefung offen
  assert.equal(ui.calls.length, 2)
  assert.equal(ui.pending30(), 1)
  await ui.tick()                       // 3. Versuch: bestaetigt
  assert.equal(ui.calls.length, 3)
  const {id, state, version, expectRoom, expectSession} = ui.calls[2]
  assert.deepEqual({id, state, version}, {id: 'sec1', state: 'mine', version: 3})
  // B1 (00): automatische Bestaetigung bindet sich an gedrueckten Raum und Sitzung
  assert.ok('expectRoom' in ui.calls[2] && 'expectSession' in ui.calls[2]); void expectRoom; void expectSession
  assert.match(ui.toast(), /Dir zugeordnet/)
  assert.equal(ui.pending30(), 0)       // kein weiterer Versuch
})

test('Wartefrist: haengender Profilabruf endet ohne neues Bestaetigen, auch bei spaeter Antwort', async () => {
  let late
  const ui = await mountScout(() => { throw retryErr() }, (_query, item) =>
    new Promise(resolve => { late = () => resolve({items: [item]}) }))
  await ui.click('mine')
  await ui.tick()
  assert.equal(typeof late, 'function')
  assert.equal(await ui.tick(), true, 'Frist des laufenden Profilabrufs fehlt')
  assert.equal(ui.status().hidden, true)
  assert.match(ui.toast(), /Profilabruf.*erneut/i)
  late()
  await settle()
  assert.equal(ui.calls.length, 1)
  assert.equal(ui.pending30(), 0)
})

test('Wartefrist: Abbrechen waehrend des Profilabrufs entfernt auch seine Frist', async () => {
  let late
  const ui = await mountScout(() => { throw retryErr() }, (_query, item) =>
    new Promise(resolve => { late = () => resolve({items: [item]}) }))
  await ui.click('mine')
  await ui.tick()
  await ui.click('cancel-take')
  assert.equal(ui.pending30(), 0)
  late()
  await settle()
  assert.equal(ui.calls.length, 1)
  assert.match(ui.toast(), /abgebrochen/)
})

test('Wartefrist: ein spaeter Abruf erhaelt nur die verbleibende Zeit der 25 Minuten',async()=>{
  let t = Date.now()
  class Clock extends Date { static now(){return t} }
  const ui = await mountScout(() => { throw retryErr() }, () => new Promise(()=>{}), Clock)
  await ui.click('mine')
  t += 25*60000 - 750
  await ui.tick()
  t += 750
  assert.equal(await ui.tick(750),true)
  assert.match(ui.toast(), /nicht rechtzeitig/)
  assert.equal(ui.calls.length,1)
  assert.equal(ui.pending30(),0)
})

test('Ablehnung aus anderem Grund (z. B. schon vergeben) beendet sofort, keine Wiederholung', async () => {
  const ui = await mountScout((n) => { if (n === 1) throw retryErr(); throw Object.assign(new Error('x'), {zoe: 'Bereits zugeordnet.'}) })
  await ui.click('mine')
  await ui.tick()
  assert.match(ui.toast(), /Bereits zugeordnet/)
  assert.equal(ui.pending30(), 0)
})

test('ohne retry-Kennzeichen kein automatischer Versuch; andere Entscheidung bricht ab', async () => {
  const a = await mountScout(() => { throw Object.assign(new Error('x'), {zoe: 'Abgelehnt.'}) })
  await a.click('mine')
  assert.equal(a.pending30(), 0)
  const b = await mountScout((n) => { if (n === 1) throw retryErr(); return {revision: 4, previous: 'active'} })
  await b.click('mine')
  assert.equal(b.pending30(), 1)
  await b.click('off')                  // Nesip blendet aus -> automatisches Bestaetigen endet
  assert.equal(b.calls.at(-1).state, 'off')
  assert.equal(await b.tick(), false)
})

test('Server und Adapter: retry nur bei fehlender frischer Pruefung, Grenzen 30 s / 25 Min.', () => {
  const act = read('app/portal/admin/zoe/actions.ts')
  assert.equal((act.match(/retry: "pruefung"/g) ?? []).length, 2)
  const adm = read('components/zoe-ui/ZoeAdmin.tsx')
  assert.match(adm, /throw Object\.assign\(fail\(res\.message\), res\.retry \? \{ retry: res\.retry \} : \{\}\)/)
  const ui = read('vendor/zoe-ui/src/ui.js')
  assert.match(ui, /AUTO_GAP_MS_U715=30000,AUTO_MAX_MS_U715=25\*60000/)
  assert.match(ui, /destroy\(\)\{disposed=true;stopAuto\(\);/)
})

test('Codex-P2: aendert sich die Version (z. B. zugeordnet und zurueckgenommen), kein Bestaetigen ohne neuen Druck', async () => {
  const ui = await mountScout((n) => { if (n === 1) throw retryErr(); return {revision: 9, previous: 'active'} })
  await ui.click('mine')
  assert.equal(ui.pending30(), 1)
  ui.setVersion(5)                       // z. B. zwischendurch zugeordnet und zurueckgenommen
  await ui.tick()
  assert.equal(ui.calls.length, 1)        // kein zweiter Aufruf mit fremder Version
  assert.match(ui.toast(), /Status hat sich geändert/)
  assert.equal(ui.pending30(), 0)
})

test('Codex-P2: globales Deaktivieren und Entscheidungen beenden das automatische Bestaetigen', () => {
  const ui = read('vendor/zoe-ui/src/ui.js')
  assert.match(ui, /if\(e\.target\.dataset\.global==='deactivate'\)\{stopAuto\(\);/)
  // Abbruch steht VOR der pending-Sperre (auch waehrend eines automatischen Versuchs)
  const flat = ui.replace(/\r?\n/g, ' ')
  assert.ok(flat.includes("includes(b.dataset.a))stopAuto();  if(!b||pending)return;"))
})

test('B1: missing row waits, retries exact handle without list filters, then clears status', async () => {
  let searches=0
  const ui=await mountScout(n=>{if(n===1) throw retryErr(); return {revision:4,previous:'active'}},(query,item)=>{
    assert.equal(query.market,'DE')
    assert.equal(query.search,'anna')
    assert.equal(query.offset,0)
    assert.equal(query.support,'all')
    searches++
    return {items:searches===1?[]:[item]}
  })
  await ui.click('mine')
  assert.equal(ui.status().hidden,false)
  assert.match(ui.status().innerHTML,/@anna/)
  await ui.tick()
  assert.equal(ui.pending30(),1)
  assert.equal(ui.calls.length,1)
  await ui.tick()
  assert.equal(searches,2)
  assert.equal(ui.calls.length,2)
  assert.equal(ui.status().hidden,true)
  assert.match(ui.toast(),/Dir zugeordnet/)
})

test('B1: cancel, failed lookup, room change and market switch', async () => {
  for (const action of ['cancel-take','market-FR','new-room']) {
    let count=0
    const ui=await mountScout(()=>{throw retryErr()},(query,item)=>{
      if(++count===1) throw Error('offline')
      return {items:[{...item,takeRoom:'987654321'}]}
    })
    await ui.click('mine')
    await ui.tick()
    assert.equal(ui.pending30(),1)
    if(action==='new-room') await ui.tick()
    else await ui.click(action)
    assert.equal(ui.calls.length,1)
    assert.equal(ui.pending30(),0)
    assert.equal(ui.status().hidden,true)
  }
})

test('B1 (Codex-P2 0731): Erstklick sendet Raum und Sitzung, Rueckgaengig nach Freigabe ebenso', async () => {
  const ui = await mountScout(() => ({revision: 4, previous: 'active'}))
  await ui.click('mine')
  assert.deepEqual({...ui.calls[0]}, {id: 'sec1', state: 'mine', version: 3, expectRoom: '123456789', expectSession: 1700000000000})
  // Freigeben (active) ohne Bindung, Rueckgaengig (= wieder mine) mit der Bindung des freigegebenen Profils
  const r = await mountScout((n) => n === 1 ? {revision: 5, previous: 'mine'} : {revision: 6, previous: 'active'})
  await r.click('active')
  assert.equal('expectRoom' in r.calls[0], false)
  await r.click('undo')
  assert.deepEqual({...r.calls[1]}, {id: 'sec1', state: 'mine', version: 5, expectRoom: '123456789', expectSession: 1700000000000})
})

test('B1 (Codex-P2 0731): Raumwechsel zwischen Anzeige und Erstklick: Server bekommt den ANGEZEIGTEN Raum', async () => {
  // Anzeige zeigt Raum 123456789; danach wechselt der Raum serverseitig. Der Klick bindet an den angezeigten Raum,
  // der Server (zoeDecide) lehnt dann ohne Anforderung ab (statisch unten belegt).
  const ui = await mountScout(() => { throw Object.assign(new Error('x'), {zoe: 'Status hat sich geändert. Nichts bestätigt, bitte neu entscheiden.'}) })
  ui.setRoom('555')                      // Server kennt jetzt einen anderen Raum, die Liste ist noch nicht neu geladen
  await ui.click('mine')
  assert.equal(ui.calls[0].expectRoom, '123456789')
  assert.equal(ui.pending30(), 0)        // kein automatisches Warten, keine Wiederholung
  assert.match(ui.toast(), /Status hat sich geändert/)
})

test('Codex-P2 (c418b6b): Rueckgaengig nach Freigabe mit Pruefanforderung wartet mit Handle und bestaetigt', async () => {
  const ui = await mountScout((n) => {
    if (n === 1) return {revision: 5, previous: 'mine'}      // Freigeben
    if (n === 2) throw retryErr()                             // Rueckgaengig = mine, Pruefung angefordert
    return {revision: 6, previous: 'active'}
  }, (query, item) => ({items: [{...item, version: 5}]}))
  await ui.click('active')
  await ui.click('undo')
  assert.match(ui.status().innerHTML, /@anna/)
  await ui.tick()
  assert.equal(ui.calls.length, 3)
  assert.deepEqual({...ui.calls[2]}, {id: 'sec1', state: 'mine', version: 5, expectRoom: '123456789', expectSession: 1700000000000})
  assert.match(ui.toast(), /Dir zugeordnet/)
})

const busy = () => Object.assign(new Error('Kein Platz'), {retry:'platz'})
test('Freier Prüfplatz wird abgewartet, danach normale Prüfung und Bestätigung',async()=>{
  const ui=await mountScout(n=>{if(n<3)throw busy();if(n===3)throw retryErr();return {revision:4,previous:'active'}})
  await ui.click('mine')
  assert.match(ui.status().innerHTML,/Warte auf einen freien Prüfplatz/)
  assert.match(ui.status().innerHTML,/Keine neue Prüfung angefordert/)
  assert.equal(ui.pending30(),1)
  await ui.tick()
  assert.match(ui.status().innerHTML,/Warte auf einen freien Prüfplatz/)
  await ui.tick()
  assert.match(ui.status().innerHTML,/Prüfung angefordert. Noch nicht reserviert/)
  await ui.tick()
  assert.equal(ui.calls.length,4)
  assert.equal(ui.pending30(),0)
  assert.match(ui.toast(),/Dir zugeordnet/)
})
test('Warten auf Prüfplatz ist abbrechbar und bleibt an den ursprünglichen Raum gebunden',async()=>{
  for (const change of ['Abbruch','Raumwechsel']){
    const ui=await mountScout(()=>{throw busy()})
    await ui.click('mine')
    if(change==='Abbruch')await ui.click('cancel-take')
    else {ui.setRoom('222');await ui.tick()}
    assert.equal(ui.calls.length,1)
    assert.equal(ui.pending30(),0)
  }
})

for (const why of ['platz','pruefung']) for(const action of ['cancel-take','market-FR','go-mine','timeout','late']){
 test(why+' laufende Bestätigung bei '+action+' beenden, späte Antwort ignorieren',async()=>{
   let t=Date.now(),late
   class Clock extends Date {static now(){return t}}
   const ui=await mountScout(n=>{
     if(n===1) throw why==='platz'?busy():retryErr()
     return new Promise(resolve=>{late=()=>resolve({revision:4,previous:'active'})})
   },undefined,Clock)
   await ui.click('mine')
   t+=25*60000-750
   await ui.tick()
   assert.equal(ui.calls.length,2)
   assert.match(ui.status().innerHTML,/cancel-take/)
   if(action==='timeout'||action==='late'){
     t+=1000
     if(action==='timeout')assert.equal(await ui.tick(750),true)
   }else await ui.click(action)
   if(action!=='late')assert.equal(ui.status().hidden,true)
   late()
   for(let i=0;i<5;i++)await settle()
   assert.equal(ui.status().hidden,true)
   assert.doesNotMatch(ui.toast(),/Dir zugeordnet/)
   if(action==='cancel-take'||action==='timeout'||action==='late')assert.match(ui.toast(),/Status prüfen/)
   assert.equal(ui.pending30(),0)
   assert.equal(ui.calls.length,2)
 })
}
test('Freier Prüfplatz bleibt auch ohne Listeneintrag der richtige Wartestatus',async()=>{
  const ui=await mountScout(()=>{throw busy()},()=>({items:[]}))
  await ui.click('mine')
  await ui.tick()
  assert.match(ui.status().innerHTML,/Warte auf einen freien Prüfplatz/)
})

for (const action of ['off','active','mine','undo']) for (const outcome of ['ok','platz','pruefung']) {
  test('Laufende Bestätigung: '+action+' gilt trotz späterer Antwort '+outcome,async()=>{
    let late
    const ui=await mountScout(n=>{
      if(n===1)return {revision:6,previous:'active'}
      if(n===2)throw retryErr()
      if(n===3)return new Promise((resolve,reject)=>{
        late=()=>outcome==='ok'?resolve({revision:4,previous:'active'}):reject(outcome==='platz'?busy():retryErr())
      })
      return {revision:7,previous:'off'}
    },undefined,Date,[{id:'sec2',handle:'bert'}])
    await ui.click('off','sec2')
    await ui.click('mine')
    await ui.tick()
    assert.equal(typeof late,'function')
    await ui.click(action,'sec2')
    assert.equal(ui.calls.length,4)
    assert.equal(ui.calls[3].id,'sec2')
    assert.equal(ui.calls[3].state,action==='undo'?'active':action)
    assert.equal(ui.status().hidden,true)
    const result=ui.toast()
    late()
    for(let i=0;i<5;i++)await settle()
    assert.equal(ui.toast(),result)
    assert.equal(ui.pending30(),0)
    await ui.click('undo')
    assert.equal(ui.calls[4].version,7)
  })
}
test('Laufende Bestätigung: Doppelklick sendet nicht erneut, Rückmeldung und Abbruch bleiben verfügbar',async()=>{
  const ui=await mountScout(n=>{if(n===1)throw busy();return new Promise(()=>{})})
  await ui.click('mine')
  await ui.tick()
  await ui.click('mine')
  assert.match(ui.toast(),/bereits gesendet/)
  assert.equal(ui.status().hidden,false)
  await ui.click('cancel-take')
  assert.equal(ui.status().hidden,true)
  assert.equal(ui.calls.length,2)
})

test('Laufende Bestätigung: mobile Navigation, Profil, Aktualisieren und Blättern bleiben bedienbar',async()=>{
  const ui=await mountScout(n=>{if(n===1)throw busy();return new Promise(()=>{})})
  await ui.click('mine')
  await ui.tick()
  for (const action of ['more','menu','profile']){
    await ui.click(action)
    assert.equal(ui.dialog.open,true,action)
    await ui.click('close')
    assert.equal(ui.dialog.open,false)
  }
  const count=ui.reads.length
  await ui.click('reload')
  assert.ok(ui.reads.length>count)
  const beforeNext=ui.reads.length
  await ui.click('next')
  // Bei nur einem Treffer springt die Ansicht anschließend zurück auf Seite 1.
  assert.ok(ui.reads.slice(beforeNext).some(q=>q.offset>0))
  assert.equal(ui.status().hidden,false)
  await ui.click('more')
  await ui.click('go-mine')
  assert.equal(ui.status().hidden,true)
  assert.equal(ui.calls.length,2)
})

for (const action of ['off','active','global-active','undo','cancel-take','go-mine']) {
  test('Keine konkurrierende Änderung desselben Profils während einer Zuordnung: '+action,async()=>{
    let late
    const ui=await mountScout(n=>{
      if(n===1)return {revision:5,previous:'off'}
      if(n===2)throw retryErr()
      if(n===3)return new Promise((_,reject)=>{late=()=>reject(busy())})
      return {revision:6,previous:'active'}
    })
    await ui.click('active')
    await ui.click('mine')
    await ui.tick()
    await ui.click(action)
    assert.equal(ui.calls.length,3)
    assert.equal(ui.status().hidden,true)
    await ui.click('off')
    assert.equal(ui.calls.length,3)
    assert.match(ui.toast(),/nicht gespeichert/i)
    late()
    for(let i=0;i<5;i++)await settle()
    assert.equal(ui.pending30(),0)
    assert.equal(ui.calls.length,3)
    await ui.click('off')
    assert.equal(ui.calls[3].state,'off')
  })
}

for(const cancel of [true,false]){
  test('Dauerhaft hängende Zuordnung endet spätestens nach 25 Minuten, Abbruch='+cancel,async()=>{
    let t=Date.now(),late
    class Clock extends Date {static now(){return t}}
    const ui=await mountScout(n=>{
      if(n===1||n===3)throw busy()
      if(n===2)return new Promise(resolve=>{late=()=>resolve({revision:4,previous:'active'})})
      if(n===4)return new Promise(()=>{})
      throw Error('Unerwartete Entscheidung')
    },undefined,Clock)
    await ui.click('mine')
    t+=30000
    await ui.tick()
    if(cancel)await ui.click('cancel-take')
    t+=24*60000+29999
    if(cancel){
      await ui.click('off')
      assert.equal(ui.calls.length,2)
      assert.match(ui.toast(),/nicht gespeichert/)
    }
    t++
    if(!cancel)assert.equal(await ui.tick(24*60000+30000),true)
    assert.equal(ui.status().hidden,true)
    assert.equal(ui.calls.length,2,'kein automatischer Folgeauftrag')
    await ui.click('mine')
    assert.equal(ui.calls.length,3,'neue ausdrückliche Entscheidung ohne Seitenreload')
    t+=30000
    await ui.tick()
    assert.equal(ui.calls.length,4)
    late()
    for(let i=0;i<5;i++)await settle()
    await ui.click('off')
    assert.equal(ui.calls.length,4,'alte Antwort darf neu laufende Zuordnung nicht freigeben')
    assert.match(ui.toast(),/nicht gespeichert/)
  })
}
