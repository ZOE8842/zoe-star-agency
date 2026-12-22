-- 0082 RÜCKWEG · entfernt den Schulungs-Sendeweg vollständig (Agent 07, 22.12.2026)
-- Achtung: Protokoll geht mit verloren. Vorher bei Bedarf sichern:
--   select * from public.academy_send_orders; select * from public.academy_send_log;
drop function if exists public.academy_send_request(jsonb, text);
drop function if exists public.academy_send_cancel(bigint);
drop function if exists public.academy_send_release(bigint, text);
drop function if exists public.academy_send_claim();
drop function if exists public.academy_send_finish(bigint, text, text, text);
drop function if exists public.academy_send_stop(text);
drop table if exists public.academy_send_log;
drop table if exists public.academy_send_orders;
notify pgrst, 'reload schema';
