-- Entfernt nur die Platzprüfung. Bestehende Anmeldungen bleiben erhalten.
drop trigger if exists event_signup_capacity on public.event_signups;
drop function if exists public.event_signup_check_capacity();
