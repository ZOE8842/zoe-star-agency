-- 0079 · live_day_values (Freigabe Oberchat 22.12.2026, Vorgabe Nesip: Verlauf fuer Statistik)
--
-- Zweck: exakter Tageswert "Diamanten heute" je Markt aus dem Jetzt-LIVE-Leser des
-- Haupt-PCs (Backstage today_core_metrics, alle 10 Min. und auf Knopfdruck), als VERLAUF:
-- eine Zeile je Messung. Die App zeigt den juengsten Wert ("Tagesdiamanten · Stand HH:MM")
-- und einen Tagesverlauf (heute gegen gleichen Wochentag der Vorwoche bis zur gleichen Uhrzeit).
-- Keine Hochrechnung, keine Rundung.
--
-- Rein additiv: neue Tabelle und eine neue Funktion, keine bestehende Tabelle geaendert.
-- RLS an. Lesen nur fuer den freigegebenen Admin (portal_is_allowed_admin), Portalpause-
-- Gate wie in 0066 (RESTRICTIVE portal_pause_gate). Schreiben nur ueber live_day_value_ingest,
-- ausfuehrbar nur fuer service_role (/api/sync/live-rooms). Gleiche Messung (market, source_at)
-- wird nicht doppelt gespeichert und nie ueberschrieben (idempotent). Keine Loeschroutine,
-- Aufbewahrung offen (ca. 150 Zeilen je Tag und Markt).
-- Rueckweg: supabase/rueckweg/0079_rueckweg.sql

create table if not exists public.live_day_values (
  market       text not null check (market in ('DE', 'FR')),
  source_at    timestamptz not null,   -- UpdateTime der Quelle
  day_start    timestamptz not null,   -- logischer Tagesbeginn (UTC), wie der Overview-Import
  diamonds     bigint not null check (diamonds >= 0),
  scraped_at   timestamptz not null,   -- Messzeit des Laufs
  source       text not null default 'backstage_today_core_metrics'
                 check (source in ('backstage_today_core_metrics')),
  received_at  timestamptz not null default now(),
  primary key (market, source_at),
  check (source_at >= day_start)
);

-- Verlauf je Markt und Tag (Statistik, Vergleich Vorwoche)
create index if not exists live_day_values_tag on public.live_day_values (market, day_start, source_at);

alter table public.live_day_values enable row level security;
revoke all on table public.live_day_values from public, anon, authenticated;
grant select on table public.live_day_values to authenticated;
grant select, insert on table public.live_day_values to service_role;

drop policy if exists live_day_values_admin_read on public.live_day_values;
create policy live_day_values_admin_read on public.live_day_values
  for select to authenticated
  using ((select public.portal_is_allowed_admin()));

-- Portalpause (wie 0066): restriktiv fuer alle angemeldeten Zugriffe
drop policy if exists portal_pause_gate on public.live_day_values;
create policy portal_pause_gate on public.live_day_values
  as restrictive for all to authenticated
  using ((select public.portal_access_ok()))
  with check ((select public.portal_access_ok()));

-- Schreiben: hoechstens zwei Eintraege (DE, FR) je Lieferung. Zukunft (> 2 Min.), Quellzeit
-- vor Tagesbeginn oder nach Messzeit + 2 Min. werden verworfen. Gleiche Messung nur einmal.
-- Rueckgabe: Anzahl neu gespeicherter Zeilen.
create or replace function public.live_day_value_ingest(p jsonb)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  n integer;
begin
  if jsonb_typeof(coalesce(p, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p, '[]'::jsonb)) > 2 then
    raise exception 'bad_payload' using errcode = '22023';
  end if;
  insert into public.live_day_values (market, source_at, day_start, diamonds, scraped_at, source, received_at)
  select distinct on (x.market, x.source_at)
    x.market, x.source_at, x.day_start, x.diamonds, x.scraped_at, 'backstage_today_core_metrics', now()
  from jsonb_to_recordset(coalesce(p, '[]'::jsonb)) as x(
    market text, day_start timestamptz, diamonds bigint, source_at timestamptz, scraped_at timestamptz, source text
  )
  where x.market in ('DE', 'FR')
    and x.diamonds is not null and x.diamonds >= 0
    and x.day_start is not null and x.source_at is not null and x.scraped_at is not null
    and coalesce(x.source, 'backstage_today_core_metrics') = 'backstage_today_core_metrics'
    and x.source_at >= x.day_start
    and x.source_at <= x.scraped_at + interval '2 minutes'
    and x.scraped_at <= now() + interval '2 minutes'
  order by x.market, x.source_at
  on conflict (market, source_at) do nothing;
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke execute on function public.live_day_value_ingest(jsonb) from public, anon, authenticated;
grant execute on function public.live_day_value_ingest(jsonb) to service_role;
