-- 0081 · backstage_extras (Freigabe Oberchat 22.12.2026, Agent 00, fuer Update 7)
--
-- Zweck: Zusatzdaten aus der Backstage-Uebersicht je Markt, die der Jetzt-LIVE-Leser des
-- Haupt-PCs beim Laden von /portal/overview ohnehin mitliest (kein zusaetzlicher Abruf,
-- ausser den Bewerbernamen bei geaenderter Anzahl, hoechstens alle 30 Min.):
--   review (Zur Ueberpruefung, mit applicants), abnormal (nur Anzahlen), notices (Glocke),
--   announces, incentive (Anreizfortschritt).
-- Eine Zeile je Markt, kein Verlauf. Volltext der Benachrichtigungen, nur fuer den Admin.
--
-- Rein additiv: neue Tabellen (backstage_extras, backstage_leads, backstage_lead_runs) und
-- zwei neue Funktionen, keine bestehende Tabelle geaendert.
-- RLS an. Lesen nur fuer den freigegebenen Admin (portal_is_allowed_admin), Portalpause-
-- Gate wie in 0066 (RESTRICTIVE portal_pause_gate). Schreiben nur ueber backstage_extra_ingest,
-- ausfuehrbar nur fuer service_role (/api/sync/live-rooms). Nur eine neuere Messung ersetzt den
-- Stand. Fehlt review.applicants in einer Lieferung, bleiben die zuletzt gespeicherten Namen.
-- Rueckweg: supabase/rueckweg/0081_rueckweg.sql

create table if not exists public.backstage_extras (
  market       text primary key check (market in ('DE', 'FR')),
  scraped_at   timestamptz not null,
  payload      jsonb not null check (jsonb_typeof(payload) = 'object' and pg_column_size(payload) <= 131072),
  received_at  timestamptz not null default now()
);

alter table public.backstage_extras enable row level security;
revoke all on table public.backstage_extras from public, anon, authenticated;
grant select on table public.backstage_extras to authenticated;
grant select, insert, update on table public.backstage_extras to service_role;

drop policy if exists backstage_extras_admin_read on public.backstage_extras;
create policy backstage_extras_admin_read on public.backstage_extras
  for select to authenticated
  using ((select public.portal_is_allowed_admin()));

-- Portalpause (wie 0066): restriktiv fuer alle angemeldeten Zugriffe
drop policy if exists portal_pause_gate on public.backstage_extras;
create policy portal_pause_gate on public.backstage_extras
  as restrictive for all to authenticated
  using ((select public.portal_access_ok()))
  with check ((select public.portal_access_ok()));

-- Schreiben: hoechstens zwei Eintraege (DE, FR). Zukunft (> 2 Min.) verworfen. Nur eine
-- neuere Messung ersetzt den Stand. applicants: fehlt der Schluessel, bleibt der alte Teil;
-- ist er da, ersetzt er ihn (auch leer). Rueckgabe: Anzahl geschriebener Zeilen.
create or replace function public.backstage_extra_ingest(p jsonb)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  e jsonb;
  m text;
  t timestamptz;
  body jsonb;
  old jsonb;
  n integer := 0;
  k integer;
begin
  if jsonb_typeof(coalesce(p, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p, '[]'::jsonb)) > 2 then
    raise exception 'bad_payload' using errcode = '22023';
  end if;
  for e in select value from jsonb_array_elements(coalesce(p, '[]'::jsonb)) loop
    m := e->>'market';
    if m is null or m not in ('DE', 'FR') or jsonb_typeof(e->'scraped_at') <> 'string' then
      continue;
    end if;
    t := (e->>'scraped_at')::timestamptz;
    if t > now() + interval '2 minutes' then
      continue;
    end if;
    body := e - 'market' - 'scraped_at';
    -- applicants fehlt: zuletzt gespeicherte Namen uebernehmen
    if not (coalesce(body->'review', '{}'::jsonb) ? 'applicants') then
      select payload into old from public.backstage_extras where market = m;
      if old is not null and old->'review' ? 'applicants' then
        body := jsonb_set(body, '{review}', coalesce(body->'review', '{}'::jsonb) || jsonb_build_object('applicants', old->'review'->'applicants'));
      end if;
    end if;
    insert into public.backstage_extras as x (market, scraped_at, payload, received_at)
    values (m, t, body, now())
    on conflict (market) do update set
      scraped_at  = excluded.scraped_at,
      payload     = excluded.payload,
      received_at = now()
    where excluded.scraped_at > x.scraped_at;
    get diagnostics k = row_count;
    n := n + k;
  end loop;
  return n;
end;
$$;

revoke execute on function public.backstage_extra_ingest(jsonb) from public, anon, authenticated;
grant execute on function public.backstage_extra_ingest(jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- Teil 2 (Vorgabe Nesip 22.12.: Bewerbungen "immer komplett"): vollstaendige Lead-Liste
-- "Zur Ueberpruefung" je Markt aus dem Lead-Leser des Haupt-PCs (get_leads_v2).
-- Eine Zeile je (Markt, Handle). Nichts wird geloescht: Was ein vollstaendiger Lauf
-- (full = true, wirklich alle Seiten gelesen) nicht mehr enthaelt, gilt in der App als
-- "nicht mehr in Backstage" (last_seen_at aelter als der letzte Komplettlauf).
-- Keine Kontaktdaten.

create table if not exists public.backstage_leads (
  market              text not null check (market in ('DE', 'FR')),
  handle              text not null check (handle ~ '^[a-z0-9._]{1,64}$'),
  applied_at          timestamptz,
  invite_check_status integer,
  has_joined_agency   integer,
  is_applied          integer,
  first_seen_at       timestamptz not null,
  last_seen_at        timestamptz not null,
  received_at         timestamptz not null default now(),
  primary key (market, handle)
);
create index if not exists backstage_leads_neueste on public.backstage_leads (market, applied_at desc nulls last);

-- Zeitpunkt des letzten vollstaendigen Laufs je Markt
create table if not exists public.backstage_lead_runs (
  market      text primary key check (market in ('DE', 'FR')),
  full_at     timestamptz not null,
  received_at timestamptz not null default now()
);

alter table public.backstage_leads enable row level security;
alter table public.backstage_lead_runs enable row level security;
revoke all on table public.backstage_leads from public, anon, authenticated;
revoke all on table public.backstage_lead_runs from public, anon, authenticated;
grant select on table public.backstage_leads to authenticated;
grant select on table public.backstage_lead_runs to authenticated;
grant select, insert, update on table public.backstage_leads to service_role;
grant select, insert, update on table public.backstage_lead_runs to service_role;

drop policy if exists backstage_leads_admin_read on public.backstage_leads;
create policy backstage_leads_admin_read on public.backstage_leads
  for select to authenticated using ((select public.portal_is_allowed_admin()));
drop policy if exists portal_pause_gate on public.backstage_leads;
create policy portal_pause_gate on public.backstage_leads
  as restrictive for all to authenticated
  using ((select public.portal_access_ok())) with check ((select public.portal_access_ok()));

drop policy if exists backstage_lead_runs_admin_read on public.backstage_lead_runs;
create policy backstage_lead_runs_admin_read on public.backstage_lead_runs
  for select to authenticated using ((select public.portal_is_allowed_admin()));
drop policy if exists portal_pause_gate on public.backstage_lead_runs;
create policy portal_pause_gate on public.backstage_lead_runs
  as restrictive for all to authenticated
  using ((select public.portal_access_ok())) with check ((select public.portal_access_ok()));

-- Schreiben: hoechstens zwei Teile (DE, FR) mit je hoechstens 1000 Eintraegen. Zukunft verworfen.
-- Aeltere Lieferung ueberschreibt keine neueren Werte. full = true setzt den Komplettlauf-Zeitpunkt.
create or replace function public.backstage_leads_ingest(p jsonb)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  e jsonb;
  m text;
  t timestamptz;
  n integer := 0;
  k integer;
begin
  if jsonb_typeof(coalesce(p, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p, '[]'::jsonb)) > 2 then
    raise exception 'bad_payload' using errcode = '22023';
  end if;
  for e in select value from jsonb_array_elements(coalesce(p, '[]'::jsonb)) loop
    m := e->>'market';
    if m is null or m not in ('DE', 'FR') or jsonb_typeof(e->'scraped_at') <> 'string'
       or jsonb_typeof(coalesce(e->'items', '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(e->'items', '[]'::jsonb)) > 1000 then
      continue;
    end if;
    t := (e->>'scraped_at')::timestamptz;
    if t > now() + interval '2 minutes' then
      continue;
    end if;
    insert into public.backstage_leads as x (market, handle, applied_at, invite_check_status, has_joined_agency, is_applied, first_seen_at, last_seen_at, received_at)
    select distinct on (lower(i.handle))
      m, lower(i.handle), i.applied_at, i.invite_check_status, i.has_joined_agency, i.is_applied, t, t, now()
    from jsonb_to_recordset(coalesce(e->'items', '[]'::jsonb)) as i(
      handle text, applied_at timestamptz, invite_check_status integer, has_joined_agency integer, is_applied integer
    )
    where i.handle is not null and lower(i.handle) ~ '^[a-z0-9._]{1,64}$'
    order by lower(i.handle)
    on conflict (market, handle) do update set
      applied_at          = excluded.applied_at,
      invite_check_status = excluded.invite_check_status,
      has_joined_agency   = excluded.has_joined_agency,
      is_applied          = excluded.is_applied,
      last_seen_at        = excluded.last_seen_at,
      received_at         = now()
    where excluded.last_seen_at >= x.last_seen_at;
    get diagnostics k = row_count;
    n := n + k;
    if coalesce((e->>'full')::boolean, false) then
      insert into public.backstage_lead_runs as r (market, full_at, received_at) values (m, t, now())
      on conflict (market) do update set full_at = excluded.full_at, received_at = now()
      where excluded.full_at > r.full_at;
    end if;
  end loop;
  return n;
end;
$$;

revoke execute on function public.backstage_leads_ingest(jsonb) from public, anon, authenticated;
grant execute on function public.backstage_leads_ingest(jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- Teil 3 (Vorgabe Nesip 22.12.: "alle Tageskennzahlen"): Kennzahlen aus today_core_metrics
-- zusaetzlich zu den Diamanten je Messung in live_day_values (0079) speichern.
-- Additiv: neue, nullbare Spalte; die Ingest-Funktion aus 0079 wird kompatibel ersetzt
-- (gleiche Signatur, gleiche Pruefungen, zusaetzlich metrics). Format:
--   {"<indicator_name>": {"value": Zahl|null, "same_period": Zahl|null, "change_pct": Zahl|null}}
-- hoechstens 10 Indikatoren, nur Objekt, sonst null.

alter table if exists public.live_day_values add column if not exists metrics jsonb
  check (metrics is null or (jsonb_typeof(metrics) = 'object' and pg_column_size(metrics) <= 8192));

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
  insert into public.live_day_values (market, source_at, day_start, diamonds, scraped_at, source, received_at, metrics)
  select distinct on (x.market, x.source_at)
    x.market, x.source_at, x.day_start, x.diamonds, x.scraped_at, 'backstage_today_core_metrics', now(),
    case when jsonb_typeof(x.metrics) = 'object'
          and (select count(*) from jsonb_object_keys(x.metrics)) <= 10 then x.metrics end
  from jsonb_to_recordset(coalesce(p, '[]'::jsonb)) as x(
    market text, day_start timestamptz, diamonds bigint, source_at timestamptz, scraped_at timestamptz, source text, metrics jsonb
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
