-- 0088 ENTWURF v6.8 · B1 „Bestätigen“: manueller Klick als eigener, gebundener Auftrag (einheitlicher Weg)
-- v6.8 (REGEL-0646, Bauleitung 25.12., Variante A): GRUNDSATZ NEU. Klick und Abschluss nutzen dieselbe Kandidatenregel
--   wie live_decide('green') nach 0089: public.live_ist_kandidat (Masterliste ODER Label "neu"; "backstage" allein nie;
--   eigener Creator mit irgendeiner is_team-Zeile nie). live_take_* reserviert weiterhin in KEINEM Fall, in dem die
--   eingespielte live_decide('green') bei denselben Daten ablehnt; alle uebrigen Pruefungen (Berechtigung
--   portal_is_allowed_admin, Markt, Frische, Raumbeleg, Sitzung, Version) unveraendert. Kein Weg mit schwaecheren Regeln.
--   Reihenfolge („erst zusammen mit oder nach 0089“) zur LAUFZEIT erzwungen, nicht ueber die Einspielreihenfolge:
--   live_take_regel_aktiv() prueft, ob die EINGESPIELTE live_decide eine bekannte 0089-Fassung ist (normierte md5 der
--   ganzen Definition gegen eine feste Liste, Codex P1 zu 7f09680; kein Textmuster). Nur dann gilt "neu" ohne
--   Master auch im Klick/Abschluss; sonst (0088 allein, oder 0089 zurueckgerollt) wie vor 0089 nur die Masterliste.
--   Begruendung: haelt die Gleichheit in JEDEM Zustand (0088 vor 0089, 0089 vor 0088, 0089-Rueckweg bei bestehendem
--   0088, jede Rueckweg-Reihenfolge), ohne dass ein Einspielfehler noetig ist; ein Abbruch beim Einspielen haette den
--   spaeteren 0089-Rueckweg nicht abgedeckt. Empfohlen bleibt: 0089 vor oder mit 0088, Rueckweg 0088 vor 0089.
--   live_ist_kandidat wortgleich zu 0089 (security invoker, fuer public/anon/authenticated gesperrt), kein Rueckweg loescht sie.
--   Abweichende Gruende gegenueber live_decide (Pruefreihenfolge von 0088 unveraendert): fehlender/fremder Beleg ->
--   Auftrag wartet ('wartet'), veralteter -> 'beleg_ungueltig', negativer -> 'nicht_einladbar', LIVE alt im Abschluss ->
--   'wartet_sichtung_fehlt', keine Anforderung im Abschluss -> 'anforderung_unklar'; der Klick selbst reserviert nie.
-- v6.7 (Codex P3, Pruefer B P3-1/P3-2 zu 4333a0d): Nachholweg prueft das Sichtungsalter gegen die Uhrzeit;
-- eigene Anforderung mit verbrauchter Wiederholung bis 21 Min. gehalten; neue Antwort aus der Sperrwartezeit -> anhaengen.
-- v6.6 (Codex P2/P3 zu 9685996): Antwort aus der Sperrwartezeit schuetzt die Anforderung (Schutzregel und Totpruefung
-- bis zur Uhrzeit, Belegpruefung bleibt bei now()); Nachholweg ohne Zukunftssichtung und erst unter 6 Min.
-- v6.5 (Codex P2/P3, Prüfer B P2-1/P3, Prüfer A P3 zu 200cd31): angehängter Auftrag endet, wenn seine unbeantwortete
-- Anforderung tot ist (älter als 15 Min. und nicht erneuerbar); fremde Anforderungen ohne Obergrenze gezählt;
-- Zukunftsbefund gegen die Uhrzeit; Nachholweg nur mit LIVE und Sichtung <= 6 Min.; retry_in_s gegen now(), >= 1 s.
-- v6.4 (Codex P2/P3, Prüfer B P3-1, Prüfer A P3 zu 4f8fde1): Anhängen in finish beachtet die Schutzregel (tote fremde
-- Anforderung / Zukunftsbefund -> Ende mit Grund); Zukunftsbefund auch ohne Anforderung; Schutzregel und Budgetzählung
-- gegen now() wie live_check_attempt (Sperrwartezeit verschiebt keine Fenster). Bleibende, marginale Eigenschaft der
-- eingespielten live_check_attempt: Protokoll und Anforderung tragen now() (Transaktionsbeginn), ein Versuch fällt also
-- um die Sperrwartezeit (Millisekunden) früher aus dem Stundenfenster.
-- v6.3 (Prüfer B P1/P2/P3, Prüfer A und Codex P3 zu 78d26f9): beantwortete Anforderung mit gültigen Belegen wird nie
-- erneuert (anhängen, finish reserviert); beantwortet ohne ausreichende Belege erst nach 10 Min. (ERNEUERN_AB_MS) und
-- neuer Sichtung erneuern (Raster 'zyklus'), sonst gerade_geprueft; fremde unbeantwortete Anforderung älter als 15 Min.
-- (Prüfdienst holt sie nicht mehr) -> pruefung_nicht_moeglich statt sicher scheiterndem Anhängen; Befund in der Zukunft
-- -> befund_zukunft; Blockfenster >= wie Raster; Zeit erst nach dem Lesen unter Sperre.
-- Budget, zweite benannte Lücke (wie Raster, durch 0088 nicht verschärft): live_request_check erneuert eine eigene
-- fremde Anforderung nach 5 Min.; die ältere fällt aus der Raumzählung (gezählt werden Räume, nicht Anforderungen).
-- v6.2 (Codex + Prüfer A/B zu 4bb6e13): Zeitbasis wie live_decide (Obergrenzen gegen now()); eine nach Raster-Regeln
-- geschützte Anforderung (frisch <= 5 Min., eigene unbeantwortet <= 15 Min., fremd <= 60 Min.) wird nie erneuert,
-- sondern angehängt bzw. „gerade_geprueft“ bis zum Ende der Sperre; wartender Auftrag hängt sich an JEDE seit dem Klick
-- geänderte Anforderung (click_req_at); Blockbudget zieht fremde Anforderungen ab; Frist nach Sperrwartezeit und vor
-- der Reservierung erneut geprüft; Zukunftszeit einheitlich abgelehnt; Befund ohne Raum = beleg_ungueltig.
-- Hinweis: je Auftrag höchstens eine Anforderung; ein Admin kann nach Abbruch erneut klicken (begrenzt durch Budget
-- und die Schutzregeln). Übergang: nach mehr als 2 Tagen ohne Versuch sperrt die Übergangsstunde Klicks (fail-closed).
-- NUR ENTWURF. NICHT EINSPIELEN ohne Codex-PASS und Nesips direktes „Ja“.
--
-- v6 (Entscheidung Oberchat 23.12., nach Codex-Review gegen die EINGESPIELTE live_decide, md5 63aee93e…):
--   * Grundsatz: live_take_* reserviert in KEINEM Fall, in dem die eingespielte live_decide('green') bei
--     denselben Daten ablehnt. Belegquelle ist ausschließlich live_eligibility_checks (wie live_decide).
--     live_take_open, live_take_report und live_take_results (v5) entfallen. Der Prüfdienst bleibt wie heute
--     (arbeitet über live_rooms.check_requested_at, schreibt live_eligibility_checks).
--   * Der Klick fordert über den bestehenden, budgetierten Weg an: live_check_attempt mit FESTEN Grenzen
--     (180/Std., 30/Block, wie CHECK_HOUR_CAP/CHECK_BLOCK in lib/live/selection.ts). Nie Werte aus dem Browser,
--     kein reservierter Anteil für Klicks. live_check_attempt, live_request_check und live_decide bleiben unverändert.
--   * Je Auftrag höchstens EINE erfolgreiche Anforderung (oder Anhängen an eine bestehende). Keine zweite Prüfung.
--   * 5-Minuten-Regel wie live_request_check (Anforderung bis einschließlich 5 Min. alt bleibt bestehen):
--       a) leer oder älter als 5 Min.: über live_check_attempt neu anfordern ('neu'; 'zyklus' wenn beantwortet;
--          'unbeantwortet' wenn nicht, dort greift retry_used der Datenbank), Auftrag anlegen.
--       b) höchstens 5 Min. alt, unbeantwortet: Auftrag an diese Anforderung hängen, nichts ändern.
--       c) höchstens 5 Min. alt, beantwortet: reichen die Belege nach den Regeln von live_decide, Auftrag anlegen
--          (finish reserviert damit); sonst sofort ablehnen „gerade_geprueft“ mit retry_in_s, kein Auftrag.
--       d) Raum/creator_id fehlt oder Anforderung in der Zukunft: ablehnen, kein Auftrag.
--     „Beantwortet“ wie im Raster (lib/live/selection.ts anforderbar): ein Befund des Creators im Markt mit
--     gleichem Raum oder ohne Raum hat checked_at >= Anforderung (und <= jetzt), gleich mit welchem Ergebnis.
--   * Budget ausgeschöpft (budget/block/Übergang): Auftrag wartet; finish versucht die Anforderung höchstens alle
--     30 s erneut (nie über das Budget). Ohne Prüfung endet der Auftrag nach 15 Min. mit „kein_pruefbudget“.
--     Andere Ablehnungen von live_check_attempt (retry_used, stale, bad_request) gelten auch für den Klick.
--     Fordert inzwischen jemand anderes denselben Raum an (Raster oder live_request_check), hängt sich der wartende
--     Auftrag an diese Anforderung (wie b) und fordert NICHT selbst an (B1-RASTER-1301); Zukunftszeit -> Ablehnung.
--     Abgelehnte Versuche schreiben kein Versuchsprotokoll und verbrauchen kein Budget (live_check_attempt
--     kehrt vor dem INSERT zurück). Nebenwirkung je Aufruf: Aufräumen alter Zeilen + kurze Marktsperre.
--   * Budget-Zählung wie der Raster: „fremde“ Anforderungen der letzten Stunde (nicht im Versuchsprotokoll,
--     z. B. klassisches Bestätigen über live_request_check) werden abgezogen; ist das Protokoll jünger als eine
--     Stunde (Übergang, Raster: vollStunde), gilt fail-closed „Budget ausgeschöpft“. Gezählt wird UNTER der
--     Marktsperre von live_check_attempt. LÜCKE (wie heute im Raster, nicht „exakt“): live_request_check nimmt
--     diese Sperre nicht. Setzt es zwischen Zählen und Anfordern eine Anforderung, wird sie erst beim nächsten
--     Aufruf abgezogen; Überschreitung höchstens um die Zahl gleichzeitiger live_request_check-Aufrufe.
--   * Abschluss wie live_decide('green') gegen das AKTUELLE check_requested_at: Anforderung vorhanden und nicht
--     in der Zukunft; Sichtung LIVE, status_at >= Anforderung, höchstens 3 Min. alt; neuester Befund des Creators
--     im Markt eligible, gleicher Raum, checked_at >= Anforderung und >= Sitzungsbeginn, höchstens 3 Min. alt;
--     kein Widerspruch bei gleichem checked_at. Eine von außen erneuerte Anforderung macht ältere Belege ungültig;
--     die Auftragsfrist (15 Min. ab Klick) verlängert sich dadurch nie.
--   * Beantwortet und nicht einladbar/unknown/error: sofort Ende „nicht_einladbar“. Einladbar, aber Beleg reicht
--     nicht (z. B. Sichtung nach der Anforderung fehlt): warten, bis der Befund älter als 3 Min. ist, dann Ende.
--   * finish ruft nur der Browser (Polling). Wird die Seite geschlossen, reserviert niemand; der Auftrag läuft nach
--     15 Min. ab und wird beim nächsten Klick/Abruf geschlossen. Ein abgelaufener Auftrag blockiert nichts.
--   * Sperrreihenfolge: Creator (live_lock_creator) -> Auftrag -> Markt (wie live_check_attempt) -> Raumzeile.
--     live_decide: Creator -> Entscheidung. Raster/live_check_attempt: Markt -> Raumzeile. live_request_check:
--     nur Raumzeile. live_ingest: Creator -> Raumzeile. Keine Gegenreihenfolge (Paralleltest).
--
-- Varianten (unverändert): live_take_live_rule() 'streng' (Standard) oder 'beim_klick' (nur nach Nesips
-- Entscheidung, betrifft nur die Prüfung beim Klick). Sichtungsfrist beim Klick Standard 3 Min.
-- (live_take_klick_frist), Belege beim Abschluss IMMER 3 Min. (live_take_beleg_frist). Beim Abschluss gilt in
-- jeder Variante jede Regel von live_decide, auch die Sichtung nach der Anforderung.
--
-- OFFENE LÜCKE (Prüfer-P2, unverändert): live_decide('green') und live_request_check bleiben für authenticated
-- aufrufbar (klassischer Weg). Rückweg: zuerst die App zurückrollen, dann 0088_rueckweg.
-- Sperrreihenfolge genau: Creator -> Auftrag -> Entscheidung (finish) -> Markt -> Raumzeile.
-- Nicht geändert: live_decide, live_request_check, live_check_attempt, live_eligibility_checks, live_rooms.

begin;

-- v6.8 (REGEL-0646): gemeinsame Kandidatenregel. GLEICHE Definition wie 0089 (wortgleich aus 0089 @ 3222120 inkl.
-- Kommentarzeilen und revoke, Codex P2: nie NULL; ein Test vergleicht beide Bloecke). create or replace: die Reihenfolge 0088/0089 ist fuer die Funktion
-- egal, wer zuletzt einspielt, setzt denselben Inhalt. KEIN Rueckweg (weder 0088 noch 0089) loescht sie.
create or replace function public.live_ist_kandidat(p_creator_id text, p_in_master boolean, p_labels text[])
returns boolean
language sql stable security invoker
set search_path = pg_catalog, public
as $$
  -- Codex P2 (00, 25.12.): nie NULL. 'neu' = any(ARRAY['backstage', NULL]) ergibt NULL; ohne coalesce
  -- wuerde `if not live_ist_kandidat(...)` dann NICHT ablehnen.
  select coalesce(
    (coalesce(p_in_master, false) or coalesce('neu' = any(coalesce(p_labels, '{}'::text[])), false))
    and not exists (select 1 from public.live_rooms t where t.creator_id = p_creator_id and t.is_team),
    false)
$$;
revoke execute on function public.live_ist_kandidat(text, boolean, text[]) from public, anon, authenticated;

-- v6.8 (REGEL-0646, Reihenfolge; Codex P1 zu 7f09680): "neu" gilt im Klick/Abschluss nur, solange die EINGESPIELTE
-- live_decide eine BEKANNTE 0089-Fassung ist (gleiche Kandidatenregel). Kein Textmuster: die ganze Definition
-- (pg_get_functiondef, exakte Signatur, inkl. Kopf mit SECURITY DEFINER und search_path) wird normiert und ihre md5
-- mit einer festen Liste verglichen. Nur bei exakter Uebereinstimmung true, sonst false (fail-closed: wie vor 0089 nur
-- Masterliste, strenger, nie schwaecher als live_decide). Jede andere Fassung (alte live_decide, Aufruf nur in
-- Kommentar/Zeichenkette/totem Code, geaenderte Kandidatenzeile, 0089 zurueckgerollt) ergibt false.
-- Normierung (live_take_norm_md5), in dieser Reihenfolge:
--   1. CR (chr(13)) entfernen
--   2. Blockkommentare /* ... */ entfernen (nicht gierig, nicht verschachtelt)
--   3. Zeilenkommentare von -- bis Zeilenende entfernen
--   4. jeden Leerraum ([[:space:]]+) durch ein Leerzeichen ersetzen, Rand abschneiden (btrim)
--   5. md5 des Ergebnisses
-- Die Normierung parst kein SQL: trifft sie in einer fremden Fassung "Kommentare" in Zeichenketten, aendert sich nur
-- deren md5 (Vergleich faellt aus, false). Reine Kommentar-, CR- und Leerraumaenderungen bleiben erkannt.
create or replace function public.live_take_norm_md5(p_def text) returns text
  language sql immutable set search_path to 'pg_catalog' as $$
  select md5(btrim(regexp_replace(regexp_replace(regexp_replace(replace(p_def, chr(13), ''),
           '/\*.*?\*/', '', 'g'),
           '--[^' || chr(10) || ']*', '', 'g'),
           '[[:space:]]+', ' ', 'g')))
$$;

-- Bekannte Fassungen der 0089-live_decide (normierte md5 nach live_take_norm_md5). Neue 0089-Fassung = neuer Eintrag.
create or replace function public.live_take_regel_aktiv() returns boolean
  language sql stable security definer set search_path to 'pg_catalog', 'public' as $$
  select coalesce((
    select public.live_take_norm_md5(pg_catalog.pg_get_functiondef(p.oid)) = any (array[
             'd11c885fc40a2210fd9bc54d3cb5a6f7'   -- 0089 @ 3222120 (live_decide unveraendert seit d0e8c5d); PGlite (PG 19) und Postgres 17.12 gleich
           ]::text[])
      from pg_catalog.pg_proc p
     where p.oid = to_regprocedure('public.live_decide(text,text,text,text,integer)')), false)
$$;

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
  click_live_at timestamptz not null,             -- status_at des Raums beim Klick
  expires_at timestamptz not null,
  -- v6: die EINE Anforderung des Auftrags (check_requested_at); null = wartet auf Budget
  request_at timestamptz,
  request_kind text check (request_kind is null or request_kind in ('neu', 'zyklus', 'unbeantwortet', 'angehaengt')),
  attempt_at timestamptz,                         -- letzter eigener Anforderungsversuch (30-s-Abstand)
  click_req_at timestamptz,                       -- v6.2: check_requested_at beim Klick (unter Sperre gesehen)
  state text not null default 'offen'
    check (state in ('offen', 'erledigt', 'abgelehnt', 'abgelaufen', 'abgebrochen')),
  reason text check (reason is null or reason ~ '^[a-z_]{2,40}$'),
  result_id bigint,                               -- live_eligibility_checks.id des Belegs bei 'erledigt'
  closed_at timestamptz,
  check (expires_at > clicked_at),
  check ((state = 'offen') = (closed_at is null)),
  check ((request_at is null) = (request_kind is null))
);
create unique index if not exists live_take_orders_one_open
  on public.live_take_orders (user_id, creator_id) where state = 'offen';
create index if not exists live_take_orders_open_market
  on public.live_take_orders (market, clicked_at) where state = 'offen';
alter table public.live_take_orders enable row level security;
-- Codex 0088-Review: alle Rechte entziehen, nur Lesen für service_role (keine geerbten REFERENCES/TRIGGER)
revoke all on table public.live_take_orders from public, anon, authenticated, service_role;
grant select on table public.live_take_orders to service_role;
revoke all on sequence public.live_take_orders_id_seq from public, anon, authenticated, service_role;

-- Fristen und feste Werte (nie aus dem Browser)
create or replace function public.live_take_frist() returns interval
  language sql immutable set search_path to 'pg_catalog' as $$ select interval '15 minutes' $$;
create or replace function public.live_take_klick_frist() returns interval
  language sql immutable set search_path to 'pg_catalog' as $$ select interval '3 minutes' $$;
create or replace function public.live_take_beleg_frist() returns interval
  language sql immutable set search_path to 'pg_catalog' as $$ select interval '3 minutes' $$;
create or replace function public.live_take_live_rule() returns text
  language sql immutable set search_path to 'pg_catalog' as $$ select 'streng'::text $$;
-- wie live_request_check: Anforderung bis einschließlich 5 Min. alt bleibt bestehen
create or replace function public.live_take_anforder_abstand() returns interval
  language sql immutable set search_path to 'pg_catalog' as $$ select interval '5 minutes' $$;
create or replace function public.live_take_versuch_abstand() returns interval
  language sql immutable set search_path to 'pg_catalog' as $$ select interval '30 seconds' $$;
-- Budget wie lib/live/selection.ts (CHECK_HOUR_CAP, CHECK_BLOCK); ein Test prüft die Gleichheit
create or replace function public.live_take_stunden_budget() returns integer
  language sql immutable set search_path to 'pg_catalog' as $$ select 180 $$;
create or replace function public.live_take_block_budget() returns integer
  language sql immutable set search_path to 'pg_catalog' as $$ select 30 $$;

create or replace function public.live_take_close(p_id bigint, p_state text, p_reason text)
  returns void language sql security definer set search_path to 'pg_catalog', 'public' as $$
  update public.live_take_orders set state = p_state, reason = p_reason, closed_at = clock_timestamp()
   where id = p_id and state = 'offen';
$$;

-- „beantwortet“ wie im Raster: Befund (gleicher Raum oder ohne Raum) mit Anforderung <= checked_at <= jetzt
create or replace function public.live_take_beantwortet(p_market text, p_creator text, p_room text, p_req timestamptz, p_now timestamptz)
  returns boolean language sql stable security definer set search_path to 'pg_catalog', 'public' as $$
  select p_req is not null and exists (
    select 1 from public.live_eligibility_checks x
     where x.market = p_market and x.creator_id = p_creator and (x.room_id = p_room or x.room_id is null)
       and x.checked_at >= p_req and x.checked_at <= p_now);
$$;

-- Belegprüfung exakt nach live_decide('green') (eingespielte Fassung). p_reason 'ok' oder der Grund von
-- live_decide ('room_unknown', 'check_not_requested', 'live_not_fresh', 'check_not_fresh').
-- p_result/p_result_at: neuester Befund des Creators im Markt (für die Gründe des Auftrags).
create or replace function public.live_take_belege(p_market text, p_creator text, p_room text, p_now timestamptz,
  out p_reason text, out p_check_id bigint, out p_checked_at timestamptz, out p_result text, out p_result_at timestamptz,
  out p_result_room text)
  language plpgsql stable security definer set search_path to 'pg_catalog', 'public' as $$
declare
  r public.live_rooms%rowtype;
  c public.live_eligibility_checks%rowtype;
  v_req timestamptz;
  v_tx timestamptz := now();   -- v6.2 (Codex P1): Obergrenzen wie live_decide gegen den Transaktionsbeginn
begin
  select * into r from public.live_rooms where market = p_market and room_id = p_room and creator_id = p_creator;
  if not found then p_reason := 'room_unknown'; return; end if;
  select * into c from public.live_eligibility_checks
   where market = p_market and creator_id = p_creator and checked_at <= v_tx
   order by checked_at desc, id desc limit 1;
  if found then p_result := c.result; p_result_at := c.checked_at; p_result_room := c.room_id; end if;
  v_req := r.check_requested_at;
  if v_req is null or v_req > v_tx then p_reason := 'check_not_requested'; return; end if;
  if r.status <> 'live' or r.status_at < v_req or r.status_at > v_tx
     or r.status_at < p_now - public.live_take_beleg_frist() then
    p_reason := 'live_not_fresh'; return;
  end if;
  if c.id is null or c.result <> 'eligible' or c.room_id is distinct from r.room_id
     or c.checked_at < v_req or c.checked_at < coalesce(r.started_at, r.first_seen_at)
     or c.checked_at < p_now - public.live_take_beleg_frist() then
    p_reason := 'check_not_fresh'; return;
  end if;
  if exists (select 1 from public.live_eligibility_checks x where x.market = p_market and x.creator_id = p_creator
               and x.checked_at = c.checked_at and x.result <> c.result) then
    p_reason := 'check_not_fresh'; return;
  end if;
  p_reason := 'ok'; p_check_id := c.id; p_checked_at := c.checked_at;
end;
$$;

-- v6.2: Bestehende Anforderung NICHT erneuern (wie Raster), Grund und Ende der Sperre:
--   'frisch'        höchstens 5 Min. alt (wie live_request_check)
--   'unbeantwortet' eigene (protokollierte) Anforderung unbeantwortet und höchstens 15 Min. alt
--                   (UNBEANTWORTET_MIT_PROTOKOLL_MS in lib/live/selection.ts)
--   'fremd'         nicht im Versuchsprotokoll und höchstens 60 Min. alt (lib/sync/live-rooms.ts: fremden Auftrag der
--                   letzten Stunde nie überschreiben, sonst fiele er aus dem Zähler)
-- v6.6 (Pruefer B P2-2): Ab wann eine unbeantwortete Anforderung sicher tot ist: Pruefdienst holt sie bis
-- 15 Min. (PENDING_WINDOW_MS), die Antwort kommt bis zu 5 Min. spaeter per Sync, dazu 1 Min. Kulanz.
create or replace function public.live_take_tot_ab() returns interval
  language sql immutable set search_path to 'pg_catalog' as $$ select interval '21 minutes' $$;

create or replace function public.live_take_erneuern_ab() returns interval
  language sql immutable set search_path to 'pg_catalog' as $$ select interval '10 minutes' $$;   -- ERNEUERN_AB_MS

create or replace function public.live_take_halten(p_market text, p_room text, p_creator text, p_req timestamptz, p_now timestamptz,
  out p_grund text, out p_bis timestamptz)
  language plpgsql stable security definer set search_path to 'pg_catalog', 'public' as $$
declare
  v_prot boolean;
  v_ans timestamptz;
  v_seen timestamptz;
begin
  -- v6.3 (Pruefer B P3): Befund mit Zeit in der Zukunft -> unklar, nichts anfordern (Raster: checked > now -> null).
  -- v6.4 (Codex P3): auch ohne bestehende Anforderung
  -- v6.5 (Pruefer A/B P3): gegen die Uhrzeit, sonst wird ein Befund aus der Sperrwartezeit zum Scheinzukunftsbefund
  if exists (select 1 from public.live_eligibility_checks x where x.market = p_market and x.creator_id = p_creator
               and (x.room_id = p_room or x.room_id is null) and x.checked_at > greatest(p_now, clock_timestamp())) then
    p_grund := 'befund_zukunft'; return;
  end if;
  if p_req is null then return; end if;
  v_prot := exists (select 1 from public.live_check_attempts a where a.market = p_market and a.room_id = p_room
                      and a.creator_id = p_creator and a.attempted_at = p_req);
  -- v6.6 (Codex P2): Antwortsuche bis zur Uhrzeit wie der Zukunftstest oben - eine in der Sperrwartezeit
  -- eingetroffene Antwort schuetzt die Anforderung (keine Erneuerung, kein Scheinende). Die Belegpruefung fuer die
  -- Reservierung (live_take_belege) behaelt ihre strengere now()-Obergrenze.
  select max(x.checked_at) into v_ans from public.live_eligibility_checks x
   where x.market = p_market and x.creator_id = p_creator and (x.room_id = p_room or x.room_id is null)
     and x.checked_at >= p_req and x.checked_at <= greatest(p_now, clock_timestamp());
  select r.status_at into v_seen from public.live_rooms r where r.market = p_market and r.room_id = p_room and r.creator_id = p_creator;
  if v_ans is null then
    if not v_prot and p_req >= p_now - interval '1 hour' then
      -- v6.3 (Pruefer B P2): fremd, unbeantwortet und aelter als 15 Min. -> der Pruefdienst holt sie nicht mehr
      -- (PENDING_WINDOW_MS); nicht anhaengen und nicht ueberschreiben
      -- v6.6 (Pruefer B P2-2): erst nach live_take_tot_ab() (Antwort kann noch per Sync kommen)
      if p_req < p_now - public.live_take_tot_ab() then p_grund := 'fremd_ohne_antwort'; p_bis := p_req + interval '1 hour'; return; end if;
      p_grund := 'fremd'; p_bis := p_req + interval '1 hour';
    end if;
    if v_prot and p_req >= p_now - interval '15 minutes' then
      p_grund := coalesce(p_grund, 'unbeantwortet'); p_bis := greatest(p_bis, p_req + interval '15 minutes');
    end if;
    -- v6.7 (Pruefer B P3-1): eigene Anforderung mit verbrauchter Wiederholung (retry_used, der Raster erneuert sie
    -- nie mehr) bis live_take_tot_ab() halten - die Antwort kann per Sync noch kommen; danach gilt sie als tot
    if v_prot and p_req >= p_now - public.live_take_tot_ab()
       and exists (select 1 from public.live_check_attempts a where a.market = p_market and a.room_id = p_room
                     and a.creator_id = p_creator and a.kind = 'unbeantwortet') then
      p_grund := coalesce(p_grund, 'unbeantwortet'); p_bis := greatest(p_bis, p_req + public.live_take_tot_ab());
    end if;
  else
    -- v6.3 (Pruefer B P1): beantwortet -> wie Raster 'zyklus' erst, wenn die Antwort aelter als ERNEUERN_AB_MS ist und
    -- danach erneut gesichtet wurde. Die Sichtungsklausel ist beim Klick gleichwertig (Klick verlangt Sichtung <= 3 Min.,
    -- status_at steigt nur) und dient als Absicherung fuer den Nachholweg in finish.
    -- v6.6 (Oberchat SICHTUNG-1549): Sichtung aus der Zukunft zaehlt nicht als neue Sichtung (Raster: s.at <= now)
    if v_ans >= p_now - public.live_take_erneuern_ab() or v_seen is null or v_seen <= v_ans
       or v_seen > greatest(p_now, clock_timestamp()) then
      p_grund := coalesce(p_grund, 'beantwortet'); p_bis := greatest(p_bis, v_ans + public.live_take_erneuern_ab());
    end if;
    if not v_prot and p_req >= p_now - interval '1 hour' then
      p_grund := coalesce(p_grund, 'fremd'); p_bis := greatest(p_bis, p_req + interval '1 hour');
    end if;
  end if;
  if p_req >= p_now - public.live_take_anforder_abstand() then
    p_grund := coalesce(p_grund, 'frisch'); p_bis := greatest(p_bis, p_req + public.live_take_anforder_abstand());
  end if;
end;
$$;

-- Anforderung über live_check_attempt. Aufruf nur unter der Creator-Sperre; nimmt die Marktsperre VOR dem Zählen.
-- p_res: 'ok' | 'budget' | 'block' | 'retry_used' | 'stale' | 'bad_request' | 'uebergang' | 'gehalten' (p_kind = Grund)
create or replace function public.live_take_anfordern(p_market text, p_room text, p_creator text, out p_res text, out p_kind text)
  language plpgsql security definer set search_path to 'pg_catalog', 'public' as $$
declare
  v_now timestamptz;
  v_req timestamptz;
  v_fremd integer;
  v_fremd_block integer;
begin
  -- dieselbe Marktsperre wie live_check_attempt (Transaktionssperren sind wiedereintrittsfähig)
  perform pg_advisory_xact_lock(hashtext('live_check_attempt:' || p_market));
  -- v6.4 (Pruefer B P3-1): Zeitbasis wie live_check_attempt (now() = Transaktionsbeginn), sonst verschiebt eine
  -- Sperrwartezeit die 60-/9-Min.-Fenster gegenueber dem Protokoll (Budget +1, geschuetzte Anforderung erneuert)
  v_now := now();
  select check_requested_at into v_req from public.live_rooms
   where market = p_market and room_id = p_room and creator_id = p_creator;
  if not found then p_res := 'bad_request'; return; end if;
  -- Protokoll jünger als eine Stunde (Raster: vollStunde, ohne Marktfilter) -> fail-closed
  if not exists (select 1 from public.live_check_attempts where attempted_at <= v_now - interval '1 hour') then
    p_res := 'uebergang'; return;
  end if;
  -- v6.2: eine nach Raster-Regeln geschützte Anforderung wird nie erneuert
  select x.p_grund into p_kind from public.live_take_halten(p_market, p_room, p_creator, v_req, v_now) x;
  if p_kind is not null then
    p_res := 'gehalten'; return;   -- p_kind = Grund (befund_zukunft, fremd_ohne_antwort, fremd, unbeantwortet, beantwortet, frisch)
  end if;
  -- fremde Anforderungen der letzten Stunde (nicht im Protokoll), wie lib/sync/live-rooms.ts
  select count(*) into v_fremd from public.live_rooms lr
   where lr.market = p_market and lr.creator_id is not null
     and lr.check_requested_at > v_now - interval '1 hour'   -- v6.5 (Codex P2): keine Obergrenze, konservativ
     and not exists (select 1 from public.live_check_attempts a where a.market = lr.market and a.room_id = lr.room_id
                       and a.creator_id = lr.creator_id and a.attempted_at = lr.check_requested_at);
  -- v6.2 (Pruefer P3): fremde Anforderungen des Blockfensters (9 Min.) ziehen auch vom Blockbudget ab (Raster: blockLeft)
  select count(*) into v_fremd_block from public.live_rooms lr
   where lr.market = p_market and lr.creator_id is not null
     and lr.check_requested_at >= v_now - interval '9 minutes'   -- v6.5 (Codex P2): keine Obergrenze, konservativ
     and not exists (select 1 from public.live_check_attempts a where a.market = lr.market and a.room_id = lr.room_id
                       and a.creator_id = lr.creator_id and a.attempted_at = lr.check_requested_at);
  if v_req is null then p_kind := 'neu';
  elsif public.live_take_beantwortet(p_market, p_creator, p_room, v_req, v_now) then p_kind := 'zyklus';
  else p_kind := 'unbeantwortet';
  end if;
  p_res := public.live_check_attempt(p_market, p_room, p_creator, v_req, p_kind,
             greatest(0, public.live_take_stunden_budget() - v_fremd), greatest(0, public.live_take_block_budget() - v_fremd_block));
end;
$$;

-- 1) Klick: legt den gebundenen Auftrag an (Fälle a–d siehe Kopf). p_session in ms seit 1970.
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
  v_req timestamptz;
  v_kind text;
  v_res text;
  v_b text;
  v_grund text;
  v_bis timestamptz;
  v_seen timestamptz;
  v_beant boolean;
begin
  if not public.portal_is_allowed_admin() or v_uid is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_creator_id is null or p_creator_id !~ '^[A-Za-z0-9_.-]{1,128}$' or p_market is null or p_market not in ('DE', 'FR')
     or p_room_id is null or p_room_id !~ '^[0-9]{1,32}$' or p_session is null or p_session < 0
     or p_session > 253402300799999
     or p_expected_version is null or p_expected_version < 0 then
    return jsonb_build_object('ok', false, 'reason', 'bad_request');
  end if;
  v_session := to_timestamp(p_session / 1000.0);

  perform public.live_lock_creator(p_creator_id);
  v_now := clock_timestamp();

  select * into d from public.live_decisions where creator_id = p_creator_id;
  if found and d.state <> 'withdrawn' then return jsonb_build_object('ok', false, 'reason', 'already_decided'); end if;
  if (case when found then d.version else 0 end) <> p_expected_version then
    return jsonb_build_object('ok', false, 'reason', 'version_conflict');
  end if;

  -- Fall d: Raumzeile/creator_id fehlt
  select * into r from public.live_rooms where market = p_market and room_id = p_room_id and creator_id = p_creator_id;
  if not found then return jsonb_build_object('ok', false, 'reason', 'room_unknown'); end if;
  if date_trunc('milliseconds', coalesce(r.started_at, r.first_seen_at)) <> date_trunc('milliseconds', v_session) then
    return jsonb_build_object('ok', false, 'reason', 'session_changed');
  end if;
  -- v6.8 (REGEL-0646): gemeinsame Kandidatenregel wie live_decide (0089); "neu" ohne Master nur, wenn die
  -- eingespielte live_decide dieselbe Regel nutzt (live_take_regel_aktiv), sonst wie vor 0089 nur Masterliste
  if not public.live_ist_kandidat(p_creator_id, r.in_master, r.labels)
     or not (r.in_master or public.live_take_regel_aktiv()) then
    return jsonb_build_object('ok', false, 'reason', 'not_candidate');
  end if;
  if r.status <> 'live' or r.status_at > v_now or r.status_at < v_now - public.live_take_klick_frist() then
    return jsonb_build_object('ok', false, 'reason', 'live_not_fresh');
  end if;
  if exists (select 1 from public.live_rooms x where x.creator_id = p_creator_id
               and x.room_id <> p_room_id
               and (x.status_at > r.status_at or (x.status_at = r.status_at and x.room_id > r.room_id))) then
    return jsonb_build_object('ok', false, 'reason', 'anderer_raum');
  end if;

  -- abgelaufene eigene Aufträge dieses Creators schließen (Ablauf gilt auch ohne Raster-Lauf)
  update public.live_take_orders
     set state = 'abgelaufen', reason = case when request_at is null then 'kein_pruefbudget' else 'frist' end,
         closed_at = clock_timestamp()
   where user_id = v_uid and creator_id = p_creator_id and state = 'offen' and expires_at <= clock_timestamp();

  select * into o from public.live_take_orders where user_id = v_uid and creator_id = p_creator_id and state = 'offen' for update;
  if found then
    if o.market = p_market and o.room_id = p_room_id and o.room_started_at = coalesce(r.started_at, r.first_seen_at)
       and o.expected_version = p_expected_version then
      -- gleicher Klick (Doppel-Tab): derselbe Auftrag, Frist und Anforderung NICHT erneuert
      return jsonb_build_object('ok', true, 'order', o.id, 'expires_at', o.expires_at, 'reused', true,
                                'waiting', case when o.request_at is null then 'kein_pruefbudget' else null end);
    end if;
    perform public.live_take_close(o.id, 'abgebrochen', 'neuer_klick');
  end if;

  -- Anforderung unter der Marktsperre bestimmen (Creator -> Markt -> Raumzeile)
  perform pg_advisory_xact_lock(hashtext('live_check_attempt:' || p_market));
  select check_requested_at into v_req from public.live_rooms
   where market = p_market and room_id = p_room_id and creator_id = p_creator_id for update;
  v_now := clock_timestamp();   -- v6.3 (Pruefer A P3): Zeit erst nach dem Lesen unter Sperre
  v_seen := v_req;
  if v_req is not null and v_req > v_now then   -- Fall d: Anforderung in der Zukunft
    return jsonb_build_object('ok', false, 'reason', 'anforderung_zukunft');
  end if;
  -- v6.2: Anforderung, die nach Raster-Regeln nicht erneuert werden darf (frisch, eigene unbeantwortet < 15 Min.,
  -- fremd < 60 Min.): nie überschreiben, sondern wie Fall b anhängen bzw. wie Fall c prüfen
  -- v6.4 (Pruefer B P3-1): Schutzregel gegen now() (Alter fallen kleiner aus = konservativ, wie live_check_attempt)
  select x.p_grund, x.p_bis into v_grund, v_bis from public.live_take_halten(p_market, p_room_id, p_creator_id, v_req, now()) x;
  v_beant := v_req is not null and public.live_take_beantwortet(p_market, p_creator_id, p_room_id, v_req, now());
  if v_beant then
    select x.p_reason into v_b from public.live_take_belege(p_market, p_creator_id, p_room_id, v_now) x;
  end if;
  if v_grund = 'befund_zukunft' then
    return jsonb_build_object('ok', false, 'reason', 'befund_zukunft');
  elsif v_beant and v_b = 'ok' then
    -- v6.3 (Pruefer B P1): gueltige Belege nie durch Erneuerung zerstoeren -> anhaengen, finish reserviert damit
    v_kind := 'angehaengt';
  elsif v_grund = 'fremd_ohne_antwort' then
    return jsonb_build_object('ok', false, 'reason', 'pruefung_nicht_moeglich',
      'retry_in_s', greatest(1, ceil(extract(epoch from (v_bis - now()))))::integer);
  elsif v_grund is not null then
    -- v6.7 (Pruefer B P3-2): liegt eine neue Antwort aus der Sperrwartezeit vor (nach now(), bis zur Uhrzeit),
    -- anhaengen - finish prueft sie in der naechsten Transaktion; sonst gaebe es gerade_geprueft mit ~10 Min.
    if v_beant and not exists (select 1 from public.live_eligibility_checks x where x.market = p_market
                                 and x.creator_id = p_creator_id and (x.room_id = p_room_id or x.room_id is null)
                                 and x.checked_at > now() and x.checked_at <= clock_timestamp()) then
      -- Fall c: beantwortet, Belege reichen nicht: sofort ablehnen (Wartezeit bis Ende der Sperre)
      return jsonb_build_object('ok', false, 'reason', 'gerade_geprueft', 'detail', v_b,
        'retry_in_s', greatest(1, ceil(extract(epoch from (v_bis - now()))))::integer);
    end if;
    v_kind := 'angehaengt';   -- Fall b (unbeantwortet, noch beim Pruefdienst)
  else
    -- Fall a: leer oder älter als 5 Min. -> budgetiert anfordern
    select x.p_res, x.p_kind into v_res, v_kind from public.live_take_anfordern(p_market, p_room_id, p_creator_id) x;
    if v_res = 'ok' then
      select check_requested_at into v_req from public.live_rooms
       where market = p_market and room_id = p_room_id and creator_id = p_creator_id;
    elsif v_res = 'gehalten' then
      -- Schutzregel (praktisch unerreichbar, da oben unter derselben Sperre geprueft): nie erneuern
      if v_kind in ('befund_zukunft', 'fremd_ohne_antwort') then
        return jsonb_build_object('ok', false, 'reason', case v_kind when 'befund_zukunft' then 'befund_zukunft' else 'pruefung_nicht_moeglich' end);
      end if;
      v_kind := 'angehaengt';
    elsif v_res in ('budget', 'block', 'uebergang') then
      v_req := null; v_kind := null;   -- Auftrag wartet auf Budget
    else
      -- retry_used, stale, bad_request: gilt auch für den Klick, kein Auftrag
      return jsonb_build_object('ok', false, 'reason', case v_res when 'retry_used' then 'pruefung_gesperrt'
                                                        when 'stale' then 'anforderung_geaendert' else 'bad_request' end);
    end if;
  end if;

  v_now := clock_timestamp();
  insert into public.live_take_orders (user_id, creator_id, market, room_id, room_started_at, started_known,
                                       expected_version, clicked_at, click_live_at, expires_at,
                                       request_at, request_kind, attempt_at, click_req_at)
  values (v_uid, p_creator_id, p_market, p_room_id, coalesce(r.started_at, r.first_seen_at), r.started_at is not null,
          p_expected_version, v_now, r.status_at, v_now + public.live_take_frist(),
          v_req, v_kind, case when v_kind = 'angehaengt' then null else v_now end, v_seen)
  returning * into o;
  return jsonb_build_object('ok', true, 'order', o.id, 'expires_at', o.expires_at, 'reused', false,
                            'waiting', case when o.request_at is null then 'kein_pruefbudget' else null end);
end;
$$;

-- 2) Abschluss (Browser-Polling). Reserviert nur, wenn live_decide('green') bei denselben Daten auch reservieren würde.
create or replace function public.live_take_finish(p_order_id bigint)
  returns jsonb language plpgsql security definer set search_path to 'pg_catalog', 'public' as $$
declare
  v_uid uuid := auth.uid();
  v_now timestamptz;
  o public.live_take_orders%rowtype;
  d public.live_decisions%rowtype;
  r public.live_rooms%rowtype;
  v_found boolean;
  v_has boolean;
  v_version integer;
  v_creator text;
  v_res text;
  v_kind text;
  v_req timestamptz;
  v_why text;
  b record;
begin
  if not public.portal_is_allowed_admin() or v_uid is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  select creator_id into v_creator from public.live_take_orders where id = p_order_id and user_id = v_uid;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_owner'); end if;
  perform public.live_lock_creator(v_creator);
  select * into o from public.live_take_orders where id = p_order_id for update;
  v_now := clock_timestamp();

  if o.state <> 'offen' then return jsonb_build_object('ok', false, 'state', o.state, 'reason', o.reason); end if;
  select * into r from public.live_rooms where market = o.market and room_id = o.room_id and creator_id = o.creator_id;
  v_found := found;
  v_now := clock_timestamp();   -- v6.3 (Pruefer A P3): Zeit erst nach dem Lesen
  if v_now >= o.expires_at then
    v_why := case when o.request_at is null then 'kein_pruefbudget'
                  when v_found and r.check_requested_at > o.request_at then 'anforderung_erneuert'
                  else 'frist' end;
    perform public.live_take_close(o.id, 'abgelaufen', v_why);
    return jsonb_build_object('ok', false, 'state', 'abgelaufen', 'reason', v_why);
  end if;
  if not v_found then perform public.live_take_close(o.id, 'abgelehnt', 'room_unknown');
    return jsonb_build_object('ok', false, 'state', 'abgelehnt', 'reason', 'room_unknown'); end if;
  if coalesce(r.started_at, r.first_seen_at) <> o.room_started_at
     and not (not o.started_known and r.started_at is not null and r.started_at <= o.room_started_at) then
    perform public.live_take_close(o.id, 'abgelehnt', 'session_changed');
    return jsonb_build_object('ok', false, 'state', 'abgelehnt', 'reason', 'session_changed'); end if;
  if r.status = 'ended' then
    perform public.live_take_close(o.id, 'abgelehnt', 'ended');
    return jsonb_build_object('ok', false, 'state', 'abgelehnt', 'reason', 'ended'); end if;
  -- v6.8 (REGEL-0646): dieselbe Kandidatenregel wie im Klick und in live_decide (0089), gegen die AKTUELLE Raumzeile
  if not public.live_ist_kandidat(o.creator_id, r.in_master, r.labels)
     or not (r.in_master or public.live_take_regel_aktiv()) then
    perform public.live_take_close(o.id, 'abgelehnt', 'not_candidate');
    return jsonb_build_object('ok', false, 'state', 'abgelehnt', 'reason', 'not_candidate'); end if;
  if exists (select 1 from public.live_rooms x where x.creator_id = o.creator_id and x.room_id <> o.room_id
               and (coalesce(x.started_at, x.first_seen_at) > o.room_started_at
                    or (x.status = 'live' and (x.status_at > o.click_live_at
                         or (x.status_at = o.click_live_at and x.room_id > o.room_id))))) then
    perform public.live_take_close(o.id, 'abgelehnt', 'anderer_raum');
    return jsonb_build_object('ok', false, 'state', 'abgelehnt', 'reason', 'anderer_raum'); end if;
  if exists (select 1 from public.live_personal_hides h where h.user_id = v_uid and h.creator_id = o.creator_id) then
    perform public.live_take_close(o.id, 'abgelehnt', 'ausgeblendet');
    return jsonb_build_object('ok', false, 'state', 'abgelehnt', 'reason', 'ausgeblendet'); end if;

  select * into d from public.live_decisions where creator_id = o.creator_id for update;
  v_has := found;
  if (v_has and d.state <> 'withdrawn') or (case when v_has then d.version else 0 end) <> o.expected_version then
    perform public.live_take_close(o.id, 'abgelehnt', 'version_conflict');
    return jsonb_build_object('ok', false, 'state', 'abgelehnt', 'reason', 'version_conflict'); end if;

  -- negativer oder widersprüchlicher Befund nach dem Klick (jede Quelle) beendet; Zukunftszeit zählt fail-closed
  if exists (select 1 from public.live_eligibility_checks x where x.market = o.market and x.creator_id = o.creator_id
               and x.checked_at >= o.clicked_at and x.result <> 'eligible') then
    perform public.live_take_close(o.id, 'abgelehnt', 'nicht_einladbar');
    return jsonb_build_object('ok', false, 'state', 'abgelehnt', 'reason', 'nicht_einladbar'); end if;

  -- noch keine Anforderung (Budget). B1-RASTER-1301 (Codex): erst unter Marktsperre (wie live_check_attempt, Raster
  -- wartet) und Zeilensperre (live_request_check wartet) prüfen, ob inzwischen jemand anderes angefordert hat. Dann wie
  -- Fall b anhängen, nie selbst überschreiben. Zukunftszeit: ablehnen, nicht überschreiben. Frist und Belegregeln unverändert.
  if o.request_at is null then
    perform pg_advisory_xact_lock(hashtext('live_check_attempt:' || o.market));
    select check_requested_at into v_req from public.live_rooms
     where market = o.market and room_id = o.room_id and creator_id = o.creator_id for update;
    v_now := clock_timestamp();
    -- v6.2 (Codex P2): Frist nach der Sperrwartezeit erneut prüfen
    if v_now >= o.expires_at then
      perform public.live_take_close(o.id, 'abgelaufen', 'kein_pruefbudget');
      return jsonb_build_object('ok', false, 'state', 'abgelaufen', 'reason', 'kein_pruefbudget');
    end if;
    if v_req is not null and v_req > v_now then
      perform public.live_take_close(o.id, 'abgelehnt', 'anforderung_zukunft');
      return jsonb_build_object('ok', false, 'state', 'abgelehnt', 'reason', 'anforderung_zukunft');
    end if;
    -- v6.2 (Codex/Pruefer P2): jede seit dem Klick geänderte Anforderung zählt, auch mit Zeitstempel vor clicked_at
    -- (fremder Aufruf begann vor dem Klick und wartete auf die Sperre). Zweite Absicherung: live_take_halten in
    -- live_take_anfordern liefert fuer jede geschuetzte Anforderung 'gehalten' (dann ebenfalls anhaengen, nie erneuern).
    if v_req is not null and v_req is distinct from o.click_req_at then
      -- v6.4 (Codex P2): auch beim Anhaengen die Schutzregel beachten - tote fremde Anforderung oder Zukunftsbefund
      -- beenden den Auftrag mit Grund statt sicher scheiternd zu warten
      select x.p_grund into v_kind from public.live_take_halten(o.market, o.room_id, o.creator_id, v_req, now()) x;
      if v_kind in ('befund_zukunft', 'fremd_ohne_antwort') then
        v_why := case v_kind when 'befund_zukunft' then 'befund_zukunft' else 'pruefung_nicht_moeglich' end;
        perform public.live_take_close(o.id, 'abgelehnt', v_why);
        return jsonb_build_object('ok', false, 'state', 'abgelehnt', 'reason', v_why);
      end if;
      update public.live_take_orders set request_at = v_req, request_kind = 'angehaengt' where id = o.id;
      o.request_at := v_req; o.request_kind := 'angehaengt';
      select * into r from public.live_rooms where market = o.market and room_id = o.room_id and creator_id = o.creator_id;
    end if;
  end if;
  -- weiterhin keine Anforderung: höchstens alle 30 s erneut budgetiert anfordern.
  -- v6.5 (Pruefer B P3-3): nur mit LIVE und Sichtung <= 6 Min. (wie Raster BOARD_ROOM_TTL_MS), sonst warten
  -- v6.6 (Codex P3): wie Raster s.at <= now und Alter < BOARD_ROOM_TTL_MS (genau 6 Min. zaehlt nicht mehr)
  -- v6.7 (Codex P3): Alter gegen die Uhrzeit, die Sichtung altert auch in der Sperrwartezeit
  if o.request_at is null and (r.status <> 'live' or r.status_at <= clock_timestamp() - interval '6 minutes'
                               or r.status_at > clock_timestamp()) then
    -- v6.6 (Pruefer A P3-3): eigener Grund, denn hier wurde noch nicht geprueft
    return jsonb_build_object('ok', false, 'state', 'offen', 'reason', 'wartet_sichtung_fuer_anforderung');
  end if;
  if o.request_at is null then
    if o.attempt_at is null or o.attempt_at <= v_now - public.live_take_versuch_abstand() then
      select x.p_res, x.p_kind into v_res, v_kind from public.live_take_anfordern(o.market, o.room_id, o.creator_id) x;
      v_now := clock_timestamp();
      if v_res = 'ok' then
        select check_requested_at into v_req from public.live_rooms
         where market = o.market and room_id = o.room_id and creator_id = o.creator_id;
        update public.live_take_orders set request_at = v_req, request_kind = v_kind, attempt_at = v_now where id = o.id;
        return jsonb_build_object('ok', false, 'state', 'offen', 'reason', 'angefordert');
      elsif v_res = 'gehalten' then
        -- Schutzregel: bestehende Anforderung nie erneuern. Tote fremde Anforderung oder Zukunftsbefund: Ende mit Grund,
        -- sonst anhaengen (Fall b)
        if v_kind in ('befund_zukunft', 'fremd_ohne_antwort') then
          v_why := case v_kind when 'befund_zukunft' then 'befund_zukunft' else 'pruefung_nicht_moeglich' end;
          perform public.live_take_close(o.id, 'abgelehnt', v_why);
          return jsonb_build_object('ok', false, 'state', 'abgelehnt', 'reason', v_why);
        end if;
        select check_requested_at into v_req from public.live_rooms
         where market = o.market and room_id = o.room_id and creator_id = o.creator_id;
        update public.live_take_orders set request_at = v_req, request_kind = 'angehaengt', attempt_at = v_now where id = o.id;
        return jsonb_build_object('ok', false, 'state', 'offen', 'reason', 'wartet');
      elsif v_res in ('budget', 'block', 'uebergang') then
        update public.live_take_orders set attempt_at = v_now where id = o.id;
      else
        v_why := case v_res when 'retry_used' then 'pruefung_gesperrt' when 'stale' then 'anforderung_geaendert' else 'bad_request' end;
        perform public.live_take_close(o.id, 'abgelehnt', v_why);
        return jsonb_build_object('ok', false, 'state', 'abgelehnt', 'reason', v_why);
      end if;
    end if;
    return jsonb_build_object('ok', false, 'state', 'offen', 'reason', 'kein_pruefbudget');
  end if;

  -- v6.2: Anforderung in der Zukunft einheitlich ablehnen (wie Fall d)
  if r.check_requested_at > v_now then
    perform public.live_take_close(o.id, 'abgelehnt', 'anforderung_zukunft');
    return jsonb_build_object('ok', false, 'state', 'abgelehnt', 'reason', 'anforderung_zukunft'); end if;
  -- Anforderung von außen entfernt oder älter als die des Auftrags: warten (fail-closed)
  if r.check_requested_at is null or r.check_requested_at < o.request_at then
    return jsonb_build_object('ok', false, 'state', 'offen', 'reason', 'anforderung_unklar'); end if;

  -- v6.5 (Pruefer B P2-1): unbeantwortete Anforderung, die der Pruefdienst nicht mehr holt (aelter als 15 Min.,
  -- PENDING_WINDOW_MS) und die niemand erneuern darf (fremd < 60 Min. oder eigene mit verbrauchter Wiederholung):
  -- sofort Ende mit Grund statt bis zur Frist zu warten. Eigene ohne verbrauchte Wiederholung: warten (Raster darf
  -- sie einmal erneuern; dann gilt anforderung_erneuert).
  -- v6.6 (Pruefer B P2-2): tot erst nach live_take_tot_ab(), nicht schon nach 15 Min.
  if r.check_requested_at = o.request_at and r.check_requested_at < now() - public.live_take_tot_ab()
     -- v6.6 (Codex P2): Antwort aus der Sperrwartezeit zaehlt (Uhrzeit), sonst Scheinende
     and not public.live_take_beantwortet(o.market, o.creator_id, o.room_id, r.check_requested_at, clock_timestamp())
     and ((not exists (select 1 from public.live_check_attempts a where a.market = o.market and a.room_id = o.room_id
                         and a.creator_id = o.creator_id and a.attempted_at = r.check_requested_at)
           and r.check_requested_at >= now() - interval '1 hour')
          or exists (select 1 from public.live_check_attempts a where a.market = o.market and a.room_id = o.room_id
                       and a.creator_id = o.creator_id and a.kind = 'unbeantwortet')) then
    perform public.live_take_close(o.id, 'abgelehnt', 'pruefung_nicht_moeglich');
    return jsonb_build_object('ok', false, 'state', 'abgelehnt', 'reason', 'pruefung_nicht_moeglich');
  end if;

  select * into b from public.live_take_belege(o.market, o.creator_id, o.room_id, v_now);
  if b.p_reason <> 'ok' then
    if public.live_take_beantwortet(o.market, o.creator_id, o.room_id, r.check_requested_at, v_now)
       and b.p_result_at >= r.check_requested_at then
      -- beantwortet: nicht einladbar/unknown/error -> sofort Ende (keine zweite Prüfung)
      if b.p_result is distinct from 'eligible' then
        perform public.live_take_close(o.id, 'abgelehnt', 'nicht_einladbar');
        return jsonb_build_object('ok', false, 'state', 'abgelehnt', 'reason', 'nicht_einladbar'); end if;
      -- einladbar, aber Beleg reicht nicht: warten, bis der Befund älter als 3 Min. ist, dann Ende
      v_why := case when b.p_reason = 'live_not_fresh' then 'sichtung_fehlt'
                    when b.p_result_room is not null and b.p_result_room <> o.room_id then 'anderer_raum'
                    else 'beleg_ungueltig' end;
      if b.p_result_at < v_now - public.live_take_beleg_frist() then
        perform public.live_take_close(o.id, 'abgelehnt', v_why);
        return jsonb_build_object('ok', false, 'state', 'abgelehnt', 'reason', v_why); end if;
      return jsonb_build_object('ok', false, 'state', 'offen', 'reason', 'wartet_' || v_why);
    end if;
    return jsonb_build_object('ok', false, 'state', 'offen', 'reason',
      case when r.check_requested_at > o.request_at then 'anforderung_erneuert' else 'wartet' end);
  end if;

  -- v6.2 (Codex P2): Frist unmittelbar vor der Reservierung erneut prüfen (Sperrwartezeiten)
  if clock_timestamp() >= o.expires_at then
    perform public.live_take_close(o.id, 'abgelaufen', 'frist');
    return jsonb_build_object('ok', false, 'state', 'abgelaufen', 'reason', 'frist'); end if;
  v_version := (case when v_has then d.version else 0 end) + 1;
  insert into public.live_decisions as t (creator_id, handle, market, room_id, room_started_at, state, version,
                                          checked_at, decided_by, decided_at)
  values (o.creator_id, r.handle, o.market, o.room_id, coalesce(r.started_at, r.first_seen_at), 'green', v_version,
          b.p_checked_at, v_uid, v_now)
  on conflict (creator_id) do update set
    handle = excluded.handle, market = excluded.market, room_id = excluded.room_id,
    room_started_at = excluded.room_started_at, state = excluded.state, version = excluded.version,
    checked_at = excluded.checked_at, decided_by = excluded.decided_by, decided_at = excluded.decided_at
  where t.version = o.expected_version and t.state = 'withdrawn';
  if not found then
    perform public.live_take_close(o.id, 'abgelehnt', 'version_conflict');
    return jsonb_build_object('ok', false, 'state', 'abgelehnt', 'reason', 'version_conflict'); end if;
  insert into public.live_decision_log (creator_id, version, state, market, room_id, checked_at, decided_by)
  values (o.creator_id, v_version, 'green', o.market, o.room_id, b.p_checked_at, v_uid);
  update public.live_take_orders set state = 'erledigt', reason = null, result_id = b.p_check_id, closed_at = v_now where id = o.id;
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

revoke all on function public.live_take_frist() from public, anon, authenticated;
revoke all on function public.live_take_beleg_frist() from public, anon, authenticated;
revoke all on function public.live_take_live_rule() from public, anon, authenticated;
revoke all on function public.live_take_klick_frist() from public, anon, authenticated;
revoke all on function public.live_take_anforder_abstand() from public, anon, authenticated;
revoke all on function public.live_take_versuch_abstand() from public, anon, authenticated;
revoke all on function public.live_take_stunden_budget() from public, anon, authenticated;
revoke all on function public.live_take_block_budget() from public, anon, authenticated;
revoke all on function public.live_take_close(bigint, text, text) from public, anon, authenticated, service_role;
revoke all on function public.live_take_beantwortet(text, text, text, timestamptz, timestamptz) from public, anon, authenticated, service_role;
revoke all on function public.live_take_belege(text, text, text, timestamptz) from public, anon, authenticated, service_role;
revoke all on function public.live_take_anfordern(text, text, text) from public, anon, authenticated, service_role;
revoke all on function public.live_take_halten(text, text, text, timestamptz, timestamptz) from public, anon, authenticated, service_role;
revoke all on function public.live_take_tot_ab() from public, anon, authenticated;
revoke all on function public.live_take_erneuern_ab() from public, anon, authenticated;
revoke all on function public.live_take_regel_aktiv() from public, anon, authenticated, service_role;
revoke all on function public.live_take_norm_md5(text) from public, anon, authenticated, service_role;
revoke all on function public.live_take_click(text, text, text, bigint, integer) from public, anon;
revoke all on function public.live_take_finish(bigint) from public, anon;
revoke all on function public.live_take_cancel(bigint) from public, anon;
grant execute on function public.live_take_click(text, text, text, bigint, integer) to authenticated;
grant execute on function public.live_take_finish(bigint) to authenticated;
grant execute on function public.live_take_cancel(bigint) to authenticated;

notify pgrst, 'reload schema';
commit;
