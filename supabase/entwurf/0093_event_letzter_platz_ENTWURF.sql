-- ENTWURF 0093 (Nummer vergeben durch 00 am 25.12.). NICHT EINGESPIELT, Einspielen nur nach Nesips direktem Ja.
-- Lokale Vorlage, Nummer und Einspielung durch ZOE 00 gesondert klären.
-- Die App zählt vorab für die Anzeige. Erst hier entscheidet die Datenbank
-- über die Aufnahme. Keine Änderung an bestehenden Anmeldungen oder Policies.
create or replace function public.event_signup_check_capacity()
returns trigger
language plpgsql volatile security definer
set search_path = pg_catalog
as $$
declare
  capacity integer;
begin
  if new.status not in ('signed', 'confirmed') then
    return null;
  end if;
  if tg_op = 'UPDATE' then
    if old.event_id = new.event_id and old.status in ('signed', 'confirmed') then
      return null;  -- Bestätigung belegt keinen weiteren Platz.
    end if;
  end if;

  -- NO KEY UPDATE verträgt sich mit den KEY SHARE-Sperren der Fremdschlüssel.
  -- Für dasselbe Event wartet der nächste Neuzugang hier bis zum Commit.
  select e.max_participants into capacity from public.events e
    where e.id = new.event_id for no key update;
  if capacity is null then return null; end if;

  -- Die getrennte Abfrage in dieser VOLATILE-Funktion erhält nach dem Warten
  -- einen frischen Snapshot. Bei festem Transaktionssnapshot nicht zusagen.
  if current_setting('transaction_isolation') not in ('read committed', 'read uncommitted') then
    raise exception using errcode = 'ZEC02', message = 'event_capacity_requires_read_committed';
  end if;
  -- AFTER sieht auch die eigene Zeile und alle Zeilen eines Sammel-Inserts.
  if (select count(*) from public.event_signups s
      where s.event_id = new.event_id and s.status in ('signed','confirmed')) > capacity then
    raise exception using errcode = 'ZEC01', message = 'event_full';
  end if;
  return null;
end;
$$;

revoke all on function public.event_signup_check_capacity() from public, anon, authenticated;
drop trigger if exists event_signup_capacity on public.event_signups;
create trigger event_signup_capacity
after insert or update of event_id, status on public.event_signups
for each row execute function public.event_signup_check_capacity();

-- Auch die Gegenrichtung absichern. Das UPDATE hält die gleiche Eventzeile
-- wie der Anmeldetrigger. Erst danach die tatsächlich belegten Plätze zählen.
-- Unveränderte Grenzen und Erhöhungen bleiben auch bei Altüberbelegung möglich.
create or replace function public.event_check_reduced_capacity()
returns trigger
language plpgsql volatile security definer
set search_path = pg_catalog
as $$
begin
  if current_setting('transaction_isolation') not in ('read committed', 'read uncommitted') then
    raise exception using errcode = 'ZEC02', message = 'event_capacity_requires_read_committed';
  end if;
  if (select count(*) from public.event_signups s
      where s.event_id = new.id and s.status in ('signed','confirmed')) > new.max_participants then
    raise exception using errcode = 'ZEC03', message = 'event_capacity_below_bookings';
  end if;
  return null;
end;
$$;

revoke all on function public.event_check_reduced_capacity() from public, anon, authenticated;
drop trigger if exists event_reduced_capacity on public.events;
create trigger event_reduced_capacity
after update of max_participants on public.events
for each row when (new.max_participants is not null and
  (old.max_participants is null or new.max_participants < old.max_participants))
execute function public.event_check_reduced_capacity();
