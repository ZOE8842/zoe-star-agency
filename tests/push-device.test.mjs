// Push 1.9.4 · Geräteversand (Migration 0077) in einer ISOLIERTEN Testdatenbank (PGlite, im Speicher).
// Kein Gerät, kein Netz. Prüft: eindeutiger Empfängerabgleich, kein Doppelversand, unklar = gesperrt,
// Kopierweg der Planung und Geräteweg schließen sich aus, Frist, Antwort eingegangen, Testeinträge.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash, randomBytes} from 'node:crypto'
import {PGlite} from '@electric-sql/pglite'

const M70 = readFileSync(new URL('../supabase/migrations/0070_push_planung.sql', import.meta.url), 'utf8')
const M77 = readFileSync(new URL('../supabase/migrations/0077_push_geraeteversand.sql', import.meta.url), 'utf8')
const hash = (s) => createHash('sha256').update(s).digest('hex')
const A = '7100000000000000001', B = '7100000000000000002'

async function setup() {
  const pg = new PGlite()
  await pg.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create function public.portal_is_allowed_admin() returns boolean language sql stable as $$ select coalesce(current_setting('test.admin', true), '') = '1' $$;
  `)
  await pg.exec(M70)
  await pg.exec(M77)
  await pg.exec(`create or replace function public.push_clock() returns timestamptz language sql stable as
    $$ select coalesce(nullif(current_setting('test.now', true), '')::timestamptz, now()) $$;`)
  const one = async (sql, p = []) => Object.values((await pg.query(sql, p)).rows[0])[0]
  const setNow = (iso) => pg.query(`select set_config('test.now', $1, false)`, [iso])
  const admin = (on) => pg.query(`select set_config('test.admin', $1, false)`, [on ? '1' : ''])
  await setNow('2026-12-20T10:00:00+01:00')
  await admin(true)
  const camp = await one(`select public.push_admin_campaign('DE', '2026-12-23')`)
  const rows = JSON.stringify([[A, 'test_a'], [B, 'test_b']].map(([creator_id, handle]) => ({creator_id, handle, language: 'DE', origin: 'test', eligible: true})))
  assert.equal((await one(`select public.push_admin_roster($1, $2::jsonb, '2026-12-20T09:00:00+01:00', true, 'test')`, [camp.campaign_id, rows])).ok, true)
  await admin(false)
  const cid = camp.campaign_id
  const claim = (c, chat, sender = 'zoe_sender') => one(`select public.push_device_claim($1, $2, $3, $4)`, [cid, c, sender, chat])
  const issue = (c, rev, t = randomBytes(32).toString('base64url')) => one(`select public.push_device_issue($1, $2, $3, $4)`, [cid, c, hash(t), rev]).then((r) => ({...r, token: t}))
  const mark = (c, s) => one(`select public.push_device_mark($1, $2, $3)`, [cid, c, s])
  const plan = () => one(`select public.push_device_plan('DE', '2026-12-23')`)
  return {pg, one, setNow, admin, cid, claim, issue, mark, plan}
}

test('Empfängerabgleich: Chat-Handle muss exakt dem Empfänger entsprechen (vertauschte Chats -> kein Versand)', async () => {
  const d = await setup()
  assert.equal((await d.claim(A, 'test_b')).reason, 'wrong_recipient')
  assert.equal((await d.claim(B, 'test_a')).reason, 'wrong_recipient')
  assert.equal((await d.claim(A, 'TEST_A')).ok, true)            // Groß/Klein egal, Zeichen exakt
  assert.equal((await d.claim(A, 'test_a; drop')).reason, 'bad_request')
})

test('Kein Doppelversand: zweiter Start, zweites Gerät, Ausstellen ohne Beanspruchen', async () => {
  const d = await setup()
  assert.equal((await d.issue(A, 0)).reason, 'not_claimed')
  const c = await d.claim(A, 'test_a')
  assert.equal(c.ok, true)
  assert.equal((await d.claim(A, 'test_a')).reason, 'already_vorbereitet')   // Doppelstart
  const i = await d.issue(A, c.link_revision)
  assert.equal(i.ok, true); assert.equal(i.revision, 1)
  assert.equal((await d.issue(A, 1)).reason, 'not_claimed')                // zweiter Link nicht ohne neuen Anspruch
  assert.equal((await d.claim(A, 'test_a')).reason, 'already_link_ausgestellt')
  assert.equal((await d.mark(A, 'gesendet_unbestaetigt')).ok, true)
  assert.equal((await d.claim(A, 'test_a')).reason, 'already_gesendet_unbestaetigt')
})

test('Unklar wird nie automatisch wiederholt, nur Admin gibt frei; fehlgeschlagen erlaubt neuen Versuch mit neuer Revision', async () => {
  const d = await setup()
  const c = await d.claim(A, 'test_a'); await d.issue(A, c.link_revision)
  assert.equal((await d.mark(A, 'unklar')).ok, true)
  assert.equal((await d.claim(A, 'test_a')).reason, 'already_unklar')
  assert.equal((await d.mark(A, 'fehlgeschlagen')).reason, 'bad_transition')   // Gerät darf unklar nicht selbst lösen
  assert.equal((await d.one(`select public.push_admin_device_resolve($1, $2, 'fehlgeschlagen')`, [d.cid, A])).reason, 'forbidden')
  await d.admin(true)
  assert.equal((await d.one(`select public.push_admin_device_resolve($1, $2, 'fehlgeschlagen')`, [d.cid, A])).ok, true)
  await d.admin(false)
  const c2 = await d.claim(A, 'test_a')
  assert.equal(c2.ok, true); assert.equal(c2.attempt, 2); assert.equal(c2.link_revision, 1)
  assert.equal((await d.issue(A, 0)).reason, 'stale_revision')            // alte Revision -> kein Link
  const i2 = await d.issue(A, 1)
  assert.equal(i2.revision, 2)                                            // alter Link ersetzt (gesperrt)
})

test('Kopierweg der Planung und Geräteweg schließen sich aus', async () => {
  const d = await setup()
  await d.admin(true)
  assert.equal((await d.one(`select public.push_admin_link($1, $2, $3)`, [d.cid, B, hash('x'.repeat(40))])).ok, true)
  await d.admin(false)
  assert.equal((await d.claim(B, 'test_b')).reason, 'link_manual')          // B hat schon einen kopierten Link
  const c = await d.claim(A, 'test_a'); assert.equal(c.ok, true)
  await d.admin(true)
  assert.equal((await d.one(`select public.push_admin_link($1, $2, $3)`, [d.cid, A, hash('y'.repeat(40))])).reason, 'device_send')
  await d.admin(false)
})

test('Codex P1: nach Fehlschlag von Hand neu ausgestellt -> Gerät sendet nicht erneut', async () => {
  const d = await setup()
  const c = await d.claim(A, 'test_a'); await d.issue(A, c.link_revision)
  assert.equal((await d.mark(A, 'fehlgeschlagen')).ok, true)
  await d.admin(true)
  assert.equal((await d.one(`select public.push_admin_link($1, $2, $3, 1)`, [d.cid, A, hash('z'.repeat(40))])).ok, true)
  await d.admin(false)
  assert.equal((await d.claim(A, 'test_a')).reason, 'link_manual')
})

test('Antwort eingegangen, Frist und Plan: kein Versand, Plan ohne Kennungen', async () => {
  const d = await setup()
  const c = await d.claim(A, 'test_a'); const i = await d.issue(A, c.link_revision)
  assert.equal((await d.one(`select public.push_link_save($1, 'no_push', array['','','','',''], 0)`, [hash(i.token)])).ok, true)
  await d.mark(A, 'gesendet_unbestaetigt')
  assert.equal((await d.claim(A, 'test_a')).reason, 'already_submitted')   // Antwort da -> nie wieder senden
  await d.setNow('2026-12-21T00:00:00+01:00')
  assert.equal((await d.claim(B, 'test_b')).reason, 'closed')
  const p = await d.plan()
  assert.equal(p.ok, true)
  const a = p.rows.find((r) => r.creator_id === A)
  assert.equal(a.submitted, true); assert.equal(a.device_status, 'gesendet_unbestaetigt')
  assert.ok(!JSON.stringify(p).includes('token'))
})

test('Rechte: Gerätefunktionen nur für service_role, nicht für anon/authenticated', async () => {
  const d = await setup()
  for (const f of ['push_device_claim(uuid, text, text, text)', 'push_device_issue(uuid, text, text, integer)', 'push_device_mark(uuid, text, text, text)', 'push_device_plan(text, date)']) {
    for (const role of ['anon', 'authenticated']) {
      assert.equal(await d.one(`select has_function_privilege($1, $2, 'execute')`, [role, 'public.' + f]), false, role + ' ' + f)
    }
    assert.equal(await d.one(`select has_function_privilege('service_role', $1, 'execute')`, ['public.' + f]), true)
  }
})
