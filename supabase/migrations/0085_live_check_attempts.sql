-- 0085 · Hotfix 7.1.8 (Agent 00, 23.12.2026, Freigabe Oberchat): Versuchsprotokoll fuer Pruefauftraege.
--
-- Zweck: Jeder Pruefauftrag (Erstauftrag, Erneuerung, Alarm-Nachpruefung, Wiederholung eines
-- unbeantworteten Auftrags) wird als eigene Zeile gezaehlt. Damit ist das Stundenbudget (C10: Block 30,
-- 6 je Stunde = 180) EXAKT, auch wenn live_rooms.check_requested_at ueberschrieben wird, und ein
-- unbeantworteter Auftrag darf nach 15 Min. genau EINMAL je Raum neu gestellt werden.
--
-- live_check_attempt() setzt Auftrag und Protokollzeile in EINER Transaktion unter einer Sperre je Markt:
--   * Stundenbudget und 10-Min.-Block werden in der Datenbank geprueft (auch bei parallelen Syncs),
--   * check_requested_at wird nur gegen den gelesenen alten Wert gesetzt (sonst 'stale'),
--   * 'unbeantwortet' hoechstens einmal je Markt+Raum+Creator ('retry_used').
-- Schreiben nur ueber die Funktion (service_role), Lesen service_role. Keine Rechte fuer anon/authenticated.
-- Protokoll 2 Tage, Nachweis 'unbeantwortet' 30 Tage.

create table if not exists public.live_check_attempts (
  id bigserial primary key,
  market text not null check (market in ('DE', 'FR')),
  room_id text not null check (length(room_id) between 1 and 64),
  creator_id text not null check (length(creator_id) between 1 and 200),
  kind text not null check (kind in ('neu', 'zyklus', 'alarm', 'unbeantwortet')),
  attempted_at timestamptz not null default now()
);

create index if not exists live_check_attempts_market_time on public.live_check_attempts (market, attempted_at desc);
create index if not exists live_check_attempts_room_kind on public.live_check_attempts (market, room_id, creator_id, kind);

alter table public.live_check_attempts enable row level security;
revoke all on table public.live_check_attempts from public;
revoke all on table public.live_check_attempts from anon, authenticated;
revoke all on sequence public.live_check_attempts_id_seq from public;
revoke all on sequence public.live_check_attempts_id_seq from anon, authenticated;
-- Codex-P2: der Sync liest die Zaehler mit service_role (Schreiben nur ueber live_check_attempt)
grant select on table public.live_check_attempts to service_role;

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

comment on table public.live_check_attempts is
  'Hotfix 7.1.8: Versuchsprotokoll der Pruefauftraege (exaktes Budget C10, einmalige Wiederholung unbeantworteter Auftraege). 2 Tage.';
