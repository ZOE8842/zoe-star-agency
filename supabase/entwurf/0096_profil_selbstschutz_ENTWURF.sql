-- ENTWURF 0096 (Nummer vergeben durch 00 am 25.12.). NICHT EINGESPIELT, Einspielen nur nach Nesips direktem Ja.
-- Lokaler Entwurf. 0001, 0002, 0008 und vorhandene Live-Trigger vorab abgleichen.
-- Erst den validierten serverseitigen Onboarding-Abschluss bereitstellen.
begin;
create function public.zoe_profil_selbstschutz() returns trigger
language plpgsql security invoker set search_path = pg_catalog as $$
begin
  -- Bei einer eigenen Änderung stets die bisherige Rolle zugrunde legen.
  if current_user in ('authenticated', 'anon')
     and old.id = auth.uid() and old.role::text <> 'admin'
     and (old.role is distinct from new.role
          or old.status is distinct from new.status
          or old.manager_id is distinct from new.manager_id
          or old.onboarding_completed is distinct from new.onboarding_completed
          or old.onboarding_completed_at is distinct from new.onboarding_completed_at) then
    raise exception 'Profilverwaltung erforderlich' using errcode = '42501';
  end if;
  return null;
end;
$$;
revoke all on function public.zoe_profil_selbstschutz() from public, anon, authenticated;
create trigger zoe_profil_selbstschutz after update on public.profiles
  for each row execute function public.zoe_profil_selbstschutz();
commit;
