CREATE OR REPLACE FUNCTION public.live_ingest(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  n_in        integer := 0;
  n_rooms     integer := 0;
  n_metrics   integer := 0;
  n_events    integer := 0;
  n_checks    integer := 0;
  n_checks_in integer := 0;
  n_health    integer := 0;
  n_team      integer := 0;
  n_conflict  integer := 0;
  v_in_rooms  text[] := '{}';
  v_accepted  text[] := '{}';
begin
  perform pg_advisory_xact_lock(s.k::bigint)
     from (
       select distinct k from (
         select hashtext('live_room:' || (x ->> 'market') || ':' || (x ->> 'room_id')) as k
           from jsonb_array_elements(coalesce(p -> 'rooms', '[]'::jsonb)) x
         union
         select hashtext('live_room:' || (x ->> 'market') || ':' || (x ->> 'room_id'))
           from jsonb_array_elements(coalesce(p -> 'metrics', '[]'::jsonb)) x
         union
         select hashtext('live_room:' || (x ->> 'market') || ':' || (x ->> 'room_id'))
           from jsonb_array_elements(coalesce(p -> 'events', '[]'::jsonb)) x
         union
         select hashtext('live_creator:' || c)
           from (
             select nullif(x ->> 'creator_id', '') as c
               from jsonb_array_elements(coalesce(p -> 'rooms', '[]'::jsonb)) x
             union
             select nullif(x ->> 'creator_id', '')
               from jsonb_array_elements(coalesce(p -> 'checks', '[]'::jsonb)) x
             union
             select lr.creator_id
               from jsonb_array_elements(coalesce(p -> 'rooms', '[]'::jsonb)) x
               join public.live_rooms lr
                 on lr.market = x ->> 'market' and lr.room_id = x ->> 'room_id'
           ) u
          where c is not null
       ) all_keys
       where k is not null
     ) s
    order by s.k;

  select coalesce(array_agg(distinct (x ->> 'market') || ':' || (x ->> 'room_id')), '{}')
    into v_in_rooms
    from jsonb_array_elements(coalesce(p -> 'rooms', '[]'::jsonb)) x;
  n_in := cardinality(v_in_rooms);

  with up as (
  insert into public.live_rooms as t (
    market, room_id, creator_id, handle, handle_seen_at, started_at, first_seen_at, status, status_at,
    in_master, is_team, viewers_now, viewers_total, likes_total, diamonds_session,
    gifters_count, followers_new, comments_count, follower_count, guest_count,
    observed_since, measured_at, source, labels, updated_at
  )
  select distinct on (r.market, r.room_id)
    r.market, r.room_id, nullif(r.creator_id, ''), r.handle, r.status_at, r.started_at, r.status_at,
    r.status, r.status_at,
    coalesce(r.in_master, false), coalesce(r.is_team, false), r.viewers_now, r.viewers_total,
    r.likes_total, r.diamonds_session, r.gifters_count, r.followers_new, r.comments_count,
    r.follower_count, r.guest_count, r.observed_since, r.measured_at, r.source,
    coalesce(r.labels, '{}'), now()
  from jsonb_to_recordset(coalesce(p -> 'rooms', '[]'::jsonb)) as r(
    market text, room_id text, handle text, creator_id text, started_at timestamptz,
    status text, status_at timestamptz, in_master boolean, is_team boolean,
    viewers_now integer, viewers_total integer, likes_total bigint, diamonds_session bigint,
    gifters_count integer, followers_new integer, comments_count integer,
    follower_count bigint, guest_count integer, observed_since timestamptz,
    measured_at timestamptz, source text, labels text[]
  )
  order by r.market, r.room_id, r.status_at desc
  on conflict (market, room_id) do update set
    creator_id     = coalesce(t.creator_id, excluded.creator_id),
    handle         = case when excluded.status_at >= t.handle_seen_at then excluded.handle else t.handle end,
    handle_seen_at = greatest(t.handle_seen_at, excluded.status_at),
    started_at     = coalesce(t.started_at, excluded.started_at),
    first_seen_at  = least(t.first_seen_at, excluded.first_seen_at),
    status         = case
                       when t.status = 'ended' then 'ended'
                       when excluded.status_at >= t.status_at then excluded.status
                       else t.status
                     end,
    status_at      = greatest(t.status_at, excluded.status_at),
    in_master      = t.in_master or excluded.in_master,
    is_team        = case when excluded.status_at >= t.status_at then excluded.is_team else t.is_team end,
    viewers_now      = case when excluded.measured_at > coalesce(t.measured_at, '-infinity')
                         then coalesce(excluded.viewers_now, t.viewers_now) else t.viewers_now end,
    viewers_total    = case when excluded.measured_at > coalesce(t.measured_at, '-infinity')
                         then coalesce(excluded.viewers_total, t.viewers_total) else t.viewers_total end,
    likes_total      = case when excluded.measured_at > coalesce(t.measured_at, '-infinity')
                         then coalesce(excluded.likes_total, t.likes_total) else t.likes_total end,
    diamonds_session = case when excluded.measured_at > coalesce(t.measured_at, '-infinity')
                         then coalesce(excluded.diamonds_session, t.diamonds_session) else t.diamonds_session end,
    gifters_count    = case when excluded.measured_at > coalesce(t.measured_at, '-infinity')
                         then coalesce(excluded.gifters_count, t.gifters_count) else t.gifters_count end,
    followers_new    = case when excluded.measured_at > coalesce(t.measured_at, '-infinity')
                         then coalesce(excluded.followers_new, t.followers_new) else t.followers_new end,
    comments_count   = case when excluded.measured_at > coalesce(t.measured_at, '-infinity')
                         then coalesce(excluded.comments_count, t.comments_count) else t.comments_count end,
    follower_count   = case when excluded.measured_at > coalesce(t.measured_at, '-infinity')
                         then coalesce(excluded.follower_count, t.follower_count) else t.follower_count end,
    guest_count      = case when excluded.measured_at > coalesce(t.measured_at, '-infinity')
                         then coalesce(excluded.guest_count, t.guest_count) else t.guest_count end,
    observed_since   = coalesce(least(t.observed_since, excluded.observed_since), t.observed_since, excluded.observed_since),
    source           = case when excluded.measured_at > coalesce(t.measured_at, '-infinity')
                         then excluded.source else t.source end,
    labels           = case when excluded.status_at >= t.status_at then excluded.labels else t.labels end,
    measured_at      = greatest(t.measured_at, excluded.measured_at),
    updated_at       = now()
  where t.creator_id is null or excluded.creator_id is null or t.creator_id = excluded.creator_id
  returning t.market, t.room_id
  )
  select coalesce(array_agg(up.market || ':' || up.room_id), '{}') into v_accepted from up;
  n_rooms := cardinality(v_accepted);
  n_conflict := greatest(0, n_in - n_rooms);

  insert into public.live_room_metrics (
    market, room_id, measured_at, source, viewers_now, viewers_total, likes_total,
    diamonds_session, gifters_count, followers_new
  )
  select m.market, m.room_id, m.measured_at, m.source, m.viewers_now, m.viewers_total,
         m.likes_total, m.diamonds_session, m.gifters_count, m.followers_new
  from jsonb_to_recordset(coalesce(p -> 'metrics', '[]'::jsonb)) as m(
    market text, room_id text, measured_at timestamptz, source text, viewers_now integer,
    viewers_total integer, likes_total bigint, diamonds_session bigint, gifters_count integer,
    followers_new integer
  )
  where ((m.market || ':' || m.room_id) = any (v_accepted)
         or ((m.market || ':' || m.room_id) <> all (v_in_rooms)
             and exists (select 1 from public.live_rooms x where x.market = m.market and x.room_id = m.room_id)))
  order by m.market, m.room_id, m.source, m.measured_at
  on conflict (market, room_id, source, measured_at) do nothing;
  get diagnostics n_metrics = row_count;

  insert into public.live_room_events as t (
    market, room_id, event_id, kind, occurred_at, recipient_role, gift_name, gift_count,
    diamonds, final, realtime, supporter_ref, supporter_marked
  )
  select distinct on (e.market, e.event_id)
         e.market, e.room_id, e.event_id, e.kind, e.occurred_at,
         coalesce(e.recipient_role, 'unknown'), e.gift_name, e.gift_count, e.diamonds,
         coalesce(e.final, false), coalesce(e.realtime, false), e.supporter_ref,
         coalesce(e.supporter_marked, false)
  from jsonb_to_recordset(coalesce(p -> 'events', '[]'::jsonb)) as e(
    market text, room_id text, event_id text, kind text, occurred_at timestamptz,
    recipient_role text, gift_name text, gift_count integer, diamonds integer, final boolean,
    realtime boolean, supporter_ref text, supporter_marked boolean
  )
  where ((e.market || ':' || e.room_id) = any (v_accepted)
         or ((e.market || ':' || e.room_id) <> all (v_in_rooms)
             and exists (select 1 from public.live_rooms x where x.market = e.market and x.room_id = e.room_id)))
  order by e.market, e.event_id, coalesce(e.final, false) desc
  on conflict (market, event_id) do update set
    final          = true,
    gift_count     = excluded.gift_count,
    diamonds       = excluded.diamonds,
    occurred_at    = excluded.occurred_at,
    recipient_role = excluded.recipient_role,
    gift_name      = coalesce(excluded.gift_name, t.gift_name),
    ingested_at    = now()
  where t.final = false and excluded.final = true
    and t.room_id = excluded.room_id and t.kind = excluded.kind;
  get diagnostics n_events = row_count;

  select count(*) into n_checks_in
    from jsonb_array_elements(coalesce(p -> 'checks', '[]'::jsonb)) x
   where nullif(x ->> 'creator_id', '') is null;
  insert into public.live_eligibility_checks (
    market, creator_id, handle, room_id, result, checked_at, source, reason
  )
  select c.market, c.creator_id, c.handle, c.room_id, c.result, c.checked_at, c.source, c.reason
  from jsonb_to_recordset(coalesce(p -> 'checks', '[]'::jsonb)) as c(
    market text, creator_id text, handle text, room_id text, result text,
    checked_at timestamptz, source text, reason text
  )
  where nullif(c.creator_id, '') is not null
  order by c.market, c.creator_id, c.source, c.checked_at
  on conflict (market, creator_id, source, checked_at) do nothing;
  get diagnostics n_checks = row_count;

  insert into public.live_source_health as t (
    service, market, state, last_success_at, last_error_at, last_error_kind,
    rooms_seen, coverage_note, reported_at
  )
  select distinct on (h.service, h.market)
    h.service, h.market, h.state, h.last_success_at, h.last_error_at, h.last_error_kind,
    h.rooms_seen, h.coverage_note, h.reported_at
  from jsonb_to_recordset(coalesce(p -> 'health', '[]'::jsonb)) as h(
    service text, market text, state text, last_success_at timestamptz,
    last_error_at timestamptz, last_error_kind text, rooms_seen integer,
    coverage_note text, reported_at timestamptz
  )
  where h.service <> 'ingest_conflict'
  order by h.service, h.market, h.reported_at desc
  on conflict (service, market) do update set
    state           = case when excluded.reported_at >= t.reported_at then excluded.state else t.state end,
    last_success_at = greatest(t.last_success_at, excluded.last_success_at),
    last_error_at   = greatest(t.last_error_at, excluded.last_error_at),
    last_error_kind = case
                        when excluded.last_error_at is not null
                         and excluded.last_error_at >= coalesce(t.last_error_at, '-infinity')
                        then excluded.last_error_kind
                        else t.last_error_kind
                      end,
    rooms_seen      = case when excluded.reported_at >= t.reported_at then excluded.rooms_seen else t.rooms_seen end,
    coverage_note   = case when excluded.reported_at >= t.reported_at then excluded.coverage_note else t.coverage_note end,
    reported_at     = greatest(t.reported_at, excluded.reported_at);
  get diagnostics n_health = row_count;

  if n_conflict > 0 then
    insert into public.live_source_health as t (
      service, market, state, last_error_at, last_error_kind, conflict_count, coverage_note, reported_at
    ) values (
      'ingest_conflict', 'ALL', 'degraded', now(), 'creator_conflict', n_conflict,
      'Meldungen mit abweichender sec_uid fuer einen bekannten Raum wurden verworfen.', now()
    )
    on conflict (service, market) do update set
      state = 'degraded', last_error_at = now(), last_error_kind = 'creator_conflict',
      conflict_count = t.conflict_count + excluded.conflict_count, reported_at = now();
  end if;

  insert into public.live_team_backstage as t (market, scraped_at, live_count, live_total, live_now, received_at)
  select distinct on (b.market)
    b.market, b.scraped_at, b.live_count, b.live_total, coalesce(b.live_now, '[]'::jsonb), now()
  from jsonb_to_recordset(coalesce(p -> 'team', '[]'::jsonb)) as b(
    market text, scraped_at timestamptz, live_count integer, live_total integer, live_now jsonb
  )
  order by b.market, b.scraped_at desc
  on conflict (market) do update set
    scraped_at  = excluded.scraped_at,
    live_count  = excluded.live_count,
    live_total  = excluded.live_total,
    live_now    = excluded.live_now,
    received_at = now()
  where excluded.scraped_at >= t.scraped_at;
  get diagnostics n_team = row_count;

  return jsonb_build_object(
    'rooms', n_rooms, 'metrics', n_metrics, 'events', n_events,
    'checks', n_checks, 'checks_without_id', n_checks_in,
    'health', n_health, 'team', n_team, 'conflicts', n_conflict
  );
end;
$function$
