-- 0088 ENTWURF v5 · B1 „Bestätigen“: manueller Klick als eigener, gebundener Auftrag
-- NUR ENTWURF. NICHT EINSPIELEN ohne Codex-PASS und Nesips direktes „Ja“.
--
-- Auftrag Oberchat 23.12. 07:2x/07:31 (Codex B1-0731):
--   * Manueller Klick serverseitig unveränderlich an Nutzer, Creator, Markt, Raum, Sitzung und Version gebunden.
--   * Eigene Auftrags-ID, Frist ab echtem Klick, nicht bei Polling erneuert.
--   * Automatische Aufträge (check_requested_at) überschreiben oder erledigen ihn nicht: nur ein Ergebnis zu
--     genau dieser Auftrags-ID kann ihn erledigen, einmal. Negativbefund beendet ihn, Ablauf ist sichtbar.
--   * Keine automatische Reservierung nach Abbruch. Keine stillschweigende Lockerung der 3-Minuten-Regel.
--
-- Varianten:
--   A (gezielter frischer LIVE-Beleg je Raum aus bestehender erlaubter Quelle): laut 02 (23.12.) NICHT umsetzbar.
--     Es gibt keine solche Quelle (Feed nicht zielbar, FR-Suche nur Stichwort + Tageslimit, TikTokLive gesperrt,
--     Backstage live_room_list nur eigene Agentur-Creator). Der Einladbarkeitsprüfer liefert kein LIVE-Signal.
--   B: LIVE zählt beim Klick. Anzeige „bei Auswahl LIVE“, keine Aussage über aktuelles LIVE.
--     Eigene Produktentscheidung von Nesip. Umschalter live_take_live_rule():
--       'streng'     = Standard in diesem Entwurf: LIVE-Beleg auch beim Abschluss höchstens 3 Min. alt (keine Lockerung)
--       'beim_klick' = Variante B, nur nach Nesips Entscheidung (Funktion per eigener Migration umstellen)
--
-- Offen benannte Lücken (nicht durch diesen Entwurf gelöst):
--   (a) Raumende ist heute nicht erkennbar: nur der gesperrte Raumleser setzt „ended“, der Feed meldet nur „live“.
--       In 'beim_klick' sperrt eine fehlende Sichtung nach dem Klick NICHT (sonst wieder zweite Sichtung nötig).
--       Gestoppt wird bei ausdrücklichem Ende (status <> 'live'), anderem Raum/anderer Sitzung desselben Creators,
--       Teamwechsel, Fremdreservierung oder negativem/widersprüchlichem Befund nach dem Klick.
--       Folge in 'beim_klick': Ein inzwischen beendetes LIVE kann reserviert werden.
--   (c) Fällt ein Prüflauf aus, verfallen bei 15 Min. Frist laut 02 rechnerisch 78 % (DE) bzw. 68 % (FR) der Klicks.
--       Der Auftrag läuft dann sichtbar als „abgelaufen“ aus. Kein Verlängern durch Polling.
--   Backstage prüft je Block nach Handle: ein Ergebnis kann gleichzeitig für einen automatischen und den manuellen
--   Auftrag gelten. Die room_id im Ergebnis ist die des Auftrags, Backstage bestätigt sie nicht.
--   Restrisiko: live_ingest nimmt für Prüfzeilen ebenfalls die Creator-Sperre (0068), automatische Ergebnisse sind
--   also serialisiert. Übrig bleibt nur ein verspätet gelieferter Befund (älteres checked_at), für beide Wege gleich.
--   Negativbefunde zählen fail-closed auch mit Zeitstempel in der Zukunft (Uhrabweichung, Prüfer-P1).
--   Negativbefunde zählen je Markt (Backstage DE/FR prüft getrennt); eine Reservierung gilt marktübergreifend.
--   OFFENE LÜCKE (Prüfer-P2): live_decide('green') und live_request_check bleiben für authenticated aufrufbar.
--   Eine Reservierung ohne Auftrag ist per direktem RPC weiter möglich, bis eine Folgemigration den Grün-Pfad in
--   live_decide sperrt (erst NACH Umstellung der App, eigene Entscheidung). Der klassische Admin (decideLive,
--   altes LIVE-Raster) nutzt diesen Weg heute; der App-Entwurf prep/b1-klick-app sperrt dort „Übernehmen“.
--   Rückweg: zuerst die App zurückrollen (sie ruft live_take_* auf), dann 0088_rueckweg.
--   Budget: manuelle Prüfungen laufen nicht über live_check_attempt (Stundenbudget); Zählung mit 02 klären.
--
-- Nicht geändert: live_decide, live_request_check, live_check_attempt, live_eligibility_checks.

begin;

create table if not exists public.live_take_orders (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  creator_id text not null check (creator_id ~ '^[A-Za-z0-9_.-]{1,128}$'),
  market text not null check (market in ('DE', 'FR')),
  room_id text not null check (room_id ~ '^[0-9]{1,32}$'),
  room_started_at timestamptz not null,           -- Sitzung (coalesce(started_at, first_seen_at)) beim Klick
  started_known boolean not null default true,    -- false: beim Klick nur first_seen_at bekannt
  expected_version integer not null check (expected_version >= 0),
  clicked_at timestamptz not null default now(),  -- echter Klick, Grundlage der Frist
  click_live_at timestamptz not null,             -- status_at des Raums beim Klick (LIVE beim Klick)
  expires_at timestamptz not null,
  state text not null default 'offen'
    check (state in ('offen', 'erledigt', 'abgelehnt', 'abgelaufen', 'abgebrochen')),
  reason text check (reason is null or reason ~ '^[a-z_]{2,40}$'),
  result_id bigint,
  closed_at timestamptz,
  check (expires_at > clicked_at),
  check ((state = 'offen') = (closed_at is null))
);
-- höchstens ein offener Auftrag je Nutzer und Creator (Doppel-Tab)
create unique index if not exists live_take_orders_one_open
  on public.live_take_orders (user_id, creator_id) where state = 'offen';
create index if not exists live_take_orders_open_market
  on public.live_take_orders (market, clicked_at) where state = 'offen';
alter table public.live_take_orders enable row level security;
revoke all on table public.live_take_orders from public, anon, authenticated;
grant select on table public.live_take_orders to service_role;
-- Pruefer-P3: service_role schreibt nur ueber die Funktionen (Supabase-Standardrechte entziehen)
revoke insert, update, delete, truncate on table public.live_take_orders from service_role;

-- Ergebnisse des Prüfdienstes je manuellem Auftrag. Eigene Tabelle (Codex-P2: kein Konflikt mit dem
-- Unique-Schlüssel von live_eligibility_checks, wenn dasselbe Ergebnis auch automatisch gemeldet wird).
-- Mehrere Meldungen je Auftrag erlaubt (Codex-P1: ein späterer Negativbefund darf nicht verloren gehen).
create table if not exists public.live_take_results (
  id bigint generated always as identity primary key,
  order_id bigint not null references public.live_take_orders (id) on delete cascade,
  market text not null check (market in ('DE', 'FR')),
  creator_id text not null,
  room_id text not null check (room_id ~ '^[0-9]{1,32}$'),
  result text not null check (result in ('eligible', 'not_eligible', 'unknown', 'error')),
  checked_at timestamptz not null,
  source text not null check (source ~ '^[a-z0-9_]{2,40}$'),
  reason text check (reason is null or length(reason) <= 200),
  created_at timestamptz not null default now(),
  unique (order_id, result, checked_at, source)   -- Pruefer-P3: identische Meldung nur einmal
);
create index if not exists live_take_results_creator on public.live_take_results (market, creator_id, checked_at desc);
create index if not exists live_take_results_order on public.live_take_results (order_id, checked_at desc, id desc);
alter table public.live_take_results enable row level security;
revoke all on table public.live_take_results from public, anon, authenticated;
grant select on table public.live_take_results to service_role;
revoke insert, update, delete, truncate on table public.live_take_results from service_role;

-- Frist ab Klick (Entwurf: 15 Min., Wert mit 02/Nesip festlegen)
create or replace function public.live_take_frist() returns interval
  language sql immutable set search_path to 'pg_catalog' as $$ select interval '15 minutes' $$;
-- Sichtungsfrist beim Klick: wie alt die letzte LIVE-Sichtung beim Klick hoechstens sein darf.
-- Standard 3 Min. (geltende Regel). Eine Lockerung (z. B. 15 Min. wie die Anzeigefrist) entscheidet Nesip.
create or replace function public.live_take_klick_frist() returns interval
  language sql immutable set search_path to 'pg_catalog' as $$ select interval '3 minutes' $$;
-- Belegfrist beim Abschluss: Pruefergebnis (und unter 'streng' die Sichtung) hoechstens so alt. Standard 3 Min.
-- Getrennt von live_take_klick_frist(): eine Lockerung der Klickfrist lockert den Abschluss NICHT mit.
create or replace function public.live_take_beleg_frist() returns interval
  language sql immutable set search_path to 'pg_catalog' as $$ select interval '3 minutes' $$;
-- LIVE-Regel beim Abschluss: 'streng' (Standard) oder 'beim_klick' (Variante B, nur nach Nesips Entscheidung)
create or replace function public.live_take_live_rule() returns text
  language sql immutable set search_path to 'pg_catalog' as $$ select 'streng'::text $$;

-- interne Hilfe: Auftrag schließen
create or replace function public.live_take_close(p_id bigint, p_state text, p_reason text)
  returns void language sql security definer set search_path to 'pg_catalog', 'public' as $$
  update public.live_take_orders set state = p_state, reason = p_reason, closed_at = clock_timestamp()
   where id = p_id and state = 'offen';
$$;
revoke all on function public.live_take_close(bigint, text, text) from public, anon, authenticated, service_role;

-- 1) Klick: legt den gebundenen Auftrag an. p_session in ms seit 1970 (wie p.session im Client).
create or replace function public.live_take_click(
  p_creator_id text, p_market text, p_room_id text, p_session bigint, p_expected_version integer)
  returns jsonb language plpgsql security definer set search_path to 'pg_catalog', 'public' as $$
declare
  v_uid uuid := auth.uid();
  v_now timestamptz;
  d public.live_decisions%rowtype;
  r public.live_rooms%rowtype;
  o public.live_take_orders%rowtype;
  v_session timestamptz;
begin
  if not public.portal_is_allowed_admin() or v_uid is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_creator_id is null or p_creator_id !~ '^[A-Za-z0-9_.-]{1,128}$' or p_market is null or p_market not in ('DE', 'FR')
     or p_room_id is null or p_room_id !~ '^[0-9]{1,32}$' or p_session is null or p_session < 0
     or p_session > 253402300799999   -- Pruefer-P3: ausserhalb des Zeitbereichs bad_request statt Ausnahme
     or p_expected_version is null or p_expected_version < 0 then
    return jsonb_build_object('ok', false, 'reason', 'bad_request');
  end if;
  v_session := to_timestamp(p_session / 1000.0);

  perform public.live_lock_creator(p_creator_id);
  v_now := clock_timestamp();   -- Zeit nach Sperrerwerb

  select * into d from public.live_decisions where creator_id = p_creator_id;
  if found and d.state <> 'withdrawn' then return jsonb_build_object('ok', false, 'reason', 'already_decided'); end if;
  if (case when found then d.version else 0 end) <> p_expected_version then
    return jsonb_build_object('ok', false, 'reason', 'version_conflict');
  end if;

  select * into r from public.live_rooms where market = p_market and room_id = p_room_id and creator_id = p_creator_id;
  if not found then return jsonb_build_object('ok', false, 'reason', 'room_unknown'); end if;
  if date_trunc('milliseconds', coalesce(r.started_at, r.first_seen_at)) <> date_trunc('milliseconds', v_session) then
    return jsonb_build_object('ok', false, 'reason', 'session_changed');
  end if;
  if not r.in_master or exists (select 1 from public.live_rooms t where t.creator_id = p_creator_id and t.is_team) then
    return jsonb_build_object('ok', false, 'reason', 'not_candidate');
  end if;
  -- LIVE beim Klick: Sichtung hoechstens live_take_klick_frist() alt (Standard 3 Min., keine Lockerung).
  -- Aeltere Sichtung: KEIN Auftrag, nichts angefordert, Grund live_not_fresh.
  if r.status <> 'live' or r.status_at > v_now or r.status_at < v_now - public.live_take_klick_frist() then
    return jsonb_build_object('ok', false, 'reason', 'live_not_fresh');
  end if;
  -- Codex 0800-2: nur der NEUESTE Raum des Creators ist klickbar (wie buildCandidates: neueste Sichtung,
  -- bei Gleichstand die groessere Raum-ID). Pruefer-P3: marktuebergreifend wie beim Abschluss, sonst waere
  -- der Auftrag von Anfang an chancenlos. Alte Karte bei schon neuerem Raum: kein Auftrag.
  if exists (select 1 from public.live_rooms x where x.creator_id = p_creator_id
               and x.room_id <> p_room_id
               and (x.status_at > r.status_at or (x.status_at = r.status_at and x.room_id > r.room_id))) then
    return jsonb_build_object('ok', false, 'reason', 'anderer_raum');
  end if;

  -- abgelaufene eigene Aufträge sichtbar schließen. Codex-P2: nur für den bereits gesperrten Creator
  -- (kein Creator-übergreifendes Sperren, sonst Deadlock zwischen zwei Klicks desselben Nutzers)
  update public.live_take_orders set state = 'abgelaufen', reason = 'frist', closed_at = clock_timestamp()
   where user_id = v_uid and creator_id = p_creator_id and state = 'offen' and expires_at <= clock_timestamp();

  select * into o from public.live_take_orders where user_id = v_uid and creator_id = p_creator_id and state = 'offen' for update;
  v_now := clock_timestamp();   -- Codex-P2: Zeit nach allen Sperren neu bestimmen
  if found then
    if o.market = p_market and o.room_id = p_room_id and o.room_started_at = coalesce(r.started_at, r.first_seen_at)
       and o.expected_version = p_expected_version then
      -- gleicher Klick (Doppel-Tab, Wiederholung): derselbe Auftrag, Frist NICHT erneuert
      return jsonb_build_object('ok', true, 'order', o.id, 'expires_at', o.expires_at, 'reused', true);
    end if;
    perform public.live_take_close(o.id, 'abgebrochen', 'neuer_klick');
  end if;

  insert into public.live_take_orders (user_id, creator_id, market, room_id, room_started_at, started_known,
                                       expected_version, clicked_at, click_live_at, expires_at)
  values (v_uid, p_creator_id, p_market, p_room_id, coalesce(r.started_at, r.first_seen_at), r.started_at is not null,
          p_expected_version, v_now, r.status_at, v_now + public.live_take_frist())
  returning * into o;
  return jsonb_build_object('ok', true, 'order', o.id, 'expires_at', o.expires_at, 'reused', false);
end;
$$;

-- 2) Abschluss: vom Client gepollt. Reserviert nur mit genau diesem Auftrag zugeordnetem, frischem Ergebnis.
create or replace function public.live_take_finish(p_order_id bigint)
  returns jsonb language plpgsql security definer set search_path to 'pg_catalog', 'public' as $$
declare
  v_uid uuid := auth.uid();
  v_now timestamptz;
  o public.live_take_orders%rowtype;
  d public.live_decisions%rowtype;
  r public.live_rooms%rowtype;
  c public.live_take_results%rowtype;
  v_has boolean;
  v_version integer;
  v_creator text;
begin
  if not public.portal_is_allowed_admin() or v_uid is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  select creator_id into v_creator from public.live_take_orders where id = p_order_id and user_id = v_uid;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_owner'); end if;
  -- Sperrreihenfolge überall: erst Creator, dann Auftrag
  perform public.live_lock_creator(v_creator);
  select * into o from public.live_take_orders where id = p_order_id for update;
  v_now := clock_timestamp();   -- Codex-P2: Zeit NACH Sperrerwerb, sonst Frist trotz Wartezeit eingefroren

  if o.state <> 'offen' then return jsonb_build_object('ok', false, 'state', o.state, 'reason', o.reason); end if;
  if v_now >= o.expires_at then
    perform public.live_take_close(o.id, 'abgelaufen', 'frist');
    return jsonb_build_object('ok', false, 'state', 'abgelaufen', 'reason', 'frist');
  end if;

  -- ausdrückliches Ende, andere Sitzung, Teamwechsel, Kandidatenstatus
  select * into r from public.live_rooms where market = o.market and room_id = o.room_id and creator_id = o.creator_id;
  if not found then perform public.live_take_close(o.id, 'abgelehnt', 'room_unknown');
    return jsonb_build_object('ok', false, 'state', 'abgelehnt', 'reason', 'room_unknown'); end if;
  -- Pruefer-P2: war beim Klick nur first_seen_at bekannt, ist ein nachgelieferter started_at <= dieser Zeit
  -- dieselbe Sitzung (live_ingest fuellt started_at per coalesce nach)
  if coalesce(r.started_at, r.first_seen_at) <> o.room_started_at
     and not (not o.started_known and r.started_at is not null and r.started_at <= o.room_started_at) then
    perform public.live_take_close(o.id, 'abgelehnt', 'session_changed');
    return jsonb_build_object('ok', false, 'state', 'abgelehnt', 'reason', 'session_changed'); end if;
  if r.status = 'ended' then
    perform public.live_take_close(o.id, 'abgelehnt', 'ended');
    return jsonb_build_object('ok', false, 'state', 'abgelehnt', 'reason', 'ended'); end if;
  -- Pruefer-P3: unknown/error ist kein belegtes Ende -> nicht reservieren, offen lassen
  if r.status <> 'live' then
    return jsonb_build_object('ok', false, 'state', 'offen', 'reason', 'status_unklar'); end if;
  if exists (select 1 from public.live_rooms t where t.creator_id = o.creator_id and t.is_team) or not r.in_master then
    perform public.live_take_close(o.id, 'abgelehnt', 'not_candidate');
    return jsonb_build_object('ok', false, 'state', 'abgelehnt', 'reason', 'not_candidate'); end if;
  -- Codex 0800-2: neu absichern. Gestoppt wird durch einen anderen Raum, dessen Sitzung NACH der geklickten
  -- begann (egal ob live oder beendet), oder einen anderen LIVE-Raum, der seit der Klick-Sichtung neuer ist
  -- (Gleichstand: groessere Raum-ID). Das Ende eines AELTEREN Raums (Sitzung frueher, status <> 'live') stoppt nicht.
  if exists (select 1 from public.live_rooms x where x.creator_id = o.creator_id and x.room_id <> o.room_id
               and (coalesce(x.started_at, x.first_seen_at) > o.room_started_at
                    or (x.status = 'live' and (x.status_at > o.click_live_at
                         or (x.status_at = o.click_live_at and x.room_id > o.room_id))))) then
    perform public.live_take_close(o.id, 'abgelehnt', 'anderer_raum');
    return jsonb_build_object('ok', false, 'state', 'abgelehnt', 'reason', 'anderer_raum'); end if;

  -- Pruefer-P3 (7054c37): im zweiten Tab fuer mich ausgeblendet -> nicht reservieren
  -- live_personal_hides besteht in Produktion (persoenliches Ausblenden, Paket ZOE 1.4)
  if exists (
       select 1 from public.live_personal_hides h where h.user_id = v_uid and h.creator_id = o.creator_id) then
    perform public.live_take_close(o.id, 'abgelehnt', 'ausgeblendet');
    return jsonb_build_object('ok', false, 'state', 'abgelehnt', 'reason', 'ausgeblendet'); end if;

  -- Fremdreservierung / Versionswechsel
  select * into d from public.live_decisions where creator_id = o.creator_id for update;
  v_has := found;
  if (v_has and d.state <> 'withdrawn') or (case when v_has then d.version else 0 end) <> o.expected_version then
    perform public.live_take_close(o.id, 'abgelehnt', 'version_conflict');
    return jsonb_build_object('ok', false, 'state', 'abgelehnt', 'reason', 'version_conflict'); end if;

  -- negativer oder widersprüchlicher Befund nach dem Klick (jede Quelle, jeder Auftrag) beendet
  if exists (select 1 from public.live_eligibility_checks x where x.market = o.market and x.creator_id = o.creator_id
               and x.checked_at >= o.clicked_at and x.result <> 'eligible')
     or exists (select 1 from public.live_take_results y where y.market = o.market and y.creator_id = o.creator_id
               and y.checked_at >= o.clicked_at and y.result <> 'eligible') then
    -- Pruefer-P1: KEINE Obergrenze checked_at <= jetzt (Zukunftszeit durch Uhrabweichung zaehlt fail-closed)
    perform public.live_take_close(o.id, 'abgelehnt', 'negativ');
    return jsonb_build_object('ok', false, 'state', 'abgelehnt', 'reason', 'negativ'); end if;

  -- 'streng': LIVE-Beleg auch beim Abschluss höchstens 3 Min. alt. Nicht schließen: eine neue Sichtung kann kommen.
  -- Codex 0800-1: dazu eine Sichtung NACH dem Klick (wie die geltende Regel status_at >= Anforderung).
  if public.live_take_live_rule() <> 'beim_klick'
     and (r.status_at < o.clicked_at or r.status_at < v_now - public.live_take_beleg_frist() or r.status_at > v_now) then
    return jsonb_build_object('ok', false, 'state', 'offen', 'reason', 'live_nicht_frisch'); end if;

  select * into c from public.live_take_results where order_id = o.id and checked_at <= v_now
   order by checked_at desc, id desc limit 1;
  if not found then return jsonb_build_object('ok', false, 'state', 'offen', 'reason', 'wartet'); end if;
  if c.result <> 'eligible' or c.room_id is distinct from o.room_id or c.checked_at < o.clicked_at then
    perform public.live_take_close(o.id, 'abgelehnt', 'negativ');
    return jsonb_build_object('ok', false, 'state', 'abgelehnt', 'reason', 'negativ'); end if;
  -- Einladbarkeit bleibt an die Belegfrist gebunden (kein Reservieren auf altem Ergebnis).
  -- Pruefer-P2: nicht schliessen, offen lassen; live_take_open liefert den Auftrag dann erneut zur Pruefung.
  if c.checked_at < v_now - public.live_take_beleg_frist() then
    return jsonb_build_object('ok', false, 'state', 'offen', 'reason', 'beleg_alt'); end if;

  v_version := (case when v_has then d.version else 0 end) + 1;
  insert into public.live_decisions as t (creator_id, handle, market, room_id, room_started_at, state, version,
                                          checked_at, decided_by, decided_at)
  values (o.creator_id, r.handle, o.market, o.room_id, o.room_started_at, 'green', v_version, c.checked_at, v_uid, v_now)
  on conflict (creator_id) do update set
    handle = excluded.handle, market = excluded.market, room_id = excluded.room_id,
    room_started_at = excluded.room_started_at, state = excluded.state, version = excluded.version,
    checked_at = excluded.checked_at, decided_by = excluded.decided_by, decided_at = excluded.decided_at
  where t.version = o.expected_version and t.state = 'withdrawn';
  if not found then
    perform public.live_take_close(o.id, 'abgelehnt', 'version_conflict');
    return jsonb_build_object('ok', false, 'state', 'abgelehnt', 'reason', 'version_conflict'); end if;
  insert into public.live_decision_log (creator_id, version, state, market, room_id, checked_at, decided_by)
  values (o.creator_id, v_version, 'green', o.market, o.room_id, c.checked_at, v_uid);
  update public.live_take_orders set state = 'erledigt', reason = null, result_id = c.id, closed_at = v_now where id = o.id;
  return jsonb_build_object('ok', true, 'state', 'erledigt', 'version', v_version);
end;
$$;

-- 3) Abbrechen (Nutzer). Danach reserviert nichts mehr automatisch.
create or replace function public.live_take_cancel(p_order_id bigint)
  returns jsonb language plpgsql security definer set search_path to 'pg_catalog', 'public' as $$
declare v_uid uuid := auth.uid();
begin
  if not public.portal_is_allowed_admin() or v_uid is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  update public.live_take_orders set state = 'abgebrochen', reason = 'nutzer', closed_at = clock_timestamp()
   where id = p_order_id and user_id = v_uid and state = 'offen';
  return jsonb_build_object('ok', found);
end;
$$;

-- 4) Prüfdienst (service_role): offene Aufträge lesen und Ergebnis genau einem Auftrag zuordnen
create or replace function public.live_take_open(p_market text)
  returns table (order_id bigint, creator_id text, handle text, room_id text, clicked_at timestamptz, expires_at timestamptz,
                 needs_check boolean)
  language sql stable security definer set search_path to 'pg_catalog', 'public' as $$
  -- needs_check: noch kein Ergebnis oder das neueste ist aelter als die Belegfrist (erneut pruefen)
  select o.id, o.creator_id, r.handle, o.room_id, o.clicked_at, o.expires_at,
         not exists (select 1 from public.live_take_results y where y.order_id = o.id
                       and y.checked_at >= now() - public.live_take_beleg_frist())
    from public.live_take_orders o
    join public.live_rooms r on r.market = o.market and r.room_id = o.room_id and r.creator_id = o.creator_id
   where o.market = p_market and o.state = 'offen' and o.expires_at > now()
     -- Pruefer-P2 (c82fdfc): kein Pruefbudget fuer Auftraege, die finish sicher ablehnt
     and r.status <> 'ended'
     and not exists (select 1 from public.live_eligibility_checks x where x.market = o.market and x.creator_id = o.creator_id
                       and x.checked_at >= o.clicked_at and x.result <> 'eligible')
     and not exists (select 1 from public.live_take_results y where y.market = o.market and y.creator_id = o.creator_id
                       and y.checked_at >= o.clicked_at and y.result <> 'eligible')
     and not exists (select 1 from public.live_personal_hides h where h.user_id = o.user_id and h.creator_id = o.creator_id)
   order by o.clicked_at;
$$;

create or replace function public.live_take_report(
  p_order_id bigint, p_result text, p_checked_at timestamptz, p_room_id text, p_source text, p_reason text default null)
  returns text language plpgsql security definer set search_path to 'pg_catalog', 'public' as $$
declare
  o public.live_take_orders%rowtype;
  v_creator text;
  v_now timestamptz;
begin
  if p_result is null or p_result not in ('eligible', 'not_eligible', 'unknown', 'error')
     or p_source is null or p_source !~ '^[a-z0-9_]{2,40}$' or p_checked_at is null then return 'bad_request'; end if;
  select creator_id into v_creator from public.live_take_orders where id = p_order_id;
  if not found then return 'unknown_order'; end if;
  -- Codex-P1: gleiche Sperrreihenfolge wie live_take_finish (erst Creator, dann Auftrag)
  perform public.live_lock_creator(v_creator);
  select * into o from public.live_take_orders where id = p_order_id for update;
  v_now := clock_timestamp();
  if p_room_id is distinct from o.room_id then return 'wrong_room'; end if;
  if p_checked_at < o.clicked_at then return 'bad_time'; end if;
  -- Pruefer-P1: Zukunftszeit (Uhrabweichung). eligible wird abgelehnt, ein Negativbefund NIE verworfen,
  -- sondern auf jetzt gekappt gespeichert (fail-closed).
  if p_checked_at > v_now and p_result = 'eligible' then return 'bad_time'; end if;
  -- Codex-P1 (3c0a3eb): auch für geschlossene/abgelaufene Aufträge speichern. Ein verspäteter Negativbefund
  -- muss parallele offene Aufträge desselben Creators beenden. Der geschlossene Auftrag selbst wird nie mehr
  -- erledigt (finish verlangt state 'offen').
  insert into public.live_take_results (order_id, market, creator_id, room_id, result, checked_at, source, reason)
  values (o.id, o.market, o.creator_id, o.room_id, p_result, least(p_checked_at, v_now), p_source, left(p_reason, 200))
  on conflict (order_id, result, checked_at, source) do nothing;
  if not found then return 'duplicate'; end if;
  if o.state <> 'offen' or o.expires_at <= v_now then return 'stored_closed'; end if;
  return 'ok';
end;
$$;

revoke all on function public.live_take_frist() from public, anon, authenticated;
revoke all on function public.live_take_beleg_frist() from public, anon, authenticated;
revoke all on function public.live_take_live_rule() from public, anon, authenticated;
revoke all on function public.live_take_klick_frist() from public, anon, authenticated;
revoke all on function public.live_take_click(text, text, text, bigint, integer) from public, anon;
revoke all on function public.live_take_finish(bigint) from public, anon;
revoke all on function public.live_take_cancel(bigint) from public, anon;
revoke all on function public.live_take_open(text) from public, anon, authenticated;
revoke all on function public.live_take_report(bigint, text, timestamptz, text, text, text) from public, anon, authenticated;
grant execute on function public.live_take_click(text, text, text, bigint, integer) to authenticated;
grant execute on function public.live_take_finish(bigint) to authenticated;
grant execute on function public.live_take_cancel(bigint) to authenticated;
grant execute on function public.live_take_open(text) to service_role;
grant execute on function public.live_take_report(bigint, text, timestamptz, text, text, text) to service_role;

notify pgrst, 'reload schema';
commit;
