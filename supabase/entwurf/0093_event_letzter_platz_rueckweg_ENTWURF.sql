-- ENTWURF 0093 (Nummer vergeben durch 00 am 25.12.). NICHT EINGESPIELT, Einspielen nur nach Nesips direktem Ja.
-- Entfernt nur die Platzprüfung. Bestehende Anmeldungen bleiben erhalten.
drop trigger if exists event_reduced_capacity on public.events;
drop function if exists public.event_check_reduced_capacity();
drop trigger if exists event_signup_capacity on public.event_signups;
drop function if exists public.event_signup_check_capacity();
