-- ENTWURF 0097 (Nummer vergeben durch 00 am 25.12.). NICHT EINGESPIELT, Einspielen nur nach Nesips direktem Ja.
-- Keine Änderung an gespeicherten Match-Anfragen.
drop trigger if exists match_request_limit on public.match_requests;
drop function if exists public.match_request_check_limit();
