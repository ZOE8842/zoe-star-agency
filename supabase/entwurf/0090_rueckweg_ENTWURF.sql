-- Rückweg 0090 (Euler-Agentursuche) · Agent 04, 25.12.2026 · ENTWURF, NICHT EINGESPIELT
-- Entfernt alles aus 0090. Die Tabellen enthalten nur Suchaufträge und Katalogtreffer (Agentur-ID und öffentliche
-- Bezeichnung, höchstens 30 Tage alt), keine Creator-, Personen- oder Antwortdaten.
-- Vorher sicherstellen, dass am Haupt-PC kein Auftrag läuft (Status in_arbeit) und der Zeitplan des Löschlaufs
-- (falls später angelegt) entfernt ist: select cron.unschedule('euler_agentursuche_loeschlauf');
begin;
drop function if exists public.euler_agentursuche_loeschlauf();
drop function if exists public.euler_agentursuche_ergebnis(uuid, uuid, text, text, jsonb, boolean, timestamptz);
drop function if exists public.euler_agentursuche_uebernahme(uuid);
drop function if exists public.euler_agentursuche_offen(int);
drop function if exists public.euler_agentursuche_loeschlauf_ueberfaellig();
drop function if exists public.euler_agentursuche_zugang_ansicht();
drop function if exists public.euler_agentursuche_ansicht(uuid);
drop function if exists public.euler_agentursuche_anfragen(text, text);
drop function if exists public.euler__ansicht(public.euler_agentursuche);
drop function if exists public.euler__warnung();
drop function if exists public.euler__zugang();
drop function if exists public.euler_agentursuche_zugang_melden(text, text, timestamptz);
drop function if exists public.euler__darf(text);
drop function if exists public.euler__fristen();
drop function if exists public.euler__treffer_ok(text, jsonb, boolean);
drop function if exists public.euler__grund_ok(text, text);
drop table if exists public.euler_agentursuche_loeschlauf;
drop table if exists public.euler_agentursuche_zugang;
drop table if exists public.euler_agentursuche_berechtigung;
drop table if exists public.euler_agentursuche;
commit;
