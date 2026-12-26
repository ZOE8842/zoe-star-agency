-- 0104 push_auftrag_live_spaeter · ENTWURF, nicht eingespielt, Einspielen nur mit Nesips direktem Ja.
-- Aura/05, 26.12.2026 (Auftrag Oberchat 18:50, Nummer von 00, Register v1.27). Voraussetzung: 0086 und 0102.
--
-- Zweck: Ein Auftrag, dessen Empfängerprofil beim Abholen LIVE war (Profilseite nicht lesbar, nichts gesendet,
-- kein Link ausgestellt), darf vom Worker EINMAL auf „wartet“ zurückgestellt werden. Es ist DERSELBE Auftrag aus
-- Nesips Bestätigung (Regel F), kein neuer. Der zweite Versuch kommt ans Ende der Warteschlange.
--   1. push_send_log.event zusätzlich 'zurueckgestellt'. Das Protokoll ist zugleich der Zähler: je Auftrag
--      höchstens EIN 'zurueckgestellt'-Eintrag (eindeutiger Teilindex, hart in der Datenbank erzwungen).
--   2. push_send_requeue_live(p_id, p_token, p_note), nur service_role: nur Lease-Inhaber, nur Status 'laeuft'
--      (nie nach gesendet/unklar/fehler), nur Notiz „LIVE, später…“, nur ohne Gerätestand (kein claim/issue).
--   3. push_send_claim: wörtlich wie 0086, holt zurückgestellte Aufträge aber erst nach allen anderen.
-- Keine neue Spalte, keine Änderung an bestehenden Zeilen. Idempotent, eine Transaktion, lock_timeout 5 s.
-- Bricht ab (nichts geändert), wenn der Stand abweicht (Tabellen/Funktionen aus 0086 fehlen oder das Protokoll
-- enthält unbekannte Ereignisse). Rückweg: 0104_push_auftrag_live_spaeter_rueckweg_ENTWURF.sql.

begin;
set local lock_timeout = '5s';

do $$
begin
  if to_regclass('public.push_send_orders') is null or to_regclass('public.push_send_log') is null
     or to_regprocedure('public.push_send_claim()') is null or to_regprocedure('public.push__device_ok(uuid,text)') is null then
    raise exception '0104 abgebrochen: Stand aus 0086 fehlt (nichts geändert)';
  end if;
  if exists (select 1 from public.push_send_log where event not in ('bestellt', 'doppelt', 'abgelehnt', 'uebernommen',
               'gesendet', 'unklar', 'fehler', 'abgebrochen', 'uebersprungen', 'storniert', 'zurueckgestellt')) then
    raise exception '0104 abgebrochen: unbekannte Protokollereignisse (nichts geändert)';
  end if;
  -- 00 MITTEL: push_send_claim nur ersetzen, wenn der Rumpf der bekannten Fassung entspricht (0086 oder schon 0104).
  -- Fingerabdruck wie 0103: ohne Kommentare, Leerraum normalisiert.
  if coalesce((select md5(btrim(regexp_replace(regexp_replace(p.prosrc, E'--[^\r\n]*', '', 'g'), '[[:space:]]+', ' ', 'g'))) from pg_proc p where p.oid = 'public.push_send_claim()'::regprocedure and p.prosecdef), '')
     not in ('92578fd30b6808aca8e3e853ab8dc316', '20664789436df7aab984435f7167f29a') then
    raise exception '0104 abgebrochen: push_send_claim weicht von 0086 ab (nichts geändert)';
  end if;
  -- gleichnamiger Index nur mit genau dieser Definition
  -- 00 MITTEL (out97): gleichnamige Relation, die kein Index ist, liefert NULL -> deshalb IS DISTINCT FROM
  if to_regclass('public.push_send_log_einmal_zurueck') is not null
     and pg_get_indexdef(to_regclass('public.push_send_log_einmal_zurueck')) is distinct from 'CREATE UNIQUE INDEX push_send_log_einmal_zurueck ON public.push_send_log USING btree (order_id) WHERE (event = ''zurueckgestellt''::text)' then
    raise exception '0104 abgebrochen: Index push_send_log_einmal_zurueck mit anderer Definition (nichts geändert)';
  end if;
end $$;

alter table public.push_send_log drop constraint if exists push_send_log_event_check;
alter table public.push_send_log add constraint push_send_log_event_check
  check (event in ('bestellt', 'doppelt', 'abgelehnt', 'uebernommen', 'gesendet', 'unklar',
                   'fehler', 'abgebrochen', 'uebersprungen', 'storniert', 'zurueckgestellt'));
-- „einmal“ hart erzwungen: je Auftrag höchstens ein Zurückstellen
create unique index if not exists push_send_log_einmal_zurueck
  on public.push_send_log (order_id) where event = 'zurueckgestellt';

create or replace function public.push_send_requeue_live(p_id bigint, p_token uuid, p_note text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.push_send_orders%rowtype;
begin
  if p_note is null or p_note not like 'LIVE, später%' then
    return jsonb_build_object('ok', false, 'reason', 'nur_live');
  end if;
  -- 00 MITTEL: nur mit gültiger (nicht abgelaufener) Lease, wie heartbeat und die Geräte-Wrapper
  select * into v from public.push_send_orders
   where id = p_id and status = 'laeuft' and lease_token = p_token and lease_until > now() for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  if exists (select 1 from public.push_send_log where order_id = p_id and event = 'zurueckgestellt') then
    return jsonb_build_object('ok', false, 'reason', 'schon_zurueckgestellt');
  end if;
  -- nur solange für diese Person in dieser Runde am Gerät nichts begonnen wurde bzw. der Worker den Gerätestand
  -- nach LIVE beim Rückweg auf „fehlgeschlagen“ gesetzt hat. Hinweis: Bis zum nächsten issue bleibt der zuvor
  -- ausgestellte Link gültig, wird aber nirgends eingefügt; das nächste issue ersetzt ihn (neue Revision/Prüfsumme).
  if exists (select 1 from public.push_device_sends d where d.campaign_id = v.campaign_id and d.creator_id = v.creator_id
               and d.status <> 'fehlgeschlagen') then
    return jsonb_build_object('ok', false, 'reason', 'device_send');
  end if;
  insert into public.push_send_log (order_id, event, actor, detail) values (p_id, 'zurueckgestellt', 'haupt-pc', left(p_note, 300));
  update public.push_send_orders
     set status = 'wartet', status_at = now(), lease_token = null, lease_until = null, note = left(p_note, 300)
   where id = p_id and status = 'laeuft' and lease_token = p_token;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.push_send_requeue_live(bigint, uuid, text) from public, anon, authenticated;
grant execute on function public.push_send_requeue_live(bigint, uuid, text) to service_role;

-- wie 0086, einzige Änderung: zurückgestellte Aufträge zuletzt (Ende des Laufs)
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
    select o.* into v from public.push_send_orders o where o.status = 'wartet'
     order by exists (select 1 from public.push_send_log l where l.order_id = o.id and l.event = 'zurueckgestellt'),
              o.created_at, o.id
     limit 1 for update of o;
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
revoke all on function public.push_send_claim() from public, anon, authenticated;
grant execute on function public.push_send_claim() to service_role;

-- Nachkontrolle: neue Fassung genau wie geprüft
do $$
begin
  if (select md5(btrim(regexp_replace(regexp_replace(p.prosrc, E'--[^\r\n]*', '', 'g'), '[[:space:]]+', ' ', 'g'))) from pg_proc p where p.oid = 'public.push_send_claim()'::regprocedure)
     is distinct from '20664789436df7aab984435f7167f29a' then
    raise exception '0104: Nachkontrolle push_send_claim fehlgeschlagen';
  end if;
  if pg_get_indexdef(to_regclass('public.push_send_log_einmal_zurueck')) is distinct from 'CREATE UNIQUE INDEX push_send_log_einmal_zurueck ON public.push_send_log USING btree (order_id) WHERE (event = ''zurueckgestellt''::text)' then
    raise exception '0104: Nachkontrolle Index push_send_log_einmal_zurueck fehlgeschlagen';
  end if;
end $$;

commit;
