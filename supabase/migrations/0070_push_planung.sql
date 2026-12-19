-- =====================================================================
-- 0070_push_planung · Push 1.2 · Backstage-ID + Wochenlink
-- Aura, 19.12.2026. Grundlage: SQL/0070_push_planung_ENTWURF.sql, AN_CLAUDE_PUSH_1.2.md.
--
-- STATUS: nur lokal in isolierter Testdatenbank (PGlite) geprüft.
--         NICHT in Produktion einspielen ohne Nesips Freigabe.
--
-- Inhalt
--   push_campaigns   eine Runde je Markt und Push-Woche (Mittwoch), Frist serverseitig
--   push_invites     persönlicher Link je Creator (Backstage-ID) und Runde, nur Hash des Geheimnisses
--   push_plan_slots  eine aktuelle Antwort je Runde und Creator: Zeiten ODER "kein Push"
--   push_plan_log    jede Änderung als eigene Zeile
--
-- Regeln
--   * Frist = Montag 00:00 Europe/Berlin nach dem Anfrage-Wochenende, berechnet als lokale
--     Kalendergrenze ((Mittwoch - 2 Tage)::timestamp AT TIME ZONE 'Europe/Berlin'), keine festen Offsets.
--     Vorher sind Abgabe und Änderung möglich, ab Montag 00:00:00 geschlossen, außer Nachfrist (grace_until).
--   * Eingabe = Push-Zeit (HH:MM, Berliner Zeit), höchstens eine pro Tag, 1 bis 5 je Woche, oder "kein Push".
--   * Jede Speicherung ersetzt den Wochenstand vollständig (auch entfernte Tage), mit Versionsprüfung.
--   * Kein Portalprofil nötig. Schlüssel ist die Backstage-ID (creator_id), nie der Name.
--   * Link-Geheimnis wird nie gespeichert, nur sein SHA-256 (hex), berechnet im App-Server.
--   * Link-Funktionen nur für service_role (App-Server), Admin-Funktionen nur für den freigegebenen Admin.
--   * FR ist gesperrt (Nesip 19.12.2026: Agentur France nicht Elite). Freischalten nur per neuer Migration.
--   * Kein Versand, keine Trigger auf Nachrichten.
-- =====================================================================

-- Uhr der Push-Funktionen. Eigene Funktion, damit Tests die Fristgrenze prüfen können.
create or replace function public.push_clock()
returns timestamptz language sql stable as $$ select now() $$;

create or replace function public.push_deadline(p_week_start date)
returns timestamptz language sql stable as $$
  select ((p_week_start - 2)::timestamp at time zone 'Europe/Berlin')
$$;

create table if not exists public.push_campaigns (
  id          uuid        primary key default gen_random_uuid(),
  market      text        not null check (market in ('DE','FR')),
  week_start  date        not null check (extract(isodow from week_start) = 3),
  deadline    timestamptz not null,
  grace_until timestamptz,
  created_at  timestamptz not null default now(),
  created_by  uuid,
  unique (market, week_start)
);

create table if not exists public.push_invites (
  campaign_id uuid        not null references public.push_campaigns(id) on delete cascade,
  creator_id  text        not null check (creator_id ~ '^[0-9]{5,25}$'),
  handle      text        not null check (handle ~ '^[a-zA-Z0-9._]{1,24}$'),
  language    text        not null default 'DE' check (language in ('DE','FR','TR','EN')),
  token_hash  text        not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_at  timestamptz not null default now(),
  revoked_at  timestamptz,
  primary key (campaign_id, creator_id)
);

create table if not exists public.push_plan_slots (
  campaign_id uuid        not null references public.push_campaigns(id) on delete cascade,
  creator_id  text        not null,
  decision    text        not null check (decision in ('times','no_push')),
  slots       text[]      not null check (array_length(slots, 1) = 5),
  version     integer     not null default 1 check (version >= 1),
  late        boolean     not null default false,
  source      text        not null default 'link' check (source in ('link','admin')),
  updated_at  timestamptz not null default now(),
  primary key (campaign_id, creator_id),
  foreign key (campaign_id, creator_id) references public.push_invites(campaign_id, creator_id) on delete cascade
);

create table if not exists public.push_plan_log (
  id          bigint      generated always as identity primary key,
  campaign_id uuid        not null,
  creator_id  text        not null,
  old_decision text,
  old_slots   text[],
  new_decision text       not null,
  new_slots   text[]      not null,
  version     integer     not null,
  late        boolean     not null,
  source      text        not null,
  changed_at  timestamptz not null default now()
);

alter table public.push_campaigns  enable row level security;
alter table public.push_invites    enable row level security;
alter table public.push_plan_slots enable row level security;
alter table public.push_plan_log   enable row level security;
-- keine Policies: kein direkter Zugriff für anon/authenticated, nur über die Funktionen unten
revoke all on public.push_campaigns, public.push_invites, public.push_plan_slots, public.push_plan_log from anon, authenticated;

-- ---------------------------------------------------------------------
-- Prüfung der Eingabe (gemeinsam für Link und Admin)
-- ---------------------------------------------------------------------
create or replace function public.push_slots_ok(p_decision text, p_slots text[])
returns boolean language sql immutable as $$
  select p_slots is not null
     and array_length(p_slots, 1) = 5
     and array_position(p_slots, null) is null
     and not exists (select 1 from unnest(p_slots) t where t <> '' and t !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
     and case p_decision
           when 'no_push' then not exists (select 1 from unnest(p_slots) t where t <> '')
           when 'times'   then (select count(*) from unnest(p_slots) t where t <> '') between 1 and 5
           else false
         end
$$;

-- ---------------------------------------------------------------------
-- Link: lesen (speichert nichts)
-- ---------------------------------------------------------------------
create or replace function public.push_link_get(p_token_hash text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  i public.push_invites%rowtype;
  c public.push_campaigns%rowtype;
  s public.push_plan_slots%rowtype;
  v_now timestamptz := public.push_clock();
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  select * into i from public.push_invites where token_hash = p_token_hash and revoked_at is null;
  if not found then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  select * into c from public.push_campaigns where id = i.campaign_id;
  if c.market <> 'DE' then return jsonb_build_object('ok', false, 'reason', 'market_locked'); end if;
  select * into s from public.push_plan_slots where campaign_id = i.campaign_id and creator_id = i.creator_id;
  return jsonb_build_object(
    'ok', true,
    'market', c.market, 'week_start', c.week_start, 'deadline', c.deadline, 'grace_until', c.grace_until,
    'open', v_now < greatest(c.deadline, coalesce(c.grace_until, c.deadline)),
    'late_now', v_now >= c.deadline,
    'handle', i.handle, 'language', i.language,
    'decision', s.decision, 'slots', to_jsonb(s.slots), 'version', coalesce(s.version, 0), 'late', s.late,
    'updated_at', s.updated_at
  );
end $$;

-- ---------------------------------------------------------------------
-- Link: speichern (vollständiger Wochenstand, Versionsprüfung, Frist)
-- ---------------------------------------------------------------------
create or replace function public.push_link_save(
  p_token_hash text, p_decision text, p_slots text[], p_expected_version integer
) returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  i public.push_invites%rowtype;
  c public.push_campaigns%rowtype;
  s public.push_plan_slots%rowtype;
  v_now timestamptz := public.push_clock();
  v_late boolean;
  v_version integer;
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  select * into i from public.push_invites where token_hash = p_token_hash and revoked_at is null;
  if not found then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  select * into c from public.push_campaigns where id = i.campaign_id for share;
  if c.market <> 'DE' then return jsonb_build_object('ok', false, 'reason', 'market_locked'); end if;
  if v_now >= greatest(c.deadline, coalesce(c.grace_until, c.deadline)) then
    return jsonb_build_object('ok', false, 'reason', 'closed');
  end if;
  v_late := v_now >= c.deadline;
  if not public.push_slots_ok(p_decision, p_slots) then
    return jsonb_build_object('ok', false, 'reason', 'bad_slots');
  end if;

  select * into s from public.push_plan_slots
   where campaign_id = i.campaign_id and creator_id = i.creator_id for update;
  if found then
    if s.version <> coalesce(p_expected_version, -1) then
      return jsonb_build_object('ok', false, 'reason', 'conflict', 'version', s.version);
    end if;
    v_version := s.version + 1;
    update public.push_plan_slots
       set decision = p_decision, slots = p_slots, version = v_version, late = v_late,
           source = 'link', updated_at = v_now
     where campaign_id = i.campaign_id and creator_id = i.creator_id;
  else
    if coalesce(p_expected_version, -1) <> 0 then
      return jsonb_build_object('ok', false, 'reason', 'conflict', 'version', 0);
    end if;
    v_version := 1;
    begin
      insert into public.push_plan_slots (campaign_id, creator_id, decision, slots, version, late, source, updated_at)
      values (i.campaign_id, i.creator_id, p_decision, p_slots, 1, v_late, 'link', v_now);
    exception when unique_violation then
      return jsonb_build_object('ok', false, 'reason', 'conflict', 'version', 1);
    end;
  end if;

  insert into public.push_plan_log (campaign_id, creator_id, old_decision, old_slots, new_decision, new_slots,
                                    version, late, source, changed_at)
  values (i.campaign_id, i.creator_id, s.decision, s.slots, p_decision, p_slots, v_version, v_late, 'link', v_now);

  return jsonb_build_object('ok', true, 'version', v_version, 'late', v_late, 'decision', p_decision,
                            'slots', to_jsonb(p_slots), 'week_start', c.week_start);
end $$;

-- ---------------------------------------------------------------------
-- Admin (nur freigegebener Admin, portal_is_allowed_admin aus 0066)
-- ---------------------------------------------------------------------
create or replace function public.push_admin_campaign(p_market text, p_week_start date)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.portal_is_allowed_admin() then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if p_market <> 'DE' then return jsonb_build_object('ok', false, 'reason', 'market_locked'); end if;
  if p_week_start is null or extract(isodow from p_week_start) <> 3 then
    return jsonb_build_object('ok', false, 'reason', 'bad_week');
  end if;
  insert into public.push_campaigns (market, week_start, deadline, created_by)
  values (p_market, p_week_start, public.push_deadline(p_week_start), auth.uid())
  on conflict (market, week_start) do nothing;
  select id into v_id from public.push_campaigns where market = p_market and week_start = p_week_start;
  return jsonb_build_object('ok', true, 'campaign_id', v_id, 'deadline', public.push_deadline(p_week_start));
end $$;

-- Link ausstellen oder neu ausstellen (alter Link wird damit ungültig). Geheimnis erzeugt der App-Server.
create or replace function public.push_admin_invite(
  p_campaign_id uuid, p_creator_id text, p_handle text, p_language text, p_token_hash text
) returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare c public.push_campaigns%rowtype;
begin
  if not public.portal_is_allowed_admin() then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  select * into c from public.push_campaigns where id = p_campaign_id;
  if not found then return jsonb_build_object('ok', false, 'reason', 'no_campaign'); end if;
  if c.market <> 'DE' then return jsonb_build_object('ok', false, 'reason', 'market_locked'); end if;
  insert into public.push_invites (campaign_id, creator_id, handle, language, token_hash)
  values (p_campaign_id, p_creator_id, p_handle, coalesce(p_language, 'DE'), p_token_hash)
  on conflict (campaign_id, creator_id) do update
     set handle = excluded.handle, language = excluded.language, token_hash = excluded.token_hash,
         revoked_at = null, created_at = now();
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.push_admin_revoke(p_campaign_id uuid, p_creator_id text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
begin
  if not public.portal_is_allowed_admin() then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  update public.push_invites set revoked_at = now()
   where campaign_id = p_campaign_id and creator_id = p_creator_id and revoked_at is null;
  return jsonb_build_object('ok', found);
end $$;

-- Nachfrist ab Montag, nur gezielt von Nesip geöffnet; null = keine Nachfrist
create or replace function public.push_admin_grace(p_campaign_id uuid, p_until timestamptz)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
begin
  if not public.portal_is_allowed_admin() then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  update public.push_campaigns set grace_until = p_until where id = p_campaign_id;
  return jsonb_build_object('ok', found);
end $$;

-- Übersicht für Admin und Yang-Export: Status offen / gemeldet / verzichtet / verspätet, keine Link-Hashes
create or replace function public.push_admin_overview(p_campaign_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.portal_is_allowed_admin() then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  return jsonb_build_object('ok', true, 'rows', coalesce((
    select jsonb_agg(jsonb_build_object(
      'creator_id', i.creator_id, 'handle', i.handle, 'language', i.language,
      'revoked', i.revoked_at is not null,
      'status', case when s.creator_id is null then 'offen'
                     when s.late then 'verspaetet'
                     when s.decision = 'no_push' then 'verzichtet'
                     else 'gemeldet' end,
      'decision', s.decision, 'slots', to_jsonb(s.slots), 'version', coalesce(s.version, 0),
      'updated_at', s.updated_at) order by i.handle)
    from public.push_invites i
    left join public.push_plan_slots s on s.campaign_id = i.campaign_id and s.creator_id = i.creator_id
    where i.campaign_id = p_campaign_id), '[]'::jsonb));
end $$;

-- Rechte
revoke all on function public.push_link_get(text) from public, anon, authenticated;
revoke all on function public.push_link_save(text, text, text[], integer) from public, anon, authenticated;
grant execute on function public.push_link_get(text) to service_role;
grant execute on function public.push_link_save(text, text, text[], integer) to service_role;

revoke all on function public.push_admin_campaign(text, date) from public, anon;
revoke all on function public.push_admin_invite(uuid, text, text, text, text) from public, anon;
revoke all on function public.push_admin_revoke(uuid, text) from public, anon;
revoke all on function public.push_admin_grace(uuid, timestamptz) from public, anon;
revoke all on function public.push_admin_overview(uuid) from public, anon;
grant execute on function public.push_admin_campaign(text, date) to authenticated;
grant execute on function public.push_admin_invite(uuid, text, text, text, text) to authenticated;
grant execute on function public.push_admin_revoke(uuid, text) to authenticated;
grant execute on function public.push_admin_grace(uuid, timestamptz) to authenticated;
grant execute on function public.push_admin_overview(uuid) to authenticated;
