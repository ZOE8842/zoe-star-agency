-- Rueckweg 0084 · stellt die Funktionen in der Fassung aus 0076 wieder her (Verfall 10 Min. fuer beide Zustaende).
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
