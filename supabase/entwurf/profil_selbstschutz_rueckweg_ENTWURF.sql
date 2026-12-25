-- Vor einer Rückkehr zur alten Onboarding-Aktion. Keine Profilwerte ändern.
begin;
drop trigger if exists zoe_profil_selbstschutz on public.profiles;
drop function if exists public.zoe_profil_selbstschutz();
commit;
