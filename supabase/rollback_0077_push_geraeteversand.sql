-- Rückweg 0077 (Push-Geräteversand) · Aura/05 20.12.2026
-- Entfernt alles aus 0077 und stellt push_admin_link exakt wie in 0070 wieder her.
-- ACHTUNG: push_device_sends wird gelöscht (nur Versandstatus, keine Antworten der Creator; Antworten liegen in push_plan_slots).
begin;
drop function if exists public.push_device_plan(text, date);
drop function if exists public.push_admin_device_resolve(uuid, text, text);
drop function if exists public.push_device_mark(uuid, text, text, text);
drop function if exists public.push_device_issue(uuid, text, text, integer);
drop function if exists public.push_device_claim(uuid, text, text, text);
drop function if exists public.push__device_ok(uuid, text);
create or replace function public.push_admin_link(
  p_campaign_id uuid, p_creator_id text, p_token_hash text, p_expected_revision integer default null
) returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare r public.push_recipients%rowtype;
begin
  if public.portal_is_allowed_admin() is not true then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then return jsonb_build_object('ok', false, 'reason', 'bad_request'); end if;
  select * into r from public.push_recipients where campaign_id = p_campaign_id and creator_id = p_creator_id for update;
  if not found or r.eligible is not true then return jsonb_build_object('ok', false, 'reason', 'not_eligible'); end if;
  if exists (select 1 from public.push_plan_slots where campaign_id = p_campaign_id and creator_id = p_creator_id) then
    return jsonb_build_object('ok', false, 'reason', 'already_submitted');
  end if;
  if r.token_hash is not null and p_expected_revision is distinct from r.link_revision then
    return jsonb_build_object('ok', false, 'reason', 'stale_revision', 'revision', r.link_revision);
  end if;
  update public.push_recipients
     set token_hash = p_token_hash, link_created_at = public.push_clock(), link_revoked_at = null,
         link_revision = r.link_revision + 1
   where campaign_id = p_campaign_id and creator_id = p_creator_id;
  return jsonb_build_object('ok', true, 'revision', r.link_revision + 1);
end $$;
drop table if exists public.push_device_sends;
commit;
