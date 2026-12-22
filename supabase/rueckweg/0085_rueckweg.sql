-- Rueckweg 0085: Versuchsprotokoll und Funktion entfernen. Die App faellt danach automatisch auf den
-- Weg ohne Protokoll zurueck (Stundenzaehler aus live_rooms, unbeantwortete erst nach 60 Min.).
drop function if exists public.live_check_attempt(text, text, text, timestamptz, text, integer, integer);
drop table if exists public.live_check_attempts;
