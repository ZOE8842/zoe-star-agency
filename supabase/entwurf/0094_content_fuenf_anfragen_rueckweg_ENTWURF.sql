-- ENTWURF 0094 (Nummer vergeben durch 00 am 25.12.). NICHT EINGESPIELT, Einspielen nur nach Nesips direktem Ja.
-- Keine Änderung an gespeicherten Prüfungen und Dateien.
drop trigger if exists content_review_limit on public.content_reviews;
drop function if exists public.content_review_check_limit();
