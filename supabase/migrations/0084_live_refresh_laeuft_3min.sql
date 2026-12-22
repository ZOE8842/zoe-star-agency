-- 0084 · Aktualisieren-Knopf: haengende Laeufe schneller freigeben (Freigabe Oberchat 22.12.2026, Agent 00)
--
-- Befund 22.12. (Produktion): Ein Auftrag stand nach der Annahme durch den Haupt-PC 10 Min. auf
-- "laeuft", ohne Quittung. Weil je Markt und Bereich nur EIN offener Auftrag erlaubt ist, bekam die App
-- in dieser Zeit bei jedem 2-Min.-Takt dieselbe haengende Auftrags-ID, es entstand keine neue Messung.
-- Aenderung: Ein laufender Auftrag ohne Quittung verfaellt 3 Min. nach dem Start (offene weiter nach
-- 10 Min.). Nur die beiden Funktionen aus 0076 werden kompatibel ersetzt (gleiche Signaturen, gleiche
-- Rechte), keine Tabelle geaendert. Die Quittung des Haupt-PCs nimmt verfallene Auftraege nicht an.
-- Rueckweg: supabase/rueckweg/0084_rueckweg.sql (stellt die 0076-Fassungen wieder her)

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

  -- 0084: offene Auftraege verfallen nach 10 Min., laufende (vom Haupt-PC angenommen, aber nicht
  -- quittiert) schon 3 Min. nach dem Start. Ein haengender Lauf blockiert die App so hoechstens 3 Min.
  update public.live_refresh_requests
     set status = 'verfallen', finished_at = now(), reason = coalesce(reason, case when status = 'laeuft' then 'laeuft_ohne_quittung' end)
   where market = p_market and bereich = p_bereich
     and ((status = 'offen' and requested_at < now() - interval '10 minutes')
       or (status = 'laeuft' and coalesce(started_at, requested_at) < now() - interval '3 minutes'));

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
    -- 0084: offen > 10 Min. bzw. laufend > 3 Min. ohne Quittung gilt in der Anzeige als verfallen
    'status', case when (v_row.status = 'offen' and v_row.requested_at < now() - interval '10 minutes')
                     or (v_row.status = 'laeuft' and coalesce(v_row.started_at, v_row.requested_at) < now() - interval '3 minutes')
                   then 'verfallen' else v_row.status end,
    'reason', v_row.reason, 'requested_at', v_row.requested_at,
    'started_at', v_row.started_at, 'finished_at', v_row.finished_at);
end;
$$;

revoke execute on function public.live_request_refresh(text, text) from public, anon;
revoke execute on function public.live_refresh_status(text, text, uuid) from public, anon;
grant execute on function public.live_request_refresh(text, text) to authenticated, service_role;
grant execute on function public.live_refresh_status(text, text, uuid) to authenticated, service_role;
