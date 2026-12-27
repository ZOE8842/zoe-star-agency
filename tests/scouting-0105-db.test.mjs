// Nur lokale, synthetische Daten. Derselbe RPC für DE und FR wie in der Web-App.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'
const sql=name=>readFileSync(new URL('../supabase/'+name+'.sql',import.meta.url),'utf8')
const apply='entwurf/0105_manuelle_pruefung_'
test('Manuelle und automatische Prüfungen teilen dieselben Plätze, Rechte und Rückweg',async t=>{
  const pg=new PGlite()
  t.after(()=>pg.close())
  await pg.exec(`
   create role anon; create role authenticated; create role service_role;
   create schema auth;
   create function auth.uid() returns uuid language sql stable as $$select null::uuid$$;
   create function public.portal_is_allowed_admin() returns boolean language sql stable as
     $$select current_setting('test.admin',true)='ja'$$;
   create function public.portal_access_ok() returns boolean language sql stable as $$select true$$;
  `)
  for(const name of ['0068_live_scouting','0085_live_check_attempts','0087_live_check_block_9min'])
    await pg.exec(sql('migrations/'+name))
  const val=async(q,args=[])=>Object.values((await pg.query(q,args)).rows[0])[0]
  const before=()=>val("select prosrc from pg_proc where oid='public.live_request_check(text,text)'::regprocedure")
  const old=await before()
  await pg.exec(sql(apply+'ENTWURF'))
  await pg.exec(`insert into live_rooms(market,room_id,creator_id,handle,handle_seen_at,first_seen_at,status,status_at,in_master,is_team,source)
   select m,i::text,'c'||i,'test'||i,now(),now(),'live',now(),true,false,'scout_feed'
   from generate_series(1,33)i cross join (values('DE'),('FR')) markets(m)`)
  const req=(m,i)=>val('select live_request_check($1,$2)::text',[m,String(i)])
  const count=m=>val('select count(*)::int from live_check_attempts where market=$1',[m])
  const auto=(m,i)=>val("select live_check_attempt($1,$2,$3,null,'neu',180,30)",[m,String(i),'c'+i])
  await pg.exec('set role authenticated')
  await assert.rejects(req('DE',1),/not_allowed/)
  await assert.rejects(auto('FR',1),/permission denied/)
  await pg.exec("set test.admin='ja'")
  assert.equal(await req('FR',999),null)
  const first=await req('DE',1)
  assert.ok(first);assert.equal(await req('DE',1),first)
  await pg.exec('reset role')
  assert.equal(await count('DE'),1)
  for(let i=2;i<=30;i++)assert.equal(await auto('DE',i),'ok')
  await assert.rejects(req('DE',31),/check_block_full/)
  assert.equal(await req('DE',1),first)
  assert.equal(await auto('DE',31),'block')
  assert.ok(await req('FR',1))
  assert.equal(await count('FR'),1)
  await pg.exec("update live_check_attempts set attempted_at=now()-interval '10 minutes' where market='DE';update live_rooms r set check_requested_at=a.attempted_at from live_check_attempts a where r.market=a.market and r.room_id=a.room_id and r.market='DE'")
  assert.ok(await req('DE',1))
  assert.equal(await count('DE'),31)
  await pg.exec(`insert into live_check_attempts(market,room_id,creator_id,kind,attempted_at)
      select 'DE',i::text,'c'||i,'neu',now()-interval '20 minutes' from generate_series(101,249)i`)
  assert.equal(await count('DE'),180)
  await assert.rejects(req('DE',32),/check_hour_full/)
  assert.equal(await auto('DE',32),'budget')
  assert.equal(await val("select check_requested_at from live_rooms where market='DE' and room_id='32'"),null)
  await pg.exec("update live_rooms set check_requested_at=now() where market='FR' and room_id::int between 2 and 30")
  await assert.rejects(req('FR',31),/check_block_full/)
  // 29 alte Aufträge ohne Protokoll und zwei manuelle Erneuerungen.
  // Nur eine Erneuerung hat noch Platz. Der alte Zeitpunkt muss weiter zählen.
  for(const [n,mins,reason] of [[29,6,/check_block_full/],[179,25,/check_hour_full/]]){
    await pg.exec(`delete from live_check_attempts where market='FR';
      delete from live_rooms where market='FR';
      insert into live_rooms(market,room_id,creator_id,handle,handle_seen_at,first_seen_at,status,status_at,in_master,is_team,source,check_requested_at)
      select 'FR',i::text,'c'||i,'test'||i,now(),now(),'live',now(),true,false,'scout_feed',now()-interval '${mins} minutes'
      from generate_series(1,${n})i`)
    const previous=await val("select check_requested_at::text from live_rooms where market='FR' and room_id='1'")
    assert.ok(await req('FR',1))
    await assert.rejects(req('FR',2),reason)
    assert.equal(await val("select count(*)::int from live_check_attempts where market='FR' and room_id='1' and attempted_at=$1",[previous]),1)
    assert.equal(await val("select check_requested_at::text from live_rooms where market='FR' and room_id='2'"),previous)
  }
  await pg.exec(sql(apply+'rueckweg_ENTWURF'))
  assert.equal(await before(),old)
})
