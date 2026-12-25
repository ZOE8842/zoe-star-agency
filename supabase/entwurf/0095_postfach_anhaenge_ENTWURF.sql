-- ENTWURF 0095 (Nummer vergeben durch 00 am 25.12.). NICHT EINGESPIELT, Einspielen nur nach Nesips direktem Ja.
-- Lokaler Entwurf. 0002, 0006, 0011 und 0036 sowie tatsächliche Policies vorab abgleichen.
-- Empfänger beziehen signierte URLs über die geprüfte Route. Andere Buckets unverändert.
begin;
create policy zoe_attachment_owner_read on storage.objects as restrictive
  for select using (
    bucket_id <> 'message-attachments'
    or (storage.foldername(name))[1] = auth.uid()::text
  );

-- Auch direkte Inserts über die Sitzung dürfen keine fremden Absender mit Anhang setzen.
create policy zoe_attachment_sender_insert on public.messages as restrictive
  for insert with check (
    coalesce(to_jsonb(attachments), '[]'::jsonb) = '[]'::jsonb
    or sender_id = auth.uid()
  );
commit;
