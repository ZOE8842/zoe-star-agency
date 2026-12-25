-- =============================================================================
-- 0089 · RUECKWEG-ENTWURF · stellt den eingespielten Stand vor 0089 her
-- =============================================================================
-- NICHT EINSPIELEN ohne Freigabe. Funktionsruempfe 1:1 aus 0071 v1.2 (live_decide,
-- live_hide_for_me, live_unhide_for_me), danach die neuen
-- Funktionen und die Freigabeliste entfernen. Entscheidungen und Protokoll bleiben erhalten.
-- Reihenfolge der Rueckwege: erst 0088, dann 0089 (Pruefung unten).
-- VORHER die Freigabeliste sichern (Namen der Scouts): danach stehen im Protokoll nur noch UUIDs.
-- Pruefmassstab (00, gemeinsamer Test 0088+0089): der Rueckweg stellt die Funktionen FACHLICH her,
-- nicht byte-gleich. Massgeblich ist die normierte md5 (CR, Zeilenkommentare, Leerraum entfernt):
-- live_decide = f00809b75e5f2d41d1495134bf394c41. Die rohe md5(pg_get_functiondef) weicht ab
-- (Produktion 63aee93e…, nach diesem Rueckweg z. B. c5b0573a…), weil 0071 v1.2 Kommentarzeilen enthaelt.
-- =============================================================================

begin;

-- Reihenfolge (00, REGEL-0646): 0088 setzt 0089 voraus. Rueckweg deshalb immer 0088 VOR 0089.
-- Ist 0088 noch eingespielt (live_take_click vorhanden), bricht dieser Rueckweg ab, nichts wird geaendert.
do $$
begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname = 'live_take_click') then
    raise exception 'Rückweg 0089 erst nach Rückweg 0088 (public.live_take_click ist noch vorhanden)';
  end if;
end
$$;

create or replace function public.live_hide_for_me(p_creator_id text, p_market text, p_handle text default null)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or not public.portal_is_allowed_admin() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_creator_id is null or p_creator_id !~ '^[A-Za-z0-9_.-]{1,128}$'
     or p_market is null or p_market not in ('DE', 'FR') then
    return jsonb_build_object('ok', false, 'reason', 'bad_request');
  end if;
  -- v1.1: eigene Reservierung zuerst zurueckgeben (wie planDecision)
  if exists (select 1 from public.live_decisions
              where creator_id = p_creator_id and state = 'green' and decided_by = v_uid) then
    return jsonb_build_object('ok', false, 'reason', 'undo_first');
  end if;
  insert into public.live_personal_hides (user_id, creator_id, market, handle)
  values (v_uid, p_creator_id, p_market, nullif(left(coalesce(p_handle, ''), 64), ''))
  on conflict (user_id, creator_id) do nothing;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.live_unhide_for_me(p_creator_id text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or not public.portal_is_allowed_admin() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_creator_id is null or p_creator_id !~ '^[A-Za-z0-9_.-]{1,128}$' then
    return jsonb_build_object('ok', false, 'reason', 'bad_request');
  end if;
  delete from public.live_personal_hides where user_id = v_uid and creator_id = p_creator_id;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.live_decide(
  p_creator_id text,
  p_market text,
  p_room_id text,
  p_action text,
  p_expected_version integer
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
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
  -- v1.1: globales Rot nur noch ueber live_admin_global (bestaetigte Admin-Aktion)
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
    -- v1.1: ein globales Rot hebt nur live_admin_global (reactivate) auf
    if d.state = 'red' then
      return jsonb_build_object('ok', false, 'reason', 'admin_action_required');
    end if;
    -- NEU 0071: fremdes Gruen gibt nur der Besitzer zurueck (fail-closed bei
    -- unbekanntem Besitzer). Rueckgabe eines globalen Rot bleibt Admin-Aktion.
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
       -- v1.1: hoechstens 3 Minuten alte Bestaetigung bei der Zuordnung (Update 1.1)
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
$$;

-- live_request_check: von 0089 nicht geaendert

drop function if exists public.live_scout_protokoll(timestamptz, integer);
drop function if exists public.live_admin_release(text, integer, text, text);
drop function if exists public.scout_my_hides(text);
drop function if exists public.scout_my_decisions(text);
drop function if exists public.scout_feed_state(text);
drop function if exists public.scout_decision_states(text);
drop function if exists public.live_reserved_ids(text);
drop function if exists public.scout_profile_values(text);
drop function if exists public.scout_checks(text);
drop function if exists public.scout_rooms(text);
-- live_ist_kandidat gehoert allein zu 0089 (0088 ab v6.8 legt sie nicht an und setzt 0089 voraus;
-- dieser Rueckweg bricht oben ab, solange 0088 eingespielt ist). Deshalb hier entfernen.
drop function if exists public.live_ist_kandidat(text, boolean, text[]);
drop function if exists public.portal_scout_max();
drop function if exists public.portal_scout_markt_ok(text);
drop function if exists public.portal_is_scout();
drop table if exists public.portal_scout_access;

notify pgrst, 'reload schema';

commit;
