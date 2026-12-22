-- 0083 RÜCKWEG · stellt den Stand von 0082 wieder her (Agent 07, 22.12.2026)
-- Schritt 1 (diese Datei): neue Funktionen und Lease-Spalten entfernen. Aufträge und Protokoll bleiben.
-- Schritt 2: danach 0082_academy_send_orders.sql unverändert noch einmal ausführen (mehrfach ausführbar);
--            das legt academy_send_request(jsonb, text), academy_send_finish(bigint, text, text, text),
--            academy_send_cancel und academy_send_claim in der 0082-Fassung wieder an.
-- Achtung: Damit ist die Lücke aus Codex 00 P1-1/P1-2 wieder offen. Vorher am Haupt-PC: Aufgabe ZOE-Akademie-Versand
-- deaktivieren, VERSAND_PAUSE.txt anlegen, prüfen, dass kein python-Prozess des Fold-Wegs läuft (Fold-Sperre frei).
-- Schritt 1 und 2 in EINER Transaktion ausführen (begin; <diese Datei>; <0082>; commit;), damit academy_send_release
-- nie auf die entfernte Tabelle academy_send_worker zeigt.
drop function if exists public.academy_send_request(uuid, jsonb, text);
drop function if exists public.academy_send_admin_ok(uuid);
drop function if exists public.academy_send_heartbeat(bigint, uuid);
drop function if exists public.academy_send_finish(bigint, uuid, text, text, text);
drop function if exists public.academy_send_fold_frei(timestamptz);
drop function if exists public.academy_send_fold_frei();
drop table if exists public.academy_send_worker;
-- academy_send_release wird durch das erneute Ausführen von 0082 (Schritt 2) wieder in der 0082-Fassung angelegt
alter table public.academy_send_orders drop column if exists lease_token;
alter table public.academy_send_orders drop column if exists lease_until;
notify pgrst, 'reload schema';
