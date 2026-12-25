-- RÜCKWEG zu ENTWURF 0092 (Fassung 3) · keine Event- oder Auswahldaten werden gelöscht.
-- Reihenfolge: ZUERST die Web-App auf den Stand ohne RPC zurücksetzen (Rückweg-Deployment),
-- laufende Aufrufe auslaufen lassen, DANN dieses Skript. Sonst scheitert Event-Speichern.
-- Stellt die Policy aus 0033 wieder her (der frühere App-Stand schreibt per Service-Role,
-- braucht sie also nicht, sie entspricht aber dem Zustand vor 0092).
drop function if exists public.event_save_atomar(uuid, bigint, text, text, uuid[], jsonb, uuid[]);
drop function if exists public.event_create_atomar(jsonb, uuid[]);
drop function if exists public.event_neue_profile_ok(uuid[]);
drop function if exists public.event_darf_speichern();
drop function if exists public.event_auswahl(uuid[]);
drop trigger if exists events_bearbeitungsstand on public.events;
drop trigger if exists events_bearbeitungsstand_neu on public.events;
drop function if exists public.event_bearbeitungsstand();
drop function if exists public.event_bearbeitungsstand_neu();

drop policy if exists eap_admin_read on public.event_allowed_profiles;
drop policy if exists eap_admin_all on public.event_allowed_profiles;
create policy eap_admin_all on public.event_allowed_profiles for all
  using (
    exists (
      select 1 from public.profiles
      where profiles.id = auth.uid()
        and profiles.role in ('admin', 'manager')
    )
  )
  with check (
    exists (
      select 1 from public.profiles
      where profiles.id = auth.uid()
        and profiles.role in ('admin', 'manager')
    )
  );

-- Bearbeitungsstand wird nur von 0092 genutzt; Spalte ohne fachliche Daten entfernen.
alter table public.events drop column if exists bearbeitungsstand;

notify pgrst, 'reload schema';
