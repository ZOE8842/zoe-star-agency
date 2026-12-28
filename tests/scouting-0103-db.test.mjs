// Nur synthetische Daten in PGlite. Aufbau entsprechend tests/scout-0071-db.test.mjs.
import {execFileSync} from 'node:child_process'
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'

const M0068 = readFileSync(new URL('../supabase/migrations/0068_live_scouting.sql', import.meta.url), 'utf8')
const M0071 = readFileSync(new URL('../supabase/drafts/0071_zoe11_reservierung_ausblenden_ENTWURF.sql', import.meta.url), 'utf8')

// Test-Identitaeten (keine echten Nutzer)
const A = '00000000-0000-4000-8000-00000000000a'
const B = '00000000-0000-4000-8000-00000000000b'
const C = '00000000-0000-4000-8000-00000000000c' // angemeldet, aber kein freigegebener Admin

async function db() {
  const pg = new PGlite()
  // Supabase-Umgebung nachbilden: Rollen, auth.uid(), Portal-Funktionen aus 0066
  await pg.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create function public.portal_is_allowed_admin() returns boolean language sql stable as
      $$ select coalesce(auth.uid()::text = any(string_to_array(coalesce(current_setting('test.admins', true), ''), ',')), false) $$;
    create function public.portal_access_ok() returns boolean language sql stable as $$ select true $$;
    grant usage on schema auth to authenticated;
    grant execute on function auth.uid() to authenticated;
  `)
  await pg.exec(M0068)
  await pg.exec(M0071)
  // Optional exakt die gesicherte Funktionsfassung vom 23.12. im lokalen Git prüfen.
  if (process.env.ZOE_0103_VERGLEICH === '1') {
    const fixture = execFileSync('git', ['show', '44b3a6e13902527afaabb368fa6c487725805c58:tests/fixtures/0088_eingespielt_2026-12-23.sql'],
      {cwd: new URL('..', import.meta.url), encoding: 'utf8'})
    const end = fixture.indexOf('CREATE OR REPLACE FUNCTION public.live_lock_creator')
    assert.ok(end > 0)
    await pg.exec(fixture.slice(0, end))
  }
  await pg.query(`select set_config('test.admins', $1, false)`, [`${A},${B}`])
  const as = (uid) => pg.query(`select set_config('test.uid', $1, false)`, [uid])
  const call = async (uid, sql, params = []) => {
    await as(uid)
    return Object.values((await pg.query(sql, params)).rows[0])[0]
  }
  const decide = (uid, id, action, v, room = '1001', market = 'DE') =>
    call(uid, `select public.live_decide($1, $2, $3, $4, $5)`, [id, market, room, action, v])
  return {pg, decide}
}

// Frischer Raum + frische positive Pruefung nach der Anforderung (Sekunden relativ zu now())
async function seed(pg, id, room, {checkAgeS = 5, reqAgeS = 30, master = true, team = false} = {}) {
  await pg.query(
    `insert into public.live_rooms (market, room_id, creator_id, handle, handle_seen_at, started_at, first_seen_at,
       status, status_at, in_master, is_team, source, check_requested_at)
     values ('DE', $1, $2, $3, now(), now() - interval '10 minutes', now() - interval '10 minutes',
       'live', now() - interval '2 seconds', $4, $5, 'scout_feed', now() - make_interval(secs => $6))`,
    [room, id, `t.${room}`, master, team, reqAgeS])
  await pg.query(
    `insert into public.live_eligibility_checks (market, creator_id, room_id, result, checked_at, source)
     values ('DE', $1, $2, 'eligible', now() - make_interval(secs => $3), 'test_check')`,
    [id, room, checkAgeS])
}

test('0107 · nur ZOE, erneute Anforderung, beide Märkte, dieselbe Sitzung und Rückweg', async t=>{
  const {pg,decide}=await db()
  t.after(()=>pg.close())
  const sql=name=>readFileSync(new URL('../supabase/entwurf/'+name+'_ENTWURF.sql',import.meta.url),'utf8')
  const up=sql('0107_zoe_bestaetigen'), down=sql('0107_zoe_bestaetigen_rueckweg')
  const signature=async()=>(await pg.query("select prosrc,proacl::text acl,prosecdef,proowner,proconfig,provolatile from pg_proc where oid='public.live_decide(text,text,text,text,integer)'::regprocedure")).rows[0]
  await pg.exec(sql('0103_scouting_c2_c6'))
  await assert.rejects(pg.exec(up),/unerwartete Fassung/)
  await pg.exec('rollback')
  await pg.exec(readFileSync(new URL('fixtures/0106_reservieren_ausblenden.sql',import.meta.url),'utf8'))
  const before=await signature()
  await pg.exec(up)
  const after=await signature()
  assert.notEqual(after.prosrc,before.prosrc)
  assert.deepEqual({...after,prosrc:before.prosrc},before)
  await assert.rejects(pg.exec(up),/unerwartete Fassung/)
  await pg.exec('rollback')
  let k=9000
  await pg.exec('begin')
  async function add(market='DE',label='neu',team=false){
    const room=String(++k), id='p'+room
    await seed(pg,id,room,{master:label==='master',team,reqAgeS:1,checkAgeS:319})
    await pg.query(`update public.live_rooms set market=$1, labels=$2, started_at=now()-interval '45 minutes',
      first_seen_at=now()-interval '40 minutes', status_at=greatest(now()-interval '896 seconds',
      date_trunc('day',now() at time zone 'Europe/Berlin') at time zone 'Europe/Berlin') where creator_id=$3`,
      [market,label==='master'?[]:[label],id])
    await pg.query('update public.live_eligibility_checks set market=$1 where creator_id=$2',[market,id])
    return {room,id,run:(uid=A,action='green_zoe')=>decide(uid,id,action,0,room,market)}
  }
  for(const market of ['DE','FR'])for(const label of ['master','neu','backstage']){
    const r=await add(market,label)
    assert.equal((await r.run(A,'green')).reason,'live_not_fresh')
    assert.equal((await r.run()).ok,true)
    assert.equal((await r.run(B)).reason,'already_decided')
  }
  assert.equal((await (await add('DE','neu',true)).run()).reason,'not_candidate')
  assert.equal((await (await add('DE','fremd')).run()).reason,'not_candidate')
  for(const [table,change,reason] of [
    ['rooms',"status='ended'",'live_not_fresh'],['rooms',"status_at=now()-interval '901 seconds'",'live_not_fresh'],
    ['eligibility_checks',"checked_at=now()-interval '1501 seconds'",'check_not_fresh'],
    ['eligibility_checks',"room_id='42'",'check_not_fresh'],['eligibility_checks',"result='not_eligible'",'check_not_fresh'],
    ['rooms',"started_at=now()-interval '1 minute',status_at=now()",'check_not_fresh']
  ]){
    const r=await add()
    await pg.query('update public.live_'+table+' set '+change+' where creator_id=$1',[r.id])
    assert.equal((await r.run()).reason,reason,change)
  }
  const r=await add()
  await pg.query("update public.live_rooms set check_requested_at=null where creator_id=$1",[r.id])
  await pg.query("update public.live_eligibility_checks set checked_at=now()-interval '25 minutes' where creator_id=$1",[r.id])
  assert.equal((await r.run()).ok,true)
  const moved=await add()
  await pg.query("insert into public.live_rooms(market,room_id,creator_id,handle,handle_seen_at,first_seen_at,status,status_at,source) values ('DE','9533',$1,'neu',now(),now(),'live',now(),'scout_feed')",[moved.id])
  assert.equal((await moved.run()).reason,'live_not_fresh')
  await pg.exec('rollback')
  await pg.exec(down)
  assert.deepEqual(await signature(),before)
})

test('0103 · C2/C6, Sperre je Creator, Frische, Alarme, Rechte und Rückweg', async (t) => {
  const d = await db()
  const pg = d.pg
  t.after(() => pg.close())
  const read = name => readFileSync(new URL('../supabase/entwurf/0103_scouting_c2_c6_' + name + 'ENTWURF.sql',import.meta.url),'utf8')
  const up = read(''), down = read('rueckweg_')
  const signature = async () => (await pg.query("select proname,prosrc,proacl::text acl,prosecdef,proowner from pg_proc where oid in ('public.live_decide(text,text,text,text,integer)'::regprocedure,'public.live_raise_alert(text,text,text,text)'::regprocedure) order by proname")).rows
  const prior = await signature()
  const raise = async id => (await pg.query("select public.live_raise_alert('DE',$1,$2,'testgift'||$2) as raised",['c'+id,id])).rows[0].raised
  async function add(id,labels,opts={}){
    await seed(pg,'c'+id,id,{master:false,...opts})
    await pg.query('update public.live_rooms set labels=$1 where room_id=$2',[labels,id])
    await pg.query("insert into public.live_room_events(market,room_id,event_id,kind,occurred_at,recipient_role,final,realtime,supporter_marked) values ('DE',$1,'testgift'||$1,'gift',now()-interval '10 seconds',$2,true,true,true)",[id,opts.role||'host'])
  }
  await pg.exec("update public.live_alert_settings set armed_at=now()-interval '1 hour' where id")
  await add('7001',['backstage'])
  assert.equal((await d.decide(A,'c7001','green',0,'7001')).reason,'not_candidate')
  assert.equal(await raise('7001'),false)
  await pg.exec(up)
  const after = await signature()
  const grants = rows => rows.map(({prosrc,...r}) => r)
  assert.deepEqual(grants(after),grants(prior))
  for (const [id,labels,opts] of [['7002',['neu'],{}],['7003',[],{master:true}],['7004',['neu','backstage'],{}]])await add(id,labels,opts)
  for(const id of ['7001','7002','7003','7004']){
    assert.equal(await raise(id),true,id)
    assert.equal(await raise(id),false,'kein zweiter Alarm')
    const who='c'+id
    const [one,two]=await Promise.all([A,B].map(uid=>pg.transaction(async tx=>{
      await tx.query("select set_config('test.uid',$1,true)",[uid])
      return (await tx.query("select public.live_decide($1,'DE',$2,'green',0) as r",[who,id])).rows[0].r
    })))
    assert.equal([one,two].filter(x=>x.ok).length,1)
    assert.equal((one.ok?two:one).reason,'already_decided')
    assert.equal((await d.decide(one.ok?B:A,who,'undo',1,id)).reason,'not_owner')
  }
  for(const [id,labels,opts] of [['7005',[],{}],['7006',['neu'],{team:true}],['7007',['backstage'],{checkAgeS:400}],['7008',['unbekannt'],{}]]){
    await add(id,labels,opts)
    assert.equal((await d.decide(A,'c'+id,'green',0,id)).ok,false,id)
    assert.equal(await raise(id),false,id)
  }
  await add('7009',['neu'],{role:'guest'})
  assert.equal(await raise('7009'),false)
  await assert.rejects(d.decide(C,'c7009','green',0,'7009'),/not_allowed/)
  await add('7010',['backstage'])
  await pg.exec("update public.live_eligibility_checks set result='not_eligible' where creator_id='c7010'")
  assert.equal(await raise('7010'),false)
  assert.equal((await d.decide(A,'c7010','green',0,'7010')).ok,false)
  await pg.exec(down)
  assert.deepEqual(await signature(),prior)
  assert.equal((await d.decide(A,'c7009','green',0,'7009')).reason,'not_candidate')
  assert.equal((await pg.query('select count(*)::int as n from public.live_decisions')).rows[0].n,4)
  assert.equal((await pg.query('select count(*)::int as n from public.live_alerts')).rows[0].n,4)
  for (const [install, remove] of [
    ["create function public.live_ist_kandidat(text,boolean,text[]) returns boolean language sql as $$ select false $$",
      "drop function public.live_ist_kandidat(text,boolean,text[])"],
    ["create table public.live_take_orders (id integer)", "drop table public.live_take_orders"]
  ]) {
    await pg.exec(install)
    await assert.rejects(pg.exec(up), /0088.*0089/)
    await pg.exec('rollback')
    assert.deepEqual(await signature(),prior)
    await pg.exec(remove)
  }
  // Abweichung in der zweiten Funktion darf die erste nicht teilweise aktualisieren.
  await pg.exec("create or replace function public.live_raise_alert(p_market text,p_creator_id text,p_room_id text,p_event_id text) returns boolean language plpgsql security definer as $$begin return false; end$$")
  const drift = await signature()
  await assert.rejects(pg.exec(up),/unerwartete Fassung/)
  await pg.exec('rollback')
  assert.deepEqual(await signature(),drift)
})
