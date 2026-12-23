-- Rückweg zu 0088 ENTWURF v5 (live_take_orders). NUR ENTWURF.
-- 0088 ändert keine bestehende Funktion oder Tabelle (live_decide, live_request_check, live_check_attempt,
-- live_eligibility_checks bleiben unverändert), deshalb genügt das Entfernen der neuen Objekte.
-- Bereits über live_take_finish gesetzte Reservierungen (live_decisions state='green') bleiben bestehen und sind
-- normale Reservierungen (Rückgabe wie bisher). VORHER die App zurückrollen (sie ruft live_take_* auf);
-- offene Aufträge werden beim Rückweg ohne Meldung gelöscht. Manuelle Prüfergebnisse (live_take_results) werden mit entfernt.
begin;
drop function if exists public.live_take_report(bigint, text, timestamptz, text, text, text);
drop function if exists public.live_take_open(text);
drop function if exists public.live_take_cancel(bigint);
drop function if exists public.live_take_finish(bigint);
drop function if exists public.live_take_click(text, text, text, bigint, integer);
drop function if exists public.live_take_close(bigint, text, text);
drop function if exists public.live_take_live_rule();
drop function if exists public.live_take_klick_frist();
drop function if exists public.live_take_beleg_frist();
drop function if exists public.live_take_frist();
drop table if exists public.live_take_results;
drop table if exists public.live_take_orders;
notify pgrst, 'reload schema';
commit;
