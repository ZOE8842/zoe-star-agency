-- 0074 · Akademie-Datenstand in der Datenbank (Agent 07, Entwurf 20.12.2026, Einspielpaket 22.12.2026)
-- Einspielen nur durch den Oberchat (apply_migration). Inhalt unverändert gegenüber dem geprüften Entwurf,
-- nur dieser Kopf ist neu. Abnahme: tests/akademie-db.test.mjs (PGlite).
--
-- Problem (B3-Prüfung 20.12.): In der Vorschau fehlt der Akademie-Datenstand, weil er nur als lokale
-- Datei auf dem Haupt-PC liegt. Creator-Listen gehören nicht in Vercel-Variablen (Entscheidung 19.12.).
-- Weg wie bei der Push-Runde (0070, /api/sync/push-roster): Der Haupt-PC schickt den fertigen Datenstand
-- per Bearer an /api/sync/akademie, gespeichert wird hier, lesen dürfen nur freigegebene Admins.
--
-- Additiv: neue Tabelle, keine Änderung an bestehenden Tabellen. Schreiben nur service_role (Endpunkt).
-- Gleicher Inhalt wird nur einmal gespeichert (payload_sha256). Keine Löschroutine; Aufbewahrung offen.
--
-- Rückweg (nur nach Freigabe):  drop table if exists public.academy_snapshots;

create table if not exists public.academy_snapshots (
  id              bigint generated always as identity primary key,
  received_at     timestamptz not null default now(),  -- angekommen in der Datenbank
  roster_at       timestamptz,                         -- Gruppenabgleich laut Datenstand
  list_at         timestamptz not null,                -- Stand der Versandliste
  backstage_at    text,                                -- Stand der Backstage-Teamliste (Text wie geliefert)
  payload         jsonb not null,                      -- Datenstand im Format von akademie_snapshot.py
  payload_sha256  text not null,
  source          text not null default 'haupt-pc' check (source in ('haupt-pc', 'test')),
  constraint academy_snapshots_kind check (payload->>'kind' = 'akademie_snapshot'),
  constraint academy_snapshots_sha check (payload_sha256 ~ '^[0-9a-f]{64}$'),
  -- Codex P2: JSONB-Speichergröße liegt bis ca. 25 % über dem HTTP-Text (Endpunkt-Grenze 600 KB) -> 1 MB Spielraum
  constraint academy_snapshots_size check (pg_column_size(payload) <= 1000000),
  constraint academy_snapshots_sha_uniq unique (payload_sha256)
);

comment on table public.academy_snapshots is
  'Akademie-Datenstand vom Haupt-PC (Gruppen, Versandliste, Backstage-Abgleich). Schreiben nur service_role über /api/sync/akademie. Migration 0074 (Entwurf).';

create index if not exists academy_snapshots_received_idx on public.academy_snapshots (received_at desc);

-- Zugriff wie 0067 -----------------------------------------------------------
alter table public.academy_snapshots enable row level security;

revoke all on table public.academy_snapshots from public, anon, authenticated;
grant select on table public.academy_snapshots to authenticated;
-- service_role umgeht RLS. Schreibrecht ausdrücklich (nicht nur über Supabase-Standardrechte),
-- weil nur der Endpunkt /api/sync/akademie mit service_role speichert.
grant select, insert on table public.academy_snapshots to service_role;

drop policy if exists academy_snapshots_admin_read on public.academy_snapshots;
create policy academy_snapshots_admin_read
  on public.academy_snapshots
  for select
  to authenticated
  using ((select public.portal_is_allowed_admin()));

-- Portalpause wie in 0066 Abschnitt 3 (RESTRICTIVE, UND-verknüpft).
drop policy if exists portal_pause_gate on public.academy_snapshots;
create policy portal_pause_gate
  on public.academy_snapshots
  as restrictive
  for all
  to authenticated
  using ((select public.portal_access_ok()))
  with check ((select public.portal_access_ok()));

-- Codex P1: Abbruch (Rücknahme der ganzen Migration), falls auf der Tabelle andere Policies liegen
-- als die zwei vorgesehenen. Eine fremde PERMISSIVE-Policy könnte die Admin-Prüfung per ODER umgehen.
do $$
declare fremd text;
begin
  select string_agg(policyname, ', ') into fremd
  from pg_policies
  where schemaname = 'public' and tablename = 'academy_snapshots'
    and policyname not in ('academy_snapshots_admin_read', 'portal_pause_gate');
  if fremd is not null then
    raise exception '0074: unerwartete Policies auf academy_snapshots: %', fremd;
  end if;
end $$;

notify pgrst, 'reload schema';
