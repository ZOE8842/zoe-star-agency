-- ENTWURF 0099 (Nummer reserviert durch 00 am 25.12.). NICHT EINGESPIELT, Einspielen nur nach Nesips direktem Ja.
-- TEAMCHECK-2226 S3 / TEAMCHECK-2240: Regeln für event_signups vor der Portalöffnung, in der Datenbank statt nur
-- in der App.
--
-- Lücken bisher (Produktion laut 00, lesend 25.12.): Ein Creator konnte per REST direkt "confirmed" anlegen,
-- sich bei Entwurf, geschlossenem oder archiviertem Event, ohne Freigabe bei "selected" und bei
-- requires_registration = false anmelden und sich jederzeit abmelden, auch nach Beginn. Eine Abmeldung ließ die
-- Mitgliedschaft im Event-Chat bestehen.
--
-- Ab hier gilt für Creator (und Manager, die sich selbst anmelden):
--   INSERT nur die eigene Anmeldung, nur mit status 'signed', ohne eigene Angaben für signed_at und note, nur mit
--          aktivem Profil (wie die App, die pending/inactive umleitet), nur bei Event-status 'open',
--          requires_registration = true, nicht bei TikTok-Events (externe Anmeldung), nur vor der Frist
--          (0073 registration_deadline, falls die Spalte existiert und gesetzt ist, sonst start_at; der Start ist
--          immer die Obergrenze), bei 'selected' nur mit Eintrag in event_allowed_profiles, Zielgruppe
--          (target_categories / target_languages) wie lib/event-audience.ts; Admins und Manager sind von
--          Sichtbarkeit und Zielgruppe ausgenommen, wie in der App.
--   DELETE nur die eigene Anmeldung, nur 'signed' oder 'confirmed' (abgelehnte nicht, sonst wäre ein neuer
--          Versuch möglich), nur vor start_at. Genaue Regel bestätigt die Bauleitung.
--   UPDATE weiterhin nur Admins (Policy "admin sees all signups"); für Creator und Manager gibt es keine
--          UPDATE-Policy, die Bestätigung bleibt Admins vorbehalten.
--   Chat:  Entfällt die Teilnahme (Abmeldung, Löschen auch durch Admins, confirmed -> anderer Status, Verschieben
--          auf ein anderes Event oder eine andere Person) oder wird das ganze Event gelöscht, wird die
--          Mitgliedschaft im Event-Chat entfernt. Admins und Manager bleiben Mitglied. Nachrichten bleiben
--          unverändert; der Lesezugriff endet mit der Mitgliedschaft. Der Abgleich aus 0098 nimmt nur "confirmed"
--          auf und holt Abgemeldete deshalb nicht zurück; eine erneute, wieder bestätigte Teilnahme nimmt der
--          nächste bewusste Abgleich wieder auf.
-- Unverändert: "admin sees all signups", "creator sees own signups", "manager sees own creators signups",
-- portal_pause_gate (RESTRICTIVE, wird weiterhin UND-verknüpft), Rechte, UNIQUE (event_id, creator_id).
-- Sperren: Die Anmeldeprüfung sperrt die Eventzeile FOR NO KEY UPDATE. Damit wartet sie auf jede laufende
-- Änderung des Events (Speichern 0092 mit FOR UPDATE, Statusleiste mit einfachem UPDATE) und prüft danach den
-- aktuellen Stand; zwei Anmeldungen zum selben Event laufen nacheinander (wie ohnehin in 0093, gleiche Sperre).
-- Die Abmeldeprüfung sperrt nur FOR KEY SHARE, damit eine Abmeldung nicht mit dem Abgleich aus 0098 (FOR NO KEY
-- UPDATE auf events, FOR SHARE auf Anmeldungen) verklemmt. Der Chat-Widerruf liest das Event ohne Sperre, damit
-- eine Admin-Änderung an einer Anmeldung nicht mit dem gleichzeitigen Löschen des Events verklemmt.
-- Bekannt, selten, von Postgres erkannt (40P01, eine Seite bricht ab): Ein Admin verschiebt eine Anmeldung auf
-- ein Event, bei dem sich dieselbe Person gleichzeitig selbst anmeldet. Die App verschiebt keine Anmeldungen.
-- Mehrfach ausführbar. Rückweg: 0099_event_signups_regeln_rueckweg_ENTWURF.sql.
-- Abhängigkeiten, vor dem Einspielen prüfen: Die Staff-Ausnahme und die Zielgruppe setzen voraus, dass Creator
-- role, status, creator_category und language nicht selbst ändern können (0096 schützt role/status; die
-- Zielgruppe bleibt ohne Schutz von creator_category/language ein Komfortfilter). 0073 legt die Frist als
-- timestamptz an; bei einem anderen Typ die Fristprüfung anpassen.
begin;

create or replace function public.event_anmeldung_erlaubt(p_event uuid)
returns boolean
language plpgsql volatile security definer
set search_path = pg_catalog
as $$
declare
  ereignis public.events%rowtype;
  wer record;
  frist timestamptz;
begin
  select e.* into ereignis from public.events e where e.id = p_event for no key update;
  if not found then return false; end if;
  if ereignis.status::text <> 'open' or ereignis.requires_registration is not true
     or coalesce(ereignis.source, 'agency') = 'tiktok' then
    return false;
  end if;
  -- Frist: 0073 (registration_deadline) nur, wenn die Spalte existiert und gesetzt ist; über to_jsonb, damit die
  -- Vorlage mit und ohne 0073 gilt. Die Frist gilt einschließlich, der Start nicht.
  frist := nullif(to_jsonb(ereignis) ->> 'registration_deadline', '')::timestamptz;
  if frist is not null then
    if not (now() <= frist) then return false; end if;
  end if;
  if not (now() < ereignis.start_at) then return false; end if;

  select p.role::text as rolle, p.status::text as zustand, p.creator_category as kategorie, p.language as sprache
    into wer from public.profiles p where p.id = auth.uid();
  if not found or wer.zustand is distinct from 'active' then return false; end if;
  if wer.rolle in ('admin', 'manager') then return true; end if;   -- wie in der App: Staff ohne Zielgruppe

  if coalesce(ereignis.visibility_mode, 'all') = 'selected' then
    perform 1 from public.event_allowed_profiles a where a.event_id = p_event and a.profile_id = auth.uid();
    if not found then return false; end if;
  elsif coalesce(ereignis.visibility_mode, 'all') <> 'all' then
    return false;
  end if;
  -- Zielgruppe wie matchesAudience: leer oder NULL = kein Filter, sonst muss der eigene Wert ausdrücklich
  -- enthalten sein (IS NOT TRUE: auch NULL-Elemente in der Liste ergeben keinen Treffer).
  if cardinality(coalesce(ereignis.target_categories, '{}')) > 0
     and (wer.kategorie = any(ereignis.target_categories)) is not true then
    return false;
  end if;
  if cardinality(coalesce(ereignis.target_languages, '{}')) > 0
     and (wer.sprache = any(ereignis.target_languages)) is not true then
    return false;
  end if;
  return true;
end;
$$;

create or replace function public.event_abmeldung_erlaubt(p_event uuid)
returns boolean
language plpgsql volatile security definer
set search_path = pg_catalog
as $$
declare
  beginn timestamptz;
begin
  select e.start_at into beginn from public.events e where e.id = p_event for key share;
  return found and now() < beginn;
end;
$$;

revoke all on function public.event_anmeldung_erlaubt(uuid) from public, anon;
revoke all on function public.event_abmeldung_erlaubt(uuid) from public, anon;
grant execute on function public.event_anmeldung_erlaubt(uuid) to authenticated;
grant execute on function public.event_abmeldung_erlaubt(uuid) to authenticated;

-- Widerruf der Chatberechtigung bei entfallener Teilnahme (Bauleitung TEAMCHECK-2240).
create or replace function public.event_chat_widerruf()
returns trigger
language plpgsql volatile security definer
set search_path = pg_catalog
as $$
declare
  chat uuid;
begin
  if tg_op = 'UPDATE' then
    if old.status <> 'confirmed' then return null; end if;
    if new.status = 'confirmed' and new.event_id = old.event_id and new.creator_id = old.creator_id then
      return null;                                      -- Teilnahme unverändert
    end if;
  end if;
  -- Beim Löschen des ganzen Events ist die Eventzeile hier schon weg; dafür sorgt event_chat_widerruf_event.
  -- Bewusst OHNE Zeilensperre (Codex R2 P2): Ein Admin hält hier schon die Anmeldezeile; eine Sperre auf events
  -- würde gegen ein gleichzeitiges Löschen des Events (hält events, wartet in der Kaskade auf diese Anmeldung)
  -- verklemmen. Der einfache Lesezugriff sieht in READ COMMITTED den aktuell bestätigten Stand.
  select e.chat_conversation_id into chat from public.events e where e.id = old.event_id;
  if chat is null then return null; end if;
  delete from public.conversation_members m
    where m.conversation_id = chat and m.profile_id = old.creator_id
      and not exists (select 1 from public.profiles p
                      where p.id = old.creator_id and p.role::text in ('admin', 'manager'));
  return null;
end;
$$;
revoke all on function public.event_chat_widerruf() from public, anon, authenticated;
drop trigger if exists event_chat_widerruf on public.event_signups;
create trigger event_chat_widerruf
after delete or update of status, event_id, creator_id on public.event_signups
for each row execute function public.event_chat_widerruf();

-- Ganzes Event gelöscht (Admin, hartes Löschen): Die Anmeldungen fallen per Kaskade weg, die Unterhaltung bleibt
-- (0041: on delete set null nur in Gegenrichtung). Alle Mitgliedschaften außer Admins und Managern entfernen.
create or replace function public.event_chat_widerruf_event()
returns trigger
language plpgsql volatile security definer
set search_path = pg_catalog
as $$
begin
  if old.chat_conversation_id is not null then
    delete from public.conversation_members m
      where m.conversation_id = old.chat_conversation_id
        and not exists (select 1 from public.profiles p
                        where p.id = m.profile_id and p.role::text in ('admin', 'manager'));
  end if;
  return null;
end;
$$;
revoke all on function public.event_chat_widerruf_event() from public, anon, authenticated;
drop trigger if exists event_chat_widerruf_event on public.events;
create trigger event_chat_widerruf_event
after delete on public.events
for each row execute function public.event_chat_widerruf_event();

drop policy if exists "creator inserts own signup" on public.event_signups;
create policy "creator inserts own signup"
  on public.event_signups for insert
  with check (
    creator_id = auth.uid()
    and status = 'signed'
    and note is null
    and signed_at = now()
    and public.event_anmeldung_erlaubt(event_id)
  );

drop policy if exists "creator deletes own signup" on public.event_signups;
create policy "creator deletes own signup"
  on public.event_signups for delete
  using (
    creator_id = auth.uid()
    and status in ('signed', 'confirmed')
    and public.event_abmeldung_erlaubt(event_id)
  );

notify pgrst, 'reload schema';
commit;
