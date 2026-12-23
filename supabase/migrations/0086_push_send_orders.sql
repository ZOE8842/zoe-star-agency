-- 0086 · Push · Versandaufträge für den Fold-Versand der persönlichen Wochenlinks (Aura/05, 23.12.2026) · NICHT EINGESPIELT
-- NUMMER MIT 00 ABSTIMMEN. Baut auf 0070 und 0077 auf. Muster wie Akademie 0082/0083.
--
-- Codex-P1 von 00 (Hotfix 7.1.9): Das Fold-Skript prüfte bei --freigabe nur ein Textformat und sendete dann
-- selbst, mit --alle für die ganze Liste. Regel F: kein Versand an Creator ohne Nesips Knopfdruck.
-- Neu: Nesip legt in der App (Planung → Push-Runde) per Knopf + Bestätigung "SENDEN <Anzahl>" Aufträge an.
-- Der Haupt-PC holt je Durchgang GENAU EINEN Auftrag ab (Lease-Token, 10 Minuten), meldet sich vor JEDEM
-- Sendeschritt (Heartbeat) und schließt den Auftrag nur mit seinem Token. Ohne gültigen Auftrag: kein Versand.
-- Doppelversand bleibt zusätzlich über 0077 (push_device_sends) gesperrt.

create table if not exists public.push_send_orders (
  id           bigint generated always as identity primary key,
  campaign_id  uuid not null,
  creator_id   text not null check (creator_id ~ '^[0-9]{5,25}$'),
  handle       text not null check (handle ~ '^[A-Za-z0-9._]{1,24}$'),
  status       text not null default 'wartet'
               check (status in ('wartet', 'laeuft', 'gesendet', 'unklar', 'fehler', 'abgebrochen', 'uebersprungen')),
  created_at   timestamptz not null default now(),
  created_by   uuid not null,
  status_at    timestamptz not null default now(),
  lease_token  uuid,
  lease_until  timestamptz,
  note         text check (note is null or length(note) <= 300),
  foreign key (campaign_id, creator_id) references public.push_recipients(campaign_id, creator_id) on delete restrict
);
-- je Runde und Creator höchstens ein offener Auftrag
create unique index if not exists push_send_orders_offen
  on public.push_send_orders (campaign_id, creator_id) where status in ('wartet', 'laeuft');

create table if not exists public.push_send_log (
  id        bigint generated always as identity primary key,
  order_id  bigint,
  at        timestamptz not null default now(),
  event     text not null check (event in ('bestellt', 'doppelt', 'abgelehnt', 'uebernommen', 'gesendet', 'unklar',
                                           'fehler', 'abgebrochen', 'uebersprungen', 'storniert')),
  actor     text not null check (length(actor) <= 80),
  detail    text check (detail is null or length(detail) <= 300)
);

alter table public.push_send_orders enable row level security;
alter table public.push_send_log enable row level security;
-- Codex-P1 (7.2 Runde 3): auch service_role (= Worker-Schlüssel) hat KEINEN direkten Tabellenzugriff;
-- alle Schreibwege laufen über die security-definer-Funktionen (Eigentümer), Supabase-Standardrechte entzogen.
revoke all on public.push_send_orders, public.push_send_log from public, anon, authenticated, service_role;

-- Codex-P1 (7.2 Runde 2): KEINE Admin-ID als Parameter. Anlegen nur in einer angemeldeten Admin-Sitzung.
drop function if exists public.push_send_admin_ok(uuid);
drop function if exists public.push_send_request(uuid, date, text[], text);

-- Anlegen: NUR authenticated in einer Admin-Sitzung (auth.uid() = freigegebener Admin, portal_is_allowed_admin()).
-- service_role (auch der Worker-Schlüssel) darf NICHT anlegen. Die Serveraktion ruft mit dem Sitzungs-Client.
-- p_creator_ids: höchstens 100, je Eintrag Prüfung über push__device_ok (DE, Abgleich frisch, Frist offen,
-- berechtigt, keine Antwort) und Gerätestand (kein laufender/unklarer/gesendeter Geräteversand).
create or replace function public.push_send_request(p_week_start date, p_creator_ids text[], p_bestaetigung text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_admin uuid := auth.uid();
  v_actor text := 'admin:' || coalesce(auth.uid()::text, '-');
  v_camp uuid; v_n int; v_cid text; v_r public.push_recipients%rowtype; v_neu int := 0; v_doppelt int := 0; v_grund text; v_id bigint;
begin
  if v_admin is null or public.portal_is_allowed_admin() is not true then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  v_n := coalesce(array_length(p_creator_ids, 1), 0);
  if v_n < 1 or v_n > 100 or p_bestaetigung is distinct from ('SENDEN ' || v_n) then
    insert into public.push_send_log (event, actor, detail) values ('abgelehnt', v_actor, 'Bestätigung/Anzahl passt nicht');
    return jsonb_build_object('ok', false, 'reason', case when v_n between 1 and 100 then 'not_confirmed' else 'bad_count' end);
  end if;
  select id into v_camp from public.push_campaigns where market = 'DE' and week_start = p_week_start;
  if v_camp is null then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  foreach v_cid in array p_creator_ids loop
    select * into v_r from public.push_recipients where campaign_id = v_camp and creator_id = v_cid;
    if not found then
      raise exception 'push_send_request: unbekannter Empfänger';     -- ganze Anfrage verwerfen
    end if;
    v_grund := public.push__device_ok(v_camp, v_cid);
    if v_grund is null and exists (select 1 from public.push_device_sends d where d.campaign_id = v_camp
                                     and d.creator_id = v_cid and d.status <> 'fehlgeschlagen') then
      v_grund := 'device_send';
    end if;
    -- schon über den Kopierweg der Planung verschickt (aktiver Link ohne Geräteeintrag) -> nicht noch einmal
    -- wie push_device_claim (0077): auch nach einem fehlgeschlagenen Geräteversuch von Hand neu ausgestellt
    if v_grund is null and v_r.token_hash is not null and v_r.link_revoked_at is null
       and not exists (select 1 from public.push_device_sends d where d.campaign_id = v_camp and d.creator_id = v_cid
                         and d.link_revision is not distinct from v_r.link_revision) then
      v_grund := 'link_manual';
    end if;
    if v_grund is not null then
      raise exception 'push_send_request: Empfänger nicht sendbar (%)', v_grund;   -- Stand geändert -> nichts anlegen
    end if;
    begin
      insert into public.push_send_orders (campaign_id, creator_id, handle, created_by)
      values (v_camp, v_cid, v_r.handle, v_admin) returning id into v_id;
      v_neu := v_neu + 1;
      insert into public.push_send_log (order_id, event, actor) values (v_id, 'bestellt', v_actor);
    exception when unique_violation then
      v_doppelt := v_doppelt + 1;
      insert into public.push_send_log (event, actor, detail) values ('doppelt', v_actor, 'schon offener Auftrag');
    end;
  end loop;
  return jsonb_build_object('ok', true, 'created', v_neu, 'duplicates', v_doppelt);
end $$;

-- Abholen mit Lease. Nie zwei Aufträge gleichzeitig laufend. Abgelaufene Runde -> übersprungen.
create or replace function public.push_send_claim()
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.push_send_orders%rowtype; v_token uuid; v_week date; v_grund text;
begin
  perform pg_advisory_xact_lock(860086);
  -- Codex P2: abgestürzter Worker (Lease seit > 5 Min. abgelaufen) blockiert nicht dauerhaft. Der Auftrag wird
  -- "unklar" (keine Wiederholung; Doppelversand bleibt über 0077 gesperrt), die Warteschlange läuft weiter.
  with alt as (
    update public.push_send_orders set status = 'unklar', status_at = now(), lease_token = null, lease_until = null,
           note = 'Haupt-PC ohne Rückmeldung (Lease abgelaufen), Chat am Fold prüfen'
     where status = 'laeuft' and lease_until < now() - interval '5 minutes'
    returning id)
  insert into public.push_send_log (order_id, event, actor, detail) select id, 'unklar', 'haupt-pc', 'Lease abgelaufen' from alt;
  if exists (select 1 from public.push_send_orders where status = 'laeuft') then
    return jsonb_build_object('ok', true, 'order', null, 'reason', 'busy');
  end if;
  loop
    select * into v from public.push_send_orders where status = 'wartet' order by created_at, id limit 1 for update;
    if not found then return jsonb_build_object('ok', true, 'order', null); end if;
    v_grund := public.push__device_ok(v.campaign_id, v.creator_id);
    if v_grund is null then exit; end if;
    update public.push_send_orders set status = 'uebersprungen', status_at = now(), note = 'beim Abholen nicht sendbar: ' || v_grund
     where id = v.id;
    insert into public.push_send_log (order_id, event, actor, detail) values (v.id, 'uebersprungen', 'haupt-pc', v_grund);
  end loop;
  v_token := gen_random_uuid();
  update public.push_send_orders set status = 'laeuft', status_at = now(), lease_token = v_token,
         lease_until = now() + interval '10 minutes' where id = v.id;
  insert into public.push_send_log (order_id, event, actor) values (v.id, 'uebernommen', 'haupt-pc');
  select week_start into v_week from public.push_campaigns where id = v.campaign_id;
  return jsonb_build_object('ok', true, 'order', jsonb_build_object('id', v.id, 'week_start', v_week,
    'creator_id', v.creator_id, 'handle', v.handle, 'token', v_token));
end $$;

-- Vor JEDEM Sendeschritt. ok=false heißt für den Haupt-PC: sofort aufhören, nichts mehr senden.
create or replace function public.push_send_heartbeat(p_id bigint, p_token uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  update public.push_send_orders set lease_until = now() + interval '10 minutes'
   where id = p_id and status = 'laeuft' and lease_token = p_token and lease_until > now();
  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', v_n = 1);
end $$;

create or replace function public.push_send_finish(p_id bigint, p_token uuid, p_status text, p_note text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  if p_status is null or p_status not in ('gesendet', 'unklar', 'fehler', 'abgebrochen', 'uebersprungen') then
    return jsonb_build_object('ok', false, 'reason', 'bad_status');
  end if;
  update public.push_send_orders set status = p_status, status_at = now(), note = left(p_note, 300),
         lease_token = null, lease_until = null
   where id = p_id and status = 'laeuft' and lease_token = p_token;
  get diagnostics v_n = row_count;
  if v_n = 1 then
    insert into public.push_send_log (order_id, event, actor, detail) values (p_id, p_status, 'haupt-pc', left(p_note, 300));
  end if;
  return jsonb_build_object('ok', v_n = 1);
end $$;

-- Storno in der App: wartende Aufträge sofort; laufende erst nach abgelaufener Lease (+5 Min.) als "unklar".
create or replace function public.push_send_cancel(p_id bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_n int; v_event text := 'storniert';
begin
  if v_uid is null or public.portal_is_allowed_admin() is not true then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  update public.push_send_orders set status = 'abgebrochen', status_at = now(), note = 'storniert in der App'
   where id = p_id and status = 'wartet';
  get diagnostics v_n = row_count;
  if v_n = 0 then
    update public.push_send_orders set status = 'unklar', status_at = now(), note = 'Haupt-PC ohne Rückmeldung, Chat am Fold prüfen',
           lease_token = null, lease_until = null
     where id = p_id and status = 'laeuft' and lease_until is not null and lease_until < now() - interval '5 minutes';
    get diagnostics v_n = row_count;
    v_event := 'unklar';
  end if;
  if v_n = 1 then
    insert into public.push_send_log (order_id, event, actor, detail) values (p_id, v_event, 'admin:' || v_uid, 'in der App geschlossen');
  end if;
  return jsonb_build_object('ok', v_n = 1);
end $$;

-- 0077-Plan um zwei Kennzeichen erweitert (Codex P2): link_manual (aktiver Link aus dem Kopierweg ohne Geräteeintrag)
-- und order_offen (wartender/laufender Auftrag). Sonst unverändert.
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
               'device_status', d.status, 'attempt', d.attempt,
               'link_manual', (r.token_hash is not null and r.link_revoked_at is null
                               and (d.creator_id is null or d.link_revision is distinct from r.link_revision)),
               'order_offen', exists (select 1 from public.push_send_orders o where o.campaign_id = c.id
                                        and o.creator_id = r.creator_id and o.status in ('wartet', 'laeuft'))) order by r.handle)
        from public.push_recipients r
        left join public.push_device_sends d on d.campaign_id = r.campaign_id and d.creator_id = r.creator_id
       where r.campaign_id = c.id), '[]'::jsonb));
end $$;
revoke all on function public.push_device_plan(text, date) from public, anon, authenticated;
grant execute on function public.push_device_plan(text, date) to service_role;

-- Übersicht für die App (Zähler je Status der Runde), nur service_role (Serveraktion prüft Admin)
create or replace function public.push_send_stand(p_week_start date)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(o.status, o.n), '{}'::jsonb)
    from (select status, count(*) n from public.push_send_orders s join public.push_campaigns c on c.id = s.campaign_id
           where c.market = 'DE' and c.week_start = p_week_start group by status) o;
$$;

revoke all on function public.push_send_request(date, text[], text) from public, anon, service_role;
revoke all on function public.push_send_claim() from public, anon, authenticated;
revoke all on function public.push_send_heartbeat(bigint, uuid) from public, anon, authenticated;
revoke all on function public.push_send_finish(bigint, uuid, text, text) from public, anon, authenticated;
revoke all on function public.push_send_cancel(bigint) from public, anon, service_role;
revoke all on function public.push_send_stand(date) from public, anon, authenticated;
grant execute on function public.push_send_request(date, text[], text) to authenticated;
grant execute on function public.push_send_claim() to service_role;
grant execute on function public.push_send_heartbeat(bigint, uuid) to service_role;
grant execute on function public.push_send_finish(bigint, uuid, text, text) to service_role;
grant execute on function public.push_send_cancel(bigint) to authenticated;
grant execute on function public.push_send_stand(date) to service_role;

-- =========================================================================================================
-- Codex P1 (Update 7.2): Gerätewege NUR mit laufendem Auftrag + Token. Der alte Weg ohne Auftrag wird gesperrt.
-- push_device_claim/issue/mark (0077) sind ab hier für service_role NICHT mehr ausführbar; der Haupt-PC (und die
-- Route push-device) gehen über push_send_device_* mit Auftrags-ID und Lease-Token. Empfänger und Runde kommen
-- aus dem Auftrag, nicht aus dem Aufruf. Absender fest (Tabelle, nur per Migration änderbar), @stiive42 gesperrt.
-- =========================================================================================================
create table if not exists public.push_send_settings (
  id        int primary key default 1 check (id = 1),
  absender  text not null check (absender ~ '^[a-zA-Z0-9._]{1,24}$' and lower(absender) <> 'stiive42')
);
insert into public.push_send_settings (id, absender) values (1, 'zoelandoo') on conflict (id) do nothing;
alter table public.push_send_settings enable row level security;
revoke all on public.push_send_settings from public, anon, authenticated, service_role;

-- Codex-P1 (7.2 Runde 3): Der Worker-Schlüssel darf die Push-Tabellen aus 0070/0077 nicht direkt beschreiben
-- (sonst ließen sich Linkprüfsummen, Gerätestand oder Antworten an den Funktionen vorbei setzen). Lesen bleibt
-- (lokale Auswertungen wie der Yang-Export). Alle Schreibwege gehen über security-definer-Funktionen.
revoke insert, update, delete, truncate on public.push_campaigns, public.push_recipients, public.push_plan_slots,
  public.push_plan_log, public.push_device_sends from service_role;

-- laufender Auftrag mit passendem Token und gültiger Lease, sonst null
create or replace function public.push__send_order(p_id bigint, p_token uuid)
returns public.push_send_orders language sql stable security definer set search_path = public as $$
  select * from public.push_send_orders
   where id = p_id and status = 'laeuft' and p_token is not null and lease_token = p_token and lease_until > now()
$$;

create or replace function public.push_send_device_claim(p_id bigint, p_token uuid, p_sender_handle text, p_chat_handle text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.push_send_orders%rowtype; v_abs text;
begin
  select * into o from public.push__send_order(p_id, p_token);
  if o.id is null then return jsonb_build_object('ok', false, 'reason', 'no_order'); end if;
  select absender into v_abs from public.push_send_settings where id = 1;
  if v_abs is null or p_sender_handle is null or lower(p_sender_handle) <> lower(v_abs) or lower(p_sender_handle) = 'stiive42' then
    return jsonb_build_object('ok', false, 'reason', 'wrong_sender');
  end if;
  if p_chat_handle is null or lower(p_chat_handle) <> lower(o.handle) then
    return jsonb_build_object('ok', false, 'reason', 'wrong_recipient');
  end if;
  return public.push_device_claim(o.campaign_id, o.creator_id, p_sender_handle, p_chat_handle);
end $$;

create or replace function public.push_send_device_issue(p_id bigint, p_token uuid, p_token_hash text, p_expected_revision integer)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.push_send_orders%rowtype;
begin
  select * into o from public.push__send_order(p_id, p_token);
  if o.id is null then return jsonb_build_object('ok', false, 'reason', 'no_order'); end if;
  -- Codex P2: Woche für den Nachrichtentext kommt aus dem Auftrag, nie vom Aufrufer
  return public.push_device_issue(o.campaign_id, o.creator_id, p_token_hash, p_expected_revision)
         || jsonb_build_object('week_start', (select week_start from public.push_campaigns where id = o.campaign_id));
end $$;

create or replace function public.push_send_device_mark(p_id bigint, p_token uuid, p_status text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.push_send_orders%rowtype;
begin
  select * into o from public.push__send_order(p_id, p_token);
  if o.id is null then return jsonb_build_object('ok', false, 'reason', 'no_order'); end if;
  return public.push_device_mark(o.campaign_id, o.creator_id, p_status, p_note);
end $$;

-- alter Weg ohne Auftrag: entzogen (nur noch intern über die Wrapper oben nutzbar)
revoke all on function public.push_device_claim(uuid, text, text, text) from public, anon, authenticated, service_role;
revoke all on function public.push_device_issue(uuid, text, text, integer) from public, anon, authenticated, service_role;
revoke all on function public.push_device_mark(uuid, text, text, text) from public, anon, authenticated, service_role;
revoke all on function public.push__send_order(bigint, uuid) from public, anon, authenticated, service_role;
revoke all on function public.push_send_device_claim(bigint, uuid, text, text) from public, anon, authenticated;
revoke all on function public.push_send_device_issue(bigint, uuid, text, integer) from public, anon, authenticated;
revoke all on function public.push_send_device_mark(bigint, uuid, text, text) from public, anon, authenticated;
grant execute on function public.push_send_device_claim(bigint, uuid, text, text) to service_role;
grant execute on function public.push_send_device_issue(bigint, uuid, text, integer) to service_role;
grant execute on function public.push_send_device_mark(bigint, uuid, text, text) to service_role;
