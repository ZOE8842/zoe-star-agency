-- 0082 · Schulungs-Sendeweg: Aufträge, Protokoll, RPCs (Agent 07, 22.12.2026) · NICHT EINGESPIELT
--
-- Nesip 22.12.: "Den Senden-Knopf einbauen." Regeln aus dem Auftrag:
--   * Gesendet wird NUR, wenn Nesip in der App selbst drückt und im Dialog bestätigt.
--   * Kein automatischer Versand, keine Zeitpläne, kein Versand durch Agenten.
--   * Jeder Druck wird protokolliert (wer, wann, an wen, Ergebnis).
--   * Doppelversand-Schutz je Creator und Schulung.
-- Ablauf: App -> academy_send_request (nur freigegebener Admin, mit Bestätigungstext) legt Aufträge an.
-- Der Haupt-PC holt sie über /api/sync/akademie-versand (service_role) mit academy_send_claim ab,
-- sendet je Auftrag genau eine Person über den Fold und meldet mit academy_send_finish zurück.
-- Stoppregel (Captcha, Verifikation, Logout, 429): academy_send_stop bricht alle wartenden Aufträge ab.
--
-- Zustände: wartet -> laeuft -> gesendet | unklar | fehler | abgebrochen | uebersprungen
--   gesendet/unklar sperren die Lektion für diese Person dauerhaft (Doppelversand-Schutz).
--   "unklar" = Versand hat begonnen, Ergebnis nicht sicher. Freigabe nur durch den Admin nach Prüfung am Fold
--   (academy_send_release mit "NICHTS ANGEKOMMEN").
--   fehler/abgebrochen/uebersprungen = sicher nichts gesendet, erneutes Drücken möglich.
--
-- Additiv: zwei neue Tabellen, sechs Funktionen. Keine Änderung an bestehenden Objekten.
-- Rückweg: 0082_academy_send_orders_RUECKWEG.sql

create table if not exists public.academy_send_orders (
  id            bigint generated always as identity primary key,
  created_at    timestamptz not null default now(),
  requested_by  uuid not null,                      -- auth.uid() des Admins, der gedrückt hat
  market        text not null check (market in ('DE', 'FR')),
  person_id     text not null check (person_id ~ '^([0-9]{5,25}|@[a-z0-9._]{1,24})$'),
  handle        text not null check (handle ~ '^[A-Za-z0-9._]{1,24}$'),
  lesson_id     text not null check (lesson_id ~ '^[A-Za-z0-9]{1,20}$'),
  lang          text not null check (lang in ('DE', 'FR', 'TR', 'EN')),
  format        text check (format is null or length(format) <= 40),
  paket         text not null check (length(paket) <= 40),
  status        text not null default 'wartet'
                check (status in ('wartet', 'laeuft', 'gesendet', 'unklar', 'fehler', 'abgebrochen', 'uebersprungen')),
  status_at     timestamptz not null default now(),
  note          text check (note is null or length(note) <= 300),
  beleg         text check (beleg is null or length(beleg) <= 200)
);

-- Doppelversand-Schutz: je Creator und Lektion höchstens ein Auftrag in wartet/laeuft/gesendet/unklar,
-- einmal über die Creator-ID und zusätzlich über den Benutzernamen (falls dieselbe Person mit anderer ID käme).
create unique index if not exists academy_send_orders_einmal
  on public.academy_send_orders (person_id, lesson_id)
  where status in ('wartet', 'laeuft', 'gesendet', 'unklar');
create unique index if not exists academy_send_orders_einmal_handle
  on public.academy_send_orders (lower(handle), lesson_id)
  where status in ('wartet', 'laeuft', 'gesendet', 'unklar');
create index if not exists academy_send_orders_status_idx on public.academy_send_orders (status, created_at);

create table if not exists public.academy_send_log (
  id        bigint generated always as identity primary key,
  order_id  bigint references public.academy_send_orders(id) on delete restrict,
  at        timestamptz not null default now(),
  event     text not null check (event in ('bestellt', 'doppelt', 'abgelehnt', 'uebernommen', 'gesendet', 'unklar', 'fehler',
                                           'abgebrochen', 'uebersprungen', 'storniert', 'freigegeben', 'stopp')),
  actor     text not null check (length(actor) <= 80),   -- 'admin:<uuid>' oder 'haupt-pc'
  detail    text check (detail is null or length(detail) <= 300)
);
create index if not exists academy_send_log_order_idx on public.academy_send_log (order_id, at);

-- Zugriff: Lesen nur freigegebene Admins, Portalpause greift. Schreiben NUR über die Funktionen unten,
-- auch nicht direkt über service_role (Supabase vergibt sonst Standardrechte an neue Tabellen).
alter table public.academy_send_orders enable row level security;
alter table public.academy_send_log enable row level security;
revoke all on table public.academy_send_orders from public, anon, authenticated, service_role;
revoke all on table public.academy_send_log from public, anon, authenticated, service_role;
grant select on table public.academy_send_orders to authenticated, service_role;
grant select on table public.academy_send_log to authenticated, service_role;

drop policy if exists academy_send_orders_admin_read on public.academy_send_orders;
create policy academy_send_orders_admin_read on public.academy_send_orders
  for select to authenticated using ((select public.portal_is_allowed_admin()));
drop policy if exists portal_pause_gate on public.academy_send_orders;
create policy portal_pause_gate on public.academy_send_orders
  as restrictive for all to authenticated
  using ((select public.portal_access_ok())) with check ((select public.portal_access_ok()));

drop policy if exists academy_send_log_admin_read on public.academy_send_log;
create policy academy_send_log_admin_read on public.academy_send_log
  for select to authenticated using ((select public.portal_is_allowed_admin()));
drop policy if exists portal_pause_gate on public.academy_send_log;
create policy portal_pause_gate on public.academy_send_log
  as restrictive for all to authenticated
  using ((select public.portal_access_ok())) with check ((select public.portal_access_ok()));

-- ---- App: Nesip drückt "Senden" und bestätigt im Dialog --------------------------------------
-- p_items: [{market, person_id, handle, lesson_id, lang, format, paket}], höchstens 30
-- p_bestaetigung muss genau 'SENDEN <Anzahl>' lauten (der Dialog bildet ihn aus der gezeigten Anzahl).
-- Abgelehnte Versuche eines Admins werden ebenfalls protokolliert (event 'abgelehnt').
create or replace function public.academy_send_request(p_items jsonb, p_bestaetigung text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_actor text;
  v_n int;
  v_item jsonb;
  v_id bigint;
  v_neu int := 0;
  v_doppelt int := 0;
  v_grund text;
begin
  if v_uid is null or public.portal_is_allowed_admin() is not true then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  v_actor := 'admin:' || v_uid;
  v_n := case when jsonb_typeof(p_items) = 'array' then jsonb_array_length(p_items) else -1 end;
  v_grund := case
    when public.portal_access_ok() is not true then 'paused'
    when v_n = -1 then 'bad_request'
    when v_n < 1 or v_n > 30 then 'bad_count'
    when p_bestaetigung is distinct from ('SENDEN ' || v_n) then 'not_confirmed'
  end;
  if v_grund is not null then
    insert into public.academy_send_log (order_id, event, actor, detail) values (null, 'abgelehnt', v_actor, v_grund || ' · ' || greatest(v_n, 0) || ' Einträge');
    return jsonb_build_object('ok', false, 'reason', v_grund);
  end if;
  begin
    for v_item in select * from jsonb_array_elements(p_items) loop
      begin
        insert into public.academy_send_orders (requested_by, market, person_id, handle, lesson_id, lang, format, paket)
        values (v_uid, v_item->>'market', v_item->>'person_id', v_item->>'handle', v_item->>'lesson_id',
                v_item->>'lang', nullif(v_item->>'format', ''), v_item->>'paket')
        returning id into v_id;
        insert into public.academy_send_log (order_id, event, actor, detail)
        values (v_id, 'bestellt', v_actor, '@' || (v_item->>'handle') || ' ' || (v_item->>'lesson_id'));
        v_neu := v_neu + 1;
      exception when unique_violation then
        insert into public.academy_send_log (order_id, event, actor, detail)
        values (null, 'doppelt', v_actor, left('@' || coalesce(v_item->>'handle', '?') || ' ' || coalesce(v_item->>'lesson_id', '?'), 300));
        v_doppelt := v_doppelt + 1;
      end;
    end loop;
  exception when check_violation or not_null_violation or invalid_text_representation then
    -- ganze Bestellung zurückgerollt (Teilblock), nur der abgelehnte Versuch bleibt im Protokoll
    insert into public.academy_send_log (order_id, event, actor, detail) values (null, 'abgelehnt', v_actor, 'bad_item · ' || v_n || ' Einträge');
    return jsonb_build_object('ok', false, 'reason', 'bad_item');
  end;
  return jsonb_build_object('ok', true, 'created', v_neu, 'duplicates', v_doppelt);
end $$;

-- Admin storniert einen wartenden Auftrag. Ein Auftrag, der seit über 30 Minuten "laeuft" (Haupt-PC
-- abgestürzt), wird als "unklar" geschlossen: bleibt für diese Person + Lektion gesperrt.
create or replace function public.academy_send_cancel(p_id bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_n int; v_event text := 'storniert';
begin
  if v_uid is null or public.portal_is_allowed_admin() is not true then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if public.portal_access_ok() is not true then
    return jsonb_build_object('ok', false, 'reason', 'paused');
  end if;
  update public.academy_send_orders set status = 'abgebrochen', status_at = now(), note = 'storniert in der App'
   where id = p_id and status = 'wartet';
  get diagnostics v_n = row_count;
  if v_n = 0 then
    update public.academy_send_orders set status = 'unklar', status_at = now(), note = 'Haupt-PC ohne Rückmeldung, Beleg am Fold prüfen'
     where id = p_id and status = 'laeuft' and status_at < now() - interval '30 minutes';
    get diagnostics v_n = row_count;
    v_event := 'unklar';
  end if;
  if v_n = 1 then
    insert into public.academy_send_log (order_id, event, actor, detail) values (p_id, v_event, 'admin:' || v_uid, 'in der App geschlossen');
  end if;
  return jsonb_build_object('ok', v_n = 1);
end $$;

-- Admin gibt einen "unklar"-Auftrag frei, nachdem er am Fold geprüft hat, dass nichts angekommen ist.
-- Erst danach kann dieselbe Lektion für diese Person neu beauftragt werden.
create or replace function public.academy_send_release(p_id bigint, p_bestaetigung text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_n int;
begin
  if v_uid is null or public.portal_is_allowed_admin() is not true then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if public.portal_access_ok() is not true then
    return jsonb_build_object('ok', false, 'reason', 'paused');
  end if;
  if p_bestaetigung is distinct from 'NICHTS ANGEKOMMEN' then
    return jsonb_build_object('ok', false, 'reason', 'not_confirmed');
  end if;
  update public.academy_send_orders set status = 'fehler', status_at = now(), note = 'freigegeben: laut Prüfung am Fold nichts angekommen'
   where id = p_id and status = 'unklar';
  get diagnostics v_n = row_count;
  if v_n = 1 then
    insert into public.academy_send_log (order_id, event, actor, detail) values (p_id, 'freigegeben', 'admin:' || v_uid, 'nach Prüfung am Fold');
  end if;
  return jsonb_build_object('ok', v_n = 1);
end $$;

-- ---- Haupt-PC (nur service_role über /api/sync/akademie-versand) ---------------------------------
-- Ältesten wartenden Auftrag übernehmen. Eine transaktionale Sperre serialisiert alle Abholungen,
-- damit nie zwei Aufträge gleichzeitig laufen.
create or replace function public.academy_send_claim()
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.academy_send_orders%rowtype;
begin
  perform pg_advisory_xact_lock(820082);
  if exists (select 1 from public.academy_send_orders where status = 'laeuft') then
    return jsonb_build_object('ok', true, 'order', null, 'reason', 'busy');
  end if;
  select * into v from public.academy_send_orders where status = 'wartet'
   order by created_at, id limit 1 for update;
  if not found then
    return jsonb_build_object('ok', true, 'order', null);
  end if;
  update public.academy_send_orders set status = 'laeuft', status_at = now() where id = v.id;
  insert into public.academy_send_log (order_id, event, actor) values (v.id, 'uebernommen', 'haupt-pc');
  return jsonb_build_object('ok', true, 'order', jsonb_build_object(
    'id', v.id, 'market', v.market, 'person_id', v.person_id, 'handle', v.handle, 'lesson_id', v.lesson_id,
    'lang', v.lang, 'format', v.format, 'paket', v.paket, 'created_at', v.created_at));
end $$;

-- Ergebnis melden: nur aus "laeuft" in einen Endzustand
create or replace function public.academy_send_finish(p_id bigint, p_status text, p_note text, p_beleg text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  if p_status is null or p_status not in ('gesendet', 'unklar', 'fehler', 'abgebrochen', 'uebersprungen') then
    return jsonb_build_object('ok', false, 'reason', 'bad_status');
  end if;
  update public.academy_send_orders
     set status = p_status, status_at = now(), note = left(p_note, 300), beleg = left(p_beleg, 200)
   where id = p_id and status = 'laeuft';
  get diagnostics v_n = row_count;
  if v_n = 1 then
    insert into public.academy_send_log (order_id, event, actor, detail) values (p_id, p_status, 'haupt-pc', left(p_note, 300));
  end if;
  return jsonb_build_object('ok', v_n = 1);
end $$;

-- Stoppregel: alle wartenden Aufträge abbrechen (Captcha, Verifikation, Logout, 429, Fehler)
create or replace function public.academy_send_stop(p_note text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  update public.academy_send_orders set status = 'abgebrochen', status_at = now(), note = left('Stopp: ' || coalesce(p_note, ''), 300)
   where status = 'wartet';
  get diagnostics v_n = row_count;
  insert into public.academy_send_log (order_id, event, actor, detail) values (null, 'stopp', 'haupt-pc', left(p_note, 300));
  return jsonb_build_object('ok', true, 'cancelled', v_n);
end $$;

-- Rechte der Funktionen: App-Funktionen nur für angemeldete Nutzer (Prüfung innen), Haupt-PC nur service_role
revoke all on function public.academy_send_request(jsonb, text) from public, anon, service_role;
revoke all on function public.academy_send_cancel(bigint) from public, anon, service_role;
revoke all on function public.academy_send_release(bigint, text) from public, anon, service_role;
revoke all on function public.academy_send_claim() from public, anon, authenticated;
revoke all on function public.academy_send_finish(bigint, text, text, text) from public, anon, authenticated;
revoke all on function public.academy_send_stop(text) from public, anon, authenticated;
grant execute on function public.academy_send_request(jsonb, text) to authenticated;
grant execute on function public.academy_send_cancel(bigint) to authenticated;
grant execute on function public.academy_send_release(bigint, text) to authenticated;
grant execute on function public.academy_send_claim() to service_role;
grant execute on function public.academy_send_finish(bigint, text, text, text) to service_role;
grant execute on function public.academy_send_stop(text) to service_role;

-- Abbruch, falls fremde Policies auf den neuen Tabellen liegen (wie 0074)
do $$
declare fremd text;
begin
  select string_agg(tablename || '.' || policyname, ', ') into fremd from pg_policies
   where schemaname = 'public' and tablename in ('academy_send_orders', 'academy_send_log')
     and policyname not in ('academy_send_orders_admin_read', 'academy_send_log_admin_read', 'portal_pause_gate');
  if fremd is not null then
    raise exception '0082: unerwartete Policies: %', fremd;
  end if;
end $$;

notify pgrst, 'reload schema';
