-- Re-test: database defaults for a new plan, and the one function that saves a
-- re-test.
--
-- In one transaction, in this order:
--
--   1. plans.retest_date and plans.status get defaults, equal to what the app
--      sends for a new plan: the UTC date three weeks out, and 'active'.
--   2. public.save_retest(): the date and subscription checks, the assessment,
--      the diagnosis, the new plan and the retired plans, in one transaction.
--      The app will call it from saveRetest (src/lib/retest-save.ts) with the
--      signed-in user's id, the engine's output and the plan length in days.
--      Executable by the service role only.
--
-- Additive. The code running today sends both columns itself and never calls
-- the function. The new code needs both, so run this BEFORE merging it. It
-- can be run again: a default is simply set again, and the function is
-- "or replace".
--
-- One transaction, because Supabase lets anon and authenticated execute a new
-- function until the revoke at the end: nobody else sees the function before
-- the commit, and if any step fails nothing has changed.
--
-- Changing a default locks plans against reads and writes until the commit.
-- The script waits at most half a second for that lock, and no statement may
-- run longer than two seconds. Those limit one wait and one statement each,
-- not the whole script. If it stops with "canceling statement due to lock
-- timeout" or "statement timeout", nothing has changed: run it again (in a
-- session that stays open, run "rollback;" first).
--
-- The 21 below is PLAN_WEEKS * 7 (src/lib/session-plan.ts) as it stood when
-- this was written. A migration can't read a TypeScript constant; if that
-- constant has changed, change the number here before running this.
--
-- Before, read-only (one query; expect 0, null, null; note plans):
--
--   select
--     (select count(*) from pg_proc p
--       join pg_namespace n on n.oid = p.pronamespace
--       where n.nspname = 'public' and p.proname = 'save_retest') as save_retest_functions,
--     (select column_default from information_schema.columns
--       where table_schema = 'public' and table_name = 'plans'
--         and column_name = 'retest_date') as retest_date_default,
--     (select column_default from information_schema.columns
--       where table_schema = 'public' and table_name = 'plans'
--         and column_name = 'status') as status_default,
--     (select count(*) from public.plans) as plans;
--
-- After (one query; expect one row: security_definer true, search_path_set
-- true, anon_can false, authenticated_can false, service_role_can true,
-- retest_date_default (((now() AT TIME ZONE 'utc'::text))::date + 21),
-- status_default 'active'::text, and the same plans as before. The date
-- expression may be spelled differently on another server version. Two rows
-- would mean two versions of the function):
--
--   select p.prosecdef as security_definer,
--          p.proconfig::text like '%search_path=%' as search_path_set,
--          has_function_privilege('anon', p.oid, 'EXECUTE')          as anon_can,
--          has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_can,
--          has_function_privilege('service_role', p.oid, 'EXECUTE')  as service_role_can,
--          (select column_default from information_schema.columns
--            where table_schema = 'public' and table_name = 'plans'
--              and column_name = 'retest_date') as retest_date_default,
--          (select column_default from information_schema.columns
--            where table_schema = 'public' and table_name = 'plans'
--              and column_name = 'status') as status_default,
--          (select count(*) from public.plans) as plans
--   from pg_proc p
--   join pg_namespace n on n.oid = p.pronamespace
--   where n.nspname = 'public' and p.proname = 'save_retest';

begin;

set local lock_timeout = '500ms';
set local statement_timeout = '2s';

-- 1. What the database fills in when an insert leaves these two out.
alter table public.plans
  alter column retest_date set default ((now() at time zone 'utc')::date + 21),
  alter column status      set default 'active';

-- 2. The one writer of a re-test.
--
-- Returns jsonb:
--   status        'saved'         the re-test was written
--                 'already_saved' nothing written: the newest plan came from
--                                 a re-test and its own date hasn't come, or
--                                 this source already has a re-test
--                 'refused'       nothing written, see reason
--   reason        null, or for 'refused': 'no_profile' | 'not_open' |
--                 'needs_subscription'
--   diagnosis_id  for 'saved', the new result; for 'already_saved', that
--                 earlier re-test's result; null for 'refused'
--
-- The engine runs in the app, so its output is passed in, with the plan's
-- length. p_user_id must be the id auth.getUser() returned on the server.
create or replace function public.save_retest(
  p_user_id       uuid,
  p_answers       jsonb,
  p_band          text,
  p_bottleneck    text,
  p_runners_up    text[],
  p_root_cause    text,
  p_story_id      text,
  p_readiness     integer,
  p_skill_scores  jsonb,
  p_drill_ids     text[],
  p_in_game_rule  text,
  p_retest_metric text,
  p_plan_days     integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now              timestamptz;
  v_today            date;
  v_subscription     text;
  v_source_id        uuid;
  v_source_date      date;
  v_source_made      timestamptz;
  v_earlier_result   uuid;
  v_assessment_id    uuid := gen_random_uuid();
  v_diagnosis_id     uuid := gen_random_uuid();
  v_plan_id          uuid := gen_random_uuid();
begin
  if p_plan_days is null or p_plan_days < 1 then
    raise exception 'save_retest: p_plan_days must be 1 or more';
  end if;
  -- "is distinct from" also catches a JSON null, which is not an SQL null.
  if jsonb_typeof(p_answers) is distinct from 'object'
     or jsonb_typeof(p_skill_scores) is distinct from 'array'
     or p_bottleneck is null
     or p_root_cause is null
     or p_story_id is null
     or p_readiness is null
     or coalesce(cardinality(p_drill_ids), 0) = 0
     or array_position(p_drill_ids, null) is not null then
    raise exception 'save_retest: the engine output is incomplete';
  end if;

  -- 1. Lock the player. Every call of this function for one account runs one
  -- at a time, and a call that waited here reads what the one before it
  -- committed.
  select pr.subscription_status
    into v_subscription
    from public.profiles pr
   where pr.id = p_user_id
     for update;
  if not found then
    return jsonb_build_object(
      'status', 'refused', 'reason', 'no_profile', 'diagnosis_id', null);
  end if;

  -- The time of this re-test, read AFTER the lock is held (now() is the time
  -- the transaction began, which can be before a call that took the lock
  -- first). All three rows carry it.
  v_now   := clock_timestamp();
  v_today := (v_now at time zone 'utc')::date;

  -- 2. The plan the re-test is taken against: the player's newest. With it,
  -- the result it came from, if a re-test made that plan.
  select p.id, p.retest_date, p.created_at,
         case when p.source_plan_id is not null then d.id end
    into v_source_id, v_source_date, v_source_made, v_earlier_result
    from public.plans p
    left join public.diagnoses d
      on d.id = p.diagnosis_id and d.user_id = p_user_id
   where p.user_id = p_user_id
   order by p.created_at desc, p.id desc
   limit 1;

  -- 3. The re-test opens on that plan's retest_date (UTC), never before, and
  -- never without a plan or a date. While the newest plan is one a re-test
  -- made and is still closed, any further call gets that re-test's result,
  -- whenever it comes and whatever its answers: a doubled submit and a late
  -- one are not told apart.
  if v_source_id is null or v_source_date is null or v_source_date > v_today then
    if v_earlier_result is not null then
      return jsonb_build_object(
        'status', 'already_saved', 'reason', null, 'diagnosis_id', v_earlier_result);
    end if;
    return jsonb_build_object(
      'status', 'refused', 'reason', 'not_open', 'diagnosis_id', null);
  end if;

  -- 4. The re-test needs a subscription: the same test as
  -- log_drill_session's. Free sessions don't count towards it.
  if not (
    coalesce(v_subscription, '') = 'active'
  ) then
    return jsonb_build_object(
      'status', 'refused', 'reason', 'needs_subscription', 'diagnosis_id', null);
  end if;

  -- 5. The assessment, the diagnosis, and the plan that records its source.
  begin
    insert into public.assessments (id, user_id, answers, band, created_at)
    values (v_assessment_id, p_user_id, p_answers, p_band, v_now);

    insert into public.diagnoses
      (id, assessment_id, user_id, bottleneck, runners_up, root_cause, story_id,
       readiness, skill_scores, created_at)
    values
      (v_diagnosis_id, v_assessment_id, p_user_id, p_bottleneck, p_runners_up,
       p_root_cause, p_story_id, p_readiness, p_skill_scores, v_now);

    insert into public.plans
      (id, diagnosis_id, user_id, drill_ids, in_game_rule, retest_metric,
       retest_date, status, source_plan_id, created_at)
    values
      (v_plan_id, v_diagnosis_id, p_user_id, p_drill_ids, p_in_game_rule,
       p_retest_metric, v_today + p_plan_days, 'active', v_source_id, v_now);
  exception when unique_violation then
    -- plans_one_retest_per_source: a plan already records this source. The
    -- index stays the hard guarantee of one re-test per plan. The three
    -- inserts above are undone, and the earlier result stands.
    select d.id
      into v_earlier_result
      from public.plans p
      join public.diagnoses d
        on d.id = p.diagnosis_id and d.user_id = p_user_id
     where p.user_id = p_user_id
       and p.source_plan_id = v_source_id
     limit 1;
    if v_earlier_result is null then
      raise;
    end if;
    return jsonb_build_object(
      'status', 'already_saved', 'reason', null, 'diagnosis_id', v_earlier_result);
  end;

  -- 6. Retire the source and anything older that is still active. Never the
  -- plan just made.
  update public.plans p
     set status = 'completed'
   where p.user_id = p_user_id
     and p.status = 'active'
     and p.created_at <= v_source_made
     and p.id <> v_plan_id;

  return jsonb_build_object(
    'status', 'saved', 'reason', null, 'diagnosis_id', v_diagnosis_id);
end;
$$;

comment on function public.save_retest(uuid, jsonb, text, text, text[], text, text, integer, jsonb, text[], text, text, integer) is
  'Saves one re-test: date and subscription checks, assessment, diagnosis, the new plan and the retired plans, in one transaction. Service role only.';

-- Service role only. Supabase grants EXECUTE on new functions to anon and
-- authenticated by default; this takes it away.
revoke all on function public.save_retest(uuid, jsonb, text, text, text[], text, text, integer, jsonb, text[], text, text, integer)
  from public, anon, authenticated;
grant execute on function public.save_retest(uuid, jsonb, text, text, text[], text, text, integer, jsonb, text[], text, text, integer)
  to service_role;

commit;
