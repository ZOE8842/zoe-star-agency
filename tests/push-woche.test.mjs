import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')
const core=await import('data:text/javascript;base64,'+Buffer.from(stripTypeScriptTypes(read('lib/planung/core.ts'))).toString('base64'))
const days=['Mo','Di','Mi','Do','Fr','Sa','So']
test('Sonntagabend und Montag 00:00 Berlin gehören zur gleichen Woche, die Frist wechselt',()=>{
  for(const [a,b] of [['2026-12-20T22:59:59Z','2026-12-20T23:00:00Z'],['2026-06-21T21:59:59Z','2026-06-21T22:00:00Z']]){
    const before=core.campaign(new Date(a)), after=core.campaign(new Date(b))
    assert.equal(before.closed,false)
    assert.equal(after.closed,true)
    assert.deepEqual(before.dates,after.dates)
    assert.equal(before.dates.length,5)
  }
})
test('Neue Runde am Samstag und über den Jahreswechsel',()=>{
  assert.equal(core.campaign(new Date('2026-12-25T22:59:59Z')).start,'2026-12-23')
  const week=core.campaign(new Date('2026-12-25T23:00:00Z'))
  assert.equal(week.start,'2026-12-30')
  assert.equal(week.dates[4],'2027-01-03')
  assert.equal(week.deadline,'2026-12-28')
})
test('LIVE-Start am Vortag, Tageswechsel, kein Start bei ungültiger Zeit',()=>{
  assert.equal(core.startWindow(0,'00:00',days),'Di 23:45 – Di 23:50')
  assert.equal(core.startWindow(4,'00:10',days),'Sa 23:55 – So 00:00')
  assert.equal(core.startWindow(0,'20:30',days),'Mi 20:15 – Mi 20:20')
  for(const value of ['24:00','12:99',''])assert.equal(core.startWindow(0,value,days),'')
})
test('Vorschau erst hinter beiden Zugriffsprüfungen, keine Schreibwege',()=>{
  const page=read('app/portal/admin/planung/page.tsx')
  assert.ok(page.indexOf('await requireAdmin()')<page.indexOf('await hasLiveAccess'))
  assert.ok(page.indexOf('await hasLiveAccess')<page.indexOf('await loadSnapshot'))
  assert.ok(page.indexOf('await loadSnapshot')<page.indexOf('<PlanungStart'))
  assert.match(page,/issue="outdated"/)
  assert.match(page,/<PlanungClient snapshot=/)
  const components=read('components/planung/PlanungStart.tsx')+read('components/planung/PushFields.tsx')
  assert.doesNotMatch(components,/fetch\(|\.rpc\(|\.insert\(|\.update\(|type="submit"|ZOE_PLANUNG_SNAPSHOT/)
})

// Integration 1.4 (Codex-P2 aus 1.3): "kein Push" loescht die eingegebenen Zeiten nicht
test('Kein Push behält die Zeiten, gespeichert wird bei Verzicht nichts', () => {
  const fields = readFileSync(new URL('../components/planung/PushFields.tsx', import.meta.url), 'utf8')
  assert.match(fields, /change\(\{ skip: e\.target\.checked, times: value\.times \}\)/)
  const link = readFileSync(new URL('../app/push/PushLink.tsx', import.meta.url), 'utf8')
  assert.match(link, /const slots: Slots = skip \? EMPTY : times;/)
})
