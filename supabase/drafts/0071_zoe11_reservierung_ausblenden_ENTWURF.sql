-- =============================================================================
-- 0071 · ZOE 1.1 · Gruen "Zu mir" nur durch den Besitzer zurueckgeben,
--        Rot "Fuer mich ausblenden" nur persoenlich
-- =============================================================================
-- ENTWURF (Aura, 20.12.2026). NICHT EINGESPIELT. Einspielen nur nach Freigabe
-- durch Nesip bzw. den Oberchat. 0070 ist durch 0070_push_planung_ENTWURF.sql
-- belegt, deshalb 0071.
--
-- Ausgangslage (0068, live_decide):
--   * live_decisions hat creator_id (sec_uid) als Primaerschluessel. Gruen ist
--     damit schon global eindeutig je stabiler ID im gemeinsamen ZOE-Pool,
--     marktuebergreifend. live_decide sperrt je sec_uid (live_lock_creator),
--     prueft die Version unter der Sperre und schreibt per
--     "on conflict ... where version = erwartet and state = 'withdrawn'".
--     Ein zweiter gleichzeitiger Klick erhaelt already_decided/version_conflict.
--     decided_by = auth.uid() kommt aus der Sitzung.
--   * Luecke 1: "undo" darf JEDER freigegebene Admin, auch bei fremdem Gruen.
--   * Luecke 2: Rot ("red") ist ein GLOBALER Ausschluss fuer alle Nutzer.
--
-- Diese Migration:
--   1) neue Tabelle live_personal_hides (je Nutzer + sec_uid), nur ueber
--      Funktionen beschreibbar, lesen nur eigene Zeilen;
--   2) live_hide_for_me / live_unhide_for_me (SECURITY DEFINER, Admin-Pruefung,
--      Nutzer aus auth.uid(), nie aus dem Browser);
--   3) live_decide: Rueckgabe eines GRUEN nur durch den Besitzer
--      (decided_by = auth.uid()). Bei Rueckgabe bleibt eine persoenliche
--      Ablehnung anderer Nutzer erhalten (andere Tabelle).
--      "red"/Rueckgabe von "red" bleiben als getrennte Admin-Aktion bestehen
--      (die Oberflaeche ruft "red" nicht mehr auf). Vorhandene globale
--      Ausschluesse werden NICHT zurueckgesetzt.
--
-- Ergaenzung v1.1 (Agent 03+21, 20.12.2026, Grundlage Update 1.1 Abschnitt 3):
--   4) Globales Deaktivieren / Reaktivieren ist eine EIGENE, bestaetigte
--      Admin-Aktion: live_admin_global(...) mit Bestaetigungstext
--      'GLOBAL:<deactivate|reactivate>:<sec_uid>'. live_decide nimmt "red"
--      und die Rueckgabe eines "red" nicht mehr an (admin_action_required).
--      Eine fremde Reservierung (Gruen) wird nie global ueberschrieben.
--   5) Gruen verlangt eine Einladbarkeitspruefung, die hoechstens 3 Minuten
--      alt ist (vorher 5). Raum-Frist 3 Minuten bleibt.
--   6) "Fuer mich ausblenden" geht nicht, solange ich das Profil selbst
--      reserviert habe (undo_first), wie in lib/zoe-ui/model.ts.
-- Ergaenzung v1.2 (Agent 03+21, Entscheidung Oberchat 20.12.):
--   7) Globales Deaktivieren verlangt eine Begruendung (3-200 Zeichen),
--      gespeichert in live_decision_log.reason (neue, nullbare Spalte).
--      Reaktivieren nimmt eine Begruendung optional an.
-- Getestet nur in einer isolierten PGlite-Datenbank (0068 + diese Datei),
-- siehe ZOE_AGENTEN\21_Scout_Auswahl\TEST_0071_PGLITE.md.
--
-- Keine Daten werden geaendert, nichts geloescht.
-- Rueckweg: drop function live_hide_for_me(text, text, text),
-- live_unhide_for_me(text), live_admin_global(text, text, text, integer, text, text);
-- alter table live_decision_log drop column reason;
-- drop table live_personal_hides; live_decide aus 0068 erneut einspielen.
-- =============================================================================

begin;

-- 1) Persoenliche Ablehnung -----------------------------------------------------

create table if not exists public.live_personal_hides (
  user_id     uuid not null,
  creator_id  text not null check (creator_id ~ '^[A-Za-z0-9_.-]{1,128}$'),
  market      text not null check (market in ('DE', 'FR')),
  handle      text check (handle is null or char_length(handle) <= 64), -- nur Anzeige
  hidden_at   timestamptz not null default now(),
  primary key (user_id, creator_id)
);

alter table public.live_personal_hides enable row level security;
revoke all on table public.live_personal_hides from public, anon, authenticated;
grant select on table public.live_personal_hides to authenticated;
grant select, insert, update, delete on table public.live_personal_hides to service_role;

-- Lesen: nur die eigenen Zeilen, nur freigegebener Admin
drop policy if exists live_hides_own_read on public.live_personal_hides;
create policy live_hides_own_read on public.live_personal_hides
  for select to authenticated
  using (user_id = (select auth.uid()) and (select public.portal_is_allowed_admin()));

-- Portalpause wie 0066/0068 (RESTRICTIVE)
drop policy if exists portal_pause_gate on public.live_personal_hides;
create policy portal_pause_gate on public.live_personal_hides
  as restrictive for all to authenticated
  using ((select public.portal_access_ok()))
  with check ((select public.portal_access_ok()));

-- 2) Ausblenden / wieder einblenden (nur fuer mich) ------------------------------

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

revoke execute on function public.live_hide_for_me(text, text, text) from public, anon;
revoke execute on function public.live_unhide_for_me(text) from public, anon;
grant  execute on function public.live_hide_for_me(text, text, text) to authenticated;
grant  execute on function public.live_unhide_for_me(text) to authenticated;

-- 3) live_decide: Gruen nur durch den Besitzer zurueckgeben ------------------------
-- Gegenueber 0068 geaendert: nur der Block p_action = 'undo' (Besitzerpruefung
-- fuer Gruen). Alles andere ist unveraendert aus 0068 uebernommen.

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

revoke execute on function public.live_decide(text, text, text, text, integer) from public, anon;
grant  execute on function public.live_decide(text, text, text, text, integer) to authenticated;

-- 4) Globales Deaktivieren / Reaktivieren (eigene, bestaetigte Admin-Aktion) -------

-- v1.2: Begruendung je Logeintrag (nur fuer globale Admin-Aktionen gesetzt)
alter table public.live_decision_log
  add column if not exists reason text
  check (reason is null or char_length(reason) between 3 and 200);
-- p_confirm muss exakt 'GLOBAL:' || p_action || ':' || p_creator_id lauten. Die
-- Oberflaeche erzeugt ihn erst nach einem eigenen Bestaetigungsdialog. Eine
-- fremde oder eigene Reservierung (Gruen) wird nie ueberschrieben (reserved).
-- Persoenliche Ausblendungen bleiben in jedem Fall unberuehrt.

create or replace function public.live_admin_global(
  p_creator_id text,
  p_market text,
  p_action text,
  p_expected_version integer,
  p_confirm text,
  p_reason text default null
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
  v_version integer;
  v_reason  text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if v_uid is null or not public.portal_is_allowed_admin() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_creator_id is null or p_creator_id !~ '^[A-Za-z0-9_.-]{1,128}$'
     or p_market is null or p_market not in ('DE', 'FR')
     or (v_reason is not null and char_length(v_reason) not between 3 and 200)
     or p_action is null or p_action not in ('deactivate', 'reactivate')
     or p_expected_version is null or p_expected_version < 0 then
    return jsonb_build_object('ok', false, 'reason', 'bad_request');
  end if;
  if p_confirm is distinct from ('GLOBAL:' || p_action || ':' || p_creator_id) then
    return jsonb_build_object('ok', false, 'reason', 'confirm_required');
  end if;
  -- v1.2: globales Deaktivieren nur mit Begruendung
  if p_action = 'deactivate' and v_reason is null then
    return jsonb_build_object('ok', false, 'reason', 'reason_required');
  end if;

  -- dieselbe Sperre je sec_uid wie live_decide und live_ingest
  perform public.live_lock_creator(p_creator_id);
  select * into d from public.live_decisions where creator_id = p_creator_id for update;
  v_has := found;
  if (case when v_has then d.version else 0 end) <> p_expected_version then
    return jsonb_build_object('ok', false, 'reason', 'version_conflict');
  end if;

  if p_action = 'reactivate' then
    if not v_has or d.state <> 'red' then
      return jsonb_build_object('ok', false, 'reason', 'nothing_to_undo');
    end if;
    v_version := d.version + 1;
    update public.live_decisions
       set state = 'withdrawn', version = v_version, decided_by = v_uid, decided_at = now()
     where creator_id = p_creator_id and version = p_expected_version;
    insert into public.live_decision_log (creator_id, version, state, market, room_id, checked_at, decided_by, reason)
    values (p_creator_id, v_version, 'withdrawn', d.market, d.room_id, null, v_uid, v_reason);
    return jsonb_build_object('ok', true, 'version', v_version, 'state', 'withdrawn');
  end if;

  -- deactivate
  if v_has and d.state = 'green' then
    return jsonb_build_object('ok', false, 'reason', 'reserved');
  end if;
  if v_has and d.state = 'red' then
    return jsonb_build_object('ok', false, 'reason', 'already_decided');
  end if;
  -- Anzeige-Handle und Raum aus der juengsten Raumzeile dieses Marktes
  select * into r from public.live_rooms
   where market = p_market and creator_id = p_creator_id
   order by status_at desc, room_id
   limit 1;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'room_unknown');
  end if;
  v_version := (case when v_has then d.version else 0 end) + 1;
  insert into public.live_decisions as t (
    creator_id, handle, market, room_id, room_started_at, state, version,
    checked_at, decided_by, decided_at
  ) values (
    p_creator_id, r.handle, p_market, r.room_id, coalesce(r.started_at, r.first_seen_at),
    'red', v_version, null, v_uid, now()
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
  insert into public.live_decision_log (creator_id, version, state, market, room_id, checked_at, decided_by, reason)
  values (p_creator_id, v_version, 'red', p_market, r.room_id, null, v_uid, v_reason);
  return jsonb_build_object('ok', true, 'version', v_version, 'state', 'red');
end;
$$;

revoke execute on function public.live_admin_global(text, text, text, integer, text, text) from public, anon;
grant  execute on function public.live_admin_global(text, text, text, integer, text, text) to authenticated;

notify pgrst, 'reload schema';

commit;

-- Kontrolle nach dem Einspielen (nur lesend):
--   select count(*) from public.live_personal_hides;                         -- 0
--   select relrowsecurity from pg_class where relname = 'live_personal_hides'; -- true
--   select proname from pg_proc where proname in ('live_hide_for_me','live_unhide_for_me','live_admin_global');
