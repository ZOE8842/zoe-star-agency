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
-- Identitaet (Entscheidung Aura 19.12.2026 nach Codex-Review, Runde 2)
--   * Stabile Identitaet ist AUSSCHLIESSLICH sec_uid (Spalte creator_id). Der
--     Scout-Feed liefert sie immer mit.
--   * Pruefungen, Entscheidungen und Alarme gibt es nur mit sec_uid. Raeume
--     ohne sec_uid (z. B. Team nur laut Backstage) werden angezeigt, aber mit
--     "Identitaet offen" und ohne Pruefung, Entscheidung, Alarm.
--   * Handle ist nur Anzeigefeld (letzter Stand mit Zeitpunkt) und wird nie
--     zur Zuordnung benutzt. Kein Merge, keine Alias-Tabelle.
--   * Ein bekannter Raum aendert seine sec_uid nie. Eine abweichende Meldung
--     wird verworfen und in live_source_health (service ingest_conflict)
--     gezaehlt.
--
-- Sperren
--   Eine Advisory-Sperre pro sec_uid ('live_creator:<sec_uid>') und eine pro
--   Raum ('live_room:<markt>:<room_id>'). live_ingest erwirbt alle Sperren
--   einer Lieferung (alle referenzierten Raeume und sec_uids) auf einmal, in
--   EINER global nach Sperrschluessel sortierten Liste. live_decide und
--   live_raise_alert nehmen genau eine sec_uid-Sperre. Alarme legt nur
--   live_raise_alert (SECURITY DEFINER) an; niemand sonst hat DML auf
--   live_alerts. Eindeutig ueber (market, creator_id, room_id).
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
--   * Schreiben der Messdaten nur service_role.
--   * Entscheidungen nur ueber live_decide() (SECURITY DEFINER mit eigener
--     Admin-Pruefung, Sperre, Versionspruefung).
--   * portal_pause_gate (RESTRICTIVE) auch hier, wie in 0066.
--
-- Voraussetzung
--   0066 (portal_is_allowed_admin, portal_access_ok) ist eingespielt.
--
-- Loeschfristen (Entscheidung offen, Stand 19.12.2026)
--   Tabellen mit Mess- oder Ereignisdaten haben eine Spalte purge_after.
--   Sie bleibt NULL, bis Nesip Fristen festlegt. Vorschlag zur Entscheidung:
--   Ereignisse 30 Tage, Messverlauf 90 Tage, Pruefungen 90 Tage, Raeume ohne
--   Entscheidung 90 Tage nach Ende. Ein Loeschlauf ist NICHT Teil dieser
--   Migration.
--
-- Rueckbau (reversibel, loescht nur Daten dieser Migration)
--   drop function if exists public.live_decide(text, text, text, text, integer);
--   drop function if exists public.live_raise_alert(text, text, text, text);
--   drop function if exists public.live_mark_alert_seen(bigint);
--   drop function if exists public.live_request_check(text, text);
--   drop function if exists public.live_ingest(jsonb);
--   drop function if exists public.live_lock_creator(text);
--   drop table if exists public.live_alerts, public.live_decision_log,
--     public.live_decisions, public.live_eligibility_checks,
--     public.live_room_events, public.live_room_metrics,
--     public.live_source_health, public.live_alert_settings, public.live_team_backstage,
--     public.live_rooms cascade;

-- 1) Raeume ------------------------------------------------------------------
-- Eine Zeile je Markt und Raum-ID (eine Sitzung). Neustart = neue Raum-ID =
-- neue Zeile. Die letzten Messwerte stehen hier, der Verlauf in
-- live_room_metrics. Aeltere Meldungen ueberschreiben neuere nicht.

create table if not exists public.live_rooms (
  id                 uuid primary key default gen_random_uuid(),
  market             text not null check (market in ('DE', 'FR')),
  room_id            text not null check (room_id ~ '^[0-9]{1,32}$'),
  -- sec_uid: einzige stabile Identitaet; NULL = "Identitaet offen".
  -- Einmal gesetzt, aendert sie sich fuer diesen Raum nie (live_ingest).
  creator_id         text check (creator_id is null or creator_id ~ '^[A-Za-z0-9_.-]{1,128}$'),
  handle             text not null check (handle ~ '^[a-z0-9._]{1,64}$'),  -- nur Anzeige
  handle_seen_at     timestamptz not null,   -- Zeitpunkt des angezeigten Handles
  started_at         timestamptz,            -- Sitzungsstart laut Raumdaten, NULL = unbekannt
  first_seen_at      timestamptz not null,   -- erste Sichtung durch uns (kein Startzeitpunkt)
  status             text not null default 'unknown'
                       check (status in ('live', 'ended', 'unknown', 'error')),
  status_at          timestamptz not null,   -- Zeit der Statusmeldung
  in_master          boolean not null default false,  -- Masterlisten-Kandidat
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
create index if not exists live_rooms_creator_idx on public.live_rooms (creator_id);

comment on table public.live_rooms is
  'LIVE-Raster: eine Zeile je Markt+Raum. Identitaet nur sec_uid (creator_id). Keine Stream-URLs. Loeschfrist offen.';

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

-- 4) Einladbarkeits-Pruefungen (nur mit sec_uid) -------------------------------

create table if not exists public.live_eligibility_checks (
  id          bigint generated always as identity primary key,
  market      text not null check (market in ('DE', 'FR')),
  creator_id  text not null check (creator_id ~ '^[A-Za-z0-9_.-]{1,128}$'),
  handle      text check (handle is null or handle ~ '^[a-z0-9._]{1,64}$'),  -- nur Anzeige
  room_id     text check (room_id is null or room_id ~ '^[0-9]{1,32}$'),
  result      text not null check (result in ('eligible', 'not_eligible', 'unknown', 'error')),
  checked_at  timestamptz not null,
  source      text not null check (source ~ '^[a-z0-9_]{2,40}$'),
  reason      text check (reason is null or length(reason) <= 200),
  created_at  timestamptz not null default now(),
  purge_after timestamptz,
  unique (market, creator_id, source, checked_at)
);

create index if not exists live_checks_lookup_idx
  on public.live_eligibility_checks (market, creator_id, checked_at desc);

-- 5) Entscheidungen (versioniert, eindeutig je sec_uid) -------------------------

create table if not exists public.live_decisions (
  creator_id      text primary key check (creator_id ~ '^[A-Za-z0-9_.-]{1,128}$'),
  handle          text not null,       -- Anzeige zum Entscheidungszeitpunkt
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
  creator_id      text not null,
  version         integer not null,
  state           text not null check (state in ('green', 'red', 'withdrawn')),
  market          text not null,
  room_id         text,
  checked_at      timestamptz,
  decided_by      uuid,
  decided_at      timestamptz not null default now(),
  unique (creator_id, version)
);

-- 6) Alarme (ein Alarm je Markt + sec_uid + Raum) ---------------------------------
-- Der Startzeitpunkt ist kein Teil des Schluessels (er kann nachgeliefert
-- werden). Geschrieben nur von live_raise_alert() unter der Creator-Sperre.

create table if not exists public.live_alerts (
  id              bigint generated always as identity primary key,
  market          text not null check (market in ('DE', 'FR')),
  creator_id      text not null,
  handle          text not null,       -- Anzeige
  room_id         text not null,
  room_started_at timestamptz,         -- nur Anzeige
  event_id        text,
  checked_at      timestamptz,
  created_at      timestamptz not null default now(),
  seen_at         timestamptz,
  purge_after     timestamptz,
  unique (market, creator_id, room_id)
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
  conflict_count  integer not null default 0 check (conflict_count >= 0),  -- aufsummiert
  coverage_note   text check (coverage_note is null or length(coverage_note) <= 300),
  reported_at     timestamptz not null,
  primary key (service, market)
);

-- 7b) Eigenes Team laut Backstage-Uebersicht (Entscheidung Nesip 19.12.2026)
-- Je Markt der letzte Stand aus overview_latest.json (live_now: Handle +
-- Diamanten). Ohne Raumverbindung, ohne sec_uid ("Identitaet offen").
-- Ein neuerer Stand ersetzt den aelteren komplett, ein aelterer wird
-- ignoriert. Alter > 45 Minuten zeigt die Seite als "Stand veraltet".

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
    'live_source_health', 'live_team_backstage'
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

-- 9) Sperre je sec_uid ----------------------------------------------------------

create or replace function public.live_lock_creator(p_creator_id text)
returns void
language sql
volatile
set search_path = pg_catalog, public
as $$
  select pg_advisory_xact_lock(hashtext('live_creator:' || p_creator_id));
$$;

revoke execute on function public.live_lock_creator(text) from public, anon, authenticated;
grant  execute on function public.live_lock_creator(text) to service_role;

-- 10) Ingest (nur service_role) ----------------------------------------------
-- Ein Aufruf = eine Transaktion. Idempotent: gleiche Lieferung zweimal
-- aendert nichts. Aeltere Meldungen ueberschreiben neuere nicht.
-- Reihenfolge: alle Sperren (Raum + sec_uid) global sortiert -> schreiben.

create or replace function public.live_ingest(p jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  n_in        integer := 0;
  n_rooms     integer := 0;
  n_metrics   integer := 0;
  n_events    integer := 0;
  n_checks    integer := 0;
  n_checks_in integer := 0;
  n_health    integer := 0;
  n_team      integer := 0;
  n_conflict  integer := 0;
  v_in_rooms  text[] := '{}';   -- alle Raeume, die diese Lieferung meldet
  v_accepted  text[] := '{}';   -- davon tatsaechlich angenommen (RETURNING)
begin
  -- Sperren (Codex-Review Runde 3): EINE global sortierte Liste aus
  --   * einer Sperre je (market, room_id) fuer ALLE referenzierten Raeume
  --     (Raeume, Messwerte, Ereignisse, Pruefungen) und
  --   * einer Sperre je sec_uid (Raeume, Pruefungen, bestehende Raeume).
  -- Zwei Lieferungen sperren damit immer in derselben Reihenfolge; die
  -- Erstanlage desselben Raums ist serialisiert.
  perform pg_advisory_xact_lock(s.k::bigint)
     from (
       select distinct k from (
         select hashtext('live_room:' || (x ->> 'market') || ':' || (x ->> 'room_id')) as k
           from jsonb_array_elements(coalesce(p -> 'rooms', '[]'::jsonb)) x
         union
         select hashtext('live_room:' || (x ->> 'market') || ':' || (x ->> 'room_id'))
           from jsonb_array_elements(coalesce(p -> 'metrics', '[]'::jsonb)) x
         union
         select hashtext('live_room:' || (x ->> 'market') || ':' || (x ->> 'room_id'))
           from jsonb_array_elements(coalesce(p -> 'events', '[]'::jsonb)) x
         union
         select hashtext('live_creator:' || c)
           from (
             select nullif(x ->> 'creator_id', '') as c
               from jsonb_array_elements(coalesce(p -> 'rooms', '[]'::jsonb)) x
             union
             select nullif(x ->> 'creator_id', '')
               from jsonb_array_elements(coalesce(p -> 'checks', '[]'::jsonb)) x
             union
             select lr.creator_id
               from jsonb_array_elements(coalesce(p -> 'rooms', '[]'::jsonb)) x
               join public.live_rooms lr
                 on lr.market = x ->> 'market' and lr.room_id = x ->> 'room_id'
           ) u
          where c is not null
       ) all_keys
       where k is not null
     ) s
    order by s.k;

  select coalesce(array_agg(distinct (x ->> 'market') || ':' || (x ->> 'room_id')), '{}')
    into v_in_rooms
    from jsonb_array_elements(coalesce(p -> 'rooms', '[]'::jsonb)) x;
  n_in := cardinality(v_in_rooms);

  -- je (market, room_id) nur die neueste Meldung dieser Lieferung. Ein Raum
  -- mit bekannter, abweichender sec_uid wird nicht angenommen (WHERE unten).
  -- Angenommene Raeume kommen per RETURNING zurueck; nur sie (bzw. bekannte
  -- Raeume, die diese Lieferung nicht meldet) bekommen Messwerte/Ereignisse.
  with up as (
  insert into public.live_rooms as t (
    market, room_id, creator_id, handle, handle_seen_at, started_at, first_seen_at, status, status_at,
    in_master, is_team, viewers_now, viewers_total, likes_total, diamonds_session,
    gifters_count, followers_new, comments_count, follower_count, guest_count,
    observed_since, measured_at, source, labels, updated_at
  )
  select distinct on (r.market, r.room_id)
    r.market, r.room_id, nullif(r.creator_id, ''), r.handle, r.status_at, r.started_at, r.status_at,
    r.status, r.status_at,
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
    -- sec_uid: nur einmal setzen, nie aendern
    creator_id     = coalesce(t.creator_id, excluded.creator_id),
    -- Handle nur Anzeige: nur eine neuere Meldung ersetzt ihn
    handle         = case when excluded.status_at >= t.handle_seen_at then excluded.handle else t.handle end,
    handle_seen_at = greatest(t.handle_seen_at, excluded.status_at),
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
    updated_at       = now()
  -- bekannte, abweichende sec_uid: Meldung nicht annehmen (Konflikt)
  where t.creator_id is null or excluded.creator_id is null or t.creator_id = excluded.creator_id
  returning t.market, t.room_id
  )
  select coalesce(array_agg(up.market || ':' || up.room_id), '{}') into v_accepted from up;
  n_rooms := cardinality(v_accepted);
  n_conflict := greatest(0, n_in - n_rooms);

  -- Abhaengige Daten nur fuer angenommene Raeume oder fuer bekannte Raeume,
  -- die diese Lieferung nicht selbst meldet. Abgelehnte Raeume: nichts.
  -- Messverlauf (Duplikate ignoriert), sortiert nach Konfliktschluessel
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
  where ((m.market || ':' || m.room_id) = any (v_accepted)
         or ((m.market || ':' || m.room_id) <> all (v_in_rooms)
             and exists (select 1 from public.live_rooms x where x.market = m.market and x.room_id = m.room_id)))
  order by m.market, m.room_id, m.source, m.measured_at
  on conflict (market, room_id, source, measured_at) do nothing;
  get diagnostics n_metrics = row_count;

  -- Ereignisse: gleiche Ereignis-ID = ein Eintrag. Ein Zwischenstand
  -- (final=false) darf spaeter auf den finalen Stand angehoben werden; ein
  -- finaler Eintrag wird nie wieder geaendert.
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
  where ((e.market || ':' || e.room_id) = any (v_accepted)
         or ((e.market || ':' || e.room_id) <> all (v_in_rooms)
             and exists (select 1 from public.live_rooms x where x.market = e.market and x.room_id = e.room_id)))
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

  -- Einladbarkeits-Pruefungen: nur mit sec_uid (sonst verworfen)
  -- (P3: Pruefungen ohne sec_uid separat zaehlen, Duplikate zaehlen nicht mit)
  select count(*) into n_checks_in
    from jsonb_array_elements(coalesce(p -> 'checks', '[]'::jsonb)) x
   where nullif(x ->> 'creator_id', '') is null;
  insert into public.live_eligibility_checks (
    market, creator_id, handle, room_id, result, checked_at, source, reason
  )
  select c.market, c.creator_id, c.handle, c.room_id, c.result, c.checked_at, c.source, c.reason
  from jsonb_to_recordset(coalesce(p -> 'checks', '[]'::jsonb)) as c(
    market text, creator_id text, handle text, room_id text, result text,
    checked_at timestamptz, source text, reason text
  )
  where nullif(c.creator_id, '') is not null
  order by c.market, c.creator_id, c.source, c.checked_at
  on conflict (market, creator_id, source, checked_at) do nothing;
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
  where h.service <> 'ingest_conflict'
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

  -- Konflikte (abweichende sec_uid fuer bekannten Raum) zaehlen
  if n_conflict > 0 then
    insert into public.live_source_health as t (
      service, market, state, last_error_at, last_error_kind, conflict_count, coverage_note, reported_at
    ) values (
      'ingest_conflict', 'ALL', 'degraded', now(), 'creator_conflict', n_conflict,
      'Meldungen mit abweichender sec_uid fuer einen bekannten Raum wurden verworfen.', now()
    )
    on conflict (service, market) do update set
      state = 'degraded', last_error_at = now(), last_error_kind = 'creator_conflict',
      conflict_count = t.conflict_count + excluded.conflict_count, reported_at = now();
  end if;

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
    'checks', n_checks, 'checks_without_id', n_checks_in,
    'health', n_health, 'team', n_team, 'conflicts', n_conflict
  );
end;
$$;

revoke execute on function public.live_ingest(jsonb) from public, anon, authenticated;
grant  execute on function public.live_ingest(jsonb) to service_role;

-- 11) Alarme: Anlage nur ueber live_raise_alert (SECURITY DEFINER) ------------
-- Codex-Review Runde 3: service_role darf live_alerts nicht direkt aendern.
-- Die Route berechnet Kandidaten mit lib/live/selection.ts (signals). Diese
-- Funktion prueft UNTER der sec_uid-Sperre alles erneut und schreibt
-- hoechstens einen Alarm je (market, creator_id, room_id):
--   * Alarme aktiviert, Raum LIVE und frisch, Masterliste, kein Team (in
--     keinem Markt), keine Entscheidung gruen/rot;
--   * das NEUESTE qualifizierende Geschenk (markiert, final, Echtzeit, direkt
--     an den Host, ab Aktivierung und Sitzungsbeginn) bestimmt, welche
--     Pruefung noetig ist; die neueste Pruefung muss danach liegen;
--   * widerspruechliche Pruefungen zur selben Zeit sperren (fail-closed).
-- p_event_id ist nur der Hinweis der Route; gespeichert wird das neueste
-- qualifizierende Geschenk. Rueckgabe: true = neu angelegt.

revoke insert, update, delete on table public.live_alerts from service_role, authenticated;

create or replace function public.live_raise_alert(
  p_market text,
  p_creator_id text,
  p_room_id text,
  p_event_id text
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_armed timestamptz;
  r       public.live_rooms%rowtype;
  e       public.live_room_events%rowtype;
  c       public.live_eligibility_checks%rowtype;
  v_start timestamptz;
begin
  if p_creator_id is null or p_market is null or p_room_id is null then
    return false;
  end if;
  perform public.live_lock_creator(p_creator_id);

  select armed_at into v_armed from public.live_alert_settings where id;
  if v_armed is null then
    return false;
  end if;

  select * into r from public.live_rooms
   where market = p_market and room_id = p_room_id and creator_id = p_creator_id;
  if not found or r.status <> 'live' or not r.in_master
     or r.status_at < now() - interval '7 minutes' then
    return false;
  end if;
  if exists (select 1 from public.live_rooms t where t.creator_id = p_creator_id and t.is_team) then
    return false;  -- eigener Creator, in irgendeinem Markt
  end if;
  v_start := coalesce(r.started_at, r.first_seen_at);

  if exists (select 1 from public.live_decisions d
              where d.creator_id = p_creator_id and d.state in ('green', 'red')) then
    return false;
  end if;

  -- neuestes qualifizierendes Geschenk dieser Sitzung
  select * into e from public.live_room_events x
   where x.market = p_market and x.room_id = p_room_id
     and x.kind = 'gift' and x.final and x.realtime and x.supporter_marked
     and x.recipient_role = 'host'
     and x.occurred_at >= v_armed and x.occurred_at >= v_start and x.occurred_at <= now()
   order by x.occurred_at desc, x.id desc
   limit 1;
  if not found then
    return false;
  end if;

  select * into c from public.live_eligibility_checks
   where market = p_market and creator_id = p_creator_id and checked_at <= now()
   order by checked_at desc, id desc
   limit 1;
  if not found or c.result <> 'eligible' or c.room_id is distinct from p_room_id
     or c.checked_at < e.occurred_at or c.checked_at < v_start
     or c.checked_at < now() - interval '5 minutes' then
    return false;
  end if;
  if exists (
    select 1 from public.live_eligibility_checks x
     where x.market = p_market and x.creator_id = p_creator_id
       and x.checked_at = c.checked_at and x.result <> c.result
  ) then
    return false;
  end if;

  insert into public.live_alerts (market, creator_id, handle, room_id, room_started_at, event_id, checked_at)
  values (p_market, p_creator_id, r.handle, p_room_id, r.started_at, e.event_id, c.checked_at)
  on conflict (market, creator_id, room_id) do nothing;
  return found;
end;
$$;

revoke execute on function public.live_raise_alert(text, text, text, text) from public, anon, authenticated;
grant  execute on function public.live_raise_alert(text, text, text, text) to service_role;

-- Alarm als gesehen markieren: nur der freigegebene Admin, nur seen_at.
create or replace function public.live_mark_alert_seen(p_id bigint)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if not public.portal_is_allowed_admin() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  update public.live_alerts set seen_at = coalesce(seen_at, now()) where id = p_id;
  return found;
end;
$$;

revoke execute on function public.live_mark_alert_seen(bigint) from public, anon;
grant  execute on function public.live_mark_alert_seen(bigint) to authenticated;
-- 12) Frische Pruefung anfordern (Admin) --------------------------------------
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
   where market = p_market and room_id = p_room_id and creator_id is not null
  returning check_requested_at into v_at;
  return v_at;
end;
$$;

revoke execute on function public.live_request_check(text, text) from public, anon;
grant  execute on function public.live_request_check(text, text) to authenticated, service_role;

-- 13) Entscheidung Gruen / Rot / Rueckgaengig (Admin) ---------------------------
-- Eine Transaktion, Creator-Sperre (dieselbe wie live_ingest), Versionspruefung.
-- p_creator_id ist die sec_uid. Fuer Gruen prueft die Funktion UNTER der Sperre
-- erneut: Raum LIVE und Einladbarkeit "eligible", beide nach der
-- serverseitigen Anforderung (check_requested_at) gemessen und frisch (Raum
-- 3 Minuten, Pruefung 5 Minuten, Testwerte wie lib/live/selection.ts).
-- Rueckgabe: {"ok": true, "version": n} oder {"ok": false, "reason": "..."}.
-- Keine Nachricht, keine Einladung.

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

  -- Paralleles Klicken auf mehreren Geraeten und gleichzeitiger Ingest:
  -- dieselbe Sperre je sec_uid, auch wenn noch keine Entscheidung existiert.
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
  -- unter der Sperre erneut: Masterliste und kein eigener Creator (in keinem Markt)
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
       or c.checked_at < now() - interval '5 minutes' then
      return jsonb_build_object('ok', false, 'reason', 'check_not_fresh');
    end if;
    -- widerspruechliche Pruefung zur selben Zeit sperrt (fail-closed)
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

notify pgrst, 'reload schema';
