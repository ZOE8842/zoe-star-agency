-- ENTWURF 0098 (Nummer vergeben durch 00 am 25.12.). NICHT EINGESPIELT, Einspielen nur nach Nesips direktem Ja.
-- Unnummerierter Entwurf. Vor der zugehörigen Serveraktion bereitstellen.
-- Nur der Server nach requireAdmin() darf den angemeldeten Akteur übergeben.
-- Weder automatische Anlage noch Ausschluss bisheriger Mitglieder.
begin;
create or replace function public.event_chat_atomar(
  p_event uuid, p_admin uuid, p_erwarteter_chat uuid
) returns jsonb
language plpgsql volatile security invoker set search_path = pg_catalog
as $$
declare
  chat uuid;
  owner_id uuid;
  event_title text;
  targets uuid[];
  added integer;
begin
  -- Dieselbe Veranstaltung nur einmal verknüpfen. Der zweite Aufruf
  -- vergleicht nach dem Warten die aktuelle Zuordnung mit der Anzeige.
  select e.chat_conversation_id, e.title into chat, event_title
    from public.events e where e.id = p_event for no key update;
  if not found or chat is distinct from p_erwarteter_chat then
    return jsonb_build_object('status','conflict');
  end if;
  perform 1 from public.profiles p where p.id = p_admin
    and p.role = 'admin' and p.status = 'active' for share;
  if not found then raise insufficient_privilege; end if;

  if chat is null then
    owner_id := p_admin;
    insert into public.conversations(type,title,created_by)
      values ('group',left('Event · ' || event_title,120),owner_id)
      returning id into strict chat;
    update public.events set chat_conversation_id = chat
      where id = p_event and chat_conversation_id is null;
    if not found then raise exception 'event_link_failed'; end if;
  else
    select c.created_by into owner_id from public.conversations c
      where c.id = chat and c.type = 'group' for no key update;
    if not found then return jsonb_build_object('status','conflict'); end if;
  end if;

  -- Ein gemeinsamer Stand für beide Quellen, ohne REST-Seitengrenze.
  -- Bestehende Rollen und Lesezeiten bleiben beim Abgleich unverändert.
  with staff as (
    select p.id from public.profiles p
      where p.role in ('admin','manager') and p.status = 'active'
      order by p.id for share
  ), signed_up as (
    select s.creator_id as id from public.event_signups s
      where s.event_id = p_event and s.status = 'confirmed'
      order by s.creator_id for share
  )
  select array_agg(t.id order by t.id) into targets
    from (select id from staff union select id from signed_up) t;
  if targets is null or not (p_admin = any(targets)) then
    raise exception 'event_team_missing';
  end if;
  insert into public.conversation_members(conversation_id,profile_id,role)
    select chat, t.id, case when t.id = owner_id then 'owner' else 'member' end
      from unnest(targets) t(id) order by t.id
    on conflict (conversation_id,profile_id) do nothing;
  get diagnostics added = row_count;

  if not exists (select 1 from public.events e where e.id = p_event and e.chat_conversation_id = chat)
     or (select count(*) from public.conversation_members m
         where m.conversation_id = chat and m.profile_id = any(targets)) <> cardinality(targets)
     or (p_erwarteter_chat is null and added <> cardinality(targets)) then
    raise exception 'event_chat_incomplete';
  end if;
  return jsonb_build_object('status','ok','event_id',p_event,
    'conversation_id',chat,'added',added,'created',p_erwarteter_chat is null);
end;
$$;
revoke all on function public.event_chat_atomar(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.event_chat_atomar(uuid,uuid,uuid) to service_role;
notify pgrst, 'reload schema';
commit;
