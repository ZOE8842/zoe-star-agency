-- ENTWURF 0094 (Nummer vergeben durch 00 am 25.12.). NICHT EINGESPIELT, Einspielen nur nach Nesips direktem Ja.
-- Unnummerierte Vorlage für 00. Anlegen und Wiederöffnen teilen sich das
-- bestehende Limit aus openReviews(). Keine Änderung bestehender Aufträge.
create or replace function public.content_review_check_limit()
returns trigger language plpgsql volatile security definer
set search_path = pg_catalog
as $$
declare
  active_states constant text[] := array['submitted','queued','processing','in_review'];
begin
  if not (new.status = any(active_states)) then return null; end if;
  if tg_op = 'UPDATE' then
    if old.profile_id = new.profile_id and old.status = any(active_states) then
      return null; -- Der Wechsel innerhalb der Warteschlange bleibt möglich.
    end if;
  end if;
  -- Die Zählung nach der Sperre muss die letzte bestätigte Einreichung sehen.
  if current_setting('transaction_isolation') not in ('read committed','read uncommitted') then
    raise exception using errcode = 'ZCR02', message = 'content_limit_requires_read_committed';
  end if;
  perform 1 from public.profiles p where p.id = new.profile_id for no key update;
  -- AFTER schließt den eigenen Eintrag ein. Bei Ablehnung wird er zurückgerollt.
  if (select count(*) from public.content_reviews r
      where r.profile_id = new.profile_id and r.status = any(active_states)) > 5 then
    raise exception using errcode = 'ZCR01', message = 'content_limit_reached';
  end if;
  return null;
end;
$$;
revoke all on function public.content_review_check_limit() from public, anon, authenticated;
drop trigger if exists content_review_limit on public.content_reviews;
create trigger content_review_limit
after insert or update of profile_id,status on public.content_reviews
for each row execute function public.content_review_check_limit();
