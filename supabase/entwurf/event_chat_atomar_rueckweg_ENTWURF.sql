-- Erst die vorherige Serveraktion wiederherstellen. Keine Gruppe und keinen Eintrag löschen.
begin;
drop function if exists public.event_chat_atomar(uuid,uuid,uuid);
notify pgrst, 'reload schema';
commit;
