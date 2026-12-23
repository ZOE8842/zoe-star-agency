-- Rückweg 0086 (Push-Versandaufträge) · Aura/05 23.12.2026
-- Entfernt alles aus 0086 und stellt push_device_plan exakt wie in 0077 wieder her (inkl. Rechte).
-- ACHTUNG: push_send_orders und push_send_log werden gelöscht (nur Aufträge/Protokoll, keine Antworten der Creator;
-- Antworten liegen in push_plan_slots, der Geräteversandstand in push_device_sends bleibt).
-- Vorher sicherstellen, dass am Haupt-PC kein Worker läuft (kein Auftrag im Status 'laeuft').
begin;
drop function if exists public.push_send_device_mark(bigint, uuid, text, text);
drop function if exists public.push_send_device_issue(bigint, uuid, text, integer);
drop function if exists public.push_send_device_claim(bigint, uuid, text, text);
drop function if exists public.push__send_order(bigint, uuid);
drop table if exists public.push_send_settings;
drop function if exists public.push_send_stand(date);
drop function if exists public.push_send_cancel(bigint);
drop function if exists public.push_send_finish(bigint, uuid, text, text);
drop function if exists public.push_send_heartbeat(bigint, uuid);
drop function if exists public.push_send_claim();
drop function if exists public.push_send_request(date, text[], text);
drop function if exists public.push_send_request(uuid, date, text[], text);
drop function if exists public.push_send_admin_ok(uuid);
drop table if exists public.push_send_log;
drop table if exists public.push_send_orders;
create or replace function public.push_device_plan(p_market text, p_week_start date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c public.push_campaigns%rowtype;
begin
  select * into c from public.push_campaigns where market = p_market and week_start = p_week_start;
  if not found then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  return jsonb_build_object('ok', true, 'campaign_id', c.id, 'deadline', c.deadline, 'roster_complete', c.roster_complete,
    'roster_synced_at', c.roster_synced_at, 'rows', coalesce((
      select jsonb_agg(jsonb_build_object('creator_id', r.creator_id, 'handle', r.handle, 'language', r.language,
               'eligible', r.eligible, 'origin', r.origin, 'link_revision', r.link_revision,
               'submitted', exists (select 1 from public.push_plan_slots s where s.campaign_id = c.id and s.creator_id = r.creator_id),
               'device_status', d.status, 'attempt', d.attempt) order by r.handle)
        from public.push_recipients r
        left join public.push_device_sends d on d.campaign_id = r.campaign_id and d.creator_id = r.creator_id
       where r.campaign_id = c.id), '[]'::jsonb));
end $$;
revoke all on function public.push_device_plan(text, date) from public, anon, authenticated;
grant execute on function public.push_device_plan(text, date) to service_role;
-- Rechte der 0077-Gerätefunktionen wie in 0077 wiederherstellen (0086 hatte sie service_role entzogen)
grant execute on function public.push_device_claim(uuid, text, text, text) to service_role;
grant execute on function public.push_device_issue(uuid, text, text, integer) to service_role;
grant execute on function public.push_device_mark(uuid, text, text, text) to service_role;
-- Schreibrechte von service_role auf die 0070/0077-Tabellen wie vor 0086 (Supabase-Standard)
grant insert, update, delete, truncate on public.push_campaigns, public.push_recipients, public.push_plan_slots,
  public.push_plan_log, public.push_device_sends to service_role;
commit;
