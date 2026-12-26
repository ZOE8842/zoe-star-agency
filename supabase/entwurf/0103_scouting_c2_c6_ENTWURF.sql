-- ENTWURF 0103 · C2/C6 für Masterliste, neu und Backstage.
-- Nur beide Funktionen zusammen. Keine neuen Rollen, Rechte, Tabellen oder Daten.
-- Ausgangsstand ohne die separaten Entwürfe 0088 und 0089.
-- Bei abweichendem Funktionsstand abbrechen, niemals einen fremden Stand überschreiben.
begin;
set local lock_timeout = '5s';
set local search_path = pg_catalog, public;
do $migration$
declare
  f regprocedure;
  src text;
  ddl text;
  expected text;
  before_rule constant text := $old$not r.in_master$old$;
  after_rule constant text := $new$not (r.in_master is true or coalesce(r.labels && array['neu','backstage']::text[], false))$new$;
begin
  if to_regprocedure('public.live_ist_kandidat(text,boolean,text[])') is not null
     or to_regclass('public.live_take_orders') is not null then
    raise exception '0103: 0088/0089 abweichend, gemeinsamer Abgleich erforderlich';
  end if;
  for f,expected in select * from (values
    ('public.live_decide(text,text,text,text,integer)'::regprocedure, '36b8adc6778df449e16a8c41cccf5272'),
    ('public.live_raise_alert(text,text,text,text)'::regprocedure, '07561093e23e70e4c5f2d2b7df91b54d')
  ) as versions(fn, signature)
  loop
    select p.prosrc, pg_get_functiondef(p.oid) into strict src, ddl
      from pg_proc p where p.oid=f and p.prosecdef;
    -- Fingerabdruck des bekannten Rumpfs, unabhängig von Kommentaren und Zeilenenden.
    if md5(btrim(regexp_replace(regexp_replace(src, E'--[^\r\n]*', '', 'g'), '[[:space:]]+', ' ', 'g'))) <> expected
       or array_length(string_to_array(ddl, before_rule), 1) <> 2 then
      raise exception '0103: unerwartete Fassung von %', f;
    end if;
    execute replace(ddl, before_rule, after_rule);
    if (select prosrc from pg_proc where oid=f) is distinct from replace(src, before_rule, after_rule) then
      raise exception '0103: Nachkontrolle fehlgeschlagen für %', f;
    end if;
  end loop;
end
$migration$;
commit;
