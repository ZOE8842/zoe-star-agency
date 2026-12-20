-- Rueckweg 0076 · entfernt nur, was 0076 angelegt hat (keine anderen Daten betroffen).
-- Vorher: Knopf in der App ist dann wirkungslos (RPC fehlt -> Meldung "Aktualisierung nicht verfuegbar").
drop function if exists public.live_refresh_status(text, text, uuid);
drop function if exists public.live_request_refresh(text, text);
drop table if exists public.live_refresh_requests;
