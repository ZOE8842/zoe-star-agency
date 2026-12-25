-- ENTWURF 0096 (Nummer vergeben durch 00 am 25.12.). NICHT EINGESPIELT, Einspielen nur nach Nesips direktem Ja.
-- Vor einer Rückkehr zur alten Onboarding-Aktion. Keine Profilwerte ändern.
begin;
drop trigger if exists zoe_profil_selbstschutz on public.profiles;
drop function if exists public.zoe_profil_selbstschutz();
commit;
