-- Rueckweg 0081 · entfernt nur, was 0081 angelegt hat (keine anderen Daten betroffen).
-- Danach zeigt das Dashboard Bewerbungen, Glocke und Anreize als "nicht verbunden".

-- Teil 2 und 1
drop function if exists public.backstage_leads_ingest(jsonb);
drop table if exists public.backstage_lead_runs;
drop table if exists public.backstage_leads;
drop function if exists public.backstage_extra_ingest(jsonb);
drop table if exists public.backstage_extras;

-- Teil 3: erst die Ingest-Funktion in der 0079-Fassung wiederherstellen (ohne metrics),
-- dann die Spalte entfernen. Die gespeicherten Diamanten bleiben erhalten.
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

alter table if exists public.live_day_values drop column if exists metrics;
