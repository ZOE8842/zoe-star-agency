-- Eingespielte Produktionsfassungen (pg_get_functiondef, nur lesend, 23.12.2026). Nur Code, keine Daten/Schluessel.
-- md5: live_decide 63aee93e470b1e7d8045a1059584ecd0, live_lock_creator bad1ce41d37bd0a5e59eee49a9110f78,
--      live_request_check 356798db7a7846fd1b5525eea6ad8c9d, live_check_attempt e624c1e4229c66103e6d34d8c9958937
CREATE OR REPLACE FUNCTION public.live_decide(p_creator_id text, p_market text, p_room_id text, p_action text, p_expected_version integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_uid     uuid := auth.uid();
  v_has     boolean;
  d         public.live_decisions%rowtype;
  r         public.live_rooms%rowtype;
  c         public.live_eligibility_checks%rowtype;
  v_req     timestamptz;
  v_version integer;
  v_state   text;
begin
  if not public.portal_is_allowed_admin() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_action is null or p_market is null or p_creator_id is null or p_expected_version is null
     or p_expected_version < 0
     or p_creator_id !~ '^[A-Za-z0-9_.-]{1,128}$'
     or p_action not in ('green', 'red', 'undo') or p_market not in ('DE', 'FR') then
    return jsonb_build_object('ok', false, 'reason', 'bad_request');
  end if;
  if p_action = 'red' then
    return jsonb_build_object('ok', false, 'reason', 'admin_action_required');
  end if;

  perform public.live_lock_creator(p_creator_id);

  select * into d from public.live_decisions where creator_id = p_creator_id for update;
  v_has := found;

  if p_action = 'undo' then
    if not v_has or d.state = 'withdrawn' then
      return jsonb_build_object('ok', false, 'reason', 'nothing_to_undo');
    end if;
    if d.version <> p_expected_version then
      return jsonb_build_object('ok', false, 'reason', 'version_conflict');
    end if;
    if d.state = 'red' then
      return jsonb_build_object('ok', false, 'reason', 'admin_action_required');
    end if;
    if d.state = 'green' and (v_uid is null or d.decided_by is distinct from v_uid) then
      return jsonb_build_object('ok', false, 'reason', 'not_owner');
    end if;
    v_version := d.version + 1;
    update public.live_decisions
       set state = 'withdrawn', version = v_version, decided_by = v_uid, decided_at = now()
     where creator_id = p_creator_id;
    insert into public.live_decision_log (creator_id, version, state, market, room_id, checked_at, decided_by)
    values (p_creator_id, v_version, 'withdrawn', d.market, d.room_id, d.checked_at, v_uid);
    return jsonb_build_object('ok', true, 'version', v_version, 'state', 'withdrawn');
  end if;

  if v_has and d.state <> 'withdrawn' then
    return jsonb_build_object('ok', false, 'reason', 'already_decided');
  end if;
  if (case when v_has then d.version else 0 end) <> p_expected_version then
    return jsonb_build_object('ok', false, 'reason', 'version_conflict');
  end if;

  select * into r from public.live_rooms
   where market = p_market and room_id = p_room_id and creator_id = p_creator_id;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'room_unknown');
  end if;
  if not r.in_master
     or exists (select 1 from public.live_rooms t where t.creator_id = p_creator_id and t.is_team) then
    return jsonb_build_object('ok', false, 'reason', 'not_candidate');
  end if;

  if p_action = 'green' then
    v_req := r.check_requested_at;
    if v_req is null or v_req > now() then
      return jsonb_build_object('ok', false, 'reason', 'check_not_requested');
    end if;
    if r.status <> 'live' or r.status_at < v_req or r.status_at > now()
       or r.status_at < now() - interval '3 minutes' then
      return jsonb_build_object('ok', false, 'reason', 'live_not_fresh');
    end if;
    select * into c from public.live_eligibility_checks
     where market = p_market and creator_id = p_creator_id and checked_at <= now()
     order by checked_at desc, id desc
     limit 1;
    if not found
       or c.result <> 'eligible'
       or c.room_id is distinct from r.room_id
       or c.checked_at < v_req
       or c.checked_at < coalesce(r.started_at, r.first_seen_at)
       or c.checked_at < now() - interval '3 minutes' then
      return jsonb_build_object('ok', false, 'reason', 'check_not_fresh');
    end if;
    if exists (
      select 1 from public.live_eligibility_checks x
       where x.market = p_market and x.creator_id = p_creator_id
         and x.checked_at = c.checked_at and x.result <> c.result
    ) then
      return jsonb_build_object('ok', false, 'reason', 'check_not_fresh');
    end if;
  end if;

  v_state := p_action;
  v_version := (case when v_has then d.version else 0 end) + 1;

  insert into public.live_decisions as t (
    creator_id, handle, market, room_id, room_started_at, state, version,
    checked_at, decided_by, decided_at
  ) values (
    p_creator_id, r.handle, p_market, r.room_id, coalesce(r.started_at, r.first_seen_at),
    v_state, v_version, case when v_state = 'green' then c.checked_at end, v_uid, now()
  )
  on conflict (creator_id) do update set
    handle = excluded.handle, market = excluded.market,
    room_id = excluded.room_id, room_started_at = excluded.room_started_at,
    state = excluded.state, version = excluded.version, checked_at = excluded.checked_at,
    decided_by = excluded.decided_by, decided_at = excluded.decided_at
  where t.version = p_expected_version and t.state = 'withdrawn';
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'version_conflict');
  end if;

  insert into public.live_decision_log (creator_id, version, state, market, room_id, checked_at, decided_by)
  values (p_creator_id, v_version, v_state, p_market, r.room_id,
          case when v_state = 'green' then c.checked_at end, v_uid);

  return jsonb_build_object('ok', true, 'version', v_version, 'state', v_state);
end;
$function$;

CREATE OR REPLACE FUNCTION public.live_lock_creator(p_creator_id text)
 RETURNS void
 LANGUAGE sql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  select pg_advisory_xact_lock(hashtext('live_creator:' || p_creator_id));
$function$;

CREATE OR REPLACE FUNCTION public.live_request_check(p_market text, p_room_id text)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_at timestamptz;
begin
  if not public.portal_is_allowed_admin() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  update public.live_rooms
     set check_requested_at = case
           when check_requested_at is null or check_requested_at < now() - interval '5 minutes'
           then now() else check_requested_at end,
         updated_at = now()
   where market = p_market and room_id = p_room_id and creator_id is not null
  returning check_requested_at into v_at;
  return v_at;
end;
$function$;

CREATE OR REPLACE FUNCTION public.live_check_attempt(p_market text, p_room_id text, p_creator_id text, p_old timestamp with time zone, p_kind text, p_hour_cap integer, p_block integer)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_now timestamptz := now();
  v_hour integer;
  v_block integer;
  v_rows integer;
begin
  if p_market is null or p_market not in ('DE', 'FR') then return 'bad_request'; end if;
  if p_kind is null or p_kind not in ('neu', 'zyklus', 'alarm', 'unbeantwortet') then return 'bad_request'; end if;
  if p_room_id is null or p_creator_id is null or length(p_room_id) not between 1 and 64
     or length(p_creator_id) not between 1 and 200 then return 'bad_request'; end if;
  if p_hour_cap is null or p_block is null or p_hour_cap < 0 or p_block < 0 then return 'bad_request'; end if;
  if p_kind = 'neu' and p_old is not null then return 'bad_request'; end if;
  if p_kind <> 'neu' and p_old is null then return 'bad_request'; end if;

  perform pg_advisory_xact_lock(hashtext('live_check_attempt:' || p_market));

  delete from public.live_check_attempts
   where (kind <> 'unbeantwortet' and attempted_at < v_now - interval '2 days')
      or (kind = 'unbeantwortet' and attempted_at < v_now - interval '30 days');

  select count(*) into v_hour from public.live_check_attempts
   where market = p_market and attempted_at > v_now - interval '1 hour';
  if v_hour >= p_hour_cap then return 'budget'; end if;

  -- 0087 (C10): Blockfenster 9 statt 10 Min.
  select count(*) into v_block from public.live_check_attempts
   where market = p_market and attempted_at > v_now - interval '9 minutes';
  if v_block >= p_block then return 'block'; end if;

  if p_kind = 'unbeantwortet' and exists (
    select 1 from public.live_check_attempts
     where market = p_market and room_id = p_room_id and creator_id = p_creator_id and kind = 'unbeantwortet'
  ) then return 'retry_used'; end if;

  update public.live_rooms
     set check_requested_at = v_now
   where market = p_market and room_id = p_room_id and creator_id = p_creator_id
     and check_requested_at is not distinct from p_old;
  get diagnostics v_rows = row_count;
  if v_rows <> 1 then return 'stale'; end if;

  insert into public.live_check_attempts (market, room_id, creator_id, kind, attempted_at)
  values (p_market, p_room_id, p_creator_id, p_kind, v_now);
  return 'ok';
end;
$function$;

