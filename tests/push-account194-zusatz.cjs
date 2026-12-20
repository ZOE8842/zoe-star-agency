// Local React form, no remote access. All server responses and handles synthetic.
const ts=require('typescript'), fs=require('node:fs'),path=require('node:path')
const {chromium}=require('playwright'),assert=require('node:assert/strict')
const read=p=>fs.readFileSync(p,'utf8')
function bundle(){
 let src='const reg={},cache={};function req(k){if(cache[k])return cache[k];const e=cache[k]={};reg[k](e,req);return e;}'
 for(const [key,file] of Object.entries({'react':'react/react','react/jsx-runtime':'react/react-jsx-runtime','react-dom':'react-dom/react-dom','client':'react-dom/react-dom-client',scheduler:'scheduler/scheduler'})){
  const [pkg,name]=file.split('/'),p=path.join(path.dirname(require.resolve(pkg+'/package.json')),'cjs',name+'.production.js')
  src+='reg["'+key+'"]=function(exports,require){\n'+read(p)+'\n};'
 }
 for(const file of ['app/push/PushLink.tsx','lib/push/time.ts','lib/push/dates.ts','lib/push/rules.ts','lib/push/texts.ts','lib/planung/core.ts','components/planung/guide.ts','components/planung/PushFields.tsx']){
  const code=ts.transpileModule(read(file),{fileName:file,compilerOptions:{target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS}}).outputText
  src+='reg["@/'+file.split('.')[0]+'"]=function(exports,require){\n'+code.replaceAll('require("./rules")','require("@/lib/push/rules")').replaceAll('require("./guide")','require("@/components/planung/guide")').replaceAll('require("./PushFields.module.css")','({default:new Proxy({},{get:(_,k)=>k})})')+'\n};'
 }
 return src+'req("client").createRoot(document.getElementById("root")).render(req("react").createElement(req("@/app/push/PushLink").PushLink));'
}
const script=bundle()

// ---- Zusatztest 05 (Aura, 20.12.2026): zwei Testprofile, simulierter Server mit echter Sperrlogik (Push 1.5) ----
// Abgeschottet: fiktiver Host, keine echten Daten, kein Netz. Prüft vertauschte Empfänger, Abbruch, Doppelklick,
// Kontowechsel im selben Tab, Frist, endgültige Abgabe und verlorenen #-Teil (TikTok-In-App-Browser).
async function zusatz(b, width) {
  const page = await b.newPage({ viewport: { width, height: 820 }, hasTouch: width < 500, isMobile: width < 500, serviceWorkers: 'block' })
  const host = 'https://app.example.test/push'
  page.setDefaultTimeout(3000)
  const errs = []; page.on('pageerror', e => errs.push(e.message))
  // Server-Zustand je Kennung: wie 0070, erste Abgabe endgültig
  const db = { profila: { handle: 'test_a', open: true, sub: null }, profilb: { handle: 'test_b', open: true, sub: null }, zu: { handle: 'test_zu', open: false, sub: null } }
  const saves = []
  await page.route('**/*', async r => {
    const u = new URL(r.request().url())
    if (u.pathname === '/api/push-link') {
      const q = r.request().postDataJSON(), row = db[q.token]
      if (!row) return r.fulfill({ json: { ok: false, reason: 'invalid' } })
      if (q.op === 'save') {
        saves.push({ token: q.token, slots: q.slots })
        await new Promise(res => setTimeout(res, 150)) // Antwort verzögert -> Doppelklick-Fenster
        if (!row.open) return r.fulfill({ json: { ok: false, reason: 'closed' } })
        if (row.sub) return r.fulfill({ json: { ok: false, reason: 'already_submitted', version: 1 } })
        row.sub = { decision: q.decision, slots: q.slots }
        return r.fulfill({ json: { ok: true, version: 1, decision: q.decision, slots: q.slots } })
      }
      return r.fulfill({ json: { ok: true, handle: row.handle, weekStart: '2026-12-23', open: row.open, lateNow: false, language: 'DE',
        version: row.sub ? 1 : 0, decision: row.sub?.decision ?? null, slots: row.sub?.slots ?? null } })
    }
    if (u.pathname === '/app.js') return r.fulfill({ contentType: 'application/javascript; charset=utf-8', body: script })
    return r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>' + read('public/push/push.css') + read('components/planung/PushFields.module.css') + '</style><div id="root"></div><script src="/app.js"></script>' })
  })
  const account = page.locator('[data-push-account]')
  const zeigt = t => account.filter({ hasText: t }).waitFor()
  const submit = page.locator('.submit')
  const zeit = page.locator('input[type=time]').first()

  // 1 Verlorener #-Teil (TikTok öffnet nur /push): Vorschau, kein Konto, nichts speicherbar
  await page.goto(host)
  await zeigt('Kein Account')
  await zeit.fill('20:00'); await submit.click()
  assert.ok(await submit.isDisabled(), 'Vorschau darf nicht absenden')
  assert.equal(saves.length, 0)

  // 2 Vertauschte Empfänger: Link A zeigt nur @test_a, Link B nur @test_b; Abbruch bei falschem Konto speichert nichts
  await page.goto(host + '#profila'); await zeigt('@test_a')
  assert.equal(await account.filter({ hasText: '@test_b' }).count(), 0)
  await account.locator('button').click()             // "Falscher Account? Abbrechen"
  await page.getByText(/privaten Agentur-Chat/).waitFor()
  assert.equal(saves.length, 0, 'Abbruch speichert nichts')

  // 3 Kontowechsel im selben Tab: B ersetzt A vollständig (Eingabe leer, Ziel B)
  await page.goto(host + '#profila'); await zeigt('@test_a')
  await zeit.fill('19:00')
  await page.goto(host + '#profilb'); await zeigt('@test_b')
  assert.equal(await zeit.inputValue(), '', 'Eingabe von A darf nicht zu B wandern')

  // 4 Doppelklick bei der endgültigen Abgabe: genau ein Speicherversuch, Ziel = B
  await zeit.fill('21:00'); await submit.click(); await zeigt('@test_b')
  await submit.dblclick()
  await account.waitFor({ state: 'detached' })
  assert.equal(saves.length, 1, 'Doppelklick darf nur einmal speichern')
  assert.equal(saves[0].token, 'profilb'); assert.equal(saves[0].slots[0], '21:00')

  // 5 Endgültig: B erneut öffnen (zweites Gerät/Reload) -> Antwort steht, neuer Versuch wird abgelehnt
  await page.goto('https://app.example.test/other'); await page.goto(host + '#profilb')
  await page.waitForTimeout(400)
  const vorher = saves.length
  if (await submit.count() && await submit.first().isEnabled()) {
    if (await zeit.count()) await zeit.fill('22:00').catch(() => {})
    await submit.first().click().catch(() => {})
    if (await submit.count()) await submit.first().click().catch(() => {})
    await page.waitForTimeout(400)
  }
  assert.equal(db.profilb.sub.slots[0], '21:00', 'Abgabe von B bleibt unverändert')

  // 6 A ist weiterhin unberührt (vertauschte Empfänger ausgeschlossen)
  assert.equal(db.profila.sub, null, 'A darf durch B nichts erhalten')

  // 7 Frist: geschlossene Runde -> Absenden gesperrt, Server würde "closed" melden
  await page.goto(host + '#zu'); await zeigt('@test_zu')
  assert.ok(await submit.first().isDisabled(), 'nach Frist kein Absenden')
  assert.equal(db.zu.sub, null)

  assert.deepEqual(errs, [])
  await page.close()
  console.log('OK Zusatz 05', width, 'Speicherversuche', saves.length)
}
;(async () => { const b = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined }); try { await Promise.all([320, 390, 1440].map(w => zusatz(b, w))) } finally { await b.close() } })().catch(e => { console.error(e); process.exitCode = 1 })
