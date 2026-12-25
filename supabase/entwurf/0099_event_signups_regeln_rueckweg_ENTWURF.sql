-- RÜCKWEG zu ENTWURF 0099. NICHT EINGESPIELT, nur nach Freigabe.
-- Stellt die beiden Creator-Policies wörtlich wie in 0002 wieder her und entfernt die Prüffunktionen und den
-- Chat-Widerruf. Bestehende Anmeldungen und Chat-Mitgliedschaften bleiben unverändert. Mehrfach ausführbar.
begin;

drop policy if exists "creator inserts own signup" on public.event_signups;
create policy "creator inserts own signup"
  on public.event_signups for insert
  with check (creator_id = auth.uid());

drop policy if exists "creator deletes own signup" on public.event_signups;
create policy "creator deletes own signup"
  on public.event_signups for delete
  using (creator_id = auth.uid());

drop trigger if exists event_chat_widerruf on public.event_signups;
drop function if exists public.event_chat_widerruf();
drop trigger if exists event_chat_widerruf_event on public.events;
drop function if exists public.event_chat_widerruf_event();
drop function if exists public.event_anmeldung_erlaubt(uuid);
drop function if exists public.event_abmeldung_erlaubt(uuid);

notify pgrst, 'reload schema';
commit;
