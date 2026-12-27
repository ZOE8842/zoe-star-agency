-- Entwurf für 00. Nur den bekannten Funktionsstand ersetzen und Rechte beibehalten.
begin;
do $guard$
begin
  if not exists (
    select 1 from pg_proc where oid = 'public.live_request_check(text,text)'::regprocedure
    and prosecdef and md5(replace(prosrc, chr(13), '')) = 'f01c028e57d4354f287a982cfd097df0'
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
  v_at timestamptz;
begin
  if not public.portal_is_allowed_admin() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  update public.live_rooms
     set check_requested_at = case
           when check_requested_at is null or check_requested_at < now() - interval '5 minutes'
           then now() else check_requested_at end,
         updated_at = now()
   where market = p_market and room_id = p_room_id and creator_id is not null
  returning check_requested_at into v_at;
  return v_at;
end;
$$;
commit;
