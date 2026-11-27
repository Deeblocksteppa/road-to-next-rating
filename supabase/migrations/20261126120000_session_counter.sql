-- Batch E, M1: the session counter and the one function that saves a session.
--
-- In this order:
--
--   1. profiles.sessions_completed: how many whole sessions the account has
--      finished, across every plan it ever had. The free allowance is checked
--      against it. Only the functions below raise it; nothing lowers it.
--   2. public.plan_sittings(): a plan's logs grouped into sittings. The one
--      definition of a sitting in the database; both functions below use it.
--   3. public.count_completed_sessions() and
--      public.reconcile_sessions_completed(): count an account's whole
--      sessions from its logs, and raise any counter that is behind. Used by
--      the backfill at the end of this file and again by M2.
--   4. public.log_drill_session(): the gate check, the drill_sessions write
--      and the counter, in one transaction. The app calls it from
--      recordDrillSession (src/lib/session-log.ts) with the signed-in user's
--      id, FREE_SESSIONS and DRILLS_PER_SESSION (src/lib/session-plan.ts).
--   5. The backfill: reconcile_sessions_completed, once.
--
-- All four functions are executable by the service role only.
--
-- Additive. Code running today ignores the column and never calls the
-- functions. The new code needs them, so run this BEFORE merging it. It can be
-- run again: the column is "if not exists", the functions are "or replace",
-- and the backfill only ever raises a count.
--
-- The player's own client can't write the column: table UPDATE on profiles is
-- revoked from anon and authenticated and only the two reminder toggles are
-- granted (20261029180000), so a new column is closed without a grant here.
-- The player's own client can still write drill_sessions rows directly until
-- M2 (20261126130000) runs on the day of the deploy. Such a row doesn't raise
-- the counter when it is written; M2's reconciliation counts it.
--
-- The "2" passed to reconcile_sessions_completed below is DRILLS_PER_SESSION
-- (src/lib/session-plan.ts) as it stood when this was written. A migration
-- can't read a TypeScript constant; if that constant has changed, change the
-- number here and in M2 before running either.
--
-- Before, read-only (one query per step):
--
--   1. The column isn't there yet (expect 0):
--
--   select count(*) from information_schema.columns
--   where table_schema = 'public' and table_name = 'profiles'
--     and column_name = 'sessions_completed';
--
--   2. None of the four functions is there yet (expect 0):
--
--   select count(*) from pg_proc p
--   join pg_namespace n on n.oid = p.pronamespace
--   where n.nspname = 'public'
--     and p.proname in ('plan_sittings', 'count_completed_sessions',
--                       'reconcile_sessions_completed', 'log_drill_session');
--
--   3. Table totals. Note the three numbers and compare after:
--
--   select (select count(*) from public.profiles)       as profiles,
--          (select count(*) from public.plans)          as plans,
--          (select count(*) from public.drill_sessions) as drill_sessions;
--
--   4. The accounts the backfill can touch: every account with logged drills,
--      and how many. Note the rows. An account not listed stays at 0:
--
--   select ds.user_id,
--          count(*)                   as logged_drills,
--          count(distinct ds.plan_id) as plans,
--          min(ds.completed_at)       as first_log,
--          max(ds.completed_at)       as last_log
--   from public.drill_sessions ds
--   group by ds.user_id
--   order by ds.user_id;
--
-- After:
--
--   5. The column exists: integer, not null, default 0 (expect one row:
--      integer, NO, 0):
--
--   select data_type, is_nullable, column_default from information_schema.columns
--   where table_schema = 'public' and table_name = 'profiles'
--     and column_name = 'sessions_completed';
--
--   6. The player's client can't update it (expect exactly two rows, the two
--      reminder toggles, and no sessions_completed):
--
--   select column_name from information_schema.column_privileges
--   where table_schema = 'public' and table_name = 'profiles'
--     and grantee = 'authenticated' and privilege_type = 'UPDATE'
--   order by column_name;
--
--   7. Only the service role can run the functions (expect four rows, each
--      with search_path_set true, anon_can false, authenticated_can false,
--      service_role_can true; security_definer is true for log_drill_session
--      only):
--
--   select p.proname,
--          p.prosecdef as security_definer,
--          p.proconfig::text like '%search_path=%' as search_path_set,
--          has_function_privilege('anon', p.oid, 'EXECUTE')          as anon_can,
--          has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_can,
--          has_function_privilege('service_role', p.oid, 'EXECUTE')  as service_role_can
--   from pg_proc p
--   join pg_namespace n on n.oid = p.pronamespace
--   where n.nspname = 'public'
--     and p.proname in ('plan_sittings', 'count_completed_sessions',
--                       'reconcile_sessions_completed', 'log_drill_session')
--   order by p.proname;
--
--   8. The counters the backfill wrote (expect only accounts from check 4,
--      each with sessions no more than its logged_drills; for a plan of
--      two drills, no more than half):
--
--   select id as user_id, sessions_completed as sessions
--   from public.profiles
--   where sessions_completed > 0
--   order by id;
--
--   9. No counter is behind its logs (expect 0):
--
--   select count(*) from public.profiles pr
--   where pr.sessions_completed < public.count_completed_sessions(pr.id, 2);
--
--   10. Nothing else moved (expect the same three numbers as check 3):
--
--   select (select count(*) from public.profiles)       as profiles,
--          (select count(*) from public.plans)          as plans,
--          (select count(*) from public.drill_sessions) as drill_sessions;

-- 1. The counter.
alter table public.profiles
  add column if not exists sessions_completed integer not null default 0;

comment on column public.profiles.sessions_completed is
  'Whole sessions finished on this account, across every plan. Raised only by log_drill_session and reconcile_sessions_completed; never lowered.';

-- Earlier drafts of log_drill_session took five arguments. Neither was ever
-- run on a database; the drop is here so a re-run can't leave two versions.
drop function if exists public.log_drill_session(uuid, uuid, text, integer, integer);

-- 2. A plan's logs, grouped into sittings.
--
-- The grouping is countSessions's (src/lib/session-plan.ts): walking the logs
-- in time order, a log joins the current sitting if it falls on the same UTC
-- day as the sitting's FIRST log, or within six hours of it; otherwise it
-- starts the next one. Anchoring on the first log matters: a window that
-- slides with the clock would let a finished session read as "started, not
-- finished" a few hours later, once its first drill slid out of view.
--
-- One row per sitting: its first log's time and every distinct drill id logged
-- in it. Every id counts, whatever plans.drill_ids says: that column is
-- writable by the player's own client, and a drill must not drop out of a
-- sitting because the list was edited after it was logged.
create or replace function public.plan_sittings(
  p_plan_id uuid,
  p_upto    timestamptz
)
returns table (sitting_first_at timestamptz, sitting_drills text[])
language plpgsql
set search_path = ''
as $$
declare
  r           record;
  v_first     timestamptz;
  v_first_day date;
  v_ids       text[] := '{}'::text[];
begin
  for r in
    select ds.drill_id, ds.completed_at
      from public.drill_sessions ds
     where ds.plan_id = p_plan_id
       and ds.completed_at <= p_upto
     order by ds.completed_at, ds.id
  loop
    if v_first is null
       or not ((r.completed_at at time zone 'utc')::date = v_first_day
               or r.completed_at - v_first <= interval '6 hours') then
      if v_first is not null then
        sitting_first_at := v_first;
        sitting_drills   := v_ids;
        return next;
      end if;
      v_first     := r.completed_at;
      v_first_day := (r.completed_at at time zone 'utc')::date;
      v_ids       := '{}'::text[];
    end if;
    if r.drill_id is not null and (r.drill_id = any (v_ids)) is not true then
      v_ids := v_ids || r.drill_id;
    end if;
  end loop;
  if v_first is not null then
    sitting_first_at := v_first;
    sitting_drills   := v_ids;
    return next;
  end if;
end;
$$;

comment on function public.plan_sittings(uuid, timestamptz) is
  'A plan''s drill_sessions rows grouped into sittings (same UTC day as the sitting''s first log, or within six hours of it). Service role only.';

-- 3. Whole sessions on an account, counted from its logs.
--
-- A sitting is a session when it holds as many distinct drills as
-- log_drill_session asks for: p_drills_per_session, or every drill on the
-- plan if the plan lists fewer. Same grouping, same threshold, so a history
-- written through log_drill_session counts to the number it stored.
--
-- Counts every log, including one dated in the future (only a direct write
-- before M2 can make one). Logs of a deleted plan are gone with it, which is
-- why the counter is only ever raised to this number, never set to it.
create or replace function public.count_completed_sessions(
  p_user_id            uuid,
  p_drills_per_session integer
)
returns integer
language sql
set search_path = ''
as $$
  select count(*)::integer
    from public.plans p
   cross join lateral public.plan_sittings(p.id, 'infinity'::timestamptz) s
   where p.user_id = p_user_id
     and p_drills_per_session >= 1
     and cardinality(s.sitting_drills) >= least(
           coalesce(
             nullif((select count(distinct d) from unnest(p.drill_ids) as d), 0),
             p_drills_per_session),
           p_drills_per_session);
$$;

comment on function public.count_completed_sessions(uuid, integer) is
  'Whole sessions on an account, counted from drill_sessions with plan_sittings. Service role only.';

-- Raise every counter that is behind its logs. Returns how many it raised.
-- Used by the backfill below and by M2. Never lowers a counter and can't
-- count a session twice, so it is safe to run again. A log saved while it
-- runs can leave that one counter a session short (it reads the logs before
-- it writes); M2 runs it with drill_sessions locked, and a second run closes
-- any gap.
create or replace function public.reconcile_sessions_completed(
  p_drills_per_session integer
)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_raised integer;
begin
  if p_drills_per_session is null or p_drills_per_session < 1 then
    raise exception 'reconcile_sessions_completed: p_drills_per_session must be 1 or more';
  end if;

  with counted as (
    select pr.id,
           public.count_completed_sessions(pr.id, p_drills_per_session) as sessions
      from public.profiles pr
     where exists (select 1 from public.drill_sessions ds where ds.user_id = pr.id)
  )
  update public.profiles pr
     set sessions_completed = c.sessions
    from counted c
   where c.id = pr.id
     and pr.sessions_completed < c.sessions;

  get diagnostics v_raised = row_count;
  return v_raised;
end;
$$;

comment on function public.reconcile_sessions_completed(integer) is
  'Raises profiles.sessions_completed to count_completed_sessions wherever it is behind. Never lowers it. Service role only.';

-- 4. The one writer of drill_sessions.
--
-- Returns jsonb:
--   status             'inserted' | 'updated' | 'refused'
--   reason             null, or for 'refused': 'no_profile' | 'not_owner' |
--                      'not_on_plan' | 'needs_subscription'
--   session_completed  true when this call's insert finished a session
--   sessions_completed the account's counter after the call
--
-- "The sitting" is the plan's latest sitting (plan_sittings), if this call
-- joins it by the same test; otherwise the call starts a new, empty one.
--
-- p_drills_per_session is how many drills the app puts in a session
-- (DRILLS_PER_SESSION). A session is complete at that many distinct drills, or
-- at every drill on the plan if the plan has fewer. It is passed in, not read
-- from plans.drill_ids alone, because the player's own client can write that
-- column: an extra id added there must not make a session impossible to finish
-- and so impossible to count.
--
-- The gate for a new row is: a subscription, or free sessions left. There is
-- no "finish the sitting you started" exception. With one, a player could log
-- the first drill on several plans while the counter was still under the
-- allowance and then finish every one of them.
create or replace function public.log_drill_session(
  p_user_id            uuid,
  p_plan_id            uuid,
  p_drill_id           text,
  p_result             integer,
  p_free_sessions      integer,
  p_drills_per_session integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now           timestamptz;
  v_today         date;
  v_subscription  text;
  v_count         integer;
  v_drill_ids     text[];
  v_needed        integer;
  v_first         timestamptz;
  v_in_sitting    text[];
  v_existing_id   uuid;
  v_result        integer;
  v_completed     boolean := false;
begin
  if p_free_sessions is null or p_free_sessions < 0 then
    raise exception 'log_drill_session: p_free_sessions must be 0 or more';
  end if;
  if p_drills_per_session is null or p_drills_per_session < 1 then
    raise exception 'log_drill_session: p_drills_per_session must be 1 or more';
  end if;

  -- 1. Lock the player. Every log by one account now runs one at a time, and
  -- a call that waited here reads what the call before it committed.
  select pr.subscription_status, pr.sessions_completed
    into v_subscription, v_count
    from public.profiles pr
   where pr.id = p_user_id
     for update;
  if not found then
    return jsonb_build_object(
      'status', 'refused', 'reason', 'no_profile',
      'session_completed', false, 'sessions_completed', 0);
  end if;

  -- The time of this log, read AFTER the lock is held. now() is the time the
  -- transaction began, which can be before a call that took the lock first and
  -- has since written its row: reading the clock here means every row already
  -- committed for this player is at or before v_now, so step 4 sees it.
  v_now   := clock_timestamp();
  v_today := (v_now at time zone 'utc')::date;

  -- 2. The plan is theirs, and the drill is on it. ("is not true": a null
  -- inside drill_ids must not let an unknown id through.)
  select p.drill_ids
    into v_drill_ids
    from public.plans p
   where p.id = p_plan_id
     and p.user_id = p_user_id;
  if not found then
    return jsonb_build_object(
      'status', 'refused', 'reason', 'not_owner',
      'session_completed', false, 'sessions_completed', v_count);
  end if;
  if p_drill_id is null or (p_drill_id = any (v_drill_ids)) is not true then
    return jsonb_build_object(
      'status', 'refused', 'reason', 'not_on_plan',
      'session_completed', false, 'sessions_completed', v_count);
  end if;

  -- Drills that make a session: the app's number, or all of the plan's if it
  -- has fewer. At least 1 here, since p_drill_id is on the plan.
  select least(count(distinct d), p_drills_per_session)
    into v_needed
    from unnest(v_drill_ids) as d;

  -- 3. The score is 0 to 10, or absent.
  v_result := case when p_result is null then null else greatest(0, least(10, p_result)) end;

  -- 4. The current sitting: the plan's latest one, if this call joins it.
  select s.sitting_first_at, s.sitting_drills
    into v_first, v_in_sitting
    from public.plan_sittings(p_plan_id, v_now) s
   order by s.sitting_first_at desc
   limit 1;
  if v_first is null
     or not (v_today = (v_first at time zone 'utc')::date
             or v_now - v_first <= interval '6 hours') then
    v_first      := null;
    v_in_sitting := '{}'::text[];
  end if;

  -- 5. Already logged: a score update, always allowed, for everyone. It can't
  -- start or finish a session, and it is what a retried or doubled submit
  -- turns into.
  --
  -- 5a. In this sitting already (today, or before midnight UTC in a sitting
  -- that runs across it): the score goes on that row, the latest one.
  if p_drill_id = any (v_in_sitting) then
    if v_result is not null then
      update public.drill_sessions ds
         set result_value = v_result
       where ds.id = (
         select d2.id
           from public.drill_sessions d2
          where d2.plan_id = p_plan_id
            and d2.drill_id = p_drill_id
            and d2.completed_at >= v_first
            and d2.completed_at <= v_now
          order by d2.completed_at desc, d2.id desc
          limit 1);
    end if;
    return jsonb_build_object(
      'status', 'updated', 'reason', null,
      'session_completed', false, 'sessions_completed', v_count);
  end if;

  -- 5b. Not in this sitting, but today's row for the drill exists (it belongs
  -- to a sitting that began yesterday). drill_sessions_one_per_day allows one
  -- row per drill per UTC day, so this can only be an update too.
  select ds.id
    into v_existing_id
    from public.drill_sessions ds
   where ds.plan_id = p_plan_id
     and ds.drill_id = p_drill_id
     and (ds.completed_at at time zone 'utc')::date = v_today
   limit 1;
  if found then
    if v_result is not null then
      update public.drill_sessions ds
         set result_value = v_result
       where ds.id = v_existing_id;
    end if;
    return jsonb_build_object(
      'status', 'updated', 'reason', null,
      'session_completed', false, 'sessions_completed', v_count);
  end if;

  -- 6. The gate, for a new row: a subscription, or free sessions left.
  -- Nothing else. A sitting already started gives no right to finish it.
  if not (
       coalesce(v_subscription, '') = 'active'
    or v_count < p_free_sessions
  ) then
    return jsonb_build_object(
      'status', 'refused', 'reason', 'needs_subscription',
      'session_completed', false, 'sessions_completed', v_count);
  end if;

  begin
    insert into public.drill_sessions (plan_id, user_id, drill_id, result_value, completed_at)
    values (p_plan_id, p_user_id, p_drill_id, v_result, v_now);
  exception when unique_violation then
    -- drill_sessions_one_per_day. The lock above should make this unreachable;
    -- the index stays the hard guarantee, and a hit is handled as step 5.
    if v_result is not null then
      update public.drill_sessions ds
         set result_value = v_result
       where ds.plan_id = p_plan_id
         and ds.drill_id = p_drill_id
         and (ds.completed_at at time zone 'utc')::date = v_today;
    end if;
    return jsonb_build_object(
      'status', 'updated', 'reason', null,
      'session_completed', false, 'sessions_completed', v_count);
  end;

  -- 7. Count the session on the one insert that finishes it. This drill wasn't
  -- in the sitting (step 5a), so it is one more distinct drill: count when
  -- that reaches a session. The upper bound is the app's number, not
  -- v_needed, so a drill_ids list shortened between two logs can't turn the
  -- finishing insert into one that doesn't count.
  if cardinality(v_in_sitting) < p_drills_per_session
     and cardinality(v_in_sitting) + 1 >= v_needed then
    update public.profiles pr
       set sessions_completed = pr.sessions_completed + 1
     where pr.id = p_user_id
    returning pr.sessions_completed into v_count;
    v_completed := true;
  end if;

  return jsonb_build_object(
    'status', 'inserted', 'reason', null,
    'session_completed', v_completed, 'sessions_completed', v_count);
end;
$$;

comment on function public.log_drill_session(uuid, uuid, text, integer, integer, integer) is
  'Saves one logged drill: gate check, drill_sessions write and profiles.sessions_completed in one transaction. Service role only.';

-- Service role only, all four. Supabase grants EXECUTE on new functions to
-- anon and authenticated by default; this takes it away.
revoke all on function public.plan_sittings(uuid, timestamptz)
  from public, anon, authenticated;
revoke all on function public.count_completed_sessions(uuid, integer)
  from public, anon, authenticated;
revoke all on function public.reconcile_sessions_completed(integer)
  from public, anon, authenticated;
revoke all on function public.log_drill_session(uuid, uuid, text, integer, integer, integer)
  from public, anon, authenticated;

grant execute on function public.plan_sittings(uuid, timestamptz) to service_role;
grant execute on function public.count_completed_sessions(uuid, integer) to service_role;
grant execute on function public.reconcile_sessions_completed(integer) to service_role;
grant execute on function public.log_drill_session(uuid, uuid, text, integer, integer, integer)
  to service_role;

-- 5. Backfill: raise each counter to the sessions its logs already hold,
-- counted exactly as log_drill_session counts them. 2 = DRILLS_PER_SESSION.
select public.reconcile_sessions_completed(2) as counters_raised;
