-- ENTWURF 0097 (Nummer vergeben durch 00 am 25.12.). NICHT EINGESPIELT, Einspielen nur nach Nesips direktem Ja.
-- Unnummerierte Vorlage für 00. Anlegen und Wiederöffnen teilen sich das
-- bestehende Limit aus openMatches(). Keine Änderung bestehender Aufträge.
create or replace function public.match_request_check_limit()
returns trigger language plpgsql volatile security definer
set search_path = pg_catalog
as $$
declare
  active_states constant text[] := array['requested','in_review','partner_found'];
begin
  if not (new.status = any(active_states)) then return null; end if;
  if tg_op = 'UPDATE' then
    if old.profile_id = new.profile_id and old.status = any(active_states) then
      return null; -- Der Wechsel innerhalb der Warteschlange bleibt möglich.
    end if;
  end if;
  -- Die Zählung nach der Sperre muss die letzte bestätigte Einreichung sehen.
  if current_setting('transaction_isolation') not in ('read committed','read uncommitted') then
    raise exception using errcode = 'ZMR02', message = 'match_limit_requires_read_committed';
  end if;
  perform 1 from public.profiles p where p.id = new.profile_id for no key update;
  -- AFTER schließt den eigenen Eintrag ein. Bei Ablehnung wird er zurückgerollt.
  if (select count(*) from public.match_requests r
      where r.profile_id = new.profile_id and r.status = any(active_states)) > 2 then
    raise exception using errcode = 'ZMR01', message = 'match_limit_reached';
  end if;
  return null;
end;
$$;
revoke all on function public.match_request_check_limit() from public, anon, authenticated;
drop trigger if exists match_request_limit on public.match_requests;
create trigger match_request_limit
after insert or update of profile_id,status on public.match_requests
for each row execute function public.match_request_check_limit();
