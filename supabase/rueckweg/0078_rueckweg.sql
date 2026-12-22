-- Rueckweg 0078 · scout_profiles (nur ausfuehren, wenn 0078 zurueckgenommen werden soll)
-- Entfernt Funktion, Policies und Tabelle. Andere Tabellen sind nicht betroffen; die
-- Web-App zeigt danach im Profil wieder "Nicht belegt" (fehlende Tabelle wird toleriert).
drop function if exists public.scout_profiles_ingest(jsonb);
drop policy if exists portal_pause_gate on public.scout_profiles;
drop policy if exists scout_profiles_admin_read on public.scout_profiles;
drop table if exists public.scout_profiles;
