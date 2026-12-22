-- Rueckweg 0079 · entfernt nur, was 0079 angelegt hat (keine anderen Daten betroffen).
-- Danach zeigt die App den Tageswert wieder nur aus dem stuendlichen Overview.
drop function if exists public.live_day_value_ingest(jsonb);
drop table if exists public.live_day_values;
