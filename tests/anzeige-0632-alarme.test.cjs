// ANZEIGE-0632 / STUDIO-0652 (Codex zu 9be44e3): gespeicherte Raumalarme (live_alerts) bleiben vollstaendig
// gelistet und gezaehlt, auch ein alter Alarm fuer einen reinen Backstage-Vorschlag. Neue Frei-Alarme entstehen
// nur nach istFreiKandidat (computeAlerts). Glocke = Geschenkhinweise je Ereignis, eine andere Alarmart.
// Nur lokal, synthetische Daten, kein Netz, keine Schreibaufrufe. Aufruf: node --test tests/anzeige-0632-alarme.test.cjs
const {test}=require('node:test')
// A1-Folge: Keyset-Abfragen in Fakes nachbilden
const {keyset}=require('./helpers/keyset-emul.cjs')
const assert=require('node:assert/strict')
const ts=require('typescript')
const fs=require('node:fs'),path=require('node:path')
const modules=new Map()
function readModule(name,base=process.cwd()){
  if (name==='zod'||name.startsWith('node:')) return require(name)
  if (!name.startsWith('.')&&!name.startsWith('@/')) throw Error('Unerwarteter Import '+name)
  const file=path.resolve(name.startsWith('@/')?process.cwd():base,name.replace(/^@\//,''))+'.ts'
  if(modules.has(file))return modules.get(file)
  const exports={}
  modules.set(file,exports)
  const js=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText
  new Function('exports','require',js)(exports,id=>readModule(id,path.dirname(file)))
  return exports
}
const {zoeQueryData}=readModule('./lib/zoe-ui/server')
const {loadLiveData}=readModule('./lib/live/data')
const now=Date.parse('2026-12-25T12:00:00Z')
const at=new Date(now-30000).toISOString()

// Reiner Backstage-Vorschlag (nicht in der Masterliste) mit einem ALTEN, ungesehenen gespeicherten Raumalarm
function fake(){
  const market='DE'
  const room={market,room_id:'300300',creator_id:'bs_only',handle:'bs_only',in_master:false,labels:['backstage'],is_team:false,status:'live',status_at:at,started_at:at,first_seen_at:at,source:'scout_feed',diamonds_session:null,likes_total:null,viewers_now:5,viewers_total:9,observed_since:null}
  const data={
    live_rooms:[room],
    live_eligibility_checks:[{market,creator_id:'bs_only',room_id:'300300',result:'eligible',checked_at:at,source:'backstage_pruefdienst',reason:'zoe:invite:regular'}],
    live_source_health:['scout_feed','room_ws','backstage_team_live'].map(service=>({market,service,state:'ok',last_success_at:at,reported_at:at})),
    live_alert_settings:{armed_at:at},
    live_alerts:[{id:1,market,creator_id:'bs_only',handle:'bs_only',room_id:'300300',created_at:at,checked_at:at,seen_at:null}],
  }
  return {from(name){
    let rows=data[name]??[]
    const ops=[]
    const obj=new Proxy({}, {get:(_,key)=>{
      if(key==='then')return (resolve)=>{const d=keyset(rows,ops);resolve({error:null,data:d,count:Array.isArray(d)?d.length:1})}
      if(['insert','update','delete','upsert','rpc'].includes(key)) throw Error('Schreiben verboten')
      return (...a)=>{
        if(name==='live_rooms'&&key==='eq'&&a[0]==='is_team')rows=rows.filter(r=>r.is_team===a[1])
        ops.push([key,a]);return obj
      }
    }})
    return obj
  }}
}

test('alter gespeicherter Backstage-Alarm bleibt gezaehlt (strikt und ZOE-Ansicht)', async()=>{
  const strict=await loadLiveData(fake(),now)
  assert.equal(strict.alertsOpen,1)
  const zoe=await loadLiveData(fake(),now,undefined,'zoe-display')
  assert.equal(zoe.alertsOpen,1)
  const r=await zoeQueryData(fake(),{market:'DE',view:'live',search:'',only:false,order:'diamonds',offset:0,limit:30},now,'test_viewer')
  assert.equal(r.ok,true,r.message)
  // gespeicherte Raumalarme, nicht die Glocke (Geschenkhinweise)
  assert.equal(r.data.diagnose.alertsOpen,1)
  // Frische positive Prüfung und LIVE-Sichtung aus Backstage.
  assert.ok(r.data.items.some(p=>p.eligible==='free' && p.quelle==='backstage'))
  assert.equal(r.data.counts.live,1)
})

test('Frei-Alarm nutzt die gemeinsame Quellenprüfung und behält needs', ()=>{
  const sync=fs.readFileSync('lib/sync/live-rooms.ts','utf8')
  const block=/if \(sig\.alertKey\) \{([\s\S]*?)live_raise_alert/.exec(sync)
  assert.ok(block)
  assert.match(block[1],/if \(!istFreiKandidat\(s, "zoe"\)\) continue;/)
  assert.match(sync,/needs\.add\(`\$\{s\.market\}\|\$\{s\.row\.creator_id\}\|\$\{s\.room\}`\);/)
  // keine nachtraegliche Ausblendung gespeicherter Alarme
  for(const f of ['lib/live/data.ts','lib/recruiting/data.ts','lib/zoe-ui/server.ts'])
    assert.doesNotMatch(fs.readFileSync(f,'utf8'),/alarmSichtbar|currentAlerts\.length/,f)
})
