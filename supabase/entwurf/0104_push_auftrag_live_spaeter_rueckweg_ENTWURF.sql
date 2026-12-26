-- 0104 push_auftrag_live_spaeter · RÜCKWEG · ENTWURF, nicht eingespielt, Einspielen nur mit Nesips direktem Ja.
-- Stellt den Stand aus 0086 wieder her: push_send_claim wörtlich wie 0086, keine Funktion push_send_requeue_live,
-- kein Teilindex, Protokoll ohne Ereignis 'zurueckgestellt'.
-- Bricht ab (nichts geändert), solange ein 'zurueckgestellt'-Eintrag im Protokoll steht: diese Daten werden NICHT
-- gelöscht oder umgeschrieben. Idempotent, eine Transaktion, lock_timeout 5 s.

begin;
set local lock_timeout = '5s';

do $$
begin
  if to_regclass('public.push_send_log') is not null
     and exists (select 1 from public.push_send_log where event = 'zurueckgestellt') then
    raise exception '0104-Rückweg abgebrochen: Protokoll enthält zurueckgestellt-Einträge (nichts geändert)';
  end if;
  if coalesce((select md5(btrim(regexp_replace(regexp_replace(p.prosrc, E'--[^\r\n]*', '', 'g'), '[[:space:]]+', ' ', 'g'))) from pg_proc p where p.oid = 'public.push_send_claim()'::regprocedure and p.prosecdef), '')
     not in ('92578fd30b6808aca8e3e853ab8dc316', '20664789436df7aab984435f7167f29a') then
    raise exception '0104-Rückweg abgebrochen: push_send_claim weder 0086 noch 0104 (nichts geändert)';
  end if;
end $$;

drop function if exists public.push_send_requeue_live(bigint, uuid, text);
drop index if exists public.push_send_log_einmal_zurueck;

-- push_send_claim wörtlich wie 0086
create or replace function public.push_send_claim()
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.push_send_orders%rowtype; v_token uuid; v_week date; v_grund text;
begin
  perform pg_advisory_xact_lock(860086);
  -- Codex P2: abgestürzter Worker (Lease seit > 5 Min. abgelaufen) blockiert nicht dauerhaft. Der Auftrag wird
  -- "unklar" (keine Wiederholung; Doppelversand bleibt über 0077 gesperrt), die Warteschlange läuft weiter.
  with alt as (
    update public.push_send_orders set status = 'unklar', status_at = now(), lease_token = null, lease_until = null,
           note = 'Haupt-PC ohne Rückmeldung (Lease abgelaufen), Chat am Fold prüfen'
     where status = 'laeuft' and lease_until < now() - interval '5 minutes'
    returning id)
  insert into public.push_send_log (order_id, event, actor, detail) select id, 'unklar', 'haupt-pc', 'Lease abgelaufen' from alt;
  if exists (select 1 from public.push_send_orders where status = 'laeuft') then
    return jsonb_build_object('ok', true, 'order', null, 'reason', 'busy');
  end if;
  loop
    select * into v from public.push_send_orders where status = 'wartet' order by created_at, id limit 1 for update;
    if not found then return jsonb_build_object('ok', true, 'order', null); end if;
    v_grund := public.push__device_ok(v.campaign_id, v.creator_id);
    if v_grund is null then exit; end if;
    update public.push_send_orders set status = 'uebersprungen', status_at = now(), note = 'beim Abholen nicht sendbar: ' || v_grund
     where id = v.id;
    insert into public.push_send_log (order_id, event, actor, detail) values (v.id, 'uebersprungen', 'haupt-pc', v_grund);
  end loop;
  v_token := gen_random_uuid();
  update public.push_send_orders set status = 'laeuft', status_at = now(), lease_token = v_token,
         lease_until = now() + interval '10 minutes' where id = v.id;
  insert into public.push_send_log (order_id, event, actor) values (v.id, 'uebernommen', 'haupt-pc');
  select week_start into v_week from public.push_campaigns where id = v.campaign_id;
  return jsonb_build_object('ok', true, 'order', jsonb_build_object('id', v.id, 'week_start', v_week,
    'creator_id', v.creator_id, 'handle', v.handle, 'token', v_token));
end $$;
revoke all on function public.push_send_claim() from public, anon, authenticated;
grant execute on function public.push_send_claim() to service_role;

alter table public.push_send_log drop constraint if exists push_send_log_event_check;
alter table public.push_send_log add constraint push_send_log_event_check
  check (event in ('bestellt', 'doppelt', 'abgelehnt', 'uebernommen', 'gesendet', 'unklar',
                   'fehler', 'abgebrochen', 'uebersprungen', 'storniert'));

commit;
