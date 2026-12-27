-- Entwurf für 00. Nur den bekannten Funktionsstand ersetzen und Rechte beibehalten.
begin;
do $guard$
begin
  if not exists (
    select 1 from pg_proc where oid = 'public.live_request_check(text,text)'::regprocedure
    and prosecdef and md5(replace(prosrc, chr(13), '')) = 'b0fcc9b53484422b5d252aacde5553b9'
  ) then raise exception '0105: unerwarteter Stand der manuellen Prüfung'; end if;
end
$guard$;
create or replace function public.live_request_check(p_market text, p_room_id text)
returns timestamptz
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_id text;
  v_old timestamptz;
  v_result text;
  v_hour integer;
  v_block integer;
begin
  if public.portal_is_allowed_admin() is not true then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_market is null or p_market not in ('DE','FR') or p_room_id is null then
    return null;
  end if;

  -- Gleiche Reihenfolge wie bei der automatischen Vergabe. Den Raum erst
  -- nach der Marktsperre lesen, damit ein zweiter Klick keinen Platz verbraucht.
  perform pg_advisory_xact_lock(hashtext('live_check_attempt:' || p_market));
  select creator_id, check_requested_at into v_id, v_old
    from public.live_rooms where market=p_market and room_id=p_room_id;
  if not found or v_id is null then return null; end if;
  if v_old >= now() - interval '5 minutes' then return v_old; end if;

  -- Bei einer Erneuerung die letzte belegte Anforderung vor dem
  -- Überschreiben erhalten. Nur die betroffene Zeile, nur im laufenden
  -- Stundenfenster. Bestehende Einträge bleiben unverändert. 'zyklus'
  -- bezeichnet hier den übernommenen Vorgänger der manuellen Erneuerung.
  -- Schlägt die neue Vergabe fehl, rollt der ganze Aufruf zurück.
  if v_old > now() - interval '1 hour' and not exists (
      select 1 from public.live_check_attempts a
       where a.market=p_market and a.creator_id=v_id and a.room_id=p_room_id
         and a.attempted_at=v_old
  ) then
    insert into public.live_check_attempts(market,room_id,creator_id,kind,attempted_at)
      values (p_market,p_room_id,v_id,'zyklus',v_old);
  end if;

  -- Ältere, noch sichtbare Aufträge ohne Protokoll während des Übergangs
  -- ebenfalls zählen. Den oben übernommenen Vorgänger nicht doppelt zählen.
  select count(*), count(*) filter (where r.check_requested_at > now() - interval '9 minutes')
    into v_hour,v_block
    from public.live_rooms r
   where r.market=p_market and r.check_requested_at > now() - interval '1 hour'
     and not exists (select 1 from public.live_check_attempts a
       where a.market=r.market and a.room_id=r.room_id and a.creator_id=r.creator_id
         and a.attempted_at=r.check_requested_at);

  v_result := public.live_check_attempt(p_market,p_room_id,v_id,v_old,
    case when v_old is null then 'neu' else 'zyklus' end,
    greatest(0,180-v_hour),greatest(0,30-v_block));
  if v_result='ok' then return now(); end if;
  if v_result='block' then raise exception 'check_block_full'; end if;
  if v_result='budget' then raise exception 'check_hour_full'; end if;
  raise exception 'check_request_changed';
end;
$$;
commit;
