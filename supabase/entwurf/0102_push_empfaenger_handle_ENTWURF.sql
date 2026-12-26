-- 0102 push_empfaenger_handle · ENTWURF, nicht eingespielt, Einspielen nur mit Nesips direktem Ja.
-- Aura/05, 26.12.2026 (Auftrag Oberchat; Nesip 04:55: „wir bleiben bei den Leute aus der Gruppe plus Luana“).
--
-- Zweck: Push-Empfänger ohne Backstage-Creator-ID über ihr TikTok-Handle führen. Schlüssel creator_id ist dann
-- „@<handle>“ (klein, wie bei der Akademie, academy_send_orders_person_id_check). Wer eine echte Creator-ID hat,
-- behält sie. Keine neue Spalte, KEINE Datenänderung.
--   1. push_recipients.creator_id: Ziffern (5–25) ODER genau '@' || lower(handle) der Zeile.
--   2. push_send_orders.creator_id: gleiche Regel gegen die eigene handle-Spalte.
--   3. Eindeutiger Index (campaign_id, lower(handle)) auf push_recipients: Je Runde ein Handle genau einmal.
--      Wechselt der Schlüssel einer Person innerhalb einer Runde (z. B. später echte ID statt @handle), schlägt
--      der Abgleich fehl statt eine zweite Zeile (Dublette, zweiter Link) anzulegen. Die echte ID gilt dann ab
--      der nächsten Runde. Geprüft 26.12.: alle bestehenden Runden haben je Handle genau eine Zeile.
-- Bestehende Zeilen (nur Ziffern) erfüllen die neue Regel unverändert. Idempotent, eine Transaktion.
-- Rückweg: 0102_push_empfaenger_handle_rueckweg_ENTWURF.sql (nur solange kein @-Schlüssel existiert).

begin;

alter table public.push_recipients drop constraint if exists push_recipients_creator_id_check;
alter table public.push_recipients add constraint push_recipients_creator_id_check
  check (creator_id ~ '^[0-9]{5,25}$' or (creator_id ~ '^@[a-z0-9._]{1,24}$' and creator_id = '@' || lower(handle)));

alter table public.push_send_orders drop constraint if exists push_send_orders_creator_id_check;
alter table public.push_send_orders add constraint push_send_orders_creator_id_check
  check (creator_id ~ '^[0-9]{5,25}$' or (creator_id ~ '^@[a-z0-9._]{1,24}$' and creator_id = '@' || lower(handle)));

create unique index if not exists push_recipients_campaign_handle_uq
  on public.push_recipients (campaign_id, lower(handle));

commit;
