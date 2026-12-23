-- Rueckweg 0087: live_check_attempt() wieder mit 10-Min.-Blockfenster (Stand 0085).
-- App-Konstante BLOCK_GAP_MS bleibt dabei unschaedlich: die Datenbank sperrt dann einfach frueher.

create or replace function public.live_check_attempt(
  p_market text,
  p_room_id text,
  p_creator_id text,
  p_old timestamptz,
  p_kind text,
  p_hour_cap integer,
  p_block integer
) returns text
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_now timestamptz := now();
  v_hour integer;
  v_block integer;
  v_rows integer;
begin
  if p_market is null or p_market not in ('DE', 'FR') then return 'bad_request'; end if;
  if p_kind is null or p_kind not in ('neu', 'zyklus', 'alarm', 'unbeantwortet') then return 'bad_request'; end if;
  if p_room_id is null or p_creator_id is null or length(p_room_id) not between 1 and 64
     or length(p_creator_id) not between 1 and 200 then return 'bad_request'; end if;
  if p_hour_cap is null or p_block is null or p_hour_cap < 0 or p_block < 0 then return 'bad_request'; end if;
  if p_kind = 'neu' and p_old is not null then return 'bad_request'; end if;
  if p_kind <> 'neu' and p_old is null then return 'bad_request'; end if;

  -- eine Sperre je Markt: Zaehlen und Setzen sind damit auch bei parallelen Syncs atomar
  perform pg_advisory_xact_lock(hashtext('live_check_attempt:' || p_market));

  -- Zaehler brauchen 1 Stunde; der Nachweis der EINMALIGEN Wiederholung bleibt 30 Tage (Codex-P2)
  delete from public.live_check_attempts
   where (kind <> 'unbeantwortet' and attempted_at < v_now - interval '2 days')
      or (kind = 'unbeantwortet' and attempted_at < v_now - interval '30 days');

  select count(*) into v_hour from public.live_check_attempts
   where market = p_market and attempted_at > v_now - interval '1 hour';
  if v_hour >= p_hour_cap then return 'budget'; end if;

  select count(*) into v_block from public.live_check_attempts
   where market = p_market and attempted_at > v_now - interval '10 minutes';
  if v_block >= p_block then return 'block'; end if;

  if p_kind = 'unbeantwortet' and exists (
    select 1 from public.live_check_attempts
     where market = p_market and room_id = p_room_id and creator_id = p_creator_id and kind = 'unbeantwortet'
  ) then return 'retry_used'; end if;

  update public.live_rooms
     set check_requested_at = v_now
   where market = p_market and room_id = p_room_id and creator_id = p_creator_id
     and check_requested_at is not distinct from p_old;
  get diagnostics v_rows = row_count;
  if v_rows <> 1 then return 'stale'; end if;

  insert into public.live_check_attempts (market, room_id, creator_id, kind, attempted_at)
  values (p_market, p_room_id, p_creator_id, p_kind, v_now);
  return 'ok';
end;
$$;

revoke all on function public.live_check_attempt(text, text, text, timestamptz, text, integer, integer) from public;
revoke all on function public.live_check_attempt(text, text, text, timestamptz, text, integer, integer) from anon, authenticated;
grant execute on function public.live_check_attempt(text, text, text, timestamptz, text, integer, integer) to service_role;
