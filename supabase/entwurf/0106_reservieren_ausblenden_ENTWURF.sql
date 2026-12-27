-- ENTWURF 0106 · Reservieren und persönliches Ausblenden auf mehreren Geräten.
-- Basis 0071 mit 0103. Keine geänderten Berechtigungen oder Bestandsdaten.
-- Gemeinsamer Creator-Lock vor Gegenprüfung unter READ COMMITTED.
begin;
set local lock_timeout = '5s';
set local search_path = pg_catalog, public;
do $migration$
declare
  f regprocedure;
  src text;
  ddl text;
  previous_hash text;
  next_hash text;
  old_clause text;
  new_clause text;
  result_src text;
begin
  for f,previous_hash,next_hash,old_clause,new_clause in select * from (values
    ('public.live_hide_for_me(text,text,text)'::regprocedure,
     '562e77e99ecf541a7a9834feb065a785', '6e3ce7057b115e3879f5ced1ac8bdc81',
     $old$if exists (select 1 from public.live_decisions$old$, $new$perform public.live_lock_creator(p_creator_id);
  if exists (select 1 from public.live_decisions$new$),
    ('public.live_decide(text,text,text,text,integer)'::regprocedure,
     'b57b2b161cfc80fdd23bf439eb51a5ae', '242b43a11dab3bc5a7ce7e6d3394d7c7',
     $old$perform public.live_lock_creator(p_creator_id);$old$, $new$perform public.live_lock_creator(p_creator_id);
  if p_action = 'green' and exists (
    select 1 from public.live_personal_hides
     where user_id = v_uid and creator_id = p_creator_id
  ) then
    return jsonb_build_object('ok', false, 'reason', 'version_conflict');
  end if;$new$)
  ) as versions(fn, before_sig, after_sig, before_rule, after_rule)
  loop
    select p.prosrc, pg_get_functiondef(p.oid) into strict src, ddl
      from pg_proc p where p.oid=f and p.prosecdef and p.provolatile='v';
    old_clause := replace(old_clause, chr(13), '');
    new_clause := replace(new_clause, chr(13), '');
    if md5(btrim(regexp_replace(regexp_replace(src, E'--[^\r\n]*', '', 'g'), '[[:space:]]+', ' ', 'g'))) <> previous_hash
       or array_length(string_to_array(ddl, old_clause), 1) <> 2 then
      raise exception '0106: unerwartete Fassung von %', f;
    end if;
    execute replace(ddl, old_clause, new_clause);
    select prosrc into strict result_src from pg_proc where oid=f;
    if result_src is distinct from replace(src, old_clause, new_clause)
       or md5(btrim(regexp_replace(regexp_replace(result_src, E'--[^\r\n]*', '', 'g'), '[[:space:]]+', ' ', 'g'))) <> next_hash then
      raise exception '0106: Nachkontrolle fehlgeschlagen für %', f;
    end if;
  end loop;
end
$migration$;
commit;
