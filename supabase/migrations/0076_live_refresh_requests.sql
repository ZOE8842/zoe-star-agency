-- 0076 · Aktualisierung auf Knopfdruck (Update 2, freigegeben vom Oberchat 20.12.2026)
--
-- Zweck: Ein freigegebener Admin stellt in der Web-App einen Aktualisierungsauftrag
-- je Markt und Bereich. Der Haupt-PC holt ihn ueber /api/sync/live-refresh/pending ab
-- (Bearer LIVE_SYNC_BEARER, Service-Rolle) und quittiert ueber /ack. Das Ergebnis
-- selbst kommt wie bisher ueber /api/sync/live-rooms bzw. den Events-Weg.
--
-- Rein additiv: neue Tabelle, zwei neue Funktionen. Keine bestehende Tabelle geaendert.
-- RLS an, KEINE Policy fuer Clients: anon und authenticated lesen/schreiben nichts direkt.
-- Anlegen und Status lesen nur ueber security-definer-RPCs mit portal_is_allowed_admin().
-- Ein offener Auftrag je Markt und Bereich (Partial-Unique-Index). Verfall nach 10 Minuten.
-- Rueckweg: supabase/rueckweg/0076_rueckweg.sql

create table if not exists public.live_refresh_requests (
  id            uuid primary key default gen_random_uuid(),
  market        text not null check (market in ('DE', 'FR')),
  bereich       text not null check (bereich in ('jetzt_live', 'events')),
  requested_at  timestamptz not null default now(),
  requested_by  uuid,
  status        text not null default 'offen'
                check (status in ('offen', 'laeuft', 'erledigt', 'abgelehnt', 'verfallen')),
  reason        text check (reason is null or reason ~ '^[a-z0-9_]{1,40}$'),
  started_at    timestamptz,
  finished_at   timestamptz
);

-- hoechstens ein offener oder laufender Auftrag je Markt und Bereich
create unique index if not exists live_refresh_requests_offen
  on public.live_refresh_requests (market, bereich)
  where status in ('offen', 'laeuft');

create index if not exists live_refresh_requests_neueste
  on public.live_refresh_requests (market, bereich, requested_at desc);

alter table public.live_refresh_requests enable row level security;
revoke all on table public.live_refresh_requests from public, anon, authenticated;
grant select, insert, update on table public.live_refresh_requests to service_role;

-- Auftrag anlegen (Admin). Liegt schon ein offener/laufender Auftrag vor, kommt dessen id zurueck.
-- Rueckgabe: {"ok": true, "id": ..., "status": ..., "requested_at": ..., "vorhanden": bool}
create or replace function public.live_request_refresh(p_market text, p_bereich text default 'jetzt_live')
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_row public.live_refresh_requests;
begin
  if not public.portal_is_allowed_admin() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_market is null or p_market not in ('DE', 'FR') then
    raise exception 'bad_market' using errcode = '22023';
  end if;
  if p_bereich is null or p_bereich not in ('jetzt_live', 'events') then
    raise exception 'bad_bereich' using errcode = '22023';
  end if;

  -- alte offene/laufende Auftraege dieses Markts und Bereichs verfallen lassen (10 Min.)
  update public.live_refresh_requests
     set status = 'verfallen', finished_at = now()
   where market = p_market and bereich = p_bereich
     and status in ('offen', 'laeuft')
     and requested_at < now() - interval '10 minutes';

  select * into v_row from public.live_refresh_requests
   where market = p_market and bereich = p_bereich and status in ('offen', 'laeuft')
   limit 1;
  if found then
    return jsonb_build_object('ok', true, 'id', v_row.id, 'status', v_row.status,
                              'requested_at', v_row.requested_at, 'vorhanden', true);
  end if;

  insert into public.live_refresh_requests (market, bereich, requested_by)
  values (p_market, p_bereich, auth.uid())
  on conflict do nothing
  returning * into v_row;

  if not found then
    -- gleichzeitiger zweiter Klick: den Auftrag des ersten zurueckgeben
    select * into v_row from public.live_refresh_requests
     where market = p_market and bereich = p_bereich and status in ('offen', 'laeuft')
     limit 1;
    return jsonb_build_object('ok', true, 'id', v_row.id, 'status', v_row.status,
                              'requested_at', v_row.requested_at, 'vorhanden', true);
  end if;

  return jsonb_build_object('ok', true, 'id', v_row.id, 'status', v_row.status,
                            'requested_at', v_row.requested_at, 'vorhanden', false);
end;
$$;

-- Letzter Auftrag je Markt und Bereich (Admin, fuer die Anzeige "wird aktualisiert ...").
-- Keine Angabe, wer ihn gestellt hat.
-- p_id: Status genau dieses Auftrags (Codex-P2: ein neuerer Auftrag verdeckt sonst die Quittung)
create or replace function public.live_refresh_status(p_market text, p_bereich text default 'jetzt_live', p_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_row public.live_refresh_requests;
begin
  if not public.portal_is_allowed_admin() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  select * into v_row from public.live_refresh_requests
   where market = p_market and bereich = p_bereich and (p_id is null or id = p_id)
   order by requested_at desc limit 1;
  if not found then
    return jsonb_build_object('ok', true, 'id', null);
  end if;
  return jsonb_build_object('ok', true, 'id', v_row.id,
    -- offener Auftrag aelter als 10 Min. gilt in der Anzeige als verfallen
    'status', case when v_row.status in ('offen', 'laeuft') and v_row.requested_at < now() - interval '10 minutes'
                   then 'verfallen' else v_row.status end,
    'reason', v_row.reason, 'requested_at', v_row.requested_at,
    'started_at', v_row.started_at, 'finished_at', v_row.finished_at);
end;
$$;

revoke execute on function public.live_request_refresh(text, text) from public, anon;
revoke execute on function public.live_refresh_status(text, text, uuid) from public, anon;
grant execute on function public.live_request_refresh(text, text) to authenticated, service_role;
grant execute on function public.live_refresh_status(text, text, uuid) to authenticated, service_role;
