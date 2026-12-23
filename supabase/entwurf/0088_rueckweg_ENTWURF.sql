-- Rückweg zu 0088 ENTWURF (live_take_orders). NUR ENTWURF.
-- 0088 ändert keine bestehende Funktion (live_decide, live_request_check, live_check_attempt bleiben unverändert),
-- deshalb genügt das Entfernen der neuen Objekte. Bereits über live_take_finish gesetzte Reservierungen
-- (live_decisions state='green') bleiben bestehen und sind normale Reservierungen (Rückgabe wie bisher).
-- Manuelle Prüfergebnisse bleiben als Zeilen in live_eligibility_checks erhalten, nur ohne Auftragsbezug.
begin;
drop function if exists public.live_take_report(bigint, text, timestamptz, text, text, text);
drop function if exists public.live_take_open(text);
drop function if exists public.live_take_cancel(bigint);
drop function if exists public.live_take_finish(bigint);
drop function if exists public.live_take_click(text, text, text, bigint, integer);
drop function if exists public.live_take_close(bigint, text, text);
drop function if exists public.live_take_frist();
drop index if exists public.live_eligibility_checks_take_once;
alter table public.live_eligibility_checks drop column if exists take_order_id;
drop table if exists public.live_take_orders;
commit;
