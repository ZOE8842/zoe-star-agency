-- 0107 · ZOE-Board. Nur live_decide auf Stand 0106. Keine Rechte- oder Datenänderungen.
-- green_zoe nutzt 15/25 Minuten. green behält seine eigenen Anforderungs- und Zeitregeln.
begin;
set local lock_timeout = '5s';
set local search_path = pg_catalog, public;
do $migration$
declare
  f regprocedure := 'public.live_decide(text,text,text,text,integer)'::regprocedure;
  src text;
  ddl text;
  expected text;
  old_clause text;
  new_clause text;
begin
  select p.prosrc, pg_get_functiondef(p.oid) into strict src, ddl
    from pg_proc p where p.oid=f and p.prosecdef and p.provolatile='v';
  if md5(btrim(regexp_replace(regexp_replace(src, E'--[^\r\n]*', '', 'g'), '[[:space:]]+', ' ', 'g'))) <> '82c4e07a2dcfd19b11ab200e3a48eedc' then
    raise exception '0107: unerwartete Fassung von %', f;
  end if;
  expected := src;
  for old_clause,new_clause in select * from (values
    ($old$x.checked_at = c.checked_at and (x.result <> c.result or (v_zoe and x.room_id is distinct from c.room_id))$old$, $new$x.checked_at = c.checked_at and x.result <> c.result$new$),
    ($old$c.checked_at < now() - (case when v_zoe then interval '25 minutes' else interval '3 minutes' end)$old$, $new$c.checked_at < now() - interval '3 minutes'$new$),
    ($old$(not v_zoe and c.checked_at < v_req)$old$, $new$c.checked_at < v_req$new$),
    ($old$r.status_at < now() - (case when v_zoe then interval '15 minutes' else interval '3 minutes' end)$old$, $new$r.status_at < now() - interval '3 minutes'$new$),
    ($old$(not v_zoe and r.status_at < v_req)
       or (v_zoe and (r.status_at < coalesce(r.started_at, r.first_seen_at)
           or (r.status_at at time zone 'Europe/Berlin')::date <> (now() at time zone 'Europe/Berlin')::date
           or exists (select 1 from public.live_rooms newer
              where newer.market = p_market and newer.creator_id = p_creator_id
                and newer.room_id <> p_room_id and newer.status_at >= r.status_at
                and newer.source in ('scout_feed', 'room_ws'))))$old$, $new$r.status_at < v_req$new$),
    ($old$if not v_zoe and (v_req is null or v_req > now()) then$old$, $new$if v_req is null or v_req > now() then$new$),
    ($old$if v_zoe then p_action := 'green'; end if;
  if p_action is null or p_market is null$old$, $new$if p_action is null or p_market is null$new$),
    ($old$v_req     timestamptz;
  v_zoe     boolean := p_action = 'green_zoe';$old$, $new$v_req     timestamptz;$new$)
  ) as clauses(previous, replacement)
  loop
    old_clause := replace(old_clause, chr(13), '');
    new_clause := replace(new_clause, chr(13), '');
    if array_length(string_to_array(ddl, old_clause), 1) is distinct from 2 then
      raise exception '0107: unerwartete Klausel in %', f;
    end if;
    ddl := replace(ddl, old_clause, new_clause);
    expected := replace(expected, old_clause, new_clause);
  end loop;
  execute ddl;
  select prosrc into strict src from pg_proc where oid=f;
  if src is distinct from expected
     or md5(btrim(regexp_replace(regexp_replace(src, E'--[^\r\n]*', '', 'g'), '[[:space:]]+', ' ', 'g'))) <> '242b43a11dab3bc5a7ce7e6d3394d7c7' then
    raise exception '0107: Nachkontrolle fehlgeschlagen';
  end if;
end
$migration$;
commit;
