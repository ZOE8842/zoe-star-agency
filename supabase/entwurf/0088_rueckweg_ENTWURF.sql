-- Rückweg zu 0088 ENTWURF v6.8 (live_take_orders, einheitlicher Weg). NUR ENTWURF.
-- v6.8: live_ist_kandidat wird NICHT gelöscht (gemeinsame Regel mit 0089, Reihenfolge der Rückwege beliebig).
-- 0088 ändert keine bestehende Funktion oder Tabelle (live_decide, live_request_check, live_check_attempt,
-- live_eligibility_checks, live_rooms bleiben unverändert), deshalb genügt das Entfernen der neuen Objekte.
-- Bereits über live_take_finish gesetzte Reservierungen (live_decisions state='green') bleiben bestehen und sind
-- normale Reservierungen. Über live_check_attempt gesetzte Anforderungen und Protokollzeilen bleiben ebenfalls
-- (sie sind normale Anforderungen des Prüfdienstes). VORHER die App zurückrollen (sie ruft live_take_* auf);
-- offene Aufträge werden beim Rückweg ohne Meldung gelöscht.
begin;
drop function if exists public.live_take_cancel(bigint);
drop function if exists public.live_take_finish(bigint);
drop function if exists public.live_take_click(text, text, text, bigint, integer);
drop function if exists public.live_take_anfordern(text, text, text);
drop function if exists public.live_take_halten(text, text, text, timestamptz, timestamptz);
drop function if exists public.live_take_erneuern_ab();
drop function if exists public.live_take_regel_aktiv();
drop function if exists public.live_take_norm_md5(text);
-- v6.8 (REGEL-0646): public.live_ist_kandidat bleibt bewusst bestehen (gemeinsam mit 0089, gesperrt), kein drop.
drop function if exists public.live_take_tot_ab();
drop function if exists public.live_take_belege(text, text, text, timestamptz);
drop function if exists public.live_take_beantwortet(text, text, text, timestamptz, timestamptz);
drop function if exists public.live_take_close(bigint, text, text);
drop function if exists public.live_take_block_budget();
drop function if exists public.live_take_stunden_budget();
drop function if exists public.live_take_versuch_abstand();
drop function if exists public.live_take_anforder_abstand();
drop function if exists public.live_take_live_rule();
drop function if exists public.live_take_klick_frist();
drop function if exists public.live_take_beleg_frist();
drop function if exists public.live_take_frist();
-- Altobjekte aus v5, falls ein früherer Entwurf eingespielt worden wäre (idempotent)
drop function if exists public.live_take_report(bigint, text, timestamptz, text, text, text);
drop function if exists public.live_take_open(text);
drop table if exists public.live_take_results;
drop table if exists public.live_take_orders;
notify pgrst, 'reload schema';
commit;
