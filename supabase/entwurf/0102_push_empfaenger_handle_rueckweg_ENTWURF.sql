-- 0102 push_empfaenger_handle · RÜCKWEG · ENTWURF, nicht eingespielt, Einspielen nur mit Nesips direktem Ja.
-- Stellt die Prüfregeln aus 0070/0086 wieder her (nur Ziffern) und entfernt den Handle-Index.
-- Bricht ab (nichts geändert), solange ein Empfänger oder Auftrag mit @-Schlüssel existiert: diese Daten werden
-- NICHT gelöscht oder umgeschrieben. Idempotent (mehrfach ausführbar), eine Transaktion.

begin;

do $$
begin
  if exists (select 1 from public.push_recipients where creator_id !~ '^[0-9]{5,25}$')
     or exists (select 1 from public.push_send_orders where creator_id !~ '^[0-9]{5,25}$') then
    raise exception '0102-Rückweg abgebrochen: Es gibt Empfänger oder Aufträge mit @-Schlüssel (nichts geändert)';
  end if;
end $$;

alter table public.push_recipients drop constraint if exists push_recipients_creator_id_check;
alter table public.push_recipients add constraint push_recipients_creator_id_check check (creator_id ~ '^[0-9]{5,25}$');

alter table public.push_send_orders drop constraint if exists push_send_orders_creator_id_check;
alter table public.push_send_orders add constraint push_send_orders_creator_id_check check (creator_id ~ '^[0-9]{5,25}$');

drop index if exists public.push_recipients_campaign_handle_uq;

commit;
