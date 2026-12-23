-- 0087 · Agent 00, 23.12.2026, Freigabe Oberchat (C10 Block 30, 6 je Stunde = 180/h).
--
-- Ersetzt NUR live_check_attempt() aus 0085: Blockfenster 9 statt 10 Minuten. Tabelle,
-- Rechte, Sperre je Markt, Stundenbudget, 'unbeantwortet' einmal je Raum und 'stale'
-- bleiben unveraendert. Rueckweg: supabase/rueckweg/0087_rueckweg.sql (wieder 10 Min.).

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

  -- 0087 (C10, Freigabe Oberchat 23.12.): Blockfenster 9 statt 10 Min. Bei Feed-POSTs im
  -- 5-Min.-Takt fiel der naechste Block sonst um Sekunden in das alte Fenster (Takt 15 Min.,
  -- ca. 120/h statt 180/h). Das Stundenbudget (p_hour_cap) begrenzt weiter auf 180.
  select count(*) into v_block from public.live_check_attempts
   where market = p_market and attempted_at > v_now - interval '9 minutes';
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
