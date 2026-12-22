-- 0081 · backstage_extras (Freigabe Oberchat 22.12.2026, Agent 00, fuer Update 7)
--
-- Zweck: Zusatzdaten aus der Backstage-Uebersicht je Markt, die der Jetzt-LIVE-Leser des
-- Haupt-PCs beim Laden von /portal/overview ohnehin mitliest (kein zusaetzlicher Abruf,
-- ausser den Bewerbernamen bei geaenderter Anzahl, hoechstens alle 30 Min.):
--   review (Zur Ueberpruefung, mit applicants), abnormal (nur Anzahlen), notices (Glocke),
--   announces, incentive (Anreizfortschritt).
-- Eine Zeile je Markt, kein Verlauf. Volltext der Benachrichtigungen, nur fuer den Admin.
--
-- Rein additiv: neue Tabelle und eine neue Funktion, keine bestehende Tabelle geaendert.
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
