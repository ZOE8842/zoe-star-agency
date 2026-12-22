-- 0078 · scout_profiles (Freigabe Oberchat 22.12.2026, Agent 03+21)
--
-- Zweck: Belegte Profildaten fremder Scout-Kandidaten aus der Masterliste des Haupt-PCs
-- (Master Scout.xlsx) fuer das Profil im LIVE-Scouting: Follower, Anzahl Sichtungen,
-- erste/letzte Sichtung, Ranking, Einladungsart laut Backstage-Abgleich (je Creator) und
-- Stand der Quelle. Keine Diamanten im Monat (keine Quelle fuer fremde Creator).
--
-- Rein additiv: neue Tabelle und eine neue Funktion, keine bestehende Tabelle geaendert.
-- RLS an. Lesen nur fuer den freigegebenen Admin (portal_is_allowed_admin), Portalpause-
-- Gate wie in 0066 (RESTRICTIVE portal_pause_gate). Schreiben nur ueber die Funktion
-- scout_profiles_ingest, ausfuehrbar nur fuer service_role (Raster-Sync ueber
-- /api/sync/live-rooms). Aeltere Staende ueberschreiben neuere nicht.
-- Rueckweg: supabase/rueckweg/0078_rueckweg.sql

create table if not exists public.scout_profiles (
  market           text not null check (market in ('DE', 'FR')),
  creator_id       text not null check (creator_id ~ '^[A-Za-z0-9_.-]{1,128}$'),
  handle           text not null check (handle ~ '^[a-z0-9._]{1,64}$'),
  follower         bigint check (follower is null or follower >= 0),
  seen_count       integer check (seen_count is null or seen_count >= 0),
  first_seen       timestamptz,
  last_seen        timestamptz,
  ranking_position integer check (ranking_position is null or ranking_position >= 1),
  creator_type     text check (creator_type is null or creator_type in ('Regular', 'Premium')),
  quelle           text not null default 'master_scout' check (quelle in ('master_scout', 'france_scout')),
  quelle_stand     timestamptz not null,   -- Aenderungszeit der Quelldatei
  received_at      timestamptz not null default now(),
  primary key (market, creator_id)
);

alter table public.scout_profiles enable row level security;
revoke all on table public.scout_profiles from public, anon, authenticated;
grant select on table public.scout_profiles to authenticated;
grant select, insert, update on table public.scout_profiles to service_role;

drop policy if exists scout_profiles_admin_read on public.scout_profiles;
create policy scout_profiles_admin_read on public.scout_profiles
  for select to authenticated
  using ((select public.portal_is_allowed_admin()));

-- Portalpause (wie 0066): restriktiv fuer alle angemeldeten Zugriffe
drop policy if exists portal_pause_gate on public.scout_profiles;
create policy portal_pause_gate on public.scout_profiles
  as restrictive for all to authenticated
  using ((select public.portal_access_ok()))
  with check ((select public.portal_access_ok()));

-- Schreiben: ein Aufruf je Sync-Lieferung, hoechstens 500 Zeilen, nur neuere Staende.
-- Rueckgabe: Anzahl geschriebener Zeilen.
create or replace function public.scout_profiles_ingest(p jsonb)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  n integer;
begin
  if jsonb_typeof(coalesce(p, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p, '[]'::jsonb)) > 500 then
    raise exception 'bad_payload' using errcode = '22023';
  end if;
  insert into public.scout_profiles as t (
    market, creator_id, handle, follower, seen_count, first_seen, last_seen,
    ranking_position, creator_type, quelle, quelle_stand, received_at
  )
  select distinct on (x.market, x.creator_id)
    x.market, x.creator_id, x.handle, x.follower, x.seen_count, x.first_seen, x.last_seen,
    x.ranking_position, x.creator_type, coalesce(x.quelle, 'master_scout'), x.quelle_stand, now()
  from jsonb_to_recordset(coalesce(p, '[]'::jsonb)) as x(
    market text, creator_id text, handle text, follower bigint, seen_count integer,
    first_seen timestamptz, last_seen timestamptz, ranking_position integer,
    creator_type text, quelle text, quelle_stand timestamptz
  )
  where x.quelle_stand is not null and x.quelle_stand <= now() + interval '2 minutes'
  order by x.market, x.creator_id, x.quelle_stand desc
  on conflict (market, creator_id) do update set
    handle           = excluded.handle,
    follower         = excluded.follower,
    seen_count       = excluded.seen_count,
    first_seen       = excluded.first_seen,
    last_seen        = excluded.last_seen,
    ranking_position = excluded.ranking_position,
    creator_type     = excluded.creator_type,
    quelle           = excluded.quelle,
    quelle_stand     = excluded.quelle_stand,
    received_at      = now()
  where excluded.quelle_stand >= t.quelle_stand;
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke execute on function public.scout_profiles_ingest(jsonb) from public, anon, authenticated;
grant execute on function public.scout_profiles_ingest(jsonb) to service_role;
