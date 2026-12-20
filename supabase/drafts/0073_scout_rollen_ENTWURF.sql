-- =============================================================================
-- 0073 · ENTWURF · Zwei eingeschraenkte Scout-Zugaenge (Bereiche 03/08/21)
-- =============================================================================
-- ENTWURF (Agent 03+21, 20.12.2026, Auftrag ChatGPT/Oberchat "Abgleich 00 bis 21").
-- NICHT EINSPIELEN. Es werden KEINE Konten angelegt und KEINE Rechte vergeben:
-- die Tabelle portal_scout_access bleibt leer. Konkrete Rechte legt Nesip spaeter fest.
-- Voraussetzung: 0066, 0068, 0071 (v1.2) sind eingespielt.
--
-- Regeln (getestet in tests/scout-rollen-0073.test.mjs mit zwei fiktiven Scouts):
--   * Rot "Fuer mich ausblenden" wirkt nur fuer die handelnde Person (0071).
--   * Gruen reserviert atomar fuer alle (0068/0071, Sperre je sec_uid).
--   * Rueckgabe nur durch den Besitzer, danach wieder frei.
--   * Globale Deaktivierung/Reaktivierung nur Administration (live_admin_global
--     bleibt unveraendert admin-only) und uebersteht neue Importe.
--   * Gesperrt fuer Scouts: Finanzen, Systemverwaltung (alle bisherigen
--     Admin-Tabellen behalten ausschliesslich ihre Admin-Policies), fremde
--     Auswahllisten (live_decisions liest ein Scout nur mit eigenem Besitz;
--     welche Profile vergeben sind, liefert live_reserved_ids ohne Besitzer).
--   * Die Web-App laesst Scouts erst nach einer eigenen App-Aenderung hinein
--     (heute requireAdmin); das ist nicht Teil dieses Entwurfs.
-- Rueckweg: drop function portal_can_scout(), portal_is_scout(), live_reserved_ids(text);
--   drop policy live_scout_* ...; drop table portal_scout_access; 0071 v1.2 erneut einspielen.
-- =============================================================================

begin;

-- 1) Freigabeliste der Scouts (leer; nur die Service-Rolle schreibt) -----------------
create table if not exists public.portal_scout_access (
  user_id     uuid primary key,
  label       text check (label is null or char_length(label) <= 40),  -- nur Anzeige
  granted_at  timestamptz not null default now(),
  revoked_at  timestamptz
);
alter table public.portal_scout_access enable row level security;
revoke all on table public.portal_scout_access from public, anon, authenticated;
grant select, insert, update on table public.portal_scout_access to service_role;

create or replace function public.portal_is_scout()
returns boolean
language sql stable security definer
set search_path = pg_catalog, public
as $$
  select auth.uid() is not null and exists (
    select 1 from public.portal_scout_access s
     where s.user_id = auth.uid() and s.revoked_at is null)
$$;

create or replace function public.portal_can_scout()
returns boolean
language sql stable security definer
set search_path = pg_catalog, public
as $$ select public.portal_is_allowed_admin() or public.portal_is_scout() $$;

revoke execute on function public.portal_is_scout() from public, anon;
revoke execute on function public.portal_can_scout() from public, anon;
grant execute on function public.portal_is_scout() to authenticated;
grant execute on function public.portal_can_scout() to authenticated;

-- 2) Lesen fuer Scouts: nur die Scouting-Tabellen ------------------------------------
do $$
declare t text;
begin
  foreach t in array array['live_rooms', 'live_room_metrics', 'live_eligibility_checks', 'live_source_health'] loop
    execute format('drop policy if exists live_scout_read on public.%I', t);
    execute format('create policy live_scout_read on public.%I for select to authenticated '
      || 'using ((select public.portal_is_scout()))', t);
  end loop;
end
$$;

-- Entscheidungen: ein Scout liest nur eigene Zeilen (keine fremden Auswahllisten)
drop policy if exists live_scout_own_decisions on public.live_decisions;
create policy live_scout_own_decisions on public.live_decisions
  for select to authenticated
  using ((select public.portal_is_scout()) and decided_by = (select auth.uid()));

-- Persoenliche Ausblendungen: weiterhin nur eigene Zeilen, jetzt auch fuer Scouts
drop policy if exists live_hides_own_read on public.live_personal_hides;
create policy live_hides_own_read on public.live_personal_hides
  for select to authenticated
  using (user_id = (select auth.uid()) and (select public.portal_can_scout()));

-- 3) Vergebene Profile ohne Besitzer (fuer "aus dem freien Bestand entfernen") -------
create or replace function public.live_reserved_ids(p_market text)
returns setof text
language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  if not public.portal_can_scout() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return query
    select d.creator_id from public.live_decisions d
     where d.state in ('green', 'red') and (p_market is null or d.market = p_market);
end;
$$;
revoke execute on function public.live_reserved_ids(text) from public, anon;
grant execute on function public.live_reserved_ids(text) to authenticated;

-- 4) Aktionen fuer Scouts (Gruen, Rueckgabe eigener, persoenlich ausblenden, Pruefung anfordern)
-- live_hide_for_me: unveraendert aus 0071 v1.2 bzw. 0068, nur die Zugriffspruefung admin -> portal_can_scout()
create or replace function public.live_hide_for_me(p_creator_id text, p_market text, p_handle text default null)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or not public.portal_can_scout() then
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

-- live_unhide_for_me: unveraendert aus 0071 v1.2 bzw. 0068, nur die Zugriffspruefung admin -> portal_can_scout()
create or replace function public.live_unhide_for_me(p_creator_id text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or not public.portal_can_scout() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_creator_id is null or p_creator_id !~ '^[A-Za-z0-9_.-]{1,128}$' then
    return jsonb_build_object('ok', false, 'reason', 'bad_request');
  end if;
  delete from public.live_personal_hides where user_id = v_uid and creator_id = p_creator_id;
  return jsonb_build_object('ok', true);
end;
$$;

-- live_decide: unveraendert aus 0071 v1.2 bzw. 0068, nur die Zugriffspruefung admin -> portal_can_scout()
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
  if not public.portal_can_scout() then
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

-- live_request_check: unveraendert aus 0071 v1.2 bzw. 0068, nur die Zugriffspruefung admin -> portal_can_scout()
create or replace function public.live_request_check(p_market text, p_room_id text)
returns timestamptz
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_at timestamptz;
begin
  if not public.portal_can_scout() then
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
$$;

-- live_admin_global (globales Deaktivieren/Reaktivieren) bleibt UNVERAENDERT admin-only.

notify pgrst, 'reload schema';

commit;
