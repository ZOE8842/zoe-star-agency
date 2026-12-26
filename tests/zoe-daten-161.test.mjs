import {readFileSync} from "node:fs"
import {stripTypeScriptTypes} from "node:module"
import test from "node:test"
import assert from "node:assert/strict"
// Node 24, isolierte reine Funktionen aus dem Integrationszweig, keine Datenbank.
async function pure(path) {
 const src=stripTypeScriptTypes(readFileSync(path,'utf8')).replace('from "./rules"','from "' + new URL('../lib/push/rules.ts',import.meta.url).href + '"')
 return import("data:text/javascript;base64,"+Buffer.from(src).toString("base64"))
}
const {queryProfiles,inView,istFreiLive,supportMatches}=await pure("lib/zoe-ui/model.ts")
const {testWeek,pushDeadline}=await pure("lib/push/time.ts")
const {pushDates,personalMessage}=await pure("lib/push/dates.ts")
const {slotsOk,liveWindow,yangLines}=await pure("lib/push/rules.ts")
const p={market:'DE',own:false,handle:'probe',id:'example',status:'active',eligible:'free',live:true}
const req={view:'live',market:'DE',limit:24,offset:0,order:'diamonds',only:false,search:''}
test('81 eigene Lives, alle abrufbar, sortiert, DE und FR getrennt',()=>{
 const rows=Array.from({length:81},(_,i)=>({...p,own:true,handle:'live'+i,id:'a'+i,diamonds:i}))
 const result=queryProfiles([...rows,p,{...p,own:true,live:false},{...p,own:true,market:'FR'}],{...req,view:'today'})
 assert.equal(result.total,81);assert.deepEqual(result.items.map(x=>x.diamonds),rows.map(x=>x.diamonds).reverse())
})
test('Scouting zeigt nur geprueft freie LIVE-Profile (Update 7, Korrektur Nesip 22.12.)',()=>{
 assert.ok(inView(p,'live'))
 assert.ok(istFreiLive(p))
 for(const diff of [{eligible:'bound'},{eligible:'unknown'},{status:'mine'},{status:'taken'},{status:'off'},{hidden:true},{live:false},{live:null},{own:true},{id:''},{handle:'x'}])assert.ok(!inView({...p,...diff},'live'))
})
test('Masterliste mit 50.000 simulierten Datensätzen paginiert bis zum letzten',()=>{
 const all=Array.from({length:50000},(_,i)=>({...p,id:'a'+i,diamonds:i}))
 const q=queryProfiles(all,{...req,view:'master',offset:49992})
 assert.equal(q.total,50000);assert.equal(q.items.length,8);assert.equal(q.items.at(-1).diamonds,0)
})
test('Besuch allein ist kein Geschenk',()=>{
 const visitor={...p,supporter:{state:'ok',giftTotal:0,visitTotal:3}}
 assert.ok(supportMatches(visitor,{...req,support:'visit'}))
 assert.ok(!supportMatches(visitor,{...req,support:'gift'}))
})
test('Mittwoch bis Sonntag, Frist Montag 00 Uhr in Berlin',()=>{
 const w=testWeek(new Date('2026-12-20T22:59:59Z'))
 assert.equal(w,'2026-12-23');assert.equal(pushDeadline(w).toISOString(),'2026-12-20T23:00:00.000Z')
 assert.equal(pushDates(w,'DE').end,'2026-12-27')
 assert.equal(testWeek(new Date('2026-12-20T23:00:00Z')),w)
 assert.match(personalMessage(w,'DE','LINK'),/endgültig/)
 // Push 26.12.: Hinweis direkt vor dem Link, nur der Eintrag über den Link zählt (Bild nennt eine andere Frist)
 assert.match(personalMessage(w,'DE','LINK'),/„Diese Woche kein Push“ wählen\.\n\nWichtig: Einen Push gibt es nur, wenn du deine Zeiten über diesen Link einträgst\. Ohne Eintrag über den Link gibt es in dieser Woche keinen Push, eine Nachricht im Chat reicht nicht\. Hier ist dein persönlicher Link mit allen Tipps zur Vorbereitung\.\n\nLINK$/)
})
test('Frist bei Sommerzeitwechsel',()=>{
 assert.equal(pushDeadline('2026-04-01').toISOString(),'2026-03-29T22:00:00.000Z')
 assert.equal(pushDeadline('2026-10-28').toISOString(),'2026-10-25T23:00:00.000Z')
})
test('Push-Zeiten, Absage und ungültige Uhrzeit',()=>{
 const blank=Array(5).fill('')
 assert.ok(!slotsOk('times',blank));assert.ok(slotsOk('no_push',blank))
 assert.ok(slotsOk('times',Array(5).fill('19:00')));assert.ok(!slotsOk('times',Array(5).fill('25:00')))
 assert.ok(!slotsOk('times',Array(6).fill('19:00')))
})
test('LIVE-Start am Vortag, Yang erhält tatsächliche Push-Zeit',()=>{
 assert.deepEqual(liveWindow('00:00',0),{from:'23:45',fromDay:-1,to:'23:50',toDay:-1})
 assert.deepEqual(yangLines([{handle:'probe',slots:['00:00','','','','20:30']}],'2026-12-23'),['probe+23.12.2026+00:00','probe+27.12.2026+20:30'])
})
test("Seite /push: Hinweis „nur über den Link“ steht über der Zeitauswahl und gleicht dem Begleittext", async () => {
 const {PUSH_TEXT}=await pure("lib/push/texts.ts")
 const satz=PUSH_TEXT.DE.linkOnly
 assert.equal(satz,"Wichtig: Einen Push gibt es nur, wenn du deine Zeiten über diesen Link einträgst. Ohne Eintrag über den Link gibt es in dieser Woche keinen Push, eine Nachricht im Chat reicht nicht.")
 assert.ok(personalMessage('2026-12-30','DE','LINK').includes(satz), "Begleittext und Seite weichen ab")
 const src=readFileSync("app/push/PushLink.tsx","utf8")
 const form=src.indexOf('<form id="slots"'), hint=src.indexOf('{"linkOnly" in T && <p className="note">{T.linkOnly}</p>}'), felder=src.indexOf("<PushFields", form)
 assert.ok(form>0 && hint>form && felder>hint, "Hinweis nicht zwischen Formularanfang und Zeitauswahl")
})
test("Push 26.12.: Pflichtsatz „nur über den Link“ in jeder Sprache, Begleittext und Seite gleich, direkt vor dem Link-Hinweis", async () => {
 const {PUSH_TEXT}=await pure("lib/push/texts.ts")
 const vor={DE:"Hier ist dein persönlicher Link",FR:"Voici ton lien personnel",TR:"Önerilerimizi kişisel bağlantında"}
 const kern={DE:/nur, wenn du deine Zeiten über diesen Link einträgst/,FR:/que si tu inscris tes horaires via ce lien/,TR:/yalnızca saatlerini bu bağlantıdan girersen/}
 for (const lang of ["DE","FR","TR"]) {
  const satz=PUSH_TEXT[lang].linkOnly
  assert.match(satz,kern[lang],lang)
  const text=personalMessage('2026-12-30',lang,'LINK')
  assert.ok(text.includes("\n\n"+satz+" "+vor[lang]), lang+": Satz nicht direkt vor dem Link-Hinweis")
  assert.ok(text.endsWith("\n\nLINK"), lang)
 }
 assert.deepEqual(Object.keys(PUSH_TEXT).sort(),["DE","FR","TR"])   // keine Sprache ohne Push-Text
})
