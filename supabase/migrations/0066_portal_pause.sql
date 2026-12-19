-- Migration 0066 · Portalpause auf Datenbank-Ebene
--
-- Zweck
--   Die App sperrt das Creator-Portal ueber ZOE_ADMIN_ONLY (Middleware +
--   getAuthedProfile). Das allein reicht nicht: der Browser kennt den
--   oeffentlichen Supabase-Schluessel, und eine angemeldete Creator-Sitzung
--   kann damit Tabellen, Realtime und Storage direkt ansprechen, ohne durch
--   die App zu gehen. Diese Migration schliesst diesen Weg.
--
-- Wirkung
--   * Direkt nach dem Einspielen: KEINE. portal_settings.admin_only steht
--     auf false, alle neuen Policies lassen dann alles durch wie bisher.
--   * Nach "admin_only = true": angemeldete Sitzungen (Rolle authenticated)
--     sehen und aendern in public.* und storage.objects nichts mehr, ausser
--     das Konto steht in admin_ids UND hat die Rolle admin.
--   * Unberuehrt: service_role (Cron, Backstage-Sync, oeffentliche Seiten),
--     anon (oeffentliche Inhalte), oeffentliche Storage-URLs.
--   * Es werden keine Konten geloescht und keine Rollen geaendert.
--
-- Schalten (nicht Teil der Migration, siehe supabase/portal-pause.md)
--   an:  update public.portal_settings
--          set admin_ids = array['<UUID>']::uuid[], admin_only = true, updated_at = now();
--   aus: update public.portal_settings set admin_only = false, updated_at = now();
--
-- Voraussetzung
--   Migration 0064 muss eingespielt sein. Ohne security_invoker umgehen die
--   Views v_creator_incentive_summary / v_creator_incentive_compute die RLS
--   der Basistabellen und damit auch diese Pause.
--
-- Grenzen
--   * Tabellen, die NACH dieser Migration entstehen, bekommen die Policy
--     nicht automatisch. Den DO-Block unten dann erneut ausfuehren.
--   * SECURITY-DEFINER-Funktionen umgehen RLS. Die beiden fuer authenticated
--     erreichbaren (redeem_invite_and_create_profile, is_conversation_member)
--     pruefen die Pause in Abschnitt 5 selbst. Die *_auto_link_profile- und
--     profiles_link_existing_*-Funktionen sind Trigger-Funktionen, kein
--     direkter Lesezugriff.
--   * Supabase Auth selbst (Anmelden, Token erneuern) bleibt moeglich.
--
-- Reversibel
--   Policies "portal_pause_gate" droppen, Funktionen und Tabelle droppen
--   (siehe supabase/portal-pause.md, Abschnitt Rueckbau).

-- 1) Einstellung -----------------------------------------------------------

create table if not exists public.portal_settings (
  id         boolean primary key default true check (id),  -- genau eine Zeile
  admin_only boolean not null default false,
  admin_ids  uuid[]  not null default '{}',
  updated_at timestamptz not null default now()
);

insert into public.portal_settings (id) values (true) on conflict (id) do nothing;

-- RLS an, keine Policy: nur service_role und der Eigentuemer kommen heran.
alter table public.portal_settings enable row level security;
revoke all on table public.portal_settings from public, anon, authenticated;

-- 2) Pruef-Funktionen ------------------------------------------------------

-- true nur fuer ein Konto mit Rolle admin, das ausdruecklich freigegeben ist.
-- Unabhaengig davon, ob die Pause gerade aktiv ist.
create or replace function public.portal_is_allowed_admin()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
    from public.portal_settings s
    join public.profiles p on p.id = auth.uid()
    where p.role = 'admin'
      and p.id = any (s.admin_ids)
  );
$$;

-- true, wenn die Pause aus ist oder der Aufrufer freigegebener Admin ist.
create or replace function public.portal_access_ok()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select not coalesce((select s.admin_only from public.portal_settings s), false)
         or public.portal_is_allowed_admin();
$$;

revoke execute on function public.portal_is_allowed_admin() from public, anon;
revoke execute on function public.portal_access_ok()        from public, anon;
grant  execute on function public.portal_is_allowed_admin() to authenticated, service_role;
grant  execute on function public.portal_access_ok()        to authenticated, service_role;

-- 3) Sperr-Policy auf allen Tabellen in public -----------------------------
--
-- RESTRICTIVE: wird mit den bestehenden Policies UND-verknuepft, kann also
-- nur einschraenken, nie etwas zusaetzlich erlauben.
-- (select ...): Postgres wertet die Funktion einmal pro Abfrage aus statt
-- einmal pro Zeile.

do $$
declare
  t record;
begin
  for t in
    select c.oid::regclass as rel, c.relname, c.relrowsecurity
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind in ('r', 'p')
      and c.relname <> 'portal_settings'
  loop
    if not t.relrowsecurity then
      -- RLS hier nicht stillschweigend einschalten: das wuerde das Verhalten
      -- der Tabelle auch ohne Pause aendern.
      raise warning 'portal_pause_gate: Tabelle % hat kein RLS, Pause wirkt dort nicht', t.relname;
      continue;
    end if;
    execute format('drop policy if exists portal_pause_gate on %s', t.rel);
    execute format(
      'create policy portal_pause_gate on %s as restrictive for all to authenticated '
      || 'using ((select public.portal_access_ok())) '
      || 'with check ((select public.portal_access_ok()))',
      t.rel
    );
  end loop;
end
$$;

-- 4) Storage ---------------------------------------------------------------
--
-- Gilt fuer alle Buckets. Oeffentliche Buckets bleiben ueber ihre
-- oeffentliche URL lesbar (die laeuft nicht ueber RLS). Hochladen, Aendern,
-- Loeschen und das Lesen privater Buckets sind fuer Creator-Sitzungen zu.

drop policy if exists portal_pause_gate on storage.objects;
create policy portal_pause_gate on storage.objects
  as restrictive for all to authenticated
  using ((select public.portal_access_ok()))
  with check ((select public.portal_access_ok()));

-- 5) SECURITY-DEFINER-Funktionen, die angemeldete Sitzungen aufrufen duerfen
--
-- Sie laufen mit Eigentuemer-Rechten und umgehen die Sperr-Policy aus 3).
-- Deshalb hier eine eigene Pruefung (Codex-Review 19.12.2026, P1/P2).

-- Registrierung per Einladungscode: waehrend der Pause fuer alle zu.
-- Funktionskoerper sonst unveraendert (Stand Produktion 19.12.2026).
create or replace function public.redeem_invite_and_create_profile(
  invite_code_input text,
  tiktok_username_input text,
  display_name_input text,
  country_input text,
  language_input text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  invite_record record;
  current_user_id uuid;
begin
  if coalesce((select s.admin_only from public.portal_settings s), false) then
    raise exception 'portal_paused' using errcode = '42501';
  end if;

  current_user_id := auth.uid();
  if current_user_id is null then
    raise exception 'Not authenticated';
  end if;

  select * into invite_record
  from invites
  where code = invite_code_input
    and used_at is null
    and (expires_at is null or expires_at > now())
  for update;

  if invite_record is null then
    raise exception 'Ungültiger oder bereits genutzter Invite-Code';
  end if;

  insert into profiles (
    id, email, tiktok_username, display_name, role, status,
    country, language, onboarding_completed, onboarding_completed_at
  )
  values (
    current_user_id,
    (select email from auth.users where id = current_user_id),
    tiktok_username_input,
    display_name_input,
    invite_record.intended_role,
    'active',
    country_input,
    language_input,
    -- Bei skip_onboarding entfaellt die Einstiegsstrecke: der Zugang ist
    -- sofort nutzbar. Sonst wie bisher der Fragebogen.
    coalesce(invite_record.skip_onboarding, false),
    case when invite_record.skip_onboarding then now() else null end
  );

  update invites
  set used_at = now(), used_by = current_user_id
  where id = invite_record.id;
end;
$function$;

-- Mitgliedschaftspruefung: fuer gesperrte Sitzungen immer false.
-- service_role (auth.role() <> 'authenticated') bleibt unberuehrt.
create or replace function public.is_conversation_member(conv_id uuid, p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $function$
  select (auth.role() is distinct from 'authenticated' or public.portal_access_ok())
     and exists (
       select 1 from public.conversation_members
       where conversation_id = conv_id and profile_id = p_id
     );
$function$;

notify pgrst, 'reload schema';
