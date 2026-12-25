-- 0090 · Euler-Agentursuche (Weg b, TAKT-1732) · Agent 04, 25.12.2026 · ENTWURF, NICHT EINGESPIELT
-- Nummer 0090 von 00 reserviert (MIGRATIONSNUMMERN.md v1.12). Bewusst NICHT in supabase/migrations/, damit kein
-- "supabase db push" den Entwurf einspielt. Erst nach Zustimmung zum Gesamtvertrag und Abnahme verschieben.
-- Vertrag: tools/EULER_AGENTURSUCHE_VERTRAG.md, Referenzmodell tools/euler_agentursuche_vertrag.py.
--
-- Grundsaetze:
-- * Kein direkter Tabellenzugriff (auch nicht service_role); alles ueber security-definer-Funktionen.
-- * Admin-Wege nur in einer angemeldeten Admin-Sitzung (auth.uid(), portal_is_allowed_admin()) UND mit
--   Berechtigung fuer den Markt (euler_agentursuche_berechtigung). Keine Admin-ID als Parameter.
-- * Haupt-PC-Wege (offen, Uebernahme, Ergebnis, Loeschlauf) nur service_role.
-- * Admin-Antwort nur feste Felder: kein Uebernahme-Token, keine internen Felder.
-- * Ohne Treffer immer '[]'. Messzeit (Haupt-PC, nur gueltig) und Eingang (Server) getrennt.
-- * Gruende je Status fest; "uebernahme_frist" setzt nur der Server.
-- * Loeschung spaetestens 30 Tage nach der Anfrage: bei jeder Operation (ab 30 Tagen) UND per zeitgesteuertem
--   Loeschlauf alle 6 h ab 29 Tagen 11 Stunden (Vorlauf fuer Taktabstand und einen ausgefallenen Lauf).
--   Der Zeitplan (pg_cron) ist unten nur als Kommentar beschrieben, NICHT angelegt.

create table if not exists public.euler_agentursuche (
  id                uuid primary key default gen_random_uuid(),
  query             text not null check (length(query) between 3 and 128 and query = btrim(query)
                                         and query !~ '[[:cntrl:]]'),
  query_norm        text not null,
  angefragt_von     uuid not null,
  bereich           text not null check (bereich in ('DE', 'FR')),
  angefragt_at      timestamptz not null default now(),
  gueltig_bis       timestamptz not null,
  status            text not null default 'offen'
                    check (status in ('offen', 'in_arbeit', 'ok', 'leer', 'abgelehnt', 'limitiert', 'unklar',
                                      'gesperrt', 'fehler', 'ungueltig', 'abgelaufen')),
  grund             text check (grund is null or grund ~ '^[a-z0-9_]{1,40}$'),
  uebernahme_token  uuid,
  uebernommen_at    timestamptz,
  treffer           jsonb not null default '[]'::jsonb
                    check (jsonb_typeof(treffer) = 'array' and jsonb_array_length(treffer) <= 25),
  has_more          boolean,
  messzeit          timestamptz,
  eingang_at        timestamptz,
  spaet_uebernommen boolean not null default false,
  check (status = 'ok' or treffer = '[]'::jsonb)  -- ohne Treffer einheitlich leere Liste
);
-- je Suche und Bereich hoechstens ein laufender Auftrag
create unique index if not exists euler_agentursuche_laufend
  on public.euler_agentursuche (query_norm, bereich) where status in ('offen', 'in_arbeit');

create table if not exists public.euler_agentursuche_berechtigung (
  admin_id uuid not null,
  bereich  text not null check (bereich in ('DE', 'FR')),
  primary key (admin_id, bereich)
);

create table if not exists public.euler_agentursuche_loeschlauf (
  id           int primary key default 1 check (id = 1),
  letzter_lauf timestamptz
);
insert into public.euler_agentursuche_loeschlauf (id, letzter_lauf) values (1, null) on conflict (id) do nothing;

-- Zugangszustand des Haupt-PC (Halt des Euler-Zugangs in der Ansicht erkennbar)
create table if not exists public.euler_agentursuche_zugang (
  id         int primary key default 1 check (id = 1),
  zugang     text check (zugang in ('bereit', 'halt', 'kontingent_erschoepft')),
  grund      text check (grund is null or grund ~ '^[a-z0-9_]{1,40}$'),
  zeit       timestamptz,
  eingang_at timestamptz
);
insert into public.euler_agentursuche_zugang (id) values (1) on conflict (id) do nothing;
alter table public.euler_agentursuche_zugang enable row level security;
revoke all on public.euler_agentursuche_zugang from public, anon, authenticated, service_role;

alter table public.euler_agentursuche enable row level security;
alter table public.euler_agentursuche_berechtigung enable row level security;
alter table public.euler_agentursuche_loeschlauf enable row level security;
revoke all on public.euler_agentursuche, public.euler_agentursuche_berechtigung, public.euler_agentursuche_loeschlauf
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------------
-- Hilfsfunktionen (nicht oeffentlich)
create or replace function public.euler__grund_ok(p_status text, p_grund text)
returns boolean language sql immutable as $$
  select case p_status
    when 'ok' then p_grund is null
    when 'leer' then p_grund is null
    when 'abgelehnt' then p_grund = 'zugang_abgelehnt'
    when 'limitiert' then p_grund = 'kontingent_euler'
    when 'unklar' then p_grund = 'ausgang_unklar'            -- uebernahme_frist setzt nur der Server
    when 'gesperrt' then p_grund in ('aus', 'halt', 'belegt', 'sperre_unmoeglich', 'kontingent_erschoepft',
      'kontingent_unlesbar', 'kontingent_unschreibbar', 'kontrollordner_fehlt', 'ohne_sperre',
      'raum_nicht_zugelassen', 'route_nicht_freigegeben', 'schalter_aus', 'schluessel_fehlt', 'tls_pflicht',
      'unverified_code', 'unbekannt')
    when 'fehler' then p_grund in ('invalid', 'api_error', 'http_error', 'conflict')
    when 'ungueltig' then p_grund = 'parameter_ungueltig'
    else false
  end $$;

-- Treffer nur [{agency_id: Ziffern, name: oeffentliche Bezeichnung}], 1..25, sonst null (unzulaessig)
create or replace function public.euler__treffer_ok(p_status text, p_treffer jsonb, p_has_more boolean)
returns jsonb language plpgsql immutable as $$
declare e jsonb; n int;
begin
  if p_status = 'ok' then
    if p_treffer is null or jsonb_typeof(p_treffer) <> 'array' or p_has_more is null then return null; end if;
    n := jsonb_array_length(p_treffer);
    if n < 1 or n > 25 then return null; end if;
    -- 00 Punkt 4: doppelte agency_id ablehnen
    if (select count(distinct x->>'agency_id') from jsonb_array_elements(p_treffer) x) <> n then return null; end if;
    for e in select * from jsonb_array_elements(p_treffer) loop
      if jsonb_typeof(e) <> 'object'
         or (select array_agg(k order by k) from jsonb_object_keys(e) k) is distinct from array['agency_id', 'name']
         or jsonb_typeof(e->'agency_id') <> 'string' or (e->>'agency_id') !~ '^[1-9][0-9]{0,19}$'
         or jsonb_typeof(e->'name') <> 'string' or btrim(e->>'name') = '' or length(e->>'name') > 256
         or (e->>'name') ~ '[[:cntrl:]]' then
        return null;
      end if;
    end loop;
    return p_treffer;
  end if;
  if p_treffer is not null and p_treffer <> '[]'::jsonb then return null; end if;
  if p_status = 'leer' and p_has_more is null then return null; end if;
  if p_status <> 'leer' and p_has_more is not null then return null; end if;
  return '[]'::jsonb;
end $$;

-- Fristen und Loeschung bei jeder Operation (nur der Server stellt Fristablaeufe fest)
create or replace function public.euler__fristen()
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from public.euler_agentursuche where now() - angefragt_at >= interval '30 days';
  update public.euler_agentursuche set status = 'abgelaufen', grund = null
    where status = 'offen' and now() > gueltig_bis;
  update public.euler_agentursuche set status = 'unklar', grund = 'uebernahme_frist'
    where status = 'in_arbeit' and now() > uebernommen_at + interval '3 minutes';
end $$;

create or replace function public.euler__darf(p_bereich text)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and public.portal_is_allowed_admin() is true
     and exists (select 1 from public.euler_agentursuche_berechtigung b where b.admin_id = auth.uid() and b.bereich = p_bereich)
$$;

-- Warnung fuer die Admin-Ansicht: letzter Loeschlauf mehr als zwei Takte (12 h) her -> Vorlauf aufgebraucht
create or replace function public.euler__warnung()
returns text language sql stable security definer set search_path = public as $$
  select case when l.letzter_lauf is not null and now() - l.letzter_lauf > interval '12 hours'
              then 'loeschlauf_ueberfaellig' end
    from public.euler_agentursuche_loeschlauf l where l.id = 1
$$;

-- Zugangszustand fuer die Admin-Ansicht (null, solange nie gemeldet)
create or replace function public.euler__zugang()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when z.zugang is null then null
              else jsonb_build_object('zugang', z.zugang, 'grund', z.grund, 'zeit', z.zeit, 'eingang_at', z.eingang_at) end
    from public.euler_agentursuche_zugang z where z.id = 1
$$;

-- Admin-Antwort: nur feste Felder
create or replace function public.euler__ansicht(a public.euler_agentursuche)
returns jsonb language sql stable as $$
  select jsonb_build_object('id', a.id, 'status', a.status, 'grund', a.grund, 'treffer', a.treffer,
    'has_more', a.has_more, 'messzeit', a.messzeit, 'angefragt_at', a.angefragt_at, 'bereich', a.bereich,
    'hinweis', 'Katalogtreffer (Euler), kein Beleg für eine Mitgliedschaft. Maßgeblich bleibt Backstage. '
               || 'Daraus folgt keine Freigabe und keine Aktivierung.')
$$;

-- ---------------------------------------------------------------------------------------------------------
-- Admin (authenticated, angemeldete Sitzung)
create or replace function public.euler_agentursuche_anfragen(p_query text, p_bereich text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare q text := btrim(coalesce(p_query, '')); v public.euler_agentursuche%rowtype; n int;
begin
  if public.euler__darf(p_bereich) is not true then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  perform public.euler__fristen();
  if length(q) < 3 or length(q) > 128 or q ~ '[[:cntrl:]]' then
    return jsonb_build_object('ok', false, 'reason', 'parameter_ungueltig');
  end if;
  -- laufender Auftrag zur selben Suche im selben Bereich: diesen zurueckgeben (Dedup)
  select * into v from public.euler_agentursuche
    where query_norm = lower(q) and bereich = p_bereich and status in ('offen', 'in_arbeit');
  if found then return jsonb_build_object('ok', true, 'auftrag', public.euler__ansicht(v), 'warnung', public.euler__warnung(), 'zugang', public.euler__zugang()); end if;
  -- Wiederverwendung: nur ok/leer mit gueltiger Messzeit, unter 24 h ab Messzeit, selber Bereich
  select * into v from public.euler_agentursuche
    where query_norm = lower(q) and bereich = p_bereich and status in ('ok', 'leer') and messzeit is not null
      and now() - messzeit >= interval '0' and now() - messzeit < interval '24 hours'
    order by messzeit desc limit 1;
  if found then return jsonb_build_object('ok', true, 'auftrag', public.euler__ansicht(v), 'wiederverwendet', true,
                                          'warnung', public.euler__warnung(), 'zugang', public.euler__zugang()); end if;
  select count(*) into n from public.euler_agentursuche where angefragt_von = auth.uid() and status = 'offen';
  if n >= 5 then return jsonb_build_object('ok', false, 'reason', 'zu_viele_offene'); end if;
  insert into public.euler_agentursuche (query, query_norm, angefragt_von, bereich, gueltig_bis)
    values (q, lower(q), auth.uid(), p_bereich, now() + interval '15 minutes') returning * into v;
  return jsonb_build_object('ok', true, 'auftrag', public.euler__ansicht(v), 'warnung', public.euler__warnung(), 'zugang', public.euler__zugang());
end $$;

create or replace function public.euler_agentursuche_ansicht(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.euler_agentursuche%rowtype;
begin
  perform public.euler__fristen();
  select * into v from public.euler_agentursuche where id = p_id;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if public.euler__darf(v.bereich) is not true then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  return jsonb_build_object('ok', true, 'auftrag', public.euler__ansicht(v), 'warnung', public.euler__warnung(), 'zugang', public.euler__zugang());
end $$;

create or replace function public.euler_agentursuche_loeschlauf_ueberfaellig()
returns jsonb language plpgsql security definer set search_path = public as $$
declare l timestamptz;
begin
  if auth.uid() is null or public.portal_is_allowed_admin() is not true then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  select letzter_lauf into l from public.euler_agentursuche_loeschlauf where id = 1;
  return jsonb_build_object('ok', true, 'letzter_lauf', l,
                            'ueberfaellig', l is not null and now() - l > interval '12 hours');
end $$;

-- Zugangsstand ohne Auftrag (00 zu c367057, Variante b): sonst waere ein Halt vor der ersten Anfrage unsichtbar.
-- Nur Admins (gleiche Pruefung wie loeschlauf_ueberfaellig, Portalpause ueber portal_is_allowed_admin), kein Bereich
-- noetig, weil der Zugang global ist. Antwort direkt {zugang, grund, zeit, eingang_at} bzw. null (nie gemeldet).
-- Kein Admin: Fehler 42501, damit "verboten" nie wie "nie gemeldet" (null) aussieht.
create or replace function public.euler_agentursuche_zugang_ansicht()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or public.portal_is_allowed_admin() is not true then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return public.euler__zugang();
end $$;

-- ---------------------------------------------------------------------------------------------------------
-- Haupt-PC (service_role)
-- SCOUTDATUM-0552: hoechstens drei Auftraege pro Lauf, serverseitig, auch wenn ein anderes Limit kommt
create or replace function public.euler_agentursuche_offen(p_limit int default 3)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb; n int := least(greatest(coalesce(p_limit, 3), 0), 3);
begin
  perform public.euler__fristen();
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'query', a.query, 'gueltig_bis', a.gueltig_bis)
                  order by a.angefragt_at), '[]'::jsonb) into r
    from (select * from public.euler_agentursuche where status = 'offen' order by angefragt_at limit n) a;
  return jsonb_build_object('items', r, 'count', jsonb_array_length(r));
end $$;

create or replace function public.euler_agentursuche_uebernahme(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t uuid;
begin
  perform public.euler__fristen();
  -- hoechstens drei Auftraege gleichzeitig in Arbeit (auch bei mehreren Laeufen oder Wiederholungen)
  perform pg_advisory_xact_lock(hashtext('euler_agentursuche_uebernahme'));
  if (select count(*) from public.euler_agentursuche where status = 'in_arbeit') >= 3 then
    return jsonb_build_object('code', 409, 'reason', 'limit');
  end if;
  update public.euler_agentursuche set status = 'in_arbeit', uebernahme_token = gen_random_uuid(), uebernommen_at = now()
    where id = p_id and status = 'offen' and now() <= gueltig_bis
    returning uebernahme_token into t;
  if t is null then return jsonb_build_object('code', 409); end if;
  return jsonb_build_object('code', 200, 'id', p_id, 'token', t);
end $$;

create or replace function public.euler_agentursuche_ergebnis(p_id uuid, p_token uuid, p_status text, p_grund text,
  p_treffer jsonb, p_has_more boolean, p_messzeit timestamptz)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.euler_agentursuche%rowtype; l jsonb; m timestamptz;
begin
  perform public.euler__fristen();
  select * into v from public.euler_agentursuche where id = p_id for update;
  if not found or p_token is null or v.uebernahme_token is distinct from p_token
     or p_status not in ('ok', 'leer', 'abgelehnt', 'limitiert', 'unklar', 'gesperrt', 'fehler', 'ungueltig') then
    return jsonb_build_object('code', 409);
  end if;
  if public.euler__grund_ok(p_status, p_grund) is not true then return jsonb_build_object('code', 409); end if;
  l := public.euler__treffer_ok(p_status, p_treffer, p_has_more);
  if l is null then return jsonb_build_object('code', 409); end if;
  -- Messzeit nur gueltig gespeichert (nicht vor der Anfrage, nicht nach dem Eingang)
  m := case when p_messzeit is not null and p_messzeit >= v.angefragt_at and p_messzeit <= now() then p_messzeit end;
  if v.status = 'in_arbeit' or (v.status = 'unklar' and v.grund = 'uebernahme_frist' and not v.spaet_uebernommen) then
    update public.euler_agentursuche set status = p_status, grund = p_grund, treffer = l,
        has_more = case when p_status in ('ok', 'leer') then p_has_more end, messzeit = m, eingang_at = now(),
        spaet_uebernommen = spaet_uebernommen or v.status = 'unklar'
      where id = p_id;
    return jsonb_build_object('code', 200);
  end if;
  -- idempotente Wiederholung desselben Ergebnisses
  if v.status = p_status and v.grund is not distinct from p_grund and v.treffer = l
     and v.has_more is not distinct from (case when p_status in ('ok', 'leer') then p_has_more end)
     and v.messzeit is not distinct from m then
    return jsonb_build_object('code', 200);
  end if;
  return jsonb_build_object('code', 409);
end $$;

-- Zugangszustand melden (Haupt-PC am Ende jedes Laufs)
create or replace function public.euler_agentursuche_zugang_melden(p_zugang text, p_grund text, p_zeit timestamptz)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if p_zugang is null or p_zugang not in ('bereit', 'halt', 'kontingent_erschoepft')
     or (p_grund is not null and p_grund !~ '^[a-z0-9_]{1,40}$')
     or (p_zugang = 'bereit' and p_grund is not null)
     or p_zeit is null or p_zeit > now() + interval '5 minutes' then
    return jsonb_build_object('code', 409);
  end if;
  update public.euler_agentursuche_zugang set zugang = p_zugang, grund = p_grund, zeit = p_zeit, eingang_at = now()
    where id = 1 and (zeit is null or zeit <= p_zeit);  -- aelterer Zustand ueberschreibt keinen neueren
  return jsonb_build_object('code', 200);
end $$;

-- Zeitgesteuerter Loeschlauf (alle 6 h): ab 29 Tagen 11 Stunden loeschen, Lauf vermerken
create or replace function public.euler_agentursuche_loeschlauf()
returns jsonb language plpgsql security definer set search_path = public as $$
declare n int;
begin
  delete from public.euler_agentursuche where now() - angefragt_at >= interval '29 days 11 hours';
  get diagnostics n = row_count;
  update public.euler_agentursuche_loeschlauf set letzter_lauf = now() where id = 1;
  return jsonb_build_object('geloescht', n);
end $$;
-- Zeitplan (NICHT angelegt, nur Entwurf):
--   select cron.schedule('euler_agentursuche_loeschlauf', '17 */6 * * *',
--                        $$select public.euler_agentursuche_loeschlauf()$$);

-- ---------------------------------------------------------------------------------------------------------
-- Rechte
revoke all on function public.euler__grund_ok(text, text), public.euler__treffer_ok(text, jsonb, boolean),
  public.euler__fristen(), public.euler__darf(text), public.euler__ansicht(public.euler_agentursuche),
  public.euler__warnung(), public.euler__zugang(),
  public.euler_agentursuche_zugang_melden(text, text, timestamptz),
  public.euler_agentursuche_anfragen(text, text), public.euler_agentursuche_ansicht(uuid),
  public.euler_agentursuche_loeschlauf_ueberfaellig(), public.euler_agentursuche_zugang_ansicht(),
  public.euler_agentursuche_offen(int), public.euler_agentursuche_uebernahme(uuid),
  public.euler_agentursuche_ergebnis(uuid, uuid, text, text, jsonb, boolean, timestamptz),
  public.euler_agentursuche_loeschlauf()
  from public, anon, authenticated, service_role;
grant execute on function public.euler_agentursuche_anfragen(text, text), public.euler_agentursuche_ansicht(uuid),
  public.euler_agentursuche_loeschlauf_ueberfaellig(), public.euler_agentursuche_zugang_ansicht() to authenticated;
grant execute on function public.euler_agentursuche_offen(int), public.euler_agentursuche_uebernahme(uuid),
  public.euler_agentursuche_ergebnis(uuid, uuid, text, text, jsonb, boolean, timestamptz),
  public.euler_agentursuche_loeschlauf(), public.euler_agentursuche_zugang_melden(text, text, timestamptz)
  to service_role;
