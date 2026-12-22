-- 0083 RÜCKWEG · stellt den Stand von 0082 wieder her (Agent 07, 22.12.2026)
-- Schritt 1 (diese Datei): neue Funktionen und Lease-Spalten entfernen. Aufträge und Protokoll bleiben.
-- Schritt 2: danach 0082_academy_send_orders.sql unverändert noch einmal ausführen (mehrfach ausführbar);
--            das legt academy_send_request(jsonb, text), academy_send_finish(bigint, text, text, text),
--            academy_send_cancel und academy_send_claim in der 0082-Fassung wieder an.
-- Achtung: Damit ist die Lücke aus Codex 00 P1-1/P1-2 wieder offen. Vorher VERSAND_MODUS am Haupt-PC ausschalten.
drop function if exists public.academy_send_request(uuid, jsonb, text);
drop function if exists public.academy_send_admin_ok(uuid);
drop function if exists public.academy_send_heartbeat(bigint, uuid);
drop function if exists public.academy_send_finish(bigint, uuid, text, text, text);
alter table public.academy_send_orders drop column if exists lease_token;
alter table public.academy_send_orders drop column if exists lease_until;
notify pgrst, 'reload schema';
