-- =====================================================================
-- 0070_push_planung · Push 1.2 · Backstage-ID + Wochenlink
-- Aura, 19.12.2026. Grundlage: SQL/0070_push_planung_ENTWURF.sql, AN_CLAUDE_PUSH_1.2.md,
-- AN_CLAUDE_ANTWORT_2330_PUSH_0070.md (Antworten auf die vier Fragen).
--
-- STATUS: nur lokal in isolierter Testdatenbank (PGlite) geprüft.
--         NICHT in Produktion einspielen ohne Nesips Freigabe.
--
-- Tabellen
--   push_campaigns    eine Runde je Markt und Push-Woche (Mittwoch); Frist und Stand des Empfängerabgleichs
--   push_recipients   Wochenempfänger aus serverseitiger Quelle (Gruppenabgleich + bestätigte Einzelpersonen),
--                     je Runde und Backstage-ID einmal; optional Link (nur SHA-256 der Linkkennung)
--   push_plan_slots   eine aktuelle Antwort je Runde und Creator: 1–5 Zeiten ("times") ODER fünf leere ("no_push")
--   push_plan_log     jede Änderung und jede Yang-Bestätigung als eigene Zeile (keine Links, keine Texte)
--
-- Regeln
--   * Frist = Montag 00:00 Europe/Berlin vor dem Push-Mittwoch, als lokale Kalendergrenze
--     ((Mittwoch - 2 Tage)::timestamp AT TIME ZONE 'Europe/Berlin'), keine festen Offsets.
--     Mo 00:00:00 ist die erste geschlossene Sekunde. Nachfrist nur gezielt (grace_until).
--   * Eingabe = Push-Zeit (HH:MM, Berliner Zeit), höchstens eine pro Tag. Yang bekommt die Push-Zeit.
--   * Push 1.5 (Nesip 20.12.2026, Vorrang vor 1.2/1.4): Die ERSTE Einreichung je Markt, Person und Mittwoch
--     ist endgültig, auch ein Verzicht. Kein UPDATE, kein Löschen/Neuanlegen (Trigger), neue Links, Neuladen,
--     zwei Geräte und Nachfrist ergeben keine zweite Antwort (reason 'already_submitted').
--     Erwartete Version ist Pflicht und muss 0 sein (NULL = abgelehnt). Speichern und Protokoll atomar.
--   * "offen" = Empfänger ohne Antwort; "gemeldet" / "verzichtet" / "verspätet" aus der Antwort.
--   * Schreiben nur bei vollständigem, frischem Empfängerabgleich und aktueller Berechtigung.
--   * Austritt beim Abgleich = Berechtigung weg und Link widerrufen.
--   * Link-Funktionen nur für service_role (App-Server), Admin-Funktionen nur für den freigegebenen Admin.
--   * FR gesperrt (Nesip 19.12.2026: Agentur France nicht Elite). Freischalten nur per neuer Migration.
--   * Aufbewahrung push_plan_log: Vorschlag 90 Tage, KEINE Löschroutine bis Nesip entscheidet.
--   * Kein Versand, keine Trigger auf Nachrichten.
-- =====================================================================

-- Uhr der Push-Funktionen (eigene Funktion, damit isolierte Tests die Fristgrenze prüfen können)
create or replace function public.push_clock()
returns timestamptz language sql volatile as $$ select clock_timestamp() $$; -- 1.5: Zeit NACH dem Warten auf Sperren

create or replace function public.push_deadline(p_week_start date)
returns timestamptz language sql stable as $$
  select ((p_week_start - 2)::timestamp at time zone 'Europe/Berlin')
$$;

-- Höchstalter des Empfängerabgleichs zum Zeitpunkt des Schreibens
create or replace function public.push_roster_max_age()
returns interval language sql immutable as $$ select interval '48 hours' $$;

-- Gemeinsame reine Prüffunktion für Tabelle und Schreibwege (Antwort 23:30, Frage 1)
create or replace function public.push_slots_ok(p_decision text, p_slots text[])
returns boolean language sql immutable as $$
  select coalesce(
       p_slots is not null
   and array_ndims(p_slots) = 1
   and array_lower(p_slots, 1) = 1
   and array_length(p_slots, 1) = 5
   and array_position(p_slots, null) is null
   and not exists (select 1 from unnest(p_slots) t where t <> '' and t !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
   and case p_decision
         when 'no_push' then not exists (select 1 from unnest(p_slots) t where t <> '')
         when 'times'   then (select count(*) from unnest(p_slots) t where t <> '') between 1 and 5
         else false
       end, false)
$$;

create table if not exists public.push_campaigns (
  id                uuid        primary key default gen_random_uuid(),
  market            text        not null check (market in ('DE','FR')),
  week_start        date        not null check (extract(isodow from week_start) = 3),
  deadline          timestamptz not null,
  grace_until       timestamptz,
  roster_synced_at  timestamptz,                 -- Zeitpunkt des letzten Empfängerabgleichs
  roster_complete   boolean     not null default false,
  roster_source     text,                        -- z. B. 'gruppen+einzeln', 'test'
  roster_hash       text,                        -- Prüfsumme des letzten Abgleichs (gleicher Zeitpunkt = gleicher Inhalt)
  created_at        timestamptz not null default now(),
  created_by        uuid,
  unique (market, week_start)
);

create table if not exists public.push_recipients (
  campaign_id  uuid        not null references public.push_campaigns(id) on delete cascade,
  creator_id   text        not null check (creator_id ~ '^[0-9]{5,25}$'),
  handle       text        not null check (handle ~ '^[a-zA-Z0-9._]{1,24}$'),   -- aus dem bestätigten Bestand
  language     text        not null default 'DE' check (language in ('DE','FR','TR','EN')),
  origin       text        not null check (origin in ('gruppe','einzeln','test')),
  eligible     boolean     not null default true,
  blocked_reason text,
  synced_at    timestamptz not null,
  token_hash   text        unique check (token_hash ~ '^[0-9a-f]{64}$'),           -- nur Prüfsumme der Linkkennung
  link_created_at timestamptz,
  link_revoked_at timestamptz,
  link_revision integer not null default 0,           -- 1.5: Ersatz eines Links nur mit der gelesenen Revision
  primary key (campaign_id, creator_id)
);

create table if not exists public.push_plan_slots (
  campaign_id     uuid        not null,
  creator_id      text        not null,
  decision        text        not null check (decision in ('times','no_push')),
  slots           text[]      not null,
  version         integer     not null default 1 check (version >= 1),
  late            boolean     not null default false,
  source          text        not null check (source in ('creator_link','admin')),
  updated_at      timestamptz not null default now(),
  sent_to_yang_at timestamptz,                    -- nur per push_admin_mark_sent, bei Änderung wieder null
  sent_version    integer,
  primary key (campaign_id, creator_id),
  foreign key (campaign_id, creator_id) references public.push_recipients(campaign_id, creator_id) on delete restrict,
  constraint push_plan_slots_valid check (public.push_slots_ok(decision, slots))
);

create table if not exists public.push_plan_log (
  id           bigint      generated always as identity primary key,
  campaign_id  uuid        not null,
  creator_id   text        not null,
  action       text        not null check (action in ('save','sent_to_yang')),
  status       text        not null,           -- gemeldet / verzichtet / verspaetet / gesendet
  source       text        not null,           -- creator_link / admin
  old_decision text,
  old_slots    text[],
  new_decision text,
  new_slots    text[],
  version      integer     not null,
  changed_at   timestamptz not null,
  changed_by   uuid
);

-- Push 1.5: abgesendete Antworten unveränderlich (kein UPDATE der Antwort, kein DELETE).
-- Erlaubt ist nur der separate Versandvermerk sent_to_yang_at / sent_version.
create or replace function public.push__immutable()
returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'push_plan_slots: abgesendete Antworten dürfen nicht gelöscht werden';
  end if;
  if new.campaign_id is distinct from old.campaign_id or new.creator_id is distinct from old.creator_id
     or new.decision is distinct from old.decision or new.slots is distinct from old.slots
     or new.version is distinct from old.version or new.late is distinct from old.late
     or new.source is distinct from old.source or new.updated_at is distinct from old.updated_at then
    raise exception 'push_plan_slots: abgesendete Antworten sind unveränderlich';
  end if;
  return new;
end $$;
drop trigger if exists push_plan_slots_immutable on public.push_plan_slots;
create trigger push_plan_slots_immutable before update or delete on public.push_plan_slots
  for each row execute function public.push__immutable();

alter table public.push_campaigns  enable row level security;
alter table public.push_recipients enable row level security;
alter table public.push_plan_slots enable row level security;
alter table public.push_plan_log   enable row level security;
-- keine Policies: kein direkter Zugriff für anon/authenticated, nur über die Funktionen unten
revoke all on public.push_campaigns, public.push_recipients, public.push_plan_slots, public.push_plan_log from anon, authenticated;

-- ---------------------------------------------------------------------
-- Gemeinsame Speicherlogik (intern, nicht direkt aufrufbar)
-- ---------------------------------------------------------------------
create or replace function public.push__apply(
  p_campaign_id uuid, p_creator_id text, p_decision text, p_slots text[], p_expected_version integer,
  p_source text, p_actor uuid, p_token_hash text default null
) returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  c public.push_campaigns%rowtype;
  r public.push_recipients%rowtype;
  s public.push_plan_slots%rowtype;
  v_now timestamptz := public.push_clock();
  v_late boolean;
  v_version integer;
  v_status text;
begin
  if p_expected_version is null or p_expected_version < 0 then
    return jsonb_build_object('ok', false, 'reason', 'bad_request');
  end if;
  select * into c from public.push_campaigns where id = p_campaign_id for share;
  if not found then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  if c.market <> 'DE' then return jsonb_build_object('ok', false, 'reason', 'market_locked'); end if;
  -- Empfängerzeile sperren: Widerruf/Neuausstellung und Speichern laufen nacheinander (Codex P2)
  select * into r from public.push_recipients where campaign_id = p_campaign_id and creator_id = p_creator_id for update;
  if not found or r.eligible is not true then return jsonb_build_object('ok', false, 'reason', 'not_eligible'); end if;
  if p_token_hash is not null and (r.token_hash is distinct from p_token_hash or r.link_revoked_at is not null) then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  -- Codex P2 (1.5): Zeit erst NACH dem Warten auf beide Sperren bestimmen, Runde frisch lesen
  v_now := public.push_clock();
  select * into c from public.push_campaigns where id = p_campaign_id;
  -- Abgleich muss vollständig, endlich, nicht in der Zukunft und nicht zu alt sein (Codex P2)
  if c.roster_complete is not true or c.roster_synced_at is null or not isfinite(c.roster_synced_at)
     or c.roster_synced_at > v_now or v_now - c.roster_synced_at > public.push_roster_max_age() then
    return jsonb_build_object('ok', false, 'reason', 'roster_stale');
  end if;
  if v_now >= greatest(c.deadline, coalesce(c.grace_until, c.deadline)) then
    return jsonb_build_object('ok', false, 'reason', 'closed');
  end if;
  v_late := v_now >= c.deadline;
  if not public.push_slots_ok(p_decision, p_slots) then
    return jsonb_build_object('ok', false, 'reason', 'bad_slots');
  end if;
  v_status := case when v_late then 'verspaetet' when p_decision = 'no_push' then 'verzichtet' else 'gemeldet' end;

  -- Push 1.5: Es gibt nur die erste Einreichung. Liegt schon eine Antwort vor, wird nichts geändert.
  select * into s from public.push_plan_slots
   where campaign_id = p_campaign_id and creator_id = p_creator_id;
  if found then
    return jsonb_build_object('ok', false, 'reason', 'already_submitted', 'version', s.version);
  end if;
  if p_expected_version <> 0 then
    return jsonb_build_object('ok', false, 'reason', 'conflict', 'version', 0);
  end if;
  v_version := 1;
  begin
    insert into public.push_plan_slots (campaign_id, creator_id, decision, slots, version, late, source, updated_at)
    values (p_campaign_id, p_creator_id, p_decision, p_slots, 1, v_late, p_source, v_now);
  exception when unique_violation then
    -- parallele Erstabgabe (zwei Geräte/Anfragen): die zweite gilt als bereits eingereicht
    return jsonb_build_object('ok', false, 'reason', 'already_submitted', 'version', 1);
  end;

  insert into public.push_plan_log (campaign_id, creator_id, action, status, source, old_decision, old_slots,
                                    new_decision, new_slots, version, changed_at, changed_by)
  values (p_campaign_id, p_creator_id, 'save', v_status, p_source, s.decision, s.slots,
          p_decision, p_slots, v_version, v_now, p_actor);

  return jsonb_build_object('ok', true, 'version', v_version, 'late', v_late, 'status', v_status,
                            'decision', p_decision, 'slots', to_jsonb(p_slots), 'week_start', c.week_start);
end $$;
revoke all on function public.push__apply(uuid, text, text, text[], integer, text, uuid, text) from public, anon, authenticated;

-- Empfänger zur Linkkennung (nur gültig, nicht widerrufen, berechtigt)
create or replace function public.push__recipient(p_token_hash text)
returns public.push_recipients language sql stable security definer set search_path = public as $$
  select * from public.push_recipients
   where p_token_hash ~ '^[0-9a-f]{64}$' and token_hash = p_token_hash
     and link_revoked_at is null and eligible is true
$$;
revoke all on function public.push__recipient(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Persönlicher Link: lesen (ohne Schreibwirkung) und speichern (begrenzter Weg)
-- ---------------------------------------------------------------------
create or replace function public.push_link_get(p_token_hash text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  r public.push_recipients%rowtype;
  c public.push_campaigns%rowtype;
  s public.push_plan_slots%rowtype;
  v_now timestamptz := public.push_clock();
begin
  select * into r from public.push__recipient(p_token_hash);
  if r.creator_id is null then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  select * into c from public.push_campaigns where id = r.campaign_id;
  if c.market <> 'DE' then return jsonb_build_object('ok', false, 'reason', 'market_locked'); end if;
  select * into s from public.push_plan_slots where campaign_id = r.campaign_id and creator_id = r.creator_id;
  return jsonb_build_object(
    'ok', true,
    'market', c.market, 'week_start', c.week_start, 'deadline', c.deadline, 'grace_until', c.grace_until,
    'open', v_now < greatest(c.deadline, coalesce(c.grace_until, c.deadline)),
    'late_now', v_now >= c.deadline,
    'handle', r.handle, 'language', r.language,
    'decision', s.decision, 'slots', to_jsonb(s.slots), 'version', coalesce(s.version, 0), 'late', s.late,
    'updated_at', s.updated_at
  );
end $$;

create or replace function public.push_link_save(
  p_token_hash text, p_decision text, p_slots text[], p_expected_version integer
) returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare r public.push_recipients%rowtype;
begin
  select * into r from public.push__recipient(p_token_hash);
  if r.creator_id is null then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  return public.push__apply(r.campaign_id, r.creator_id, p_decision, p_slots, p_expected_version, 'creator_link', null, p_token_hash);
end $$;

-- ---------------------------------------------------------------------
-- Admin (nur freigegebener Admin, portal_is_allowed_admin aus 0066)
-- ---------------------------------------------------------------------
create or replace function public.push_admin_campaign(p_market text, p_week_start date)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare v_id uuid;
begin
  if public.portal_is_allowed_admin() is not true then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if p_market is distinct from 'DE' then return jsonb_build_object('ok', false, 'reason', 'market_locked'); end if;
  if p_week_start is null or extract(isodow from p_week_start) <> 3 then
    return jsonb_build_object('ok', false, 'reason', 'bad_week');
  end if;
  insert into public.push_campaigns (market, week_start, deadline, created_by)
  values (p_market, p_week_start, public.push_deadline(p_week_start), auth.uid())
  on conflict (market, week_start) do nothing;
  select id into v_id from public.push_campaigns where market = p_market and week_start = p_week_start;
  return jsonb_build_object('ok', true, 'campaign_id', v_id, 'deadline', public.push_deadline(p_week_start));
end $$;

-- Empfängerabgleich aus serverseitiger Quelle (Gruppen + bestätigte Einzelpersonen).
-- p_rows: [{creator_id, handle, language, origin, eligible, blocked_reason}], p_complete = Abgleich vollständig.
-- Wer nicht mehr in der Liste ist oder gesperrt ist: Berechtigung weg, Link widerrufen. Antworten bleiben erhalten.
-- Gemeinsame Abgleichlogik (intern). Älterer Stand überschreibt keinen neueren.
create or replace function public.push__roster(
  p_campaign_id uuid, p_rows jsonb, p_synced_at timestamptz, p_complete boolean, p_source text
) returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare c public.push_campaigns%rowtype; v_n integer; v_removed integer; v_hash text;
begin
  select * into c from public.push_campaigns where id = p_campaign_id for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  if c.market <> 'DE' then return jsonb_build_object('ok', false, 'reason', 'market_locked'); end if;
  if p_rows is null or p_synced_at is null or p_complete is null or jsonb_typeof(p_rows) is distinct from 'array'
     or not isfinite(p_synced_at) or p_synced_at > public.push_clock() + interval '5 minutes' then
    return jsonb_build_object('ok', false, 'reason', 'bad_request');
  end if;
  if c.roster_synced_at is not null and p_synced_at < c.roster_synced_at then
    return jsonb_build_object('ok', false, 'reason', 'stale_sync', 'roster_synced_at', c.roster_synced_at);
  end if;
  -- Codex P2: gleicher Zeitpunkt -> nur identische Wiederholung zulassen (ohne Änderung), sonst ablehnen
  v_hash := md5(p_rows::text || '|' || p_complete::text);
  if c.roster_synced_at is not null and p_synced_at = c.roster_synced_at then
    if c.roster_hash is not distinct from v_hash then
      return jsonb_build_object('ok', true, 'campaign_id', p_campaign_id, 'rows', 0, 'removed', 0, 'unchanged', true);
    end if;
    return jsonb_build_object('ok', false, 'reason', 'stale_sync', 'roster_synced_at', c.roster_synced_at);
  end if;
  if exists (select 1 from jsonb_array_elements(p_rows) e
              group by e->>'creator_id' having count(*) > 1) then
    return jsonb_build_object('ok', false, 'reason', 'duplicate_id');
  end if;
  insert into public.push_recipients (campaign_id, creator_id, handle, language, origin, eligible, blocked_reason, synced_at)
  select p_campaign_id, e->>'creator_id', e->>'handle', coalesce(e->>'language','DE'), e->>'origin',
         coalesce((e->>'eligible')::boolean, false), e->>'blocked_reason', p_synced_at
    from jsonb_array_elements(p_rows) e
  on conflict (campaign_id, creator_id) do update
     set handle = excluded.handle, language = excluded.language, origin = excluded.origin,
         eligible = excluded.eligible, blocked_reason = excluded.blocked_reason, synced_at = excluded.synced_at,
         link_revoked_at = case when excluded.eligible then push_recipients.link_revoked_at
                                else coalesce(push_recipients.link_revoked_at, public.push_clock()) end;
  get diagnostics v_n = row_count;
  -- Nur ein VOLLSTÄNDIGER Abgleich entfernt Fehlende (Codex P2); ein unvollständiger ergänzt nur
  v_removed := 0;
  if p_complete then
    update public.push_recipients
       set eligible = false, blocked_reason = 'nicht mehr im Abgleich',
           link_revoked_at = coalesce(link_revoked_at, public.push_clock())
     where campaign_id = p_campaign_id
       and creator_id not in (select e->>'creator_id' from jsonb_array_elements(p_rows) e)
       and eligible;
    get diagnostics v_removed = row_count;
  end if;
  update public.push_campaigns
     set roster_synced_at = p_synced_at, roster_complete = p_complete, roster_source = p_source, roster_hash = v_hash
   where id = p_campaign_id;
  return jsonb_build_object('ok', true, 'campaign_id', p_campaign_id, 'rows', v_n, 'removed', v_removed);
end $$;
revoke all on function public.push__roster(uuid, jsonb, timestamptz, boolean, text) from public, anon, authenticated;

create or replace function public.push_admin_roster(
  p_campaign_id uuid, p_rows jsonb, p_synced_at timestamptz, p_complete boolean, p_source text
) returns jsonb language plpgsql volatile security definer set search_path = public as $$
begin
  if public.portal_is_allowed_admin() is not true then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  return public.push__roster(p_campaign_id, p_rows, p_synced_at, p_complete, p_source);
end $$;

-- Dienstweg vom Haupt-PC (POST /api/sync/push-roster, Bearer PUSH_SYNC_BEARER): nur service_role.
-- Legt die Runde bei Bedarf an (nur DE, nur Mittwoch) und übernimmt den Empfängerabgleich.
create or replace function public.push_sync_roster(
  p_market text, p_week_start date, p_rows jsonb, p_synced_at timestamptz, p_complete boolean, p_source text
) returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare v_id uuid;
begin
  if p_market is distinct from 'DE' then return jsonb_build_object('ok', false, 'reason', 'market_locked'); end if;
  if p_week_start is null or extract(isodow from p_week_start) <> 3 then
    return jsonb_build_object('ok', false, 'reason', 'bad_week');
  end if;
  insert into public.push_campaigns (market, week_start, deadline)
  values (p_market, p_week_start, public.push_deadline(p_week_start))
  on conflict (market, week_start) do nothing;
  select id into v_id from public.push_campaigns where market = p_market and week_start = p_week_start;
  return public.push__roster(v_id, p_rows, p_synced_at, p_complete, coalesce(p_source, 'haupt-pc'));
end $$;
revoke all on function public.push_sync_roster(text, date, jsonb, timestamptz, boolean, text) from public, anon, authenticated;
grant execute on function public.push_sync_roster(text, date, jsonb, timestamptz, boolean, text) to service_role;

-- Link ausstellen oder neu ausstellen (alter Link wird ungültig). Linkkennung erzeugt der App-Server.
-- 1.5: Erstausstellung ohne Revision. Ersatz eines vorhandenen Links nur mit der zuvor gelesenen Revision
-- (zwei parallele Anforderungen -> genau eine gewinnt). Nach einer Abgabe wird kein Link mehr ersetzt.
create or replace function public.push_admin_link(
  p_campaign_id uuid, p_creator_id text, p_token_hash text, p_expected_revision integer default null
) returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare r public.push_recipients%rowtype;
begin
  if public.portal_is_allowed_admin() is not true then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then return jsonb_build_object('ok', false, 'reason', 'bad_request'); end if;
  select * into r from public.push_recipients where campaign_id = p_campaign_id and creator_id = p_creator_id for update;
  if not found or r.eligible is not true then return jsonb_build_object('ok', false, 'reason', 'not_eligible'); end if;
  if exists (select 1 from public.push_plan_slots where campaign_id = p_campaign_id and creator_id = p_creator_id) then
    return jsonb_build_object('ok', false, 'reason', 'already_submitted');
  end if;
  if r.token_hash is not null and p_expected_revision is distinct from r.link_revision then
    return jsonb_build_object('ok', false, 'reason', 'stale_revision', 'revision', r.link_revision);
  end if;
  update public.push_recipients
     set token_hash = p_token_hash, link_created_at = public.push_clock(), link_revoked_at = null,
         link_revision = r.link_revision + 1
   where campaign_id = p_campaign_id and creator_id = p_creator_id;
  return jsonb_build_object('ok', true, 'revision', r.link_revision + 1);
end $$;

create or replace function public.push_admin_revoke(p_campaign_id uuid, p_creator_id text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
begin
  if public.portal_is_allowed_admin() is not true then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  update public.push_recipients set link_revoked_at = public.push_clock()
   where campaign_id = p_campaign_id and creator_id = p_creator_id and link_revoked_at is null and token_hash is not null;
  return jsonb_build_object('ok', found);
end $$;

-- Nachfrist ab Montag, nur gezielt von Nesip geöffnet; null = keine Nachfrist
create or replace function public.push_admin_grace(p_campaign_id uuid, p_until timestamptz)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
begin
  if public.portal_is_allowed_admin() is not true then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  update public.push_campaigns set grace_until = p_until where id = p_campaign_id;
  return jsonb_build_object('ok', found);
end $$;

-- Admin trägt eine Antwort ein oder korrigiert sie (gleiche Speicherlogik, Quelle 'admin')
create or replace function public.push_admin_save(
  p_campaign_id uuid, p_creator_id text, p_decision text, p_slots text[], p_expected_version integer
) returns jsonb language plpgsql volatile security definer set search_path = public as $$
begin
  if public.portal_is_allowed_admin() is not true then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  return public.push__apply(p_campaign_id, p_creator_id, p_decision, p_slots, p_expected_version, 'admin', auth.uid());
end $$;

-- Nesips manuelle Bestätigung "an Yang gesendet" für genau diese Version (Kopieren ist kein Versand)
create or replace function public.push_admin_mark_sent(p_campaign_id uuid, p_creator_id text, p_version integer)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare s public.push_plan_slots%rowtype; v_now timestamptz := public.push_clock();
begin
  if public.portal_is_allowed_admin() is not true then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if p_version is null then return jsonb_build_object('ok', false, 'reason', 'bad_request'); end if;
  select * into s from public.push_plan_slots where campaign_id = p_campaign_id and creator_id = p_creator_id for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  if s.version <> p_version then return jsonb_build_object('ok', false, 'reason', 'conflict', 'version', s.version); end if;
  update public.push_plan_slots set sent_to_yang_at = v_now, sent_version = s.version
   where campaign_id = p_campaign_id and creator_id = p_creator_id;
  insert into public.push_plan_log (campaign_id, creator_id, action, status, source, new_decision, new_slots, version, changed_at, changed_by)
  values (p_campaign_id, p_creator_id, 'sent_to_yang', 'gesendet', 'admin', s.decision, s.slots, s.version, v_now, auth.uid());
  return jsonb_build_object('ok', true, 'sent_to_yang_at', v_now);
end $$;

-- Übersicht für Admin und Yang-Export: Wochenliste inkl. "offen", ohne Linkkennungen
create or replace function public.push_admin_overview(p_campaign_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c public.push_campaigns%rowtype;
begin
  if public.portal_is_allowed_admin() is not true then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  select * into c from public.push_campaigns where id = p_campaign_id;
  if not found then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  return jsonb_build_object('ok', true,
    'campaign', jsonb_build_object('market', c.market, 'week_start', c.week_start, 'deadline', c.deadline,
      'grace_until', c.grace_until, 'roster_synced_at', c.roster_synced_at, 'roster_complete', c.roster_complete,
      'roster_source', c.roster_source),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'creator_id', r.creator_id, 'handle', r.handle, 'language', r.language, 'origin', r.origin,
        'eligible', r.eligible, 'blocked_reason', r.blocked_reason,
        'link', case when r.token_hash is null then 'keiner' when r.link_revoked_at is not null then 'widerrufen' else 'aktiv' end,
        'link_revision', r.link_revision,
        'status', case when s.creator_id is null then 'offen'
                       when s.late then 'verspaetet'
                       when s.decision = 'no_push' then 'verzichtet'
                       else 'gemeldet' end,
        'decision', s.decision, 'slots', to_jsonb(s.slots), 'version', coalesce(s.version, 0),
        'source', s.source, 'updated_at', s.updated_at,
        'sent_to_yang_at', s.sent_to_yang_at, 'sent_version', s.sent_version) order by r.handle)
      from public.push_recipients r
      left join public.push_plan_slots s on s.campaign_id = r.campaign_id and s.creator_id = r.creator_id
      where r.campaign_id = p_campaign_id), '[]'::jsonb));
end $$;

-- Übersicht über Markt und Woche (nur lesen, legt keine Runde an)
create or replace function public.push_admin_week(p_market text, p_week_start date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_id uuid;
begin
  if public.portal_is_allowed_admin() is not true then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  select id into v_id from public.push_campaigns where market = p_market and week_start = p_week_start;
  if v_id is null then return jsonb_build_object('ok', false, 'reason', 'no_campaign'); end if;
  return public.push_admin_overview(v_id) || jsonb_build_object('campaign_id', v_id);
end $$;
revoke all on function public.push_admin_week(text, date) from public, anon;
grant execute on function public.push_admin_week(text, date) to authenticated;

-- Rechte
revoke all on function public.push_link_get(text) from public, anon, authenticated;
revoke all on function public.push_link_save(text, text, text[], integer) from public, anon, authenticated;
grant execute on function public.push_link_get(text) to service_role;
grant execute on function public.push_link_save(text, text, text[], integer) to service_role;

revoke all on function public.push_admin_campaign(text, date) from public, anon;
revoke all on function public.push_admin_roster(uuid, jsonb, timestamptz, boolean, text) from public, anon;
revoke all on function public.push_admin_link(uuid, text, text, integer) from public, anon;
revoke all on function public.push_admin_revoke(uuid, text) from public, anon;
revoke all on function public.push_admin_grace(uuid, timestamptz) from public, anon;
revoke all on function public.push_admin_save(uuid, text, text, text[], integer) from public, anon;
revoke all on function public.push_admin_mark_sent(uuid, text, integer) from public, anon;
revoke all on function public.push_admin_overview(uuid) from public, anon;
grant execute on function public.push_admin_campaign(text, date) to authenticated;
grant execute on function public.push_admin_roster(uuid, jsonb, timestamptz, boolean, text) to authenticated;
grant execute on function public.push_admin_link(uuid, text, text, integer) to authenticated;
grant execute on function public.push_admin_revoke(uuid, text) to authenticated;
grant execute on function public.push_admin_grace(uuid, timestamptz) to authenticated;
grant execute on function public.push_admin_save(uuid, text, text, text[], integer) to authenticated;
grant execute on function public.push_admin_mark_sent(uuid, text, integer) to authenticated;
grant execute on function public.push_admin_overview(uuid) to authenticated;
