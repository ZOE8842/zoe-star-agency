-- Migration 0068 · LIVE-Scouting (Recruiting → LIVE-Raster)
--
-- Zweck
--   Server-Grundlage fuer das LIVE-Raster unter /portal/admin/scouting/live
--   (Vorgaben 04-Scouting-LIVE.md und 05-ZOE-LIVE-Haupt-PC.md, 19.12.2026).
--   Der Dienst auf dem Haupt-PC (live_raster_sync.py) schiebt Raum-
--   Schnappschuesse, Messwerte, Ereignisse und Quellen-Gesundheit per Bearer an
--   POST /api/sync/live-rooms. Die Route schreibt mit service_role ueber
--   public.live_ingest(). Nesip entscheidet Gruen/Rot/Rueckgaengig ueber
--   public.live_decide().
--
-- Datenschutz / Grundsaetze
--   * Keine Stream-URLs, kein Video, keine Aufnahme. Die Tabellen haben dafuer
--     keine Spalte, die Route verwirft unbekannte Felder.
--   * Keine Klarnamen von Schenkenden oder Zuschauern. Ereignisse tragen nur
--     eine gehashte bzw. intern markierte Supporter-ID (supporter_ref).
--     Gespeichert werden nur Ereignisse markierter Supporter, sonst Summen.
--   * Keine automatischen Nachrichten, keine Einladung. Gruen ist eine interne
--     Reservierung, Rot blendet nur in Nesips Auswahl aus.
--   * Fehlgeschlagene Abfragen zaehlen nie als offline: status kennt
--     live / ended / unknown / error getrennt.
--
-- Zugriff
--   * RLS an allen Tabellen. Lesen nur fuer den freigegebenen Admin
--     (public.portal_is_allowed_admin(), Migration 0066), unabhaengig davon,
--     ob die Portalpause gerade an ist. Ein zweites Admin-Konto ohne Eintrag
--     in portal_settings.admin_ids sieht nichts.
--   * Schreiben der Messdaten nur service_role (keine Schreibrechte fuer
--     anon/authenticated).
--   * Entscheidungen nur ueber live_decide() (SECURITY DEFINER mit eigener
--     Admin-Pruefung, Transaktion, Versionspruefung).
--   * portal_pause_gate (RESTRICTIVE) auch hier, wie in 0066.
--
-- Voraussetzung
--   0066 (portal_is_allowed_admin, portal_access_ok) ist eingespielt.
--
-- Loeschfristen (Entscheidung offen, Stand 19.12.2026)
--   Jede Tabelle mit Mess- oder Ereignisdaten hat eine Spalte purge_after.
--   Sie bleibt NULL, bis Nesip Fristen festlegt. Vorschlag zur Entscheidung:
--   Ereignisse 30 Tage, Messverlauf 90 Tage, Pruefungen 90 Tage, Raeume ohne
--   Entscheidung 90 Tage nach Ende. Ein Loeschlauf ist NICHT Teil dieser
--   Migration.
--
-- Rueckbau (reversibel, loescht nur Daten dieser Migration)
--   drop function if exists public.live_decide(text, text, text, text, integer);
--   drop function if exists public.live_request_check(text, text);
--   drop function if exists public.live_ingest(jsonb);
--   drop function if exists public.live_resolve_creator(text, text);
--   drop function if exists public.live_merge_creator(uuid, uuid);
--   drop function if exists public.live_lock_creator(uuid);
--   drop table if exists public.live_alerts, public.live_decision_log,
--     public.live_decisions, public.live_eligibility_checks,
--     public.live_room_events, public.live_room_metrics,
--     public.live_source_health, public.live_alert_settings, public.live_team_backstage,
--     public.live_rooms, public.live_creator_aliases, public.live_creators cascade;

-- 0) Creator-Identitaet (Codex-Review 19.12.2026, P1) -------------------------
-- Jeder Creator bekommt eine unveraenderliche interne ID (uuid). Handle und
-- stabile TikTok-ID (sec_uid) sind nur Aliase darauf. Wird die stabile ID
-- spaeter nachgeliefert, haengt sie sich an die bestehende interne ID; der
-- Schluessel fuer Raeume, Pruefungen, Entscheidungen und Alarme aendert sich
-- dadurch nicht. Zuordnung atomar in live_resolve_creator().

create table if not exists public.live_creators (
  id           uuid primary key default gen_random_uuid(),
  merged_into  uuid references public.live_creators (id),  -- nur bei Zusammenfuehrung
  created_at   timestamptz not null default now()
);

create table if not exists public.live_creator_aliases (
  alias      text primary key check (alias ~ '^(id:[A-Za-z0-9_.-]{1,128}|h:[a-z0-9._]{1,64})$'),
  creator    uuid not null references public.live_creators (id),
  updated_at timestamptz not null default now()
);
create index if not exists live_creator_aliases_creator_idx on public.live_creator_aliases (creator);

-- 1) Raeume ------------------------------------------------------------------
-- Eine Zeile je Markt und Raum-ID (eine Sitzung). Neustart = neue Raum-ID =
-- neue Zeile. Die letzten Messwerte stehen hier, der Verlauf in
-- live_room_metrics. Aeltere Meldungen ueberschreiben neuere nicht
-- (siehe live_ingest).

create table if not exists public.live_rooms (
  id                 uuid primary key default gen_random_uuid(),
  market             text not null check (market in ('DE', 'FR')),
  room_id            text not null check (room_id ~ '^[0-9]{1,32}$'),
  handle             text not null check (handle ~ '^[a-z0-9._]{1,64}$'),
  -- stabile Creator-ID, sobald bekannt (z. B. sec_uid aus dem Scout-Feed)
  creator_id         text check (creator_id is null or creator_id ~ '^[A-Za-z0-9_.-]{1,128}$'),
  creator            uuid not null references public.live_creators (id),  -- interne, unveraenderliche ID
  started_at         timestamptz,            -- Sitzungsstart laut Raumdaten, NULL = unbekannt
  first_seen_at      timestamptz not null,   -- erste Sichtung durch uns (kein Startzeitpunkt)
  status             text not null default 'unknown'
                       check (status in ('live', 'ended', 'unknown', 'error')),
  status_at          timestamptz not null,   -- Zeit der Statusmeldung
  in_master          boolean not null default false,  -- Treffer in Master Scout.xlsx
  is_team            boolean not null default false,  -- eigener Creator (serverseitig bestimmt)
  viewers_now        integer check (viewers_now >= 0),
  viewers_total      integer check (viewers_total >= 0),
  likes_total        bigint  check (likes_total >= 0),
  diamonds_session   bigint  check (diamonds_session >= 0),   -- beobachtet seit observed_since
  gifters_count      integer check (gifters_count >= 0),      -- eindeutige Schenkende, nur Zahl
  followers_new      integer check (followers_new >= 0),
  comments_count     integer check (comments_count >= 0),
  follower_count     bigint  check (follower_count >= 0),     -- Follower des Hosts
  guest_count        integer check (guest_count >= 0),
  observed_since     timestamptz,            -- Beginn der Raumverbindung (Abdeckung)
  measured_at        timestamptz,            -- Zeit der letzten Messwerte
  source             text not null check (source in ('scout_feed', 'room_ws', 'backstage', 'test')),
  labels             text[] not null default '{}' check (cardinality(labels) <= 10),
  check_requested_at timestamptz,            -- serverseitige Anforderung einer frischen Pruefung
  updated_at         timestamptz not null default now(),
  purge_after        timestamptz,            -- Loeschfrist, Entscheidung offen
  unique (market, room_id)
);

create index if not exists live_rooms_status_at_idx on public.live_rooms (status_at desc);
create index if not exists live_rooms_creator_idx on public.live_rooms (creator);

comment on table public.live_rooms is
  'LIVE-Raster: eine Zeile je Markt+Raum. Keine Stream-URLs. Loeschfrist offen (purge_after).';

-- 2) Messverlauf -------------------------------------------------------------

create table if not exists public.live_room_metrics (
  id               bigint generated always as identity primary key,
  market           text not null,
  room_id          text not null,
  measured_at      timestamptz not null,
  source           text not null check (source in ('scout_feed', 'room_ws', 'backstage', 'test')),
  viewers_now      integer check (viewers_now >= 0),
  viewers_total    integer check (viewers_total >= 0),
  likes_total      bigint  check (likes_total >= 0),
  diamonds_session bigint  check (diamonds_session >= 0),
  gifters_count    integer check (gifters_count >= 0),
  followers_new    integer check (followers_new >= 0),
  created_at       timestamptz not null default now(),
  purge_after      timestamptz,
  foreign key (market, room_id) references public.live_rooms (market, room_id) on delete cascade,
  unique (market, room_id, source, measured_at)
);

comment on table public.live_room_metrics is
  'Messverlauf je Raum. Idempotent ueber (market, room_id, source, measured_at). Loeschfrist offen.';

-- 3) Ereignisse (Geschenke markierter Supporter, Besuche, Hinweise) ----------
-- Nur gezaehlte Werte. supporter_ref ist ein Hash (HMAC auf dem Haupt-PC) oder
-- eine interne Markierung, nie ein Klarname. Empfaenger nur als Rolle:
-- leerer Empfaenger = 'unknown', nie automatisch 'host'.

create table if not exists public.live_room_events (
  id               bigint generated always as identity primary key,
  market           text not null,
  room_id          text not null,
  event_id         text not null check (event_id ~ '^[A-Za-z0-9:_.-]{3,200}$'),
  kind             text not null check (kind in ('gift', 'visit', 'agency_hint')),
  occurred_at      timestamptz not null,
  recipient_role   text not null default 'unknown' check (recipient_role in ('host', 'guest', 'unknown')),
  gift_name        text check (gift_name is null or length(gift_name) <= 64),
  gift_count       integer check (gift_count is null or gift_count > 0),
  diamonds         integer check (diamonds is null or diamonds >= 0),
  final            boolean not null default true,   -- Serie abgeschlossen
  realtime         boolean not null default false,  -- live empfangen, kein Import/Nachlauf
  supporter_ref    text check (supporter_ref is null or supporter_ref ~ '^[a-z0-9:_-]{4,80}$'),
  supporter_marked boolean not null default false,
  ingested_at      timestamptz not null default now(),
  purge_after      timestamptz,
  foreign key (market, room_id) references public.live_rooms (market, room_id) on delete cascade,
  unique (market, event_id)
);

create index if not exists live_room_events_room_idx on public.live_room_events (market, room_id, occurred_at desc);

comment on table public.live_room_events is
  'Hinweis-Ereignisse. Eindeutige Ereignis-ID je Markt (Serie = eine ID). Keine Klarnamen. Loeschfrist offen.';

-- 4) Einladbarkeits-Pruefungen ------------------------------------------------

create table if not exists public.live_eligibility_checks (
  id          bigint generated always as identity primary key,
  market      text not null check (market in ('DE', 'FR')),
  handle      text not null check (handle ~ '^[a-z0-9._]{1,64}$'),
  creator_id  text check (creator_id is null or creator_id ~ '^[A-Za-z0-9_.-]{1,128}$'),
  creator     uuid not null references public.live_creators (id),
  room_id     text check (room_id is null or room_id ~ '^[0-9]{1,32}$'),
  result      text not null check (result in ('eligible', 'not_eligible', 'unknown', 'error')),
  checked_at  timestamptz not null,
  source      text not null check (source ~ '^[a-z0-9_]{2,40}$'),
  reason      text check (reason is null or length(reason) <= 200),
  created_at  timestamptz not null default now(),
  purge_after timestamptz,
  unique (market, creator, source, checked_at)
);

create index if not exists live_checks_lookup_idx
  on public.live_eligibility_checks (market, creator, checked_at desc);

-- 5) Entscheidungen (versioniert, eindeutig je Creator) ------------------------
-- Schluessel ist die interne Creator-ID, nie Handle oder sec_uid.

create table if not exists public.live_decisions (
  creator         uuid primary key references public.live_creators (id),
  handle          text not null,
  creator_id      text,
  market          text not null check (market in ('DE', 'FR')),
  room_id         text,
  room_started_at timestamptz,
  state           text not null check (state in ('green', 'red', 'withdrawn')),
  version         integer not null check (version >= 1),
  checked_at      timestamptz,   -- Einladbarkeitspruefung, auf der Gruen beruht
  decided_by      uuid,
  decided_at      timestamptz not null default now(),
  check (state <> 'green' or checked_at is not null)
);

create table if not exists public.live_decision_log (
  id              bigint generated always as identity primary key,
  creator         uuid not null,
  version         integer not null,
  state           text not null check (state in ('green', 'red', 'withdrawn')),
  market          text not null,
  room_id         text,
  checked_at      timestamptz,
  decided_by      uuid,
  decided_at      timestamptz not null default now(),
  unique (creator, version)
);

-- 6) Alarme (ein Alarm je Markt + Creator + Sitzung) ----------------------------
-- Codex-Review P2: Die Sitzung ist die Raum-ID (Neustart = neue Raum-ID). Der
-- Startzeitpunkt ist kein Teil des Schluessels, weil er nachgeliefert werden
-- kann (erst erste Sichtung, dann echter Start) und sonst ein zweiter Alarm
-- fuer dieselbe Sitzung entstuende.

create table if not exists public.live_alerts (
  id              bigint generated always as identity primary key,
  market          text not null check (market in ('DE', 'FR')),
  creator         uuid not null references public.live_creators (id),
  handle          text not null,
  room_id         text not null,
  room_started_at timestamptz,           -- nur Anzeige
  event_id        text,
  checked_at      timestamptz,
  created_at      timestamptz not null default now(),
  seen_at         timestamptz,
  purge_after     timestamptz,
  unique (market, creator, room_id)
);

-- Alarme sind aus, bis Nesip sie aktiviert (armed_at). Nur Ereignisse ab
-- diesem Zeitpunkt zaehlen, alte Sichtungen und Importe nie.
create table if not exists public.live_alert_settings (
  id         boolean primary key default true check (id),
  armed_at   timestamptz,
  updated_at timestamptz not null default now()
);
insert into public.live_alert_settings (id) values (true) on conflict (id) do nothing;

-- 7) Quellen-Gesundheit -------------------------------------------------------

create table if not exists public.live_source_health (
  service         text not null check (service ~ '^[a-z0-9_]{2,40}$'),
  market          text not null check (market in ('DE', 'FR', 'ALL')),
  state           text not null check (state in ('ok', 'degraded', 'blocked', 'error', 'unknown')),
  last_success_at timestamptz,
  last_error_at   timestamptz,
  last_error_kind text check (last_error_kind is null or last_error_kind ~ '^[a-z0-9_]{1,40}$'),
  rooms_seen      integer check (rooms_seen >= 0),
  coverage_note   text check (coverage_note is null or length(coverage_note) <= 300),
  reported_at     timestamptz not null,
  primary key (service, market)
);

-- 7b) Eigenes Team laut Backstage-Uebersicht (Entscheidung Nesip 19.12.2026)
-- Je Markt der letzte Stand aus overview_latest.json (live_now: Handle +
-- Diamanten). Ohne Raumverbindung. Ein neuerer Stand ersetzt den aelteren
-- komplett, ein aelterer wird ignoriert. Alter > 45 Minuten zeigt die Seite
-- als "Stand veraltet", nicht als "jetzt LIVE".

create table if not exists public.live_team_backstage (
  market      text primary key check (market in ('DE', 'FR')),
  scraped_at  timestamptz not null,
  live_count  integer check (live_count >= 0),
  live_total  integer check (live_total >= 0),
  -- [{"handle": "...", "diamonds": 123 | null}], nur eigene Creator
  live_now    jsonb not null default '[]'
                check (jsonb_typeof(live_now) = 'array' and jsonb_array_length(live_now) <= 300),
  received_at timestamptz not null default now()
);

-- 8) Rechte und RLS ----------------------------------------------------------

do $$
declare
  t   text;
  seq text;
begin
  foreach t in array array[
    'live_rooms', 'live_room_metrics', 'live_room_events', 'live_eligibility_checks',
    'live_decisions', 'live_decision_log', 'live_alerts', 'live_alert_settings',
    'live_source_health', 'live_team_backstage', 'live_creators', 'live_creator_aliases'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
    execute format('grant select on table public.%I to authenticated', t);
    execute format('grant select, insert, update, delete on table public.%I to service_role', t);

    -- Lesen nur fuer den freigegebenen Admin
    execute format('drop policy if exists live_admin_read on public.%I', t);
    execute format(
      'create policy live_admin_read on public.%I for select to authenticated '
      || 'using ((select public.portal_is_allowed_admin()))', t);

    -- Portalpause wie in 0066 (RESTRICTIVE, kann nur einschraenken)
    execute format('drop policy if exists portal_pause_gate on public.%I', t);
    execute format(
      'create policy portal_pause_gate on public.%I as restrictive for all to authenticated '
      || 'using ((select public.portal_access_ok())) '
      || 'with check ((select public.portal_access_ok()))', t);

    if exists (
      select 1 from information_schema.columns
       where table_schema = 'public' and table_name = t and column_name = 'id' and is_identity = 'YES'
    ) then
      seq := pg_get_serial_sequence('public.' || t, 'id');
      if seq is not null then
        execute format('grant usage, select on sequence %s to service_role', seq);
      end if;
    end if;
  end loop;
end
$$;


-- 9) Creator-Identitaet aufloesen, sperren, zusammenfuehren -------------------
--
-- Sperren (Codex-Review P2): Jede Aenderung an Raeumen, Pruefungen und
-- Entscheidungen eines Creators laeuft unter derselben Transaktionssperre
-- 'live_creator:<uuid>' (live_ingest und live_decide). So kann zwischen dem
-- Lesen und dem Schreiben einer Entscheidung kein "beendet" und keine
-- negative Pruefung unbemerkt dazwischenkommen.

create or replace function public.live_lock_creator(p_creator uuid)
returns void
language sql
volatile
set search_path = pg_catalog, public
as $$
  select pg_advisory_xact_lock(hashtext('live_creator:' || p_creator::text));
$$;

-- Fuehrt einen Creator, der nur ueber den Handle bekannt war, in den Creator
-- mit stabiler ID zusammen. Entscheidungen bleiben erhalten: eine aktive
-- (gruen/rot) gewinnt gegen "zurueckgenommen". Die Historie bleibt im Log.
create or replace function public.live_merge_creator(p_from uuid, p_to uuid)
returns void
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  d_from public.live_decisions%rowtype;
  d_to   public.live_decisions%rowtype;
  has_to boolean;
begin
  if p_from = p_to then
    return;
  end if;
  perform public.live_lock_creator(x) from unnest(array[p_from, p_to]) x order by x::text;

  update public.live_rooms set creator = p_to where creator = p_from;
  delete from public.live_eligibility_checks x
   where x.creator = p_from
     and exists (select 1 from public.live_eligibility_checks y
                  where y.creator = p_to and y.market = x.market
                    and y.source = x.source and y.checked_at = x.checked_at);
  update public.live_eligibility_checks set creator = p_to where creator = p_from;
  delete from public.live_alerts x
   where x.creator = p_from
     and exists (select 1 from public.live_alerts y
                  where y.creator = p_to and y.market = x.market and y.room_id = x.room_id);
  update public.live_alerts set creator = p_to where creator = p_from;

  select * into d_from from public.live_decisions where creator = p_from for update;
  if found then
    select * into d_to from public.live_decisions where creator = p_to for update;
    has_to := found;
    if not has_to then
      insert into public.live_decisions (creator, handle, creator_id, market, room_id, room_started_at,
                                         state, version, checked_at, decided_by, decided_at)
      select p_to, d_from.handle, d_from.creator_id, d_from.market, d_from.room_id, d_from.room_started_at,
             d_from.state, (select coalesce(max(version), 0) + 1 from public.live_decision_log where creator = p_to),
             d_from.checked_at, d_from.decided_by, d_from.decided_at;
    elsif d_to.state = 'withdrawn' and d_from.state <> 'withdrawn' then
      update public.live_decisions
         set state = d_from.state, version = d_to.version + 1, checked_at = d_from.checked_at,
             decided_by = d_from.decided_by, decided_at = d_from.decided_at,
             room_id = d_from.room_id, market = d_from.market
       where creator = p_to;
    end if;
    delete from public.live_decisions where creator = p_from;
  end if;

  update public.live_creators set merged_into = p_to where id = p_from;
end;
$$;

-- Liefert die interne Creator-ID zu (stabile ID, Handle). Atomar: Sperren je
-- Alias in fester Reihenfolge. Regeln:
--   * stabile ID bekannt  → deren Creator; der Handle zeigt danach dorthin
--     (Umbenennung). War der Handle ein reiner Handle-Creator, wird er
--     zusammengefuehrt (gleiche Person, erst ohne ID gesehen).
--   * stabile ID neu, Handle gehoert einem reinen Handle-Creator → die ID
--     haengt sich an DIESEN Creator (Schluessel bleibt gleich).
--   * stabile ID neu, Handle gehoert einem Creator mit ANDERER ID → Handle
--     wurde weitergegeben: neuer Creator, Handle zeigt auf ihn.
--   * nur Handle → bestehender oder neuer Creator.
create or replace function public.live_resolve_creator(p_creator_id text, p_handle text)
returns uuid
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  a_id     text := case when p_creator_id is not null and p_creator_id <> '' then 'id:' || p_creator_id end;
  a_h      text := 'h:' || p_handle;
  c_id     uuid;
  c_h      uuid;
  v        uuid;
  h_has_id boolean;
begin
  perform pg_advisory_xact_lock(hashtext('live_alias:' || x))
     from unnest(array_remove(array[a_id, a_h], null)) x
    order by x;

  if a_id is not null then
    select creator into c_id from public.live_creator_aliases where alias = a_id;
  end if;
  select creator into c_h from public.live_creator_aliases where alias = a_h;

  if a_id is null then
    if c_h is not null then
      return c_h;
    end if;
    insert into public.live_creators default values returning id into v;
    insert into public.live_creator_aliases (alias, creator) values (a_h, v);
    return v;
  end if;

  if c_h is not null then
    select exists (select 1 from public.live_creator_aliases
                    where creator = c_h and alias like 'id:%')
      into h_has_id;
  end if;

  if c_id is not null then
    if c_h is null then
      insert into public.live_creator_aliases (alias, creator) values (a_h, c_id);
    elsif c_h <> c_id then
      update public.live_creator_aliases set creator = c_id, updated_at = now() where alias = a_h;
      if not h_has_id then
        perform public.live_merge_creator(c_h, c_id);
      end if;
    end if;
    return c_id;
  end if;

  if c_h is not null and not h_has_id then
    insert into public.live_creator_aliases (alias, creator) values (a_id, c_h);
    return c_h;
  end if;

  insert into public.live_creators default values returning id into v;
  insert into public.live_creator_aliases (alias, creator) values (a_id, v);
  if c_h is null then
    insert into public.live_creator_aliases (alias, creator) values (a_h, v);
  else
    update public.live_creator_aliases set creator = v, updated_at = now() where alias = a_h;
  end if;
  return v;
end;
$$;

revoke execute on function public.live_lock_creator(uuid) from public, anon, authenticated;
revoke execute on function public.live_merge_creator(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.live_resolve_creator(text, text) from public, anon, authenticated;
grant  execute on function public.live_lock_creator(uuid) to service_role;
grant  execute on function public.live_merge_creator(uuid, uuid) to service_role;
grant  execute on function public.live_resolve_creator(text, text) to service_role;

-- 10) Ingest (nur service_role) ----------------------------------------------
-- Ein Aufruf = eine Transaktion. Idempotent: gleiche Lieferung zweimal
-- aendert nichts. Aeltere Meldungen ueberschreiben neuere nicht.
-- Reihenfolge: Identitaeten aufloesen -> Creator-Sperren (sortiert) -> schreiben.

create or replace function public.live_ingest(p jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  n_rooms   integer := 0;
  n_metrics integer := 0;
  n_events  integer := 0;
  n_checks  integer := 0;
  n_health  integer := 0;
  n_team    integer := 0;
  rec       record;
  v         uuid;
  v_map     jsonb := '{}'::jsonb;  -- "handle|creator_id" -> interne Creator-ID
  v_ids     uuid[] := '{}';
begin
  -- Identitaeten aufloesen (Paare mit stabiler ID zuerst, damit ein reiner
  -- Handle danach schon auf die richtige interne ID zeigt). Ohne Temp-Tabellen.
  for rec in
    select u.creator_id, u.handle from (  -- union entfernt Dubletten
      select nullif(x ->> 'creator_id', '') as creator_id, x ->> 'handle' as handle
        from jsonb_array_elements(coalesce(p -> 'rooms', '[]'::jsonb)) x
      union
      select nullif(x ->> 'creator_id', ''), x ->> 'handle'
        from jsonb_array_elements(coalesce(p -> 'checks', '[]'::jsonb)) x
    ) u
    where u.handle is not null
    order by (u.creator_id is null), u.handle, u.creator_id
  loop
    v := public.live_resolve_creator(rec.creator_id, rec.handle);
    v_map := v_map || jsonb_build_object(rec.handle || '|' || coalesce(rec.creator_id, ''), v);
  end loop;

  -- Zusammenfuehrungen waehrend der Aufloesung: auf die Ziel-ID umbiegen
  for rec in select key, value from jsonb_each_text(v_map) loop
    select coalesce(c.merged_into, c.id) into v from public.live_creators c where c.id = rec.value::uuid;
    v_map := v_map || jsonb_build_object(rec.key, v);
    v_ids := array_append(v_ids, v);
  end loop;

  -- dieselbe Sperre wie live_decide, sortiert gegen Verklemmungen
  perform public.live_lock_creator(s.id)
     from (select distinct unnest(v_ids) as id) s
    order by s.id::text;
  insert into public.live_rooms as t (
    market, room_id, handle, creator_id, creator, started_at, first_seen_at, status, status_at,
    in_master, is_team, viewers_now, viewers_total, likes_total, diamonds_session,
    gifters_count, followers_new, comments_count, follower_count, guest_count,
    observed_since, measured_at, source, labels, updated_at
  )
  select distinct on (r.market, r.room_id)
    r.market, r.room_id, r.handle, nullif(r.creator_id, ''),
    (v_map ->> (r.handle || '|' || coalesce(nullif(r.creator_id, ''), '')))::uuid,
    r.started_at, r.status_at, r.status, r.status_at,
    coalesce(r.in_master, false), coalesce(r.is_team, false), r.viewers_now, r.viewers_total,
    r.likes_total, r.diamonds_session, r.gifters_count, r.followers_new, r.comments_count,
    r.follower_count, r.guest_count, r.observed_since, r.measured_at, r.source,
    coalesce(r.labels, '{}'), now()
  from jsonb_to_recordset(coalesce(p -> 'rooms', '[]'::jsonb)) as r(
    market text, room_id text, handle text, creator_id text, started_at timestamptz,
    status text, status_at timestamptz, in_master boolean, is_team boolean,
    viewers_now integer, viewers_total integer, likes_total bigint, diamonds_session bigint,
    gifters_count integer, followers_new integer, comments_count integer,
    follower_count bigint, guest_count integer, observed_since timestamptz,
    measured_at timestamptz, source text, labels text[]
  )
  order by r.market, r.room_id, r.status_at desc
  on conflict (market, room_id) do update set
    -- Kennungen: einmal bekannt, bleiben sie (kein Ueberschreiben durch NULL)
    creator_id     = coalesce(t.creator_id, excluded.creator_id),
    creator        = excluded.creator,
    handle         = case when excluded.status_at >= t.status_at then excluded.handle else t.handle end,
    started_at     = coalesce(t.started_at, excluded.started_at),
    first_seen_at  = least(t.first_seen_at, excluded.first_seen_at),
    -- Status: beendet bleibt beendet; sonst gewinnt die neuere Meldung.
    -- unknown/error ueberschreibt live, aber nie zu "beendet".
    status         = case
                       when t.status = 'ended' then 'ended'
                       when excluded.status_at >= t.status_at then excluded.status
                       else t.status
                     end,
    status_at      = greatest(t.status_at, excluded.status_at),
    in_master      = t.in_master or excluded.in_master,
    is_team        = case when excluded.status_at >= t.status_at then excluded.is_team else t.is_team end,
    -- Messwerte nur bei neuerer Messung; fehlende Werte behalten den letzten Stand
    viewers_now      = case when excluded.measured_at > coalesce(t.measured_at, '-infinity')
                         then coalesce(excluded.viewers_now, t.viewers_now) else t.viewers_now end,
    viewers_total    = case when excluded.measured_at > coalesce(t.measured_at, '-infinity')
                         then coalesce(excluded.viewers_total, t.viewers_total) else t.viewers_total end,
    likes_total      = case when excluded.measured_at > coalesce(t.measured_at, '-infinity')
                         then coalesce(excluded.likes_total, t.likes_total) else t.likes_total end,
    diamonds_session = case when excluded.measured_at > coalesce(t.measured_at, '-infinity')
                         then coalesce(excluded.diamonds_session, t.diamonds_session) else t.diamonds_session end,
    gifters_count    = case when excluded.measured_at > coalesce(t.measured_at, '-infinity')
                         then coalesce(excluded.gifters_count, t.gifters_count) else t.gifters_count end,
    followers_new    = case when excluded.measured_at > coalesce(t.measured_at, '-infinity')
                         then coalesce(excluded.followers_new, t.followers_new) else t.followers_new end,
    comments_count   = case when excluded.measured_at > coalesce(t.measured_at, '-infinity')
                         then coalesce(excluded.comments_count, t.comments_count) else t.comments_count end,
    follower_count   = case when excluded.measured_at > coalesce(t.measured_at, '-infinity')
                         then coalesce(excluded.follower_count, t.follower_count) else t.follower_count end,
    guest_count      = case when excluded.measured_at > coalesce(t.measured_at, '-infinity')
                         then coalesce(excluded.guest_count, t.guest_count) else t.guest_count end,
    observed_since   = coalesce(least(t.observed_since, excluded.observed_since), t.observed_since, excluded.observed_since),
    source           = case when excluded.measured_at > coalesce(t.measured_at, '-infinity')
                         then excluded.source else t.source end,
    labels           = case when excluded.status_at >= t.status_at then excluded.labels else t.labels end,
    measured_at      = greatest(t.measured_at, excluded.measured_at),
    updated_at       = now();
  get diagnostics n_rooms = row_count;

  -- Messverlauf (nur fuer bekannte Raeume, Duplikate werden ignoriert)
  insert into public.live_room_metrics (
    market, room_id, measured_at, source, viewers_now, viewers_total, likes_total,
    diamonds_session, gifters_count, followers_new
  )
  select m.market, m.room_id, m.measured_at, m.source, m.viewers_now, m.viewers_total,
         m.likes_total, m.diamonds_session, m.gifters_count, m.followers_new
  from jsonb_to_recordset(coalesce(p -> 'metrics', '[]'::jsonb)) as m(
    market text, room_id text, measured_at timestamptz, source text, viewers_now integer,
    viewers_total integer, likes_total bigint, diamonds_session bigint, gifters_count integer,
    followers_new integer
  )
  where exists (select 1 from public.live_rooms x where x.market = m.market and x.room_id = m.room_id)
  on conflict (market, room_id, source, measured_at) do nothing;
  get diagnostics n_metrics = row_count;

  -- Ereignisse: gleiche Ereignis-ID = ein Eintrag. Codex-Review P2: ein
  -- Zwischenstand (final=false) darf spaeter auf den finalen Stand
  -- angehoben werden; ein finaler Eintrag wird nie wieder geaendert.
  insert into public.live_room_events as t (
    market, room_id, event_id, kind, occurred_at, recipient_role, gift_name, gift_count,
    diamonds, final, realtime, supporter_ref, supporter_marked
  )
  select distinct on (e.market, e.event_id)
         e.market, e.room_id, e.event_id, e.kind, e.occurred_at,
         coalesce(e.recipient_role, 'unknown'), e.gift_name, e.gift_count, e.diamonds,
         coalesce(e.final, false), coalesce(e.realtime, false), e.supporter_ref,
         coalesce(e.supporter_marked, false)
  from jsonb_to_recordset(coalesce(p -> 'events', '[]'::jsonb)) as e(
    market text, room_id text, event_id text, kind text, occurred_at timestamptz,
    recipient_role text, gift_name text, gift_count integer, diamonds integer, final boolean,
    realtime boolean, supporter_ref text, supporter_marked boolean
  )
  where exists (select 1 from public.live_rooms x where x.market = e.market and x.room_id = e.room_id)
  order by e.market, e.event_id, coalesce(e.final, false) desc
  on conflict (market, event_id) do update set
    final          = true,
    gift_count     = excluded.gift_count,
    diamonds       = excluded.diamonds,
    occurred_at    = excluded.occurred_at,
    recipient_role = excluded.recipient_role,
    gift_name      = coalesce(excluded.gift_name, t.gift_name),
    ingested_at    = now()
  where t.final = false and excluded.final = true
    and t.room_id = excluded.room_id and t.kind = excluded.kind;
  get diagnostics n_events = row_count;

  -- Einladbarkeits-Pruefungen
  insert into public.live_eligibility_checks (
    market, handle, creator_id, creator, room_id, result, checked_at, source, reason
  )
  select c.market, c.handle, nullif(c.creator_id, ''),
         (v_map ->> (c.handle || '|' || coalesce(nullif(c.creator_id, ''), '')))::uuid,
         c.room_id, c.result, c.checked_at, c.source, c.reason
  from jsonb_to_recordset(coalesce(p -> 'checks', '[]'::jsonb)) as c(
    market text, handle text, creator_id text, room_id text, result text,
    checked_at timestamptz, source text, reason text
  )
  on conflict (market, creator, source, checked_at) do nothing;
  get diagnostics n_checks = row_count;

  -- Quellen-Gesundheit: Zeitpunkte laufen nur vorwaerts
  insert into public.live_source_health as t (
    service, market, state, last_success_at, last_error_at, last_error_kind,
    rooms_seen, coverage_note, reported_at
  )
  select distinct on (h.service, h.market)
    h.service, h.market, h.state, h.last_success_at, h.last_error_at, h.last_error_kind,
    h.rooms_seen, h.coverage_note, h.reported_at
  from jsonb_to_recordset(coalesce(p -> 'health', '[]'::jsonb)) as h(
    service text, market text, state text, last_success_at timestamptz,
    last_error_at timestamptz, last_error_kind text, rooms_seen integer,
    coverage_note text, reported_at timestamptz
  )
  order by h.service, h.market, h.reported_at desc
  on conflict (service, market) do update set
    state           = case when excluded.reported_at >= t.reported_at then excluded.state else t.state end,
    last_success_at = greatest(t.last_success_at, excluded.last_success_at),
    last_error_at   = greatest(t.last_error_at, excluded.last_error_at),
    last_error_kind = case
                        when excluded.last_error_at is not null
                         and excluded.last_error_at >= coalesce(t.last_error_at, '-infinity')
                        then excluded.last_error_kind
                        else t.last_error_kind
                      end,
    rooms_seen      = case when excluded.reported_at >= t.reported_at then excluded.rooms_seen else t.rooms_seen end,
    coverage_note   = case when excluded.reported_at >= t.reported_at then excluded.coverage_note else t.coverage_note end,
    reported_at     = greatest(t.reported_at, excluded.reported_at);
  get diagnostics n_health = row_count;

  -- Team laut Backstage: neuerer Stand ersetzt den Stand des Marktes
  insert into public.live_team_backstage as t (market, scraped_at, live_count, live_total, live_now, received_at)
  select distinct on (b.market)
    b.market, b.scraped_at, b.live_count, b.live_total, coalesce(b.live_now, '[]'::jsonb), now()
  from jsonb_to_recordset(coalesce(p -> 'team', '[]'::jsonb)) as b(
    market text, scraped_at timestamptz, live_count integer, live_total integer, live_now jsonb
  )
  order by b.market, b.scraped_at desc
  on conflict (market) do update set
    scraped_at  = excluded.scraped_at,
    live_count  = excluded.live_count,
    live_total  = excluded.live_total,
    live_now    = excluded.live_now,
    received_at = now()
  where excluded.scraped_at >= t.scraped_at;
  get diagnostics n_team = row_count;

  return jsonb_build_object(
    'rooms', n_rooms, 'metrics', n_metrics, 'events', n_events,
    'checks', n_checks, 'health', n_health, 'team', n_team
  );
end;
$$;

revoke execute on function public.live_ingest(jsonb) from public, anon, authenticated;
grant  execute on function public.live_ingest(jsonb) to service_role;

-- 11) Frische Pruefung anfordern (Admin) --------------------------------------
-- Setzt den serverseitigen Anforderungszeitpunkt fuer Gruen. Der Dienst auf
-- dem Haupt-PC bekommt offene Anforderungen in der Sync-Antwort zurueck.
-- Eine noch frische Anforderung (unter 5 Minuten) bleibt stehen.

create or replace function public.live_request_check(p_market text, p_room_id text)
returns timestamptz
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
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
   where market = p_market and room_id = p_room_id
  returning check_requested_at into v_at;
  return v_at;
end;
$$;

revoke execute on function public.live_request_check(text, text) from public, anon;
grant  execute on function public.live_request_check(text, text) to authenticated, service_role;

-- 12) Entscheidung Gruen / Rot / Rueckgaengig (Admin) ---------------------------
-- Eine Transaktion, Creator-Sperre (dieselbe wie live_ingest), Versionspruefung.
-- p_creator_key ist die interne Creator-ID (uuid als Text). Fuer Gruen prueft
-- die Funktion UNTER der Sperre erneut: Raum LIVE und Einladbarkeit
-- "eligible", beide nach der serverseitigen Anforderung (check_requested_at)
-- gemessen und frisch (Raum 3 Minuten, Pruefung 5 Minuten, Testwerte wie
-- lib/live/selection.ts).
-- Rueckgabe: {"ok": true, "version": n} oder {"ok": false, "reason": "..."}.
-- Keine Nachricht, keine Einladung.

create or replace function public.live_decide(
  p_creator_key text,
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
  v_creator uuid;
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
  if p_action is null or p_market is null or p_creator_key is null or p_expected_version is null
     or p_expected_version < 0
     or p_creator_key !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or p_action not in ('green', 'red', 'undo') or p_market not in ('DE', 'FR') then
    return jsonb_build_object('ok', false, 'reason', 'bad_request');
  end if;
  v_creator := p_creator_key::uuid;

  -- zusammengefuehrter Creator: auf die Ziel-ID umbiegen
  select coalesce(merged_into, id) into v_creator from public.live_creators where id = v_creator;
  if v_creator is null then
    return jsonb_build_object('ok', false, 'reason', 'room_unknown');
  end if;

  -- Paralleles Klicken auf mehreren Geraeten und gleichzeitiger Ingest:
  -- dieselbe Sperre je Creator, auch wenn noch keine Entscheidung existiert.
  perform public.live_lock_creator(v_creator);

  select * into d from public.live_decisions where creator = v_creator for update;
  v_has := found;

  if p_action = 'undo' then
    if not v_has or d.state = 'withdrawn' then
      return jsonb_build_object('ok', false, 'reason', 'nothing_to_undo');
    end if;
    if d.version <> p_expected_version then
      return jsonb_build_object('ok', false, 'reason', 'version_conflict');
    end if;
    v_version := d.version + 1;
    update public.live_decisions
       set state = 'withdrawn', version = v_version, decided_by = v_uid, decided_at = now()
     where creator = v_creator;
    insert into public.live_decision_log (creator, version, state, market, room_id, checked_at, decided_by)
    values (v_creator, v_version, 'withdrawn', d.market, d.room_id, d.checked_at, v_uid);
    return jsonb_build_object('ok', true, 'version', v_version, 'state', 'withdrawn');
  end if;

  if v_has and d.state <> 'withdrawn' then
    return jsonb_build_object('ok', false, 'reason', 'already_decided');
  end if;
  if (case when v_has then d.version else 0 end) <> p_expected_version then
    return jsonb_build_object('ok', false, 'reason', 'version_conflict');
  end if;

  select * into r from public.live_rooms
   where market = p_market and room_id = p_room_id and creator = v_creator;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'room_unknown');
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
     where market = p_market and creator = v_creator and checked_at <= now()
     order by checked_at desc, id desc
     limit 1;
    if not found
       or c.result <> 'eligible'
       or c.room_id is distinct from r.room_id
       or c.checked_at < v_req
       or c.checked_at < coalesce(r.started_at, r.first_seen_at)
       or c.checked_at < now() - interval '5 minutes' then
      return jsonb_build_object('ok', false, 'reason', 'check_not_fresh');
    end if;
    -- widerspruechliche Pruefung zur selben Zeit sperrt (fail-closed)
    if exists (
      select 1 from public.live_eligibility_checks x
       where x.market = p_market and x.creator = v_creator
         and x.checked_at = c.checked_at and x.result <> c.result
    ) then
      return jsonb_build_object('ok', false, 'reason', 'check_not_fresh');
    end if;
  end if;

  v_state := p_action;
  v_version := (case when v_has then d.version else 0 end) + 1;

  insert into public.live_decisions as t (
    creator, handle, creator_id, market, room_id, room_started_at, state, version,
    checked_at, decided_by, decided_at
  ) values (
    v_creator, r.handle, r.creator_id, p_market, r.room_id, coalesce(r.started_at, r.first_seen_at),
    v_state, v_version, case when v_state = 'green' then c.checked_at end, v_uid, now()
  )
  on conflict (creator) do update set
    handle = excluded.handle, creator_id = excluded.creator_id, market = excluded.market,
    room_id = excluded.room_id, room_started_at = excluded.room_started_at,
    state = excluded.state, version = excluded.version, checked_at = excluded.checked_at,
    decided_by = excluded.decided_by, decided_at = excluded.decided_at
  where t.version = p_expected_version and t.state = 'withdrawn';
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'version_conflict');
  end if;

  insert into public.live_decision_log (creator, version, state, market, room_id, checked_at, decided_by)
  values (v_creator, v_version, v_state, p_market, r.room_id,
          case when v_state = 'green' then c.checked_at end, v_uid);

  return jsonb_build_object('ok', true, 'version', v_version, 'state', v_state);
end;
$$;

revoke execute on function public.live_decide(text, text, text, text, integer) from public, anon;
grant  execute on function public.live_decide(text, text, text, text, integer) to authenticated;

notify pgrst, 'reload schema';
