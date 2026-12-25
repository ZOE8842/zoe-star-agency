-- ENTWURF 0092 · Event und Empfängerauswahl atomar speichern (UPDATEAUFTRAG-1616), Fassung 3
-- NICHT EINGESPIELT. Einspielen nur nach Nesips direktem Ja in Session 00.
-- Rückweg: 0092_event_speichern_atomar_rueckweg_ENTWURF.sql
--
-- Zweck: Bisher speicherte die Web-App Event-Inhalt und Auswahl (event_allowed_profiles)
-- in mehreren getrennten REST-Aufrufen. Zwei gleichzeitige Speicherungen konnten sich
-- verzahnen (Codex-Befunde 25.12.). Ab 0092 laufen Anlegen und Bearbeiten über je EINE
-- Funktion in EINER Transaktion:
--   - Berechtigung: angemeldeter Admin oder Manager, Portalpause beachtet.
--   - Bearbeiten: Event sperren (FOR UPDATE), Ausgangsstand vergleichen (Bearbeitungsstand,
--     Status, Sichtbarkeit, bisherige Auswahl). Abweichung: nichts schreiben, "konflikt".
--   - Neue Profile: Zeilen teilen-sperren (FOR SHARE) und nur aktive Creator zulassen.
--   - Auswahl exakt setzen. Direkte Schreibrechte von Admin/Manager auf
--     event_allowed_profiles entfallen; Lesen bleibt.
-- Idempotent.

-- Bearbeitungsstand: zählt jede Änderung der Formularfelder, egal über welchen Schreibweg
-- (RPC, direktes Update, Service-Role). Von Hand setzen ist wirkungslos (Trigger).
-- Status und Chat-Verknüpfung zählen nicht: Status wird getrennt verglichen, die
-- Statusleiste soll offene Formulare nicht ungültig machen.
alter table public.events add column if not exists bearbeitungsstand bigint not null default 0;

create or replace function public.event_bearbeitungsstand()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
declare
  v_felder text[] := array['title', 'description', 'category', 'source', 'start_at', 'end_at',
    'max_participants', 'prize_description', 'registration_url', 'rules', 'cover_image_url',
    'visibility_mode', 'requires_registration', 'target_categories', 'target_languages'];
  v_alt jsonb := to_jsonb(old);
  v_neu jsonb := to_jsonb(new);
  f text;
begin
  new.bearbeitungsstand := old.bearbeitungsstand;
  foreach f in array v_felder loop
    if (v_alt -> f) is distinct from (v_neu -> f) then
      new.bearbeitungsstand := old.bearbeitungsstand + 1;
      exit;
    end if;
  end loop;
  return new;
end;
$$;

drop trigger if exists events_bearbeitungsstand on public.events;
create trigger events_bearbeitungsstand before update on public.events
  for each row execute function public.event_bearbeitungsstand();

-- Neue Events beginnen immer bei 0
create or replace function public.event_bearbeitungsstand_neu()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin
  new.bearbeitungsstand := 0;
  return new;
end;
$$;

drop trigger if exists events_bearbeitungsstand_neu on public.events;
create trigger events_bearbeitungsstand_neu before insert on public.events
  for each row execute function public.event_bearbeitungsstand_neu();

-- Direktes Schreiben der Auswahl nur noch über die Funktionen (security definer).
drop policy if exists eap_admin_all on public.event_allowed_profiles;
drop policy if exists eap_admin_read on public.event_allowed_profiles;
create policy eap_admin_read on public.event_allowed_profiles for select
  using (exists (select 1 from public.profiles
                  where profiles.id = auth.uid() and profiles.role in ('admin', 'manager')));

-- Gemeinsame Prüfung: Berechtigung der Sitzung
create or replace function public.event_darf_speichern()
returns boolean language sql stable security definer set search_path = pg_catalog, public as $$
  select auth.uid() is not null and public.portal_access_ok() and exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.role in ('admin', 'manager'));
$$;

-- Gemeinsame Prüfung: neu hinzukommende Profile sperren und auf aktive Creator prüfen
create or replace function public.event_neue_profile_ok(p_neu uuid[])
returns boolean language plpgsql security definer set search_path = pg_catalog, public as $$
declare v_n int;
begin
  if cardinality(coalesce(p_neu, '{}')) = 0 then return true; end if;
  -- FOR SHARE: eine gleichzeitige Rollen- oder Statusänderung wartet bis zum Ende der Transaktion.
  select count(*) into v_n from (
    select p.id from public.profiles p
     where p.id = any(p_neu) and p.role = 'creator' and p.status = 'active'
     for share) s;
  return v_n = (select count(distinct x) from unnest(p_neu) x);
end;
$$;

-- Auswahl aus jsonb-Liste lesen (sortiert, ohne Doppelte)
create or replace function public.event_auswahl(p_ids uuid[])
returns uuid[] language sql immutable as $$
  select coalesce(array_agg(distinct x order by x), '{}') from unnest(coalesce(p_ids, '{}')) x;
$$;

create or replace function public.event_save_atomar(
  p_event_id uuid,
  p_expected_version bigint,
  p_expected_status text,
  p_expected_mode text,
  p_expected_ids uuid[],
  p_payload jsonb,
  p_wanted uuid[]
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_row public.events%rowtype;
  v_mode text := p_payload->>'visibility_mode';
  v_now uuid[];
  v_wanted uuid[];
  v_stand bigint;
begin
  if not public.event_darf_speichern() then
    return jsonb_build_object('ok', false, 'grund', 'keine_berechtigung');
  end if;
  if v_mode is null or v_mode not in ('all', 'selected') then
    return jsonb_build_object('ok', false, 'grund', 'ungueltig');
  end if;

  -- Event sperren: eine zweite Speicherung wartet hier, bis die erste fertig ist.
  select * into v_row from public.events e where e.id = p_event_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'grund', 'nicht_gefunden');
  end if;

  -- Ausgangsstand vergleichen (Inhalt über den Bearbeitungsstand, dazu Status und Auswahl)
  select coalesce(array_agg(a.profile_id order by a.profile_id), '{}') into v_now
    from public.event_allowed_profiles a where a.event_id = p_event_id;
  if v_row.bearbeitungsstand is distinct from p_expected_version
     or v_row.status::text is distinct from p_expected_status
     or coalesce(v_row.visibility_mode, 'all') is distinct from p_expected_mode
     or v_now is distinct from public.event_auswahl(p_expected_ids) then
    return jsonb_build_object('ok', false, 'grund', 'konflikt');
  end if;

  v_wanted := case when v_mode = 'selected' then public.event_auswahl(p_wanted) else '{}' end;
  if v_mode = 'selected' and cardinality(v_wanted) = 0 then
    return jsonb_build_object('ok', false, 'grund', 'ungueltig');
  end if;
  if not public.event_neue_profile_ok(array(select x from unnest(v_wanted) x where not (x = any(v_now)))) then
    return jsonb_build_object('ok', false, 'grund', 'auswahl_ungueltig');
  end if;

  update public.events set
    title                 = p_payload->>'title',
    description           = p_payload->>'description',
    category              = (p_payload->>'category')::public.event_category,
    source                = p_payload->>'source',
    start_at              = (p_payload->>'start_at')::timestamptz,
    end_at                = nullif(p_payload->>'end_at', '')::timestamptz,
    max_participants      = (p_payload->>'max_participants')::int,
    prize_description     = p_payload->>'prize_description',
    registration_url      = p_payload->>'registration_url',
    rules                 = p_payload->>'rules',
    cover_image_url       = p_payload->>'cover_image_url',
    status                = (p_payload->>'status')::public.event_status,
    visibility_mode       = v_mode,
    requires_registration = coalesce((p_payload->>'requires_registration')::boolean, true),
    target_categories     = case when jsonb_typeof(p_payload->'target_categories') = 'array'
                              then array(select jsonb_array_elements_text(p_payload->'target_categories')) end,
    target_languages      = case when jsonb_typeof(p_payload->'target_languages') = 'array'
                              then array(select jsonb_array_elements_text(p_payload->'target_languages')) end
  where id = p_event_id
  returning bearbeitungsstand into v_stand;  -- vom Trigger gesetzt

  -- Auswahl exakt setzen (dieselbe Transaktion: bei jedem Fehler wird alles zurückgerollt)
  delete from public.event_allowed_profiles a
   where a.event_id = p_event_id and not (a.profile_id = any(v_wanted));
  insert into public.event_allowed_profiles (event_id, profile_id)
  select p_event_id, x from unnest(v_wanted) x
  on conflict (event_id, profile_id) do nothing;

  return jsonb_build_object('ok', true, 'auswahl', to_jsonb(v_wanted),
    'status', (p_payload->>'status'), 'visibility_mode', v_mode,
    'requires_registration', coalesce((p_payload->>'requires_registration')::boolean, true),
    'bearbeitungsstand', v_stand);
end;
$$;

-- Anlegen: Event und Auswahl in einer Transaktion, Ersteller = angemeldete Sitzung
create or replace function public.event_create_atomar(p_payload jsonb, p_wanted uuid[])
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_mode text := p_payload->>'visibility_mode';
  v_wanted uuid[];
  v_id uuid;
begin
  if not public.event_darf_speichern() then
    return jsonb_build_object('ok', false, 'grund', 'keine_berechtigung');
  end if;
  if v_mode is null or v_mode not in ('all', 'selected') then
    return jsonb_build_object('ok', false, 'grund', 'ungueltig');
  end if;
  v_wanted := case when v_mode = 'selected' then public.event_auswahl(p_wanted) else '{}' end;
  if v_mode = 'selected' and cardinality(v_wanted) = 0 then
    return jsonb_build_object('ok', false, 'grund', 'ungueltig');
  end if;
  if not public.event_neue_profile_ok(v_wanted) then
    return jsonb_build_object('ok', false, 'grund', 'auswahl_ungueltig');
  end if;

  insert into public.events (title, description, category, source, start_at, end_at, max_participants,
    prize_description, registration_url, rules, cover_image_url, status, visibility_mode,
    requires_registration, target_categories, target_languages, created_by)
  values (
    p_payload->>'title', p_payload->>'description', (p_payload->>'category')::public.event_category,
    p_payload->>'source', (p_payload->>'start_at')::timestamptz, nullif(p_payload->>'end_at', '')::timestamptz,
    (p_payload->>'max_participants')::int, p_payload->>'prize_description', p_payload->>'registration_url',
    p_payload->>'rules', p_payload->>'cover_image_url', (p_payload->>'status')::public.event_status, v_mode,
    coalesce((p_payload->>'requires_registration')::boolean, true),
    case when jsonb_typeof(p_payload->'target_categories') = 'array'
      then array(select jsonb_array_elements_text(p_payload->'target_categories')) end,
    case when jsonb_typeof(p_payload->'target_languages') = 'array'
      then array(select jsonb_array_elements_text(p_payload->'target_languages')) end,
    auth.uid())
  returning id into v_id;

  insert into public.event_allowed_profiles (event_id, profile_id)
  select v_id, x from unnest(v_wanted) x;

  return jsonb_build_object('ok', true, 'id', v_id, 'auswahl', to_jsonb(v_wanted), 'bearbeitungsstand', 0);
end;
$$;

revoke all on function public.event_darf_speichern() from public, anon, authenticated;
revoke all on function public.event_neue_profile_ok(uuid[]) from public, anon, authenticated;
revoke all on function public.event_auswahl(uuid[]) from public, anon;
revoke all on function public.event_bearbeitungsstand() from public, anon, authenticated;
revoke all on function public.event_bearbeitungsstand_neu() from public, anon, authenticated;
revoke all on function public.event_save_atomar(uuid, bigint, text, text, uuid[], jsonb, uuid[]) from public, anon;
revoke all on function public.event_create_atomar(jsonb, uuid[]) from public, anon;
grant execute on function public.event_save_atomar(uuid, bigint, text, text, uuid[], jsonb, uuid[]) to authenticated;
grant execute on function public.event_create_atomar(jsonb, uuid[]) to authenticated;

notify pgrst, 'reload schema';
