// Update 2 · Knopf "Aktualisieren" und Haupt-PC-Endpunkte (statische Pruefung, ohne Next/DB).
// Aufruf: node --test tests/live-refresh-knopf.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

test('Haupt-PC-Endpunkte: Bearer zuerst, nur gueltige Werte, 503 ohne 0076', () => {
  for (const p of ['app/api/sync/live-refresh/pending/route.ts', 'app/api/sync/live-refresh/ack/route.ts']) {
    const s = read(p)
    const auth = s.indexOf('checkLiveSyncAuth(request)')
    assert.ok(auth > 0, p)
    assert.ok(auth < s.indexOf('try {'), p + ': Auth vor jeder Verarbeitung')
    assert.match(s, /migration 0076 missing/)
  }
  const ack = read('app/api/sync/live-refresh/ack/route.ts')
  assert.match(ack, /\.strict\(\)/)
  assert.match(ack, /reason: z\.string\(\)\.regex\(\/\^\[a-z0-9_\]\{1,40\}\$\/\)/)
})

test('Quittung: nur erlaubte Uebergaenge, abgeschlossene Auftraege bleiben', () => {
  const s = read('lib/live/refresh.ts')
  assert.match(s, /const from = ack\.status === "laeuft" \? \["offen"\] : \["offen", "laeuft"\]/)
  assert.match(s, /\.in\("status", from\)/)
  assert.match(s, /REFRESH_EXPIRE_MS = 10 \* 60_000/)
})

test('Admin-Endpunkt: Sitzung + Freigabe, nur RPCs, keine direkte Tabelle', () => {
  const s = read('app/api/live/refresh/route.ts')
  assert.match(s, /hasLiveAccess\(sb\)/)
  assert.match(s, /rpc\("live_request_refresh"/)
  assert.match(s, /rpc\("live_refresh_status"/)
  assert.doesNotMatch(s, /from\("live_refresh_requests"\)/)
  assert.doesNotMatch(s, /SERVICE_ROLE/)
  // Pausenregel: /api/live/ ist kein offener Pfad, also nur freigegebener Admin
  const w = read('lib/portal-window.ts')
  assert.doesNotMatch(w, /"\/api\/live/)
})

test('Knopf: auf jeder Adminseite nur fuer Admin, sofort neu laden, 2-Min.-Grenzen', () => {
  const l = read('app/portal/admin/layout.tsx')
  assert.match(l, /\{show && <RefreshButton \/>\}/)
  const b = read('components/zoe-ui/RefreshButton.tsx')
  assert.match(b, /AUTO_GAP_MS = 2 \* 60_000/)
  assert.match(b, /WAIT_MS = 2 \* 60_000/)
  assert.match(b, /router\.refresh\(\);\n\s*window\.dispatchEvent\(new Event\("zoe:refresh"\)\)/)
  assert.match(b, /"wird aktualisiert …"/)
  assert.match(b, /Aktualisierung fehlgeschlagen/)
  assert.match(b, /visibilitychange/)
  const z = read('components/zoe-ui/ZoeAdmin.tsx')
  assert.match(z, /window\.addEventListener\("zoe:refresh", now\)/)
  assert.match(z, /window\.removeEventListener\("zoe:refresh", now\)/)
})

test('Codex-P2: Quittung nur bis 10 Min., erledigt nur mit Messzeit, Markt vor dem Limit, Kontextwechsel', () => {
  const r = read('lib/live/refresh.ts')
  assert.match(r, /\.gte\("requested_at", new Date\(now - REFRESH_EXPIRE_MS\)\.toISOString\(\)\)/)
  const ack = read('app/api/sync/live-refresh/ack/route.ts')
  assert.match(ack, /a\.status !== "erledigt" \|\| !!a\.finished_at/)
  const s = read('lib/zoe-ui/server.ts')
  const or = s.indexOf('.or(market === "DE" ? "raw_snapshot->>market.eq.DE,raw_snapshot->>market.is.null"')
  assert.ok(or > 0 && or < s.indexOf('.limit(1000)', or))
  const b = read('components/zoe-ui/RefreshButton.tsx')
  assert.match(b, /&id=\$\{encodeURIComponent\(rid\)\}/)
  assert.match(b, /if \(currentMarket\(\) !== market\)/)
  assert.match(b, /if \(lastBereich\.current === bereich\) return;/)
})

test('Codex-P2 Runde 2: Bereichswechsel vor Auto-Start, Anzeige je Markt', () => {
  const b = read('components/zoe-ui/RefreshButton.tsx')
  assert.ok(b.indexOf('if (lastBereich.current === bereich) return;') < b.indexOf('if (Date.now() - last >= AUTO_GAP_MS) void start();'))
  assert.match(b, /\{ kind: "done"; at: string \| null; market: string \}/)
  assert.match(b, /if \(currentMarket\(\) !== view\.market\)/)
  assert.match(b, /if \(my !== run\.current\) return false;/)
  assert.match(b, /if \(!stillCurrent\(\)\) return;/)
})

test('Update 6: sofort beim Oeffnen/Zurueckkehren, alle 2 Min. nur bei sichtbarer App', () => {
  const b = read('components/zoe-ui/RefreshButton.tsx')
  // Codex-P2: Oeffnen/Rueckkehr sofort, aber nicht waehrend einer Runde und nicht oefter als alle 30 s
  assert.match(b, /if \(!visible\(\) \|\| busyRef\.current\) return;/)
  assert.match(b, /SHOW_GAP_MS = 30_000/)
  assert.match(b, /document\.addEventListener\("visibilitychange", onShow\)/)
  assert.match(b, /if \(!visible\(\)\) return;/)
  assert.match(b, /window\.clearInterval\(timer\)/)
})

test('Update 6: day_value im Raster-Sync, hoechstens DE und FR, Zeitpruefung, Migration toleriert', () => {
  const r = read('app/api/sync/live-rooms/route.ts')
  assert.match(r, /day_value: z\.array\(DayValueSchema\)\.max\(2\)\.default\(\[\]\)/)
  assert.match(r, /diamonds: z\.number\(\)\.int\(\)\.min\(0\)/)
  assert.match(r, /Date\.parse\(d\.day_start\) <= Date\.parse\(d\.source_at\)/)
  const s = read('lib/sync/live-rooms.ts')
  assert.match(s, /rpc\("live_day_value_ingest", \{ p: payload\.day_value \}\)/)
  assert.match(s, /markets\.size === payload\.day_value\.length/)
})

test('Update 7: backstage_extra einzeln geprueft, ungueltige verworfen, Raster-Sync bleibt gueltig', () => {
  const r = read('app/api/sync/live-rooms/route.ts')
  assert.match(r, /backstage_extra: z\.array\(z\.unknown\(\)\)\.max\(2\)\.default\(\[\]\)/)
  assert.match(r, /ExtraSchema\.safeParse\(x\)/)
  assert.match(r, /JSON\.stringify\(e\)\.length <= 64_000/)
  assert.match(r, /applicants: z\.object\(\{[\s\S]*?\.max\(50\)/)
  const s = read('lib/sync/live-rooms.ts')
  assert.match(s, /rpc\("backstage_extra_ingest", \{ p: payload\.backstage_extra \}\)/)
})

test('Update 7: leads einzeln geprueft (Teile <= 1000), Raster-Sync bleibt gueltig', () => {
  const r = read('app/api/sync/live-rooms/route.ts')
  assert.match(r, /leads: z\.array\(z\.unknown\(\)\)\.max\(2\)\.default\(\[\]\)/)
  assert.match(r, /LeadsSchema\.safeParse\(x\)/)
  assert.match(r, /items: z\.array\(LeadSchema\)\.max\(1000\)/)
  assert.match(read('lib/sync/live-rooms.ts'), /rpc\("backstage_leads_ingest", \{ p: payload\.leads \}\)/)
})

test('Nur eine bestätigte Zweiminuten-Drossel erscheint neutral, echte Fehler bleiben sichtbar', () => {
  const b=read('components/zoe-ui/RefreshButton.tsx')
  const reply=Function('s','market','REASONS','setView',b.slice(b.indexOf('if (s.status === "abgelehnt")'),b.indexOf('if (s.status === "verfallen")')))
  const label=Function('view',b.slice(b.indexOf('const label ='),b.indexOf('const busy = view.kind'))+'return label')
  for(const reason of ['drossel_2min','sperre_aktiv','unvollstaendig',undefined]){
    let view
    reply({status:'abgelehnt',reason},'FR',{},v=>{view=v})
    assert.equal(view.market,'FR')
    assert.equal(view.kind, reason==='drossel_2min'?'cooldown':'fail')
    assert.match(label(view),reason==='drossel_2min'?/Bitte kurz warten/:/fehlgeschlagen/)
  }
})
