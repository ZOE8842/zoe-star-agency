-- 0083 · Schulungs-Sendeweg härten (Agent 07, 22.12.2026) · baut auf 0082 auf (in Produktion) · NICHT EINGESPIELT
--
-- Codex-Befunde 00 (Runde 2, update-7):
--   P1-1 academy_send_request war für freigegebene Admins direkt aufrufbar; Empfänger, Lektion und Paket kamen
--        ungeprüft aus p_items. Frische-, Verlaufs- und Dialogprüfung der Serveraktion ließen sich umgehen.
--        -> Bestellen nur noch über service_role (die Serveraktion prüft vorher alles). Die RPC prüft die
--           übergebene Admin-ID selbst noch einmal (gleiche Regel wie portal_is_allowed_admin). Die alte
--           Variante für authenticated wird entfernt.
--   P1-2 Ein hängender Auftrag konnte nach 30 Minuten als "unklar" geschlossen und dann freigegeben werden,
--        während der alte Lauf vielleicht weitersendet.
--        -> Lease: claim vergibt ein Token und lease_until (+10 min). Vor JEDEM Sendeschritt muss der Haupt-PC
--           academy_send_heartbeat aufrufen (verlängert nur bei gültigem Token und nicht abgelaufener Lease).
--           Schließen als "unklar" erst, wenn die Lease seit mindestens 5 Minuten abgelaufen ist. Ergebnis
--           melden nur mit Token.
--
-- Additiv: zwei neue Spalten, neue Funktionen bzw. neue Signaturen. Daten bleiben. Rückweg: 0083_..._RUECKWEG.sql

-- Codex R1 P1: Ein Auftrag, den ein 0082-Worker gerade ohne Lease ausführt, könnte sonst nach der Umstellung
-- geschlossen und neu beauftragt werden, während der alte Lauf weitersendet. Deshalb: nur einspielen, wenn
-- nichts läuft (Worker am Haupt-PC vorher aus; bis 0083 ist dort ohnehin kein Versand-Worker aktiv).
do $$
begin
  if exists (select 1 from public.academy_send_orders where status = 'laeuft' and lease_token is null) then
    raise exception '0083: es laufen noch Aufträge ohne Lease. Worker am Haupt-PC stoppen und Aufträge klären, dann erneut einspielen.';
  end if;
exception when undefined_column then
  -- erste Ausführung: Spalte lease_token gibt es noch nicht
  if exists (select 1 from public.academy_send_orders where status = 'laeuft') then
    raise exception '0083: es laufen noch Aufträge ohne Lease. Worker am Haupt-PC stoppen und Aufträge klären, dann erneut einspielen.';
  end if;
end $$;

alter table public.academy_send_orders add column if not exists lease_token uuid;
alter table public.academy_send_orders add column if not exists lease_until timestamptz;

-- Admin-Prüfung für eine übergebene Nutzer-ID (die Serveraktion läuft als service_role, auth.uid() ist dort leer).
-- Ein freigegebener Admin passiert auch die Portalpause; das ist zugleich das Pause-Gate.
create or replace function public.academy_send_admin_ok(p_admin uuid)
returns boolean language sql stable security definer set search_path = pg_catalog, public as $$
  select p_admin is not null and exists (
    select 1 from public.portal_settings s join public.profiles p on p.id = p_admin
     where p.role = 'admin' and p.id = any (s.admin_ids));
$$;

-- P1-1: alte, direkt aufrufbare Variante entfernen
drop function if exists public.academy_send_request(jsonb, text);

-- Bestellen: NUR service_role. p_admin = auth.uid() der Admin-Sitzung, die die Serveraktion geprüft hat.
-- p_items: [{market, person_id, handle, lesson_id, lang, format, paket}], höchstens 30.
-- p_bestaetigung muss genau 'SENDEN <Anzahl>' lauten. Abgelehnte Versuche kommen ins Protokoll.
create or replace function public.academy_send_request(p_admin uuid, p_items jsonb, p_bestaetigung text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor text;
  v_n int;
  v_item jsonb;
  v_id bigint;
  v_neu int := 0;
  v_doppelt int := 0;
  v_grund text;
begin
  if public.academy_send_admin_ok(p_admin) is not true then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  v_actor := 'admin:' || p_admin;
  v_n := case when jsonb_typeof(p_items) = 'array' then jsonb_array_length(p_items) else -1 end;
  v_grund := case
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
        values (p_admin, v_item->>'market', v_item->>'person_id', v_item->>'handle', v_item->>'lesson_id',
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
    insert into public.academy_send_log (order_id, event, actor, detail) values (null, 'abgelehnt', v_actor, 'bad_item · ' || v_n || ' Einträge');
    return jsonb_build_object('ok', false, 'reason', 'bad_item');
  end;
  return jsonb_build_object('ok', true, 'created', v_neu, 'duplicates', v_doppelt);
end $$;

-- Stornieren (Admin-Sitzung): wartend -> abgebrochen. Laufend -> "unklar" erst, wenn die Lease seit
-- mindestens 5 Minuten abgelaufen ist, also frühestens 15 Minuten nach der letzten bestätigten Lease.
-- Fencing (00 7.1 P1): Der Haupt-PC tippt nur höchstens 20 s nach einer bestätigten Lease (Adapter), ein adb-Befehl
-- dauert höchstens 120 s, und der Worker beendet einen Lauf ohne Bestätigung nach 8 Minuten. 15 Minuten liegen weit
-- über 2 x 20 s + 120 s. Solange ein alter Lauf lebt, hält er außerdem die Fold-Sperre; ein neuer Lauf startet dann nicht.
-- Ein neuer Auftrag bekommt beim Abholen ein neues Token; das alte gilt nirgends mehr (heartbeat/finish prüfen es).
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
    update public.academy_send_orders set status = 'unklar', status_at = now(), note = 'Haupt-PC ohne Rückmeldung, Beleg am Fold prüfen',
           lease_token = null, lease_until = null
     where id = p_id and status = 'laeuft' and lease_until is not null and lease_until < now() - interval '5 minutes';
    get diagnostics v_n = row_count;
    v_event := 'unklar';
  end if;
  if v_n = 1 then
    insert into public.academy_send_log (order_id, event, actor, detail) values (p_id, v_event, 'admin:' || v_uid, 'in der App geschlossen');
  end if;
  return jsonb_build_object('ok', v_n = 1);
end $$;

-- Abholen mit Lease (Token + 10 Minuten). Transaktionale Sperre: nie zwei Aufträge gleichzeitig laufend.
create or replace function public.academy_send_claim()
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.academy_send_orders%rowtype; v_token uuid;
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
  v_token := gen_random_uuid();
  update public.academy_send_orders set status = 'laeuft', status_at = now(), lease_token = v_token,
         lease_until = now() + interval '10 minutes' where id = v.id;
  insert into public.academy_send_log (order_id, event, actor) values (v.id, 'uebernommen', 'haupt-pc');
  return jsonb_build_object('ok', true, 'order', jsonb_build_object(
    'id', v.id, 'market', v.market, 'person_id', v.person_id, 'handle', v.handle, 'lesson_id', v.lesson_id,
    'lang', v.lang, 'format', v.format, 'paket', v.paket, 'created_at', v.created_at, 'token', v_token));
end $$;

-- Vor JEDEM Sendeschritt. Verlängert die Lease nur bei laufendem Auftrag, passendem Token und nicht
-- abgelaufener Lease. ok=false heißt für den Haupt-PC: sofort aufhören, nichts mehr senden.
create or replace function public.academy_send_heartbeat(p_id bigint, p_token uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  update public.academy_send_orders set lease_until = now() + interval '10 minutes'
   where id = p_id and status = 'laeuft' and lease_token = p_token and lease_until > now();
  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', v_n = 1);
end $$;

-- Ergebnis melden nur mit dem Token des Laufs, nur aus "laeuft"
drop function if exists public.academy_send_finish(bigint, text, text, text);
create or replace function public.academy_send_finish(p_id bigint, p_token uuid, p_status text, p_note text, p_beleg text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  if p_status is null or p_status not in ('gesendet', 'unklar', 'fehler', 'abgebrochen', 'uebersprungen') then
    return jsonb_build_object('ok', false, 'reason', 'bad_status');
  end if;
  update public.academy_send_orders
     set status = p_status, status_at = now(), note = left(p_note, 300), beleg = left(p_beleg, 200),
         lease_token = null, lease_until = null
   where id = p_id and status = 'laeuft' and lease_token = p_token;
  get diagnostics v_n = row_count;
  if v_n = 1 then
    insert into public.academy_send_log (order_id, event, actor, detail) values (p_id, p_status, 'haupt-pc', left(p_note, 300));
  end if;
  return jsonb_build_object('ok', v_n = 1);
end $$;

-- ---- Restfenster (Codex 7.1): Freigabe erst, wenn der alte Lauf sicher beendet ist -------------------
-- Zwischen der letzten Lease-Prüfung und dem Tipp bleibt ein winziges Fenster. Stirbt der Worker und pausiert
-- der Kindprozess genau dort, könnte er nach Storno + Freigabe noch einmal tippen. Das Fold-Skript hält die
-- geräteweite Fold-Sperre bis zu seinem Prozessende. Der Haupt-PC meldet vor jedem Abholen, dass die Sperre frei
-- ist (academy_send_fold_frei). Ein "unklar"-Auftrag lässt sich erst freigeben, wenn NACH dem Schließen eine
-- solche Meldung kam: dann lebt kein alter Lauf mehr, der noch etwas senden könnte.
create table if not exists public.academy_send_worker (
  id            int primary key default 1 check (id = 1),
  fold_frei_at  timestamptz
);
alter table public.academy_send_worker enable row level security;
revoke all on table public.academy_send_worker from public, anon, authenticated, service_role;
drop policy if exists portal_pause_gate on public.academy_send_worker;
create policy portal_pause_gate on public.academy_send_worker
  as restrictive for all to authenticated
  using ((select public.portal_access_ok())) with check ((select public.portal_access_ok()));

-- p_geprueft_at: Zeitpunkt, zu dem der Haupt-PC die Sperre frei vorfand (er hält sie während der Meldung).
-- Eine verspätet zugestellte alte Meldung (mehr als 30 s Abweichung) zählt nicht (Codex 7.1 R2 P1).
drop function if exists public.academy_send_fold_frei();
create or replace function public.academy_send_fold_frei(p_geprueft_at timestamptz)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if p_geprueft_at is null or abs(extract(epoch from (now() - p_geprueft_at))) > 30 then
    return jsonb_build_object('ok', false, 'reason', 'stale');
  end if;
  insert into public.academy_send_worker (id, fold_frei_at) values (1, p_geprueft_at)
  on conflict (id) do update set fold_frei_at = greatest(public.academy_send_worker.fold_frei_at, excluded.fold_frei_at);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.academy_send_release(p_id bigint, p_bestaetigung text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_n int; v_seit timestamptz;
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
  select status_at into v_seit from public.academy_send_orders where id = p_id and status = 'unklar';
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_unclear');
  end if;
  if not exists (select 1 from public.academy_send_worker where fold_frei_at > v_seit) then
    return jsonb_build_object('ok', false, 'reason', 'fold_busy');
  end if;
  update public.academy_send_orders set status = 'fehler', status_at = now(), note = 'freigegeben: laut Prüfung am Fold nichts angekommen'
   where id = p_id and status = 'unklar';
  get diagnostics v_n = row_count;
  if v_n = 1 then
    insert into public.academy_send_log (order_id, event, actor, detail) values (p_id, 'freigegeben', 'admin:' || v_uid, 'nach Prüfung am Fold');
  end if;
  return jsonb_build_object('ok', v_n = 1);
end $$;

-- Rechte
revoke all on function public.academy_send_fold_frei(timestamptz) from public, anon, authenticated;
grant execute on function public.academy_send_fold_frei(timestamptz) to service_role;
revoke all on function public.academy_send_release(bigint, text) from public, anon, service_role;
grant execute on function public.academy_send_release(bigint, text) to authenticated;
revoke all on function public.academy_send_admin_ok(uuid) from public, anon, authenticated;
revoke all on function public.academy_send_request(uuid, jsonb, text) from public, anon, authenticated;
revoke all on function public.academy_send_cancel(bigint) from public, anon, service_role;
revoke all on function public.academy_send_claim() from public, anon, authenticated;
revoke all on function public.academy_send_heartbeat(bigint, uuid) from public, anon, authenticated;
revoke all on function public.academy_send_finish(bigint, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.academy_send_admin_ok(uuid) to service_role;
grant execute on function public.academy_send_request(uuid, jsonb, text) to service_role;
grant execute on function public.academy_send_cancel(bigint) to authenticated;
grant execute on function public.academy_send_claim() to service_role;
grant execute on function public.academy_send_heartbeat(bigint, uuid) to service_role;
grant execute on function public.academy_send_finish(bigint, uuid, text, text, text) to service_role;

notify pgrst, 'reload schema';
