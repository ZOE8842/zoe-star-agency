-- RÜCKWEG zu ENTWURF 0100 · stellt die Policy gleichwertig zum Stand vor 0100 wieder her (Darstellung wie pg_policies in Produktion;
-- Repo 0002 schreibt dasselbe als in ('manager','admin')). Keine Nachrichten werden verändert.
begin;
drop policy if exists "manager admin sends messages" on public.messages;
create policy "manager admin sends messages" on public.messages
  for insert
  with check (public.current_user_role() = any (array['manager'::public.user_role, 'admin'::public.user_role]));
commit;
