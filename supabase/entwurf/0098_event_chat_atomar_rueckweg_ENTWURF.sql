-- ENTWURF 0098 (Nummer vergeben durch 00 am 25.12.). NICHT EINGESPIELT, Einspielen nur nach Nesips direktem Ja.
-- Erst die vorherige Serveraktion wiederherstellen. Keine Gruppe und keinen Eintrag löschen.
begin;
drop function if exists public.event_chat_atomar(uuid,uuid,uuid);
notify pgrst, 'reload schema';
commit;
