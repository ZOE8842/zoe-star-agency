-- ENTWURF 0095 (Nummer vergeben durch 00 am 25.12.). NICHT EINGESPIELT, Einspielen nur nach Nesips direktem Ja.
-- Entfernt nur die beiden zusätzlichen Einschränkungen. Die frühere 0036 gilt wieder.
begin;
drop policy if exists zoe_attachment_sender_insert on public.messages;
drop policy if exists zoe_attachment_owner_read on storage.objects;
commit;
