-- =============================================================================
-- 0089 · ENTWURF v2 · Scout-Zugang nach SCOUTRECHTE-0538 (Bereiche 03/08/21)
-- =============================================================================
-- NICHT EINSPIELEN. Nummer 0089 (00, MIGRATIONSNUMMERN.md v1.11). Keine Konten, keine Rechte:
-- portal_scout_access bleibt leer, Eintraege setzt nur die Service-Rolle nach namentlicher
-- Zuweisung durch die Verwaltung (Vorgabe 2). Loest den alten Entwurf 0075 ab.
-- Voraussetzung: 0066, 0068, 0071 v1.2, 0078 eingespielt (Produktion 25.12.: bis 0087).
--
-- Vorgaben SCOUTRECHTE-0538 (Bauleitung 25.12.) und Umsetzung hier:
--   1 Portalpause: Scouts nur ausserhalb der Pause (portal_access_ok); Lesen UND Aktionen
--     verweigern dieselbe Pruefung portal_scout_markt_ok(). Admins unveraendert.
--   2 Persoenlich, widerrufbar: je Zeile user_id, Name (label, Pflicht), granted_by (Pflicht),
--     revoked_at. Keine Registrierung, kein Schreibrecht fuer authenticated.
--     Vergabeablauf (App): das Konto braucht eine profiles-Zeile mit Rolle ungleich 'creator'
--     (sonst greifen Onboarding-/Status-Weiterleitungen) und einen eingerichteten zweiten Faktor.
--   3 Maerkte je Zugang: markets text[] (Standard leer = kein Markt). Jede Lese- und Aktions-
--     funktion prueft den Markt serverseitig.
--   4 Reservierungsdauer unveraendert (keine Frist). Neu: administrative Freigabe
--     live_admin_release mit Begruendung im Protokoll. Eigene Rueckgabe wie bisher.
--   5 Hoechstzahl je Scout: max_reservierungen (Standard 0 = keine Reservierung, Wert vor
--     Vergabe hinterlegen). Atomar: Sperre je Konto unter der Creator-Sperre. Admins ohne Grenze.
--   6 Neue Kandidaten (Label "neu") mit aktueller positiver Raumpruefung und zugewiesenem Markt;
--     Label "backstage" allein reicht NICHT (Regel live_ist_kandidat). Freischaltung erst nach
--     dem gemeinsamen Test mit dem Klickablauf 0088 (00), siehe ENTWURF-Notiz.
--   7 Scouts lesen NICHT die Tabellen, sondern nur Funktionen mit festen Spalten:
--     Raeume (ohne Diamanten, Likes, Team), Pruefungen (Ergebnis, Zeit, Raum, Einladungsart),
--     Belegwerte (scout_profiles), vergebene IDs ohne Besitzer, eigene Entscheidungen und
--     Ausblendungen. Supporter, Geschenke, Alarme, Team, fremde Auswahlen bleiben Admin.
--   8 Admin-Protokoll live_scout_protokoll(): nur vorhandene Entscheidungsdaten (Zeit, Aktion,
--     Markt, Creator-ID, Konto-Name), nur Admin.
--   9 App-Zugang (eigener Bereich, zweiter Faktor) ist App-Sache; keine Tabelle ist fuer Scouts
--     per RLS lesbar, der Datenzugriff laeuft nur ueber die Funktionen hier.
--   Pruefanforderungen (live_request_check) bleiben Admin: Scouts loesen keine Backstage-Pruefung
--   ausserhalb des Raster-Budgets aus (Bot-Pattern-Schutz).
--
-- live_decide, Abgleich fuer live_take_* (0088, gemeinsamer Test durch 00):
--   vorher  Produktion 25.12.: md5(pg_get_functiondef) = 63aee93e470b1e7d8045a1059584ecd0,
--           normiert (CR, Zeilenkommentare, Leerraum entfernt) = f00809b75e5f2d41d1495134bf394c41
--   nachher normiert = a297eb5098cc9576c3b3aef15415bd70 (isolierte PGlite; md5(pg_get_functiondef)
--           steht erst beim Einspielen fest und haengt an Zeilenenden/Kommentaren der Datei)
--   Faelle, in denen sich live_decide('green') aendert (alles andere gleich):
--     a) bisher not_candidate, jetzt moeglich: Raum ohne in_master mit Label "neu", Creator ohne
--        is_team-Zeile (Regel live_ist_kandidat). "backstage" allein bleibt not_candidate.
--     b) neu limit_reached: Scout mit >= max_reservierungen gleichzeitigen Gruen (Admin nie).
--     c) Zugriff: zusaetzlich freigegebene Scouts im zugewiesenen Markt ausserhalb der Portalpause
--        (sonst not_allowed wie bisher). Admins unveraendert.
--   Fuer undo (Rueckgabe) gilt nur c), geprueft fuer den Markt der Entscheidung. 'red' unveraendert.
--   Die Kandidatenregel steht abgegrenzt in live_ist_kandidat (0088 sollte sie mitnutzen).
--
-- Tests: tests/scout-zugang-0089-db.test.mjs (PGlite), supabase/drafts/0089_paralleltest.mjs (Postgres 17).
-- Gemeinsamer Test 0088+0089 (00, 25.12.): PASS, 320 Faelle, beide Reihenfolgen und Rueckwege.
-- Rueckweg-Massstab ist die normierte md5 (live_decide f00809b7…), nicht die rohe (siehe Rueckweg-Kopf).
-- Rueckweg: 0089_scout_rollen_neu_bestaetigen_rueckweg_ENTWURF.sql (live_decide, live_hide_for_me,
-- live_unhide_for_me aus 0071 v1.2 wiederherstellen, neue Funktionen und portal_scout_access entfernen).
-- =============================================================================

begin;

-- 1) Freigabeliste ------------------------------------------------------------------
create table if not exists public.portal_scout_access (
  user_id            uuid primary key,
  label              text not null check (char_length(btrim(label)) between 2 and 40),  -- Name der Person
  granted_by         uuid not null,                       -- zuweisende Verwaltung (Admin-Konto)
  granted_at         timestamptz not null default now(),
  markets            text[] not null default '{}'
                     check (markets <@ array['DE', 'FR']::text[] and cardinality(markets) <= 2),
  max_reservierungen integer not null default 0 check (max_reservierungen between 0 and 1000),
  revoked_at         timestamptz
);
alter table public.portal_scout_access enable row level security;
revoke all on table public.portal_scout_access from public, anon, authenticated;
grant select, insert, update on table public.portal_scout_access to service_role;

-- Scout = freigegeben, nicht widerrufen, Sitzung mit zweitem Faktor (aal2, Vorgabe 9), ausserhalb der
-- Portalpause (Vorgabe 1)
create or replace function public.portal_is_scout()
returns boolean
language sql stable security definer
set search_path = pg_catalog, public
as $$
  -- Pruefer P1 (Runde 3): zweiter Faktor auch in der Datenbank (sonst direkter PostgREST-Zugriff mit aal1)
  select auth.uid() is not null
     and coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
     and public.portal_access_ok()
     and exists (select 1 from public.portal_scout_access s
                  where s.user_id = auth.uid() and s.revoked_at is null)
$$;

-- Darf die Person im Markt arbeiten? Admin immer, Scout nur im zugewiesenen Markt (Vorgabe 3)
create or replace function public.portal_scout_markt_ok(p_market text)
returns boolean
language sql stable security definer
set search_path = pg_catalog, public
as $$
  select public.portal_is_allowed_admin()
      or (p_market in ('DE', 'FR') and public.portal_is_scout() and exists (
            select 1 from public.portal_scout_access s
             where s.user_id = auth.uid() and s.revoked_at is null and p_market = any(s.markets)))
$$;

-- Hoechstzahl gleichzeitiger Reservierungen; null = keine Grenze (Admin)
create or replace function public.portal_scout_max()
returns integer
language sql stable security definer
set search_path = pg_catalog, public
as $$
  select case when public.portal_is_allowed_admin() then null
              else (select s.max_reservierungen from public.portal_scout_access s
                     where s.user_id = auth.uid() and s.revoked_at is null) end
$$;

revoke execute on function public.portal_is_scout() from public, anon;
revoke execute on function public.portal_scout_markt_ok(text) from public, anon;
revoke execute on function public.portal_scout_max() from public, anon, authenticated;
grant execute on function public.portal_is_scout() to authenticated;
grant execute on function public.portal_scout_markt_ok(text) to authenticated;

-- 2) Kandidatenregel (Vorgabe 6), klar abgegrenzt --------------------------------------
-- Masterliste ODER vom Raster-Sync markierter neuer Kandidat ("neu"); "backstage" allein nie;
-- eigene Creator (irgendeine Raumzeile mit is_team) nie. Vorher: nur in_master.
create or replace function public.live_ist_kandidat(p_creator_id text, p_in_master boolean, p_labels text[])
returns boolean
language sql stable security invoker
set search_path = pg_catalog, public
as $$
  -- Codex P2 (00, 25.12.): nie NULL. 'neu' = any(ARRAY['backstage', NULL]) ergibt NULL; ohne coalesce
  -- wuerde `if not live_ist_kandidat(...)` dann NICHT ablehnen.
  select coalesce(
    (coalesce(p_in_master, false) or coalesce('neu' = any(coalesce(p_labels, '{}'::text[])), false))
    and not exists (select 1 from public.live_rooms t where t.creator_id = p_creator_id and t.is_team),
    false)
$$;
revoke execute on function public.live_ist_kandidat(text, boolean, text[]) from public, anon, authenticated;

-- 3) Lesen fuer Scouts nur ueber Funktionen mit festen Spalten (Vorgaben 7 und 9) ------
-- Raeume der letzten 6 h im Markt, ohne eigene Creator, ohne Diamanten/Likes/Kommentare.
create or replace function public.scout_rooms(p_market text)
returns table (market text, room_id text, creator_id text, handle text, status text, status_at timestamptz,
               started_at timestamptz, first_seen_at timestamptz, in_master boolean, labels text[],
               viewers_now integer, source text)
language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  if not public.portal_scout_markt_ok(p_market) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return query
    select r.market, r.room_id, r.creator_id, r.handle, r.status, r.status_at, r.started_at, r.first_seen_at,
           r.in_master, r.labels, r.viewers_now, r.source
      from public.live_rooms r
     where r.market = p_market and r.source in ('scout_feed', 'room_ws') and r.status_at >= now() - interval '6 hours'
       and not r.is_team
       and (r.creator_id is null or not exists (select 1 from public.live_rooms t where t.creator_id = r.creator_id and t.is_team));
end;
$$;

-- Pruefungen der letzten 2 h im Markt; vom reason nur die Einladungsart-Marke des Pruefdiensts.
create or replace function public.scout_checks(p_market text)
returns table (market text, creator_id text, room_id text, result text, checked_at timestamptz, invite text)
language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  if not public.portal_scout_markt_ok(p_market) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return query
    select c.market, c.creator_id, c.room_id, c.result, c.checked_at,
           case when c.result = 'eligible' and c.source = 'backstage_pruefdienst'
                then substring(c.reason from '(?:^|\s)zoe:invite:(regular|premium)(?:\s|$)') end
      from public.live_eligibility_checks c
     where c.market = p_market and c.checked_at >= now() - interval '2 hours'
       and not exists (select 1 from public.live_rooms t where t.creator_id = c.creator_id and t.is_team);
end;
$$;

-- Belegwerte aus der Masterliste (0078)
create or replace function public.scout_profile_values(p_market text)
returns table (market text, creator_id text, follower bigint, seen_count integer, first_seen timestamptz,
               last_seen timestamptz, ranking_position integer, creator_type text, quelle text, quelle_stand timestamptz)
language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  if not public.portal_scout_markt_ok(p_market) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return query
    select p.market, p.creator_id, p.follower, p.seen_count, p.first_seen, p.last_seen, p.ranking_position,
           p.creator_type, p.quelle, p.quelle_stand
      from public.scout_profiles p where p.market = p_market;
end;
$$;

-- Vergebene Profile ohne Besitzer (Gruen und global Rot)
create or replace function public.live_reserved_ids(p_market text)
returns setof text
language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  if not public.portal_scout_markt_ok(p_market) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return query select d.creator_id from public.live_decisions d
                where d.state in ('green', 'red')
                  and (d.market = p_market or exists (select 1 from public.live_rooms r where r.creator_id = d.creator_id
                         and r.market = p_market and r.status_at >= now() - interval '6 hours'))
                  and not exists (select 1 from public.live_rooms t where t.creator_id = d.creator_id and t.is_team);
end;
$$;

-- Stand je Creator OHNE Besitzer (Gruen nach fremder Rueckgabe braucht die aktuelle Version)
create or replace function public.scout_decision_states(p_market text)
returns table (creator_id text, state text, version integer)
language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  if not public.portal_scout_markt_ok(p_market) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  -- Pruefer P2-c: creator_id ist global eindeutig; Stand unabhaengig vom Entscheidungsmarkt, aber nur
  -- fuer Creator, die in diesem Markt in den letzten 6 h gesichtet wurden
  return query select d.creator_id, d.state, d.version from public.live_decisions d
                where exists (select 1 from public.live_rooms r where r.creator_id = d.creator_id and r.market = p_market
                                and r.status_at >= now() - interval '6 hours')
                  and not exists (select 1 from public.live_rooms t where t.creator_id = d.creator_id and t.is_team);
end;
$$;

-- Zustand des Scout-Feeds im Markt (nur service scout_feed, nur Zustand und Zeiten): ohne aktuellen
-- Feed zeigt die Scout-Ansicht keine Kandidaten (wie die Admin-Ansicht, sourceState)
create or replace function public.scout_feed_state(p_market text)
returns table (state text, last_success_at timestamptz, last_error_at timestamptz, reported_at timestamptz, last_error_kind text)
language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  if not public.portal_scout_markt_ok(p_market) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return query select h.state, h.last_success_at, h.last_error_at, h.reported_at, h.last_error_kind
                 from public.live_source_health h
                where h.service = 'scout_feed' and h.market in (p_market, 'ALL');
end;
$$;

-- Eigene Entscheidungen (Meine Auswahl) und eigene Ausblendungen im Markt
create or replace function public.scout_my_decisions(p_market text)
returns table (creator_id text, handle text, market text, room_id text, state text, version integer, decided_at timestamptz)
language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  if not public.portal_scout_markt_ok(p_market) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return query select d.creator_id, d.handle, d.market, d.room_id, d.state, d.version, d.decided_at
                 from public.live_decisions d
                where d.market = p_market and d.decided_by = auth.uid() and d.state = 'green';
end;
$$;

create or replace function public.scout_my_hides(p_market text)
returns table (creator_id text, market text, handle text, hidden_at timestamptz)
language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  if not public.portal_scout_markt_ok(p_market) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return query select h.creator_id, h.market, h.handle, h.hidden_at
                 from public.live_personal_hides h
                where h.user_id = auth.uid() and h.market = p_market;
end;
$$;

do $$
declare f text;
begin
  foreach f in array array['scout_rooms(text)', 'scout_checks(text)', 'scout_profile_values(text)',
                           'live_reserved_ids(text)', 'scout_decision_states(text)', 'scout_feed_state(text)',
                           'scout_my_decisions(text)',
                           'scout_my_hides(text)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end
$$;

-- 4) Aktionen ----------------------------------------------------------------------
-- live_hide_for_me: aus 0071 v1.2, Zugriff admin -> portal_scout_markt_ok(p_market)
create or replace function public.live_hide_for_me(p_creator_id text, p_market text, p_handle text default null)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or not public.portal_scout_markt_ok(p_market) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_creator_id is null or p_creator_id !~ '^[A-Za-z0-9_.-]{1,128}$'
     or p_market is null or p_market not in ('DE', 'FR') then
    return jsonb_build_object('ok', false, 'reason', 'bad_request');
  end if;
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

-- live_unhide_for_me: aus 0071 v1.2; Scouts nur fuer Ausblendungen in einem zugewiesenen Markt
create or replace function public.live_unhide_for_me(p_creator_id text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_market text;
begin
  if v_uid is null or not (public.portal_is_allowed_admin() or public.portal_is_scout()) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_creator_id is null or p_creator_id !~ '^[A-Za-z0-9_.-]{1,128}$' then
    return jsonb_build_object('ok', false, 'reason', 'bad_request');
  end if;
  -- Scout: nur Ausblendungen in einem zugewiesenen Markt (Vorgabe 3)
  select h.market into v_market from public.live_personal_hides h where h.user_id = v_uid and h.creator_id = p_creator_id;
  if v_market is not null and not public.portal_scout_markt_ok(v_market) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  delete from public.live_personal_hides where user_id = v_uid and creator_id = p_creator_id;
  return jsonb_build_object('ok', true);
end;
$$;

-- live_decide: aus 0071 v1.2 (eingespielt). Geaendert: Zugriff (Markt), Kandidatenregel,
-- Hoechstzahl je Scout. Alle Pruefungen fuer Gruen (Raum, Anforderung, 3 Min., Version, Sperre) gleich.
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
  v_max     integer;
begin
  if not public.portal_scout_markt_ok(p_market) then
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
    -- Pruefer P2-a: Rueckgabe nur im Markt der Entscheidung (Admin immer)
    if not public.portal_scout_markt_ok(d.market) then
      raise exception 'not_allowed' using errcode = '42501';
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
  if not public.live_ist_kandidat(p_creator_id, r.in_master, r.labels) then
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
    -- Vorgabe 5: Hoechstzahl je Scout, atomar (Sperre je Konto, immer NACH der Creator-Sperre)
    v_max := public.portal_scout_max();
    if v_max is not null then
      perform pg_advisory_xact_lock(hashtextextended('live_scout_max:' || v_uid::text, 0));
      if (select count(*) from public.live_decisions x where x.decided_by = v_uid and x.state = 'green') >= v_max then
        return jsonb_build_object('ok', false, 'reason', 'limit_reached');
      end if;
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

-- live_request_check bleibt UNVERAENDERT admin-only (Pruefer P1-2): Scouts fordern keine Pruefungen
-- an; Auftraege entstehen nur im Raster-Budget (und im Klickablauf 0088, sobald gemeinsam freigegeben).

-- 5) Admin: nachvollziehbare Freigabe einer Reservierung (Vorgabe 4) -------------------
create or replace function public.live_admin_release(p_creator_id text, p_expected_version integer,
                                                     p_confirm text, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  d public.live_decisions%rowtype;
  v_version integer;
begin
  if v_uid is null or not public.portal_is_allowed_admin() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_creator_id is null or p_creator_id !~ '^[A-Za-z0-9_.-]{1,128}$' or p_expected_version is null then
    return jsonb_build_object('ok', false, 'reason', 'bad_request');
  end if;
  if p_confirm is distinct from ('RELEASE:' || p_creator_id) then
    return jsonb_build_object('ok', false, 'reason', 'confirm_required');
  end if;
  -- Pruefer P2-e: Praefix (22 Zeichen) + Begruendung <= 200 (live_decision_log.reason)
  if p_reason is null or char_length(btrim(p_reason)) < 3 or char_length(btrim(p_reason)) > 178 then
    return jsonb_build_object('ok', false, 'reason', 'reason_required');
  end if;
  perform public.live_lock_creator(p_creator_id);
  select * into d from public.live_decisions where creator_id = p_creator_id for update;
  if not found or d.state <> 'green' then
    return jsonb_build_object('ok', false, 'reason', 'nothing_to_release');
  end if;
  if d.version <> p_expected_version then
    return jsonb_build_object('ok', false, 'reason', 'version_conflict');
  end if;
  v_version := d.version + 1;
  update public.live_decisions
     set state = 'withdrawn', version = v_version, decided_by = v_uid, decided_at = now()
   where creator_id = p_creator_id;
  insert into public.live_decision_log (creator_id, version, state, market, room_id, checked_at, decided_by, reason)
  values (p_creator_id, v_version, 'withdrawn', d.market, d.room_id, d.checked_at, v_uid,
          'Freigabe durch Admin: ' || btrim(p_reason));
  return jsonb_build_object('ok', true, 'version', v_version, 'state', 'withdrawn');
end;
$$;
revoke execute on function public.live_admin_release(text, integer, text, text) from public, anon;
grant execute on function public.live_admin_release(text, integer, text, text) to authenticated;

-- 6) Admin-Protokoll (Vorgabe 8): vorhandene Entscheidungsdaten, Konto-Name aus der Freigabeliste
create or replace function public.live_scout_protokoll(p_seit timestamptz, p_limit integer default 500)
returns table (decided_at timestamptz, state text, market text, creator_id text, version integer,
               konto text, reason text)
language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  if not public.portal_is_allowed_admin() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return query
    select l.decided_at, l.state, l.market, l.creator_id, l.version,
           coalesce(s.label, case when l.decided_by is null then 'unbekannt' else 'Admin/ohne Scout-Zugang' end),
           l.reason
      from public.live_decision_log l
      left join public.portal_scout_access s on s.user_id = l.decided_by
     where l.decided_at >= coalesce(p_seit, now() - interval '7 days')
     order by l.decided_at desc, l.id desc
     limit greatest(1, least(coalesce(p_limit, 500), 2000));
end;
$$;
revoke execute on function public.live_scout_protokoll(timestamptz, integer) from public, anon;
grant execute on function public.live_scout_protokoll(timestamptz, integer) to authenticated;

-- live_admin_global (globales Deaktivieren/Reaktivieren) bleibt UNVERAENDERT admin-only.
-- RLS-Policies bleiben UNVERAENDERT (keine Tabelle wird fuer Scouts lesbar).

notify pgrst, 'reload schema';

commit;
