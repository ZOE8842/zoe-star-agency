-- 0077 · Push 1.9.4 · Geräteversand der persönlichen Wochenlinks (Z-Fold DE) · ENTWURF (Aura/05, 20.12.2026)
-- NUMMER MIT 00 ABSTIMMEN (0076 = live_refresh_requests). Nicht eingespielt, keine Produktionsfreigabe.
--
-- Zweck: Der Versand über das Gerät darf je Woche, Markt und Creator höchstens EINEN Link-Versand auslösen.
-- Der Zustand liegt in der Datenbank (nicht nur lokal), damit Neustart, zweites Gerät oder Doppelstart keine
-- zweite Nachricht erzeugen. Unklare Fälle werden NIE automatisch wiederholt; nur ein Admin gibt sie nach
-- Sichtprüfung wieder frei.
--
-- Zustände je (campaign_id, creator_id):
--   vorbereitet          Gerät hat Profil und Chat geprüft und den Versand beansprucht (noch kein Link)
--   link_ausgestellt     Link wurde erzeugt (Kennung nur einmal an das Gerät übergeben, hier nur Prüfsumme in 0070)
--   gesendet_unbestaetigt Senden-Knopf gedrückt, Eingabefeld danach leer; Zustellung noch nicht gesichtet
--   zugestellt           Zustellung gesichtet (Teilen-Pfeil statt rotem "!"), nur nach Sichtprüfung
--   fehlgeschlagen       nachweislich NICHT gesendet (Fehler vor dem Senden-Tipp); neuer Versuch erlaubt
--   unklar               Ergebnis offen (Abbruch nach/um den Senden-Tipp) -> gesperrt bis Admin-Prüfung
-- "Antwort eingegangen" ergibt sich aus push_plan_slots (0070) und sperrt jeden weiteren Versand.

create table if not exists public.push_device_sends (
  campaign_id   uuid        not null,
  creator_id    text        not null,
  status        text        not null check (status in
                  ('vorbereitet','link_ausgestellt','gesendet_unbestaetigt','zugestellt','fehlgeschlagen','unklar')),
  sender_handle text        not null check (sender_handle ~ '^[a-zA-Z0-9._]{1,24}$'),
  chat_handle   text        not null check (chat_handle ~ '^[a-zA-Z0-9._]{1,24}$'),
  attempt       integer     not null default 1 check (attempt >= 1),
  link_revision integer,
  note          text        check (note is null or length(note) <= 200),
  updated_at    timestamptz not null,
  primary key (campaign_id, creator_id),
  foreign key (campaign_id, creator_id) references public.push_recipients(campaign_id, creator_id) on delete restrict
);
alter table public.push_device_sends enable row level security;
revoke all on public.push_device_sends from anon, authenticated;

-- Gemeinsame Vorprüfung: DE, Abgleich vollständig und frisch, Frist offen, berechtigt, noch keine Antwort
create or replace function public.push__device_ok(p_campaign_id uuid, p_creator_id text)
returns text language plpgsql stable security definer set search_path = public as $$
declare c public.push_campaigns%rowtype; r public.push_recipients%rowtype; v_now timestamptz := public.push_clock();
begin
  select * into c from public.push_campaigns where id = p_campaign_id;
  if not found then return 'invalid'; end if;
  if c.market <> 'DE' then return 'market_locked'; end if;
  if c.roster_complete is not true or c.roster_synced_at is null or not isfinite(c.roster_synced_at)
     or c.roster_synced_at > v_now or v_now - c.roster_synced_at > public.push_roster_max_age() then
    return 'roster_stale';
  end if;
  if v_now >= c.deadline then return 'closed'; end if;   -- Geräteversand nur vor der Frist (keine Nachfrist)
  select * into r from public.push_recipients where campaign_id = p_campaign_id and creator_id = p_creator_id;
  if not found or r.eligible is not true then return 'not_eligible'; end if;
  if r.origin = 'test' and c.roster_source is distinct from 'test' then return 'not_eligible'; end if;
  if exists (select 1 from public.push_plan_slots s where s.campaign_id = p_campaign_id and s.creator_id = p_creator_id) then
    return 'already_submitted';
  end if;
  return null;
end $$;
revoke all on function public.push__device_ok(uuid, text) from public, anon, authenticated;

-- 1) Beanspruchen: NACH Profil- und Chatprüfung am Gerät. chat_handle muss exakt dem Empfänger entsprechen.
create or replace function public.push_device_claim(
  p_campaign_id uuid, p_creator_id text, p_sender_handle text, p_chat_handle text
) returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare r public.push_recipients%rowtype; d public.push_device_sends%rowtype; v_reason text; v_now timestamptz;
begin
  if p_sender_handle is null or p_sender_handle !~ '^[a-zA-Z0-9._]{1,24}$'
     or p_chat_handle is null or p_chat_handle !~ '^[a-zA-Z0-9._]{1,24}$' then
    return jsonb_build_object('ok', false, 'reason', 'bad_request');
  end if;
  select * into r from public.push_recipients where campaign_id = p_campaign_id and creator_id = p_creator_id for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  v_reason := public.push__device_ok(p_campaign_id, p_creator_id);
  if v_reason is not null then return jsonb_build_object('ok', false, 'reason', v_reason); end if;
  -- Empfängerabgleich: geprüfter Chat == bestätigter Handle aus dem Bestand (kein Anzeigename, keine Reihenfolge)
  if lower(r.handle) <> lower(p_chat_handle) then return jsonb_build_object('ok', false, 'reason', 'wrong_recipient'); end if;
  v_now := public.push_clock();
  select * into d from public.push_device_sends where campaign_id = p_campaign_id and creator_id = p_creator_id for update;
  -- Kein Doppelversand mit dem Kopierweg der Planung: wurde dort schon ein Link ausgestellt (ohne Geräteeintrag),
  -- sendet das Gerät nicht. Erst Link in der Planung widerrufen und bewusst entscheiden.
  if not found and r.token_hash is not null and r.link_revoked_at is null then
    return jsonb_build_object('ok', false, 'reason', 'link_manual');
  end if;
  if found then
    if d.status <> 'fehlgeschlagen' then
      return jsonb_build_object('ok', false, 'reason', 'already_' || d.status);
    end if;
    -- Codex P1: nach dem Fehlschlag in der Planung von Hand neu ausgestellt (andere Revision als der Geräteversuch)?
    -- Dann ist ein Link schon unterwegs -> Gerät sendet nicht.
    if r.token_hash is not null and r.link_revoked_at is null and r.link_revision is distinct from d.link_revision then
      return jsonb_build_object('ok', false, 'reason', 'link_manual');
    end if;
    update public.push_device_sends set status = 'vorbereitet', sender_handle = p_sender_handle, chat_handle = lower(p_chat_handle),
           attempt = d.attempt + 1, note = null, updated_at = v_now
     where campaign_id = p_campaign_id and creator_id = p_creator_id;
    return jsonb_build_object('ok', true, 'attempt', d.attempt + 1, 'link_revision', r.link_revision);
  end if;
  insert into public.push_device_sends (campaign_id, creator_id, status, sender_handle, chat_handle, updated_at)
  values (p_campaign_id, p_creator_id, 'vorbereitet', p_sender_handle, lower(p_chat_handle), v_now);
  return jsonb_build_object('ok', true, 'attempt', 1, 'link_revision', r.link_revision);
end $$;

-- 2) Link ausstellen: nur aus 'vorbereitet', mit der beim Beanspruchen gelesenen Revision (alter Link wird ersetzt)
create or replace function public.push_device_issue(
  p_campaign_id uuid, p_creator_id text, p_token_hash text, p_expected_revision integer
) returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare r public.push_recipients%rowtype; d public.push_device_sends%rowtype; v_reason text;
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' or p_expected_revision is null then
    return jsonb_build_object('ok', false, 'reason', 'bad_request');
  end if;
  select * into r from public.push_recipients where campaign_id = p_campaign_id and creator_id = p_creator_id for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  select * into d from public.push_device_sends where campaign_id = p_campaign_id and creator_id = p_creator_id for update;
  if not found or d.status <> 'vorbereitet' then return jsonb_build_object('ok', false, 'reason', 'not_claimed'); end if;
  v_reason := public.push__device_ok(p_campaign_id, p_creator_id);
  if v_reason is not null then return jsonb_build_object('ok', false, 'reason', v_reason); end if;
  if r.link_revision <> p_expected_revision then
    return jsonb_build_object('ok', false, 'reason', 'stale_revision', 'revision', r.link_revision);
  end if;
  update public.push_recipients
     set token_hash = p_token_hash, link_created_at = public.push_clock(), link_revoked_at = null, link_revision = r.link_revision + 1
   where campaign_id = p_campaign_id and creator_id = p_creator_id;
  update public.push_device_sends set status = 'link_ausgestellt', link_revision = r.link_revision + 1, updated_at = public.push_clock()
   where campaign_id = p_campaign_id and creator_id = p_creator_id;
  return jsonb_build_object('ok', true, 'revision', r.link_revision + 1, 'handle', r.handle, 'language', r.language);
end $$;

-- 3) Status setzen: nur erlaubte Übergänge. 'unklar' und 'zugestellt' sind Endzustände für das Gerät.
create or replace function public.push_device_mark(
  p_campaign_id uuid, p_creator_id text, p_status text, p_note text default null
) returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare d public.push_device_sends%rowtype; v_ok boolean;
begin
  select * into d from public.push_device_sends where campaign_id = p_campaign_id and creator_id = p_creator_id for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_claimed'); end if;
  v_ok := case d.status
    when 'vorbereitet'           then p_status in ('fehlgeschlagen')                 -- Abbruch vor dem Ausstellen
    when 'link_ausgestellt'      then p_status in ('gesendet_unbestaetigt', 'fehlgeschlagen', 'unklar')
    when 'gesendet_unbestaetigt' then p_status in ('zugestellt', 'unklar')
    else false end;
  if not v_ok then return jsonb_build_object('ok', false, 'reason', 'bad_transition', 'status', d.status); end if;
  update public.push_device_sends set status = p_status, note = left(p_note, 200), updated_at = public.push_clock()
   where campaign_id = p_campaign_id and creator_id = p_creator_id;
  return jsonb_build_object('ok', true, 'status', p_status);
end $$;

-- 4) Admin: unklaren Versand nach Sichtprüfung freigeben ('fehlgeschlagen' = nicht angekommen) oder als zugestellt bestätigen
create or replace function public.push_admin_device_resolve(p_campaign_id uuid, p_creator_id text, p_status text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare d public.push_device_sends%rowtype;
begin
  if public.portal_is_allowed_admin() is not true then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if p_status not in ('fehlgeschlagen', 'zugestellt') then return jsonb_build_object('ok', false, 'reason', 'bad_request'); end if;
  select * into d from public.push_device_sends where campaign_id = p_campaign_id and creator_id = p_creator_id for update;
  -- auch hängengebliebene Zwischenzustände (Abbruch des Geräts zwischen den Schritten) nach Sichtprüfung lösbar
  if not found or d.status not in ('unklar', 'gesendet_unbestaetigt', 'link_ausgestellt', 'vorbereitet') then
    return jsonb_build_object('ok', false, 'reason', 'bad_transition');
  end if;
  update public.push_device_sends set status = p_status, note = 'admin', updated_at = public.push_clock()
   where campaign_id = p_campaign_id and creator_id = p_creator_id;
  return jsonb_build_object('ok', true, 'status', p_status);
end $$;

-- 5) Plan für das Gerät: Wochenliste ohne Kennungen, mit Versand- und Antwortstand
create or replace function public.push_device_plan(p_market text, p_week_start date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c public.push_campaigns%rowtype;
begin
  select * into c from public.push_campaigns where market = p_market and week_start = p_week_start;
  if not found then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  return jsonb_build_object('ok', true, 'campaign_id', c.id, 'deadline', c.deadline, 'roster_complete', c.roster_complete,
    'roster_synced_at', c.roster_synced_at, 'rows', coalesce((
      select jsonb_agg(jsonb_build_object('creator_id', r.creator_id, 'handle', r.handle, 'language', r.language,
               'eligible', r.eligible, 'origin', r.origin, 'link_revision', r.link_revision,
               'submitted', exists (select 1 from public.push_plan_slots s where s.campaign_id = c.id and s.creator_id = r.creator_id),
               'device_status', d.status, 'attempt', d.attempt) order by r.handle)
        from public.push_recipients r
        left join public.push_device_sends d on d.campaign_id = r.campaign_id and d.creator_id = r.creator_id
       where r.campaign_id = c.id), '[]'::jsonb));
end $$;

-- 6) Kopierweg der Planung (0070 push_admin_link) sperren, solange das Gerät den Versand beansprucht hat
--    (unverändert aus 0070 plus EINE Prüfung; nur 'fehlgeschlagen' gibt den Kopierweg wieder frei)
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
  if exists (select 1 from public.push_device_sends where campaign_id = p_campaign_id and creator_id = p_creator_id
              and status <> 'fehlgeschlagen') then
    return jsonb_build_object('ok', false, 'reason', 'device_send');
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

revoke all on function public.push_device_claim(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.push_device_issue(uuid, text, text, integer) from public, anon, authenticated;
revoke all on function public.push_device_mark(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.push_device_plan(text, date) from public, anon, authenticated;
revoke all on function public.push_admin_device_resolve(uuid, text, text) from public, anon;
grant execute on function public.push_device_claim(uuid, text, text, text) to service_role;
grant execute on function public.push_device_issue(uuid, text, text, integer) to service_role;
grant execute on function public.push_device_mark(uuid, text, text, text) to service_role;
grant execute on function public.push_device_plan(text, date) to service_role;
grant execute on function public.push_admin_device_resolve(uuid, text, text) to authenticated;
