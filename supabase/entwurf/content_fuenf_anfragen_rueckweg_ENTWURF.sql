-- Keine Änderung an gespeicherten Prüfungen und Dateien.
drop trigger if exists content_review_limit on public.content_reviews;
drop function if exists public.content_review_check_limit();
