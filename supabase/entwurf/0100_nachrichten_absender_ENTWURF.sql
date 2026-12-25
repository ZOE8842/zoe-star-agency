-- ENTWURF 0100 (Nummer vergeben durch 00 am 25.12.). NICHT EINGESPIELT, Einspielen nur nach Nesips direktem Ja.
-- Absenderschutz für Nachrichten (UPDATE2-2305, Bauleitung).
--
-- Bisher (Produktion 25.12., lesend geprüft): Policy "manager admin sends messages" prüft beim
-- direkten Einfügen nur die Rolle (manager/admin). sender_id ist frei wählbar, ein Teamkonto
-- könnte also unter fremdem Absender schreiben, und auch ein inaktives Teamkonto darf senden.
-- Neu: Absender muss die eigene Sitzung sein, und das Konto muss aktiv sein.
-- Unberührt: service_role (Serveraktionen wie der Creator-Versand aus A9, Cron) umgeht RLS weiter.
-- Unberührt: portal_pause_gate (RESTRICTIVE) gilt zusätzlich.
-- Idempotent (drop if exists + create), eine Transaktion.
begin;
drop policy if exists "manager admin sends messages" on public.messages;
create policy "manager admin sends messages" on public.messages
  for insert
  with check (
    public.current_user_role() = any (array['manager'::public.user_role, 'admin'::public.user_role])
    and sender_id = auth.uid()
    and exists (select 1 from public.profiles p where p.id = auth.uid() and p.status = 'active')
  );
commit;
