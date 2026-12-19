-- Migration 0069 · Recruiting-Zentrale (Supporter-Watchlist + Creator-Akte)
--
-- Zweck
--   Grundlage fuer /portal/admin/scouting (Recruiting-Zentrale) und
--   /portal/admin/scouting/[secUid] (Creator-Profil), Vorgaben 00-START.md §2,
--   00-ERST-LESEN-ZOE.md §4, 04-Scouting-LIVE.md (19.12.2026).
--   Rein additiv: neue Tabellen und Funktionen, keine Bestandstabelle
--   veraendert (auch nicht die Tabellen aus 0068).
--
-- Inhalt
--   (a) recruit_watchlist: ausgewaehlte Supporter, NUR mit stabiler ID
--       (sec_uid). Label optional, Quelle, aktiviert ab, aktiv ja/nein.
--       Die Liste startet LEER (kein Insert in dieser Migration, keine
--       Testnamen). Deaktivieren statt loeschen. Reaktivieren setzt
--       activated_at neu, damit aeltere Ereignisse nie als neu gelten.
--   (b) recruit_profiles: Recruiting-Akte je sec_uid mit Status
--       interesting / review / contacted / talk / invited / archived
--       (= interessant / pruefen / kontaktiert / Gespraech / eingeladen /
--       archiviert) und Notiz. Nesip entscheidet, nichts wird automatisch
--       gesetzt. Versioniert, jede Aenderung im Log (wer, wann, vorher,
--       nachher), optimistische Versionspruefung.
--   (c) Loeschfrist-Spalten purge_after (Entscheidung offen, s. u.).
--
-- Grundsaetze
--   * Kein automatisches Anschreiben, keine Einladung. "contacted" und
--     "invited" sind nur Markierungen von Nesip.
--   * Handle ist nie Identitaet. Die Akte speichert den Handle nur als
--     Anzeige (handle_hint), serverseitig aus live_rooms gelesen.
--   * Verknuepfung Watchlist -> Ereignisse (Vorschlag fuer den Dienst auf dem
--     Haupt-PC, noch nicht umgesetzt): Ein Geschenk eines aktiven
--     Watchlist-Eintrags wird in live_room_events mit
--     supporter_ref = 'wl:<recruit_watchlist.id>' und supporter_marked = true
--     gemeldet. Der Dienst liest dafuer recruit_watchlist (service_role, nur
--     Lesen). Es zaehlen nur Ereignisse ab activated_at.
--
-- Zugriff
--   * RLS an allen neuen Tabellen. Lesen nur fuer den freigegebenen Admin
--     (public.portal_is_allowed_admin(), 0066). Ein zweites Admin-Konto ohne
--     Eintrag in portal_settings.admin_ids sieht nichts.
--   * portal_pause_gate (RESTRICTIVE) auf jeder neuen Tabelle, wie 0066/0068.
--   * Schreiben NUR ueber die SECURITY-DEFINER-Funktionen unten (eigene
--     Admin-Pruefung, fester search_path, EXECUTE fuer public/anon entzogen).
--     authenticated hat kein INSERT/UPDATE/DELETE, niemand hat DELETE.
--   * Statusaenderungen nehmen dieselbe Advisory-Sperre je sec_uid wie 0068
--     (public.live_lock_creator -> 'live_creator:<sec_uid>').
--
-- Voraussetzung
--   0066 (portal_is_allowed_admin, portal_access_ok) und 0068
--   (live_lock_creator, live_rooms) sind eingespielt.
--
-- Loeschfristen (Entscheidung offen, Stand 19.12.2026)
--   Spalte purge_after bleibt NULL, bis Nesip Fristen festlegt. Vorschlag:
--   * Watchlist: deaktivierte Eintraege 30 Tage nach deactivated_at.
--   * Watchlist-Log: 90 Tage.
--   * Akte: archivierte Akten 90 Tage nach dem Archivieren.
--   * Akten-Log: 90 Tage nach der jeweiligen Aenderung.
--   Ein Loeschlauf ist NICHT Teil dieser Migration.
--
-- Rueckbau (reversibel, loescht nur Daten dieser Migration)
--   drop function if exists public.recruit_set_profile(text, text, text, integer);
--   drop function if exists public.recruit_watch_add(text, text, text);
--   drop function if exists public.recruit_watch_set_active(bigint, boolean, integer);
--   drop table if exists public.recruit_profile_log, public.recruit_profiles,
--     public.recruit_watchlist_log, public.recruit_watchlist cascade;

-- (a) Supporter-Watchlist ----------------------------------------------------

create table if not exists public.recruit_watchlist (
  id             bigint generated always as identity primary key,
  -- sec_uid: einzige Identitaet. Mindestens ein Grossbuchstabe, damit ein
  -- versehentlich eingegebener Handle (immer klein) abgewiesen wird.
  supporter_id   text not null unique
                   check (supporter_id ~ '^[A-Za-z0-9_-]{20,128}$' and supporter_id ~ '[A-Z]'),
  label          text check (label is null or (length(label) between 1 and 40 and label !~ '[[:cntrl:]]')),
  source         text not null default 'manual' check (source ~ '^[a-z0-9_]{2,40}$'),
  active         boolean not null default true,
  activated_at   timestamptz not null default now(),   -- nur Ereignisse ab hier zaehlen
  deactivated_at timestamptz,
  version        integer not null default 1 check (version >= 1),
  created_by     uuid,
  created_at     timestamptz not null default now(),
  updated_by     uuid,
  updated_at     timestamptz not null default now(),
  purge_after    timestamptz,                          -- Loeschfrist, Entscheidung offen
  check (active or deactivated_at is not null)
);

comment on table public.recruit_watchlist is
  'Recruiting: ausgewaehlte Supporter, nur sec_uid. Startet leer. Deaktivieren statt loeschen. Loeschfrist offen (Vorschlag 30 Tage nach Deaktivierung).';

create table if not exists public.recruit_watchlist_log (
  id           bigint generated always as identity primary key,
  watch_id     bigint not null references public.recruit_watchlist (id) on delete cascade,
  version      integer not null,
  action       text not null check (action in ('add', 'deactivate', 'reactivate')),
  active_after boolean not null,
  label_before text,
  label_after  text,
  changed_by   uuid,
  changed_at   timestamptz not null default now(),
  purge_after  timestamptz,
  unique (watch_id, version)
);

-- (b) Creator-Akte Recruiting ------------------------------------------------

create table if not exists public.recruit_profiles (
  creator_id  text primary key check (creator_id ~ '^[A-Za-z0-9_.-]{1,128}$'),  -- sec_uid, wie 0068
  status      text not null
                check (status in ('interesting', 'review', 'contacted', 'talk', 'invited', 'archived')),
  note        text check (note is null or length(note) <= 2000),
  handle_hint text check (handle_hint is null or handle_hint ~ '^[a-z0-9._]{1,64}$'),  -- nur Anzeige
  version     integer not null check (version >= 1),
  created_at  timestamptz not null default now(),
  updated_by  uuid,
  updated_at  timestamptz not null default now(),
  purge_after timestamptz                                   -- Loeschfrist, Entscheidung offen
);

create index if not exists recruit_profiles_status_idx on public.recruit_profiles (status, updated_at desc);

comment on table public.recruit_profiles is
  'Recruiting-Akte je sec_uid. Status nur durch Nesip, nichts automatisch, kein Anschreiben. Loeschfrist offen (Vorschlag archiviert + 90 Tage).';

create table if not exists public.recruit_profile_log (
  id            bigint generated always as identity primary key,
  creator_id    text not null references public.recruit_profiles (creator_id) on delete cascade,
  version       integer not null,
  status_before text,
  status_after  text not null,
  note_before   text,
  note_after    text,
  changed_by    uuid,
  changed_at    timestamptz not null default now(),
  purge_after   timestamptz,
  unique (creator_id, version)
);

-- (c) Rechte und RLS ---------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array[
    'recruit_watchlist', 'recruit_watchlist_log', 'recruit_profiles', 'recruit_profile_log'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from public, anon, authenticated, service_role', t);
    execute format('grant select on table public.%I to authenticated', t);

    -- Lesen nur fuer den freigegebenen Admin
    execute format('drop policy if exists recruit_admin_read on public.%I', t);
    execute format(
      'create policy recruit_admin_read on public.%I for select to authenticated '
      || 'using ((select public.portal_is_allowed_admin()))', t);

    -- Portalpause wie in 0066 (RESTRICTIVE, kann nur einschraenken)
    execute format('drop policy if exists portal_pause_gate on public.%I', t);
    execute format(
      'create policy portal_pause_gate on public.%I as restrictive for all to authenticated '
      || 'using ((select public.portal_access_ok())) '
      || 'with check ((select public.portal_access_ok()))', t);
  end loop;
end
$$;

-- Der Dienst auf dem Haupt-PC darf die Watchlist nur lesen (Markierung der
-- Ereignisse). Akte und Logs bleiben fuer ihn zu.
grant select on table public.recruit_watchlist to service_role;

-- (d) Watchlist: hinzufuegen (Admin) -----------------------------------------
-- Rueckgabe {"ok": true, "id": n, "version": v, "state": "added"|"reactivated"}
-- oder {"ok": false, "reason": "..."}.

create or replace function public.recruit_watch_add(p_supporter_id text, p_label text, p_source text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid   uuid := auth.uid();
  v_label text := nullif(btrim(coalesce(p_label, '')), '');
  v_src   text := coalesce(nullif(p_source, ''), 'manual');
  w       public.recruit_watchlist%rowtype;
begin
  if not public.portal_is_allowed_admin() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_supporter_id is null
     or p_supporter_id !~ '^[A-Za-z0-9_-]{20,128}$' or p_supporter_id !~ '[A-Z]' then
    return jsonb_build_object('ok', false, 'reason', 'bad_id');
  end if;
  if v_label is not null and (length(v_label) > 40 or v_label ~ '[[:cntrl:]]') then
    return jsonb_build_object('ok', false, 'reason', 'bad_label');
  end if;
  if v_src !~ '^[a-z0-9_]{2,40}$' then
    return jsonb_build_object('ok', false, 'reason', 'bad_request');
  end if;

  perform public.live_lock_creator(p_supporter_id);

  select * into w from public.recruit_watchlist where supporter_id = p_supporter_id for update;
  if found then
    if w.active then
      return jsonb_build_object('ok', false, 'reason', 'exists', 'id', w.id);
    end if;
    update public.recruit_watchlist
       set active = true, activated_at = now(), deactivated_at = null,
           label = coalesce(v_label, label), version = version + 1,
           updated_by = v_uid, updated_at = now()
     where id = w.id;
    insert into public.recruit_watchlist_log (watch_id, version, action, active_after, label_before, label_after, changed_by)
    values (w.id, w.version + 1, 'reactivate', true, w.label, coalesce(v_label, w.label), v_uid);
    return jsonb_build_object('ok', true, 'id', w.id, 'version', w.version + 1, 'state', 'reactivated');
  end if;

  insert into public.recruit_watchlist (supporter_id, label, source, created_by, updated_by)
  values (p_supporter_id, v_label, v_src, v_uid, v_uid)
  returning * into w;
  insert into public.recruit_watchlist_log (watch_id, version, action, active_after, label_after, changed_by)
  values (w.id, 1, 'add', true, v_label, v_uid);
  return jsonb_build_object('ok', true, 'id', w.id, 'version', 1, 'state', 'added');
end;
$$;

revoke execute on function public.recruit_watch_add(text, text, text) from public, anon, service_role;
grant  execute on function public.recruit_watch_add(text, text, text) to authenticated;

-- (e) Watchlist: deaktivieren / reaktivieren (Admin, Versionspruefung) --------

create or replace function public.recruit_watch_set_active(p_id bigint, p_active boolean, p_expected_version integer)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_sid text;
  w     public.recruit_watchlist%rowtype;
begin
  if not public.portal_is_allowed_admin() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_id is null or p_active is null or p_expected_version is null or p_expected_version < 1 then
    return jsonb_build_object('ok', false, 'reason', 'bad_request');
  end if;
  select supporter_id into v_sid from public.recruit_watchlist where id = p_id;
  if v_sid is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  perform public.live_lock_creator(v_sid);
  select * into w from public.recruit_watchlist where id = p_id for update;
  if w.version <> p_expected_version then
    return jsonb_build_object('ok', false, 'reason', 'version_conflict');
  end if;
  if w.active = p_active then
    return jsonb_build_object('ok', false, 'reason', 'unchanged');
  end if;
  update public.recruit_watchlist
     set active = p_active,
         activated_at = case when p_active then now() else activated_at end,
         deactivated_at = case when p_active then null else now() end,
         version = version + 1, updated_by = v_uid, updated_at = now()
   where id = p_id;
  insert into public.recruit_watchlist_log (watch_id, version, action, active_after, label_before, label_after, changed_by)
  values (p_id, w.version + 1, case when p_active then 'reactivate' else 'deactivate' end,
          p_active, w.label, w.label, v_uid);
  return jsonb_build_object('ok', true, 'version', w.version + 1, 'active', p_active);
end;
$$;

revoke execute on function public.recruit_watch_set_active(bigint, boolean, integer) from public, anon, service_role;
grant  execute on function public.recruit_watch_set_active(bigint, boolean, integer) to authenticated;

-- (f) Akte: Status/Notiz setzen (Admin, Sperre je sec_uid, Versionspruefung) ---
-- p_expected_version = zuletzt gesehene Version (0 = noch keine Akte).
-- Gleiche Regeln wie lib/recruiting/status.ts (nextProfile).
-- Rueckgabe {"ok": true, "version": n} oder {"ok": false, "reason": "..."}.

create or replace function public.recruit_set_profile(
  p_creator_id text,
  p_status text,
  p_note text,
  p_expected_version integer
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid     uuid := auth.uid();
  v_note    text := nullif(btrim(coalesce(p_note, '')), '');
  v_handle  text;
  v_has     boolean;
  v_version integer;
  a         public.recruit_profiles%rowtype;
begin
  if not public.portal_is_allowed_admin() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_creator_id is null or p_creator_id !~ '^[A-Za-z0-9_.-]{1,128}$'
     or p_status is null
     or p_status not in ('interesting', 'review', 'contacted', 'talk', 'invited', 'archived')
     or p_expected_version is null or p_expected_version < 0 then
    return jsonb_build_object('ok', false, 'reason', 'bad_request');
  end if;
  if v_note is not null and length(v_note) > 2000 then
    return jsonb_build_object('ok', false, 'reason', 'note_too_long');
  end if;

  -- dieselbe Sperre je sec_uid wie live_ingest / live_decide (0068)
  perform public.live_lock_creator(p_creator_id);

  select * into a from public.recruit_profiles where creator_id = p_creator_id for update;
  v_has := found;
  if (case when v_has then a.version else 0 end) <> p_expected_version then
    return jsonb_build_object('ok', false, 'reason', 'version_conflict');
  end if;
  if v_has and a.status = p_status and a.note is not distinct from v_note then
    return jsonb_build_object('ok', false, 'reason', 'unchanged');
  end if;

  -- Anzeige-Handle serverseitig aus den Raumdaten (neuester Stand), nie aus dem Browser
  select lr.handle into v_handle
    from public.live_rooms lr
   where lr.creator_id = p_creator_id
   order by lr.handle_seen_at desc
   limit 1;

  v_version := (case when v_has then a.version else 0 end) + 1;
  if v_has then
    update public.recruit_profiles
       set status = p_status, note = v_note, handle_hint = coalesce(v_handle, handle_hint),
           version = v_version, updated_by = v_uid, updated_at = now()
     where creator_id = p_creator_id and version = p_expected_version;
  else
    insert into public.recruit_profiles (creator_id, status, note, handle_hint, version, updated_by)
    values (p_creator_id, p_status, v_note, v_handle, v_version, v_uid)
    on conflict (creator_id) do nothing;
  end if;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'version_conflict');
  end if;

  insert into public.recruit_profile_log (creator_id, version, status_before, status_after, note_before, note_after, changed_by)
  values (p_creator_id, v_version, case when v_has then a.status end, p_status,
          case when v_has then a.note end, v_note, v_uid);

  return jsonb_build_object('ok', true, 'version', v_version, 'status', p_status);
end;
$$;

revoke execute on function public.recruit_set_profile(text, text, text, integer) from public, anon, service_role;
grant  execute on function public.recruit_set_profile(text, text, text, integer) to authenticated;

notify pgrst, 'reload schema';
