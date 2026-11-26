-- Batch E, M1: the session counter and the one function that saves a session.
--
-- Three things, in this order:
--
--   1. profiles.sessions_completed: how many whole sessions the account has
--      finished, across every plan it ever had. The free allowance is checked
--      against it. Only log_drill_session raises it; nothing lowers it.
--   2. public.log_drill_session(): the gate check, the drill_sessions write and
--      the counter, in one transaction. Service role only. The app calls it from
--      recordDrillSession (src/lib/session-log.ts) with the signed-in user's
--      id, FREE_SESSIONS and DRILLS_PER_SESSION (src/lib/session-plan.ts).
--   3. A backfill of the counter for accounts that already have sessions.
--
-- Additive. Code running today ignores the column and never calls the function.
-- The new code needs both, so run this BEFORE merging it. It can be run again:
-- the column is "if not exists", the function is "or replace", and the backfill
-- only ever raises a count.
--
-- The player's own client can't write the column: table UPDATE on profiles is
-- revoked from anon and authenticated and only the two reminder toggles are
-- granted (20261029180000), so a new column is closed without a grant here.
-- The player's own client can still write drill_sessions rows directly until
-- M2 (the revoke) runs after the deploy; such a row never raises the counter.
--
-- Before, read-only (one query per step):
--
--   1. The column isn't there yet (expect 0):
--
--   select count(*) from information_schema.columns
--   where table_schema = 'public' and table_name = 'profiles'
--     and column_name = 'sessions_completed';
--
--   2. The function isn't there yet (expect 0):
--
--   select count(*) from pg_proc p
--   join pg_namespace n on n.oid = p.pronamespace
--   where n.nspname = 'public' and p.proname = 'log_drill_session';
--
--   3. Table totals. Note the three numbers and compare after:
--
--   select (select count(*) from public.profiles)       as profiles,
--          (select count(*) from public.plans)          as plans,
--          (select count(*) from public.drill_sessions) as drill_sessions;
--
--   4. What the backfill will write: one row per account with at least one
--      whole session (every drill on a plan logged on one UTC day). Note the
--      rows; no rows means the backfill changes nothing:
--
--   with plan_need as (
--     select p.id as plan_id, p.user_id, p.drill_ids,
--            (select count(distinct d) from unnest(p.drill_ids) as d) as drills_needed
--     from public.plans p
--     where p.user_id is not null and coalesce(cardinality(p.drill_ids), 0) > 0
--   ),
--   by_day as (
--     select pn.user_id, pn.plan_id
--     from plan_need pn
--     join public.drill_sessions ds
--       on ds.plan_id = pn.plan_id and ds.drill_id = any (pn.drill_ids)
--     group by pn.user_id, pn.plan_id, pn.drills_needed,
--              (ds.completed_at at time zone 'utc')::date
--     having count(distinct ds.drill_id) >= pn.drills_needed
--   )
--   select user_id, count(*) as sessions from by_day group by user_id order by user_id;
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
--   7. Only the service role can run the function (expect one row:
--      true, true, false, false, true):
--
--   select p.prosecdef as security_definer,
--          p.proconfig::text like '%search_path=%' as search_path_set,
--          has_function_privilege('anon', p.oid, 'EXECUTE')          as anon_can,
--          has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_can,
--          has_function_privilege('service_role', p.oid, 'EXECUTE')  as service_role_can
--   from pg_proc p
--   join pg_namespace n on n.oid = p.pronamespace
--   where n.nspname = 'public' and p.proname = 'log_drill_session';
--
--   8. The counters match check 4, account by account (expect the same rows
--      as check 4; every other account is at 0):
--
--   select id as user_id, sessions_completed as sessions
--   from public.profiles
--   where sessions_completed > 0
--   order by id;
--
--   9. Nothing else moved (expect the same three numbers as check 3):
--
--   select (select count(*) from public.profiles)       as profiles,
--          (select count(*) from public.plans)          as plans,
--          (select count(*) from public.drill_sessions) as drill_sessions;

-- 1. The counter.
alter table public.profiles
  add column if not exists sessions_completed integer not null default 0;

comment on column public.profiles.sessions_completed is
  'Whole sessions finished on this account, across every plan. Raised only by log_drill_session; never lowered.';

-- 2. The one writer of drill_sessions.
--
-- Returns jsonb:
--   status             'inserted' | 'updated' | 'refused'
--   reason             null, or for 'refused': 'no_profile' | 'not_owner' |
--                      'not_on_plan' | 'needs_subscription'
--   session_completed  true when this call's insert finished a session
--   sessions_completed the account's counter after the call
--
-- "The sitting" is the plan's latest group of logs, grouped the way
-- countSessions (src/lib/session-plan.ts) groups them: a log joins the group if
-- it falls on the same UTC day as the group's FIRST log, or within six hours
-- of it. This call belongs to that group by the same test, or else starts a new
-- one. Anchoring on the first log matters: a window that slides with the clock
-- would let a finished session read as "started, not finished" a few hours
-- later, once its first drill slid out of view.
--
-- p_drills_per_session is how many drills the app puts in a session
-- (DRILLS_PER_SESSION). A session is complete at that many distinct drills, or
-- at every drill on the plan if the plan has fewer. It is passed in, not read
-- from plans.drill_ids alone, because the player's own client can write that
-- column: an extra id added there must not make a session impossible to finish
-- and so impossible to count. For the same reason the sitting holds every id
-- that was logged in it, not only the ids on the list today.
--
-- An earlier draft of this function took five arguments. It was never run on
-- a database; the drop is here so a re-run can't leave two versions behind.
drop function if exists public.log_drill_session(uuid, uuid, text, integer, integer);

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
  v_first_day     date;
  v_in_sitting    text[] := '{}'::text[];
  v_existing_id   uuid;
  v_result        integer;
  v_completed     boolean := false;
  r               record;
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

  -- 4. The current sitting: walk the plan's logs in order, grouping as
  -- countSessions does, and keep the last group's first log and its drills.
  -- Every logged id counts, as in countSessions, whatever drill_ids says now:
  -- the row is client-writable, and a drill must not drop out of the sitting
  -- because the list was edited after it was logged.
  for r in
    select ds.drill_id, ds.completed_at
      from public.drill_sessions ds
     where ds.plan_id = p_plan_id
       and ds.completed_at <= v_now
     order by ds.completed_at, ds.id
  loop
    if v_first is null
       or not ((r.completed_at at time zone 'utc')::date = v_first_day
               or r.completed_at - v_first <= interval '6 hours') then
      v_first      := r.completed_at;
      v_first_day  := (r.completed_at at time zone 'utc')::date;
      v_in_sitting := '{}'::text[];
    end if;
    if r.drill_id is not null
       and (r.drill_id = any (v_in_sitting)) is not true then
      v_in_sitting := v_in_sitting || r.drill_id;
    end if;
  end loop;
  -- Does this call belong to that group? If not, it starts a new sitting.
  if v_first is null
     or not (v_today = v_first_day or v_now - v_first <= interval '6 hours') then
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

  -- 6. The gate, for a new row: a subscription, or free sessions left, or a
  -- sitting already started and not yet finished.
  if not (
       coalesce(v_subscription, '') = 'active'
    or v_count < p_free_sessions
    or (cardinality(v_in_sitting) >= 1 and cardinality(v_in_sitting) < v_needed)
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

revoke all on function public.log_drill_session(uuid, uuid, text, integer, integer, integer)
  from public, anon, authenticated;
grant execute on function public.log_drill_session(uuid, uuid, text, integer, integer, integer)
  to service_role;

-- 3. Backfill: one session per (plan, UTC day) on which every drill on the plan
-- was logged. Stricter than the function in two ways (a session that ran
-- across midnight UTC isn't counted, and a plan listing more drills than the
-- app's number per session needs all of them), so it can only undercount, in
-- the player's favour. Only ever raises a count, so it is safe to run again.
with plan_need as (
  select p.id as plan_id,
         p.user_id,
         p.drill_ids,
         (select count(distinct d) from unnest(p.drill_ids) as d) as drills_needed
  from public.plans p
  where p.user_id is not null
    and coalesce(cardinality(p.drill_ids), 0) > 0
),
by_day as (
  select pn.user_id, pn.plan_id
  from plan_need pn
  join public.drill_sessions ds
    on ds.plan_id = pn.plan_id
   and ds.drill_id = any (pn.drill_ids)
  group by pn.user_id, pn.plan_id, pn.drills_needed,
           (ds.completed_at at time zone 'utc')::date
  having count(distinct ds.drill_id) >= pn.drills_needed
),
per_user as (
  select user_id, count(*)::integer as sessions
  from by_day
  group by user_id
)
update public.profiles pr
   set sessions_completed = pu.sessions
  from per_user pu
 where pu.user_id = pr.id
   and pr.sessions_completed < pu.sessions;
