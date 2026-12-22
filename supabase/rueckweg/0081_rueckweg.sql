-- Rueckweg 0081 · entfernt nur, was 0081 angelegt hat (keine anderen Daten betroffen).
-- Danach zeigt das Dashboard Bewerbungen, Glocke und Anreize als "nicht verbunden".
drop function if exists public.backstage_leads_ingest(jsonb);
drop table if exists public.backstage_lead_runs;
drop table if exists public.backstage_leads;
drop function if exists public.backstage_extra_ingest(jsonb);
drop table if exists public.backstage_extras;
