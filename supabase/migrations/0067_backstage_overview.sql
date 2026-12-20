-- Migration 0067 · Backstage-Uebersicht je Region (DE/FR) fuer "Heute"
--
-- Zweck
--   Speichert die stuendlichen Backstage-Staende der Agentur-Uebersicht
--   (Tageskarte, Jetzt-LIVE-Liste, Monatschart) als Snapshots. Quelle sind
--   die lokalen Abrufe overview_latest.json / monthly_chart_latest.json je
--   Region. Gefuellt ueber POST /api/sync/backstage-overview (service_role),
--   gelesen von /portal/admin/heute.
--
-- Datenfuehrung (00-ERST-LESEN §1)
--   * je Zeile: Region, Messzeit (scraped_at), Importzeit (imported_at),
--     Zeitzone der Quelle, Tagesgrenze aus der Quelle (logical_today_start)
--   * je Kennzahl: normalisierte Zahl + Rohtext aus der Quelle
--       *_current / *_yesterday   Diamanten bzw. Anzahl bzw. Prozent
--       *_ratio_pct               Verhaeltnis heute/gestern in Prozent
--                                 (100 = gleich, KEINE Veraenderungsrate)
--     NULL in der Zahl + Rohtext gesetzt = Quelle nicht lesbar oder "-".
--     NULL in beiden = Feld fehlte. 0 = echte Null.
--   * live_status: listed | confirmed_empty | unknown
--     "Niemand LIVE" nur bei confirmed_empty.
--   * Dublettenschutz: (region, scraped_at) unique. Gleicher Messstand wird
--     nicht doppelt gespeichert, aeltere Staende ueberschreiben keine neueren.
--
-- Zugriff
--   RLS an. Lesen nur fuer den freigegebenen Admin
--   (public.portal_is_allowed_admin(), seit 0066). Schreiben nur service_role
--   (keine Insert/Update/Delete-Policy, Rechte entzogen).
--   Zusaetzlich die RESTRICTIVE Policy portal_pause_gate wie in 0066.
--
-- Voraussetzung
--   Migration 0066 (portal_is_allowed_admin, portal_access_ok).
--
-- Reversibel
--   drop table if exists public.backstage_overview_snapshots;
--   drop function if exists public.backstage_overview_snapshots_touch();
--   (Policies, Indizes und Trigger fallen mit der Tabelle weg. Andere
--   Tabellen und Funktionen werden von dieser Migration nicht veraendert.)

create table if not exists public.backstage_overview_snapshots (
  id                         bigint generated always as identity primary key,
  region                     text not null check (region in ('DE', 'FR')),

  -- Zeiten
  scraped_at                 timestamptz not null,          -- gemessen um (Quelle, nach UTC umgerechnet)
  scraped_at_raw             text,                          -- Originaltext ohne Offset
  source_tz                  text not null,                 -- Zeitzone der Quelle, z. B. Europe/Berlin
  imported_at                timestamptz not null default now(),  -- importiert um
  updated_at                 timestamptz not null default now(),
  logical_today_start        timestamptz,                   -- Tagesgrenze laut Quelle (z. B. 01:00)
  logical_today_start_raw    text,
  logical_yesterday_start    timestamptz,
  logical_yesterday_start_raw text,

  -- Herkunft
  source_url                 text,
  source_file                text,                          -- Dateiname beim Absender
  metrics_status             text not null check (metrics_status in ('ok', 'partial', 'missing')),
  metrics_layout             text,
  parse_issues               jsonb not null default '[]'::jsonb,

  -- Tagesdiamanten (Einheit: Diamanten; Karte gerundet, z. B. "643,03K")
  diamonds_current           bigint,
  diamonds_current_raw       text,
  diamonds_yesterday         bigint,
  diamonds_yesterday_raw     text,
  diamonds_ratio_pct         numeric(9, 2),
  diamonds_ratio_raw         text,

  -- Aktive Creator (Einheit: Anzahl)
  active_creators_current        integer,
  active_creators_current_raw    text,
  active_creators_yesterday      integer,
  active_creators_yesterday_raw  text,
  active_creators_ratio_pct      numeric(9, 2),
  active_creators_ratio_raw      text,

  -- Gueltig aktive Creator (Einheit: Anzahl)
  valid_active_creators_current        integer,
  valid_active_creators_current_raw    text,
  valid_active_creators_yesterday      integer,
  valid_active_creators_yesterday_raw  text,
  valid_active_creators_ratio_pct      numeric(9, 2),
  valid_active_creators_ratio_raw      text,

  -- Neue Creator (Einheit: Anzahl)
  new_creators_current        integer,
  new_creators_current_raw    text,
  new_creators_yesterday      integer,
  new_creators_yesterday_raw  text,
  new_creators_ratio_pct      numeric(9, 2),
  new_creators_ratio_raw      text,

  -- Go-LIVE-Quote (Einheit: Prozent; Differenzen in Prozentpunkten)
  go_live_rate_current        numeric(7, 2),
  go_live_rate_current_raw    text,
  go_live_rate_yesterday      numeric(7, 2),
  go_live_rate_yesterday_raw  text,
  go_live_rate_ratio_pct      numeric(9, 2),
  go_live_rate_ratio_raw      text,

  -- Gueltige Go-LIVE-Quote (Einheit: Prozent)
  valid_go_live_rate_current        numeric(7, 2),
  valid_go_live_rate_current_raw    text,
  valid_go_live_rate_yesterday      numeric(7, 2),
  valid_go_live_rate_yesterday_raw  text,
  valid_go_live_rate_ratio_pct      numeric(9, 2),
  valid_go_live_rate_ratio_raw      text,

  -- Jetzt LIVE
  live_count                 integer check (live_count is null or live_count >= 0),
  live_total                 integer check (live_total is null or live_total >= 0),
  live_status                text not null check (live_status in ('listed', 'confirmed_empty', 'unknown')),
  live_list_complete         boolean,                       -- Liste deckt Zaehler ab (DE zeigt oft nur 8)
  live_now                   jsonb not null default '[]'::jsonb,  -- [{username, diamonds, diamonds_raw, diamonds_status}]

  -- Monatschart (unveraendert aus monthly_chart_latest.json zum Zeitpunkt des Imports)
  chart                      jsonb,
  chart_month                text,
  chart_fetched_at           timestamptz,
  chart_backstage_update_at  timestamptz,

  constraint backstage_overview_snapshots_region_scraped_key unique (region, scraped_at)
);

comment on table public.backstage_overview_snapshots is
  'Stuendliche Backstage-Uebersicht je Region (DE/FR). Schreiben nur service_role ueber /api/sync/backstage-overview. Migration 0067.';
comment on column public.backstage_overview_snapshots.diamonds_ratio_pct is
  'Verhaeltnis heute bis jetzt / Vortag gesamt in Prozent. 11,25 = rund 88,75 % weniger, nicht +11,25 %.';

create index if not exists backstage_overview_snapshots_region_scraped_idx
  on public.backstage_overview_snapshots (region, scraped_at desc);

-- updated_at bei jeder Aenderung nachziehen
create or replace function public.backstage_overview_snapshots_touch()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists backstage_overview_snapshots_touch on public.backstage_overview_snapshots;
create trigger backstage_overview_snapshots_touch
  before update on public.backstage_overview_snapshots
  for each row execute function public.backstage_overview_snapshots_touch();

-- Zugriff ------------------------------------------------------------------

alter table public.backstage_overview_snapshots enable row level security;

revoke all on table public.backstage_overview_snapshots from public, anon, authenticated;
grant select on table public.backstage_overview_snapshots to authenticated;
-- service_role umgeht RLS und behaelt seine Standardrechte.

drop policy if exists backstage_overview_snapshots_admin_read on public.backstage_overview_snapshots;
create policy backstage_overview_snapshots_admin_read
  on public.backstage_overview_snapshots
  for select
  to authenticated
  using ((select public.portal_is_allowed_admin()));

-- Portalpause wie in 0066 Abschnitt 3 (RESTRICTIVE, UND-verknuepft).
drop policy if exists portal_pause_gate on public.backstage_overview_snapshots;
create policy portal_pause_gate
  on public.backstage_overview_snapshots
  as restrictive
  for all
  to authenticated
  using ((select public.portal_access_ok()))
  with check ((select public.portal_access_ok()));

notify pgrst, 'reload schema';
