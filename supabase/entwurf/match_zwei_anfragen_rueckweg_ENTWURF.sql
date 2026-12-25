-- Keine Änderung an gespeicherten Match-Anfragen.
drop trigger if exists match_request_limit on public.match_requests;
drop function if exists public.match_request_check_limit();
