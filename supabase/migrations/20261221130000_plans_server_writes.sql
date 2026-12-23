-- Plans: the server sets a plan's dates, status and source.
--
-- RUN THIS ONLY AFTER THE NEW CODE IS LIVE: once the production deployment is
-- READY, the same day. The code deployed before it names retest_date and
-- status when it saves a plan, and saves a re-test with the player's own
-- client, so with this in place first, neither would save. A tab opened before
-- the deploy has to be reloaded before it can save a plan.
--
-- In one transaction, in this order:
--
--   1. Unclaimed plans with a source, a reminder mark, another status, a
--      created_at in the future, or a date missing or more than a day from
--      three weeks out are set to a new plan's values. No claimed plan is
--      changed.
--   2. plans: anon and authenticated may INSERT six columns (id, diagnosis_id,
--      user_id, drill_ids, in_game_rule, retest_metric). No other column, and
--      no UPDATE, DELETE or TRUNCATE.
--   3. assessments and diagnoses: INSERT stays as it is. No UPDATE, DELETE or
--      TRUNCATE.
--   4. The policies say the same as the grants.
--
-- SELECT and its policies stay as they are. Other writes to these tables go
-- through the service role or a security definer function
-- (claim_anonymous_records, save_retest, retention_sweep), and an account
-- deletion's cascade runs as the table owner, so none of them needs these
-- grants.
--
-- Needs 20261221120000_save_retest.sql: it stops, changing nothing, if that
-- migration's column defaults or function are missing.
--
-- It also stops, changing nothing, if authenticated can still update plans and
-- any claimed plan has a source_plan_id (the first count below). Each of those
-- rows has to be looked at by hand: it stops until none is left, and nothing
-- here skips the check. Never delete or clear a real re-test's row to get past
-- it: if there is one, this script needs a reviewed change first. Once this
-- has run, only the server writes that column and authenticated can't update
-- plans, so running it again works however many re-tests there are.
--
-- The locks. Changing a policy locks its table against reads and writes, so
-- the script takes all three locks at the start and holds them until the
-- commit. It takes them in the order claim_anonymous_records and
-- retention_sweep reach the tables: assessments, diagnoses, plans. It waits at
-- most half a second for each, and no statement may run longer than two
-- seconds. Those limit one wait and one statement each, not the whole script,
-- so a player's request can wait behind it for longer than either.
--
-- If a table is busy it stops with "canceling statement due to lock timeout":
-- run it again. If it stops with "statement timeout" instead, a step took too
-- long: read the count of step 1 below before running it again. Either way
-- nothing has changed (in a session that stays open, run "rollback;" first).
--
-- A deadlock is still possible. Saving a diagnosis or a plan locks that table
-- and then its parent's, for the foreign key check, and save_retest reads
-- plans before it writes the other two. Half a second is under the server's
-- deadlock check (one second by default), so it is usually this script that
-- gives way. That is not guaranteed: a player's request that was already
-- waiting can reach its own check first, and is then the one that fails.
--
-- The 21 below is PLAN_WEEKS * 7 (src/lib/session-plan.ts), as in
-- 20261221120000. src/lib/plan-length.test.ts checks both files.
--
-- Check, read-only (one query; run it before and after):
--
--   select r.rolname,
--          has_table_privilege(r.rolname, 'public.plans', 'INSERT') as plans_insert_every_column,
--          (select string_agg(a.attname, ', ' order by a.attnum)
--             from pg_attribute a
--            where a.attrelid = 'public.plans'::regclass and a.attnum > 0 and not a.attisdropped
--              and has_column_privilege(r.rolname, a.attrelid, a.attnum, 'INSERT')) as plans_insert_columns,
--          (select string_agg(a.attname, ', ' order by a.attnum)
--             from pg_attribute a
--            where a.attrelid = 'public.plans'::regclass and a.attnum > 0 and not a.attisdropped
--              and has_column_privilege(r.rolname, a.attrelid, a.attnum, 'UPDATE')) as plans_update_columns,
--          has_table_privilege(r.rolname, 'public.plans', 'DELETE, TRUNCATE') as plans_delete_or_truncate,
--          has_any_column_privilege(r.rolname, 'public.diagnoses', 'UPDATE')
--            or has_table_privilege(r.rolname, 'public.diagnoses', 'DELETE, TRUNCATE') as diagnoses_change,
--          has_any_column_privilege(r.rolname, 'public.assessments', 'UPDATE')
--            or has_table_privilege(r.rolname, 'public.assessments', 'DELETE, TRUNCATE') as assessments_change,
--          (select string_agg(pol.policyname, ' | ' order by pol.policyname)
--             from pg_policies pol
--            where pol.schemaname = 'public'
--              and pol.tablename in ('plans', 'diagnoses', 'assessments')) as policies,
--          (select pol.with_check
--             from pg_policies pol
--            where pol.schemaname = 'public' and pol.tablename = 'plans'
--              and pol.cmd = 'INSERT') as plans_insert_rule
--   from pg_roles r
--   where r.rolname in ('anon', 'authenticated', 'service_role')
--   order by r.rolname;
--
--   Before (three rows): for every role, plans_insert_every_column is true,
--   both column lists hold all eleven columns, the three booleans after them
--   are true, there are twelve policies, and plans_insert_rule names user_id
--   only.
--
--   After: for anon and authenticated, plans_insert_every_column is false,
--   plans_insert_columns is exactly "id, diagnosis_id, user_id, drill_ids,
--   in_game_rule, retest_metric", plans_update_columns is null, and the three
--   booleans are false. service_role is as before. For all three, six
--   policies are left, an insert and a select on each table, and
--   plans_insert_rule also says source_plan_id IS NULL and
--   retest_reminder_sent_at IS NULL.
--
-- How many claimed plans have a source, read-only (expect 0 before the first
-- run: with any other number it stops. After that it is normally the re-tests
-- on existing accounts, and any number is fine):
--
--   select count(*) as claimed_plans_with_source
--   from public.plans
--   where user_id is not null
--     and source_plan_id is not null;
--
-- How many plans step 1 sets, read-only (the number to expect before, then 0):
--
--   select count(*) as unclaimed_plans_to_set
--   from public.plans
--   where user_id is null
--     and (   source_plan_id is not null
--          or retest_reminder_sent_at is not null
--          or status is distinct from 'active'
--          or created_at > clock_timestamp()
--          or retest_date is null
--          or retest_date not between (created_at at time zone 'utc')::date + 21 - 1
--                                 and (created_at at time zone 'utc')::date + 21 + 1);
--
-- Then, in the app, with a test account: finish the assessment, sign up, and
-- see the plan on Home. If the plan doesn't save, roll back.
--
-- Rollback (restores the grants and policies this script changes, so the check
-- reads as "Before" again; the rows set in step 1 stay as they are). It gives
-- authenticated the update back, so after it this script stops again while any
-- claimed plan has a source_plan_id, a real re-test's included. The locks and
-- limits are the ones above:
--
--   begin;
--   set local lock_timeout = '500ms';
--   set local statement_timeout = '2s';
--   lock table public.assessments, public.diagnoses, public.plans in access exclusive mode;
--   revoke insert on public.plans from anon, authenticated;
--   grant insert, update, delete, truncate on public.plans to anon, authenticated;
--   grant update, delete, truncate on public.assessments, public.diagnoses to anon, authenticated;
--   alter policy "plans: insert own or anonymous" on public.plans
--     with check (user_id is null or auth.uid() = user_id);
--   create policy "plans: update own" on public.plans for update to authenticated
--     using (auth.uid() = user_id) with check (auth.uid() = user_id);
--   create policy "plans: delete own" on public.plans for delete to authenticated
--     using (auth.uid() = user_id);
--   create policy "diagnoses: update own" on public.diagnoses for update to authenticated
--     using (auth.uid() = user_id) with check (auth.uid() = user_id);
--   create policy "diagnoses: delete own" on public.diagnoses for delete to authenticated
--     using (auth.uid() = user_id);
--   create policy "assessments: update own" on public.assessments for update to authenticated
--     using (auth.uid() = user_id) with check (auth.uid() = user_id);
--   create policy "assessments: delete own" on public.assessments for delete to authenticated
--     using (auth.uid() = user_id);
--   commit;

begin;

set local lock_timeout = '500ms';
set local statement_timeout = '2s';

lock table public.assessments, public.diagnoses, public.plans in access exclusive mode;

-- Without 20261221120000 a plan would be saved with no date and no status.
do $$
begin
  if (select count(*) from information_schema.columns
       where table_schema = 'public' and table_name = 'plans'
         and column_name in ('retest_date', 'status')
         and column_default is not null) <> 2
     or not exists (select 1 from pg_proc p
                      join pg_namespace n on n.oid = p.pronamespace
                     where n.nspname = 'public' and p.proname = 'save_retest') then
    raise exception 'run 20261221120000_save_retest.sql first';
  end if;
end;
$$;

-- While authenticated can update plans, a claimed plan with a source has to be
-- looked at by hand before this runs. Read after the locks, so no plan can
-- change between this check and the commit.
do $$
declare
  v_with_source bigint;
begin
  if has_any_column_privilege('authenticated', 'public.plans', 'UPDATE') then
    select count(*)
      into v_with_source
      from public.plans
     where user_id is not null
       and source_plan_id is not null;
    if v_with_source > 0 then
      raise exception 'stopped, nothing changed: % claimed plan(s) have a source_plan_id. Look at each one first', v_with_source;
    end if;
  end if;
end;
$$;

-- 1. Unclaimed plans get the values the database sets for a new one. A date
-- one day off is left alone: the code before this deploy took it from the
-- visitor's clock, which can fall on the other side of midnight UTC from the
-- database's. clock_timestamp() and not now(), which is when the transaction
-- began: a plan can be saved between that and the lock.
update public.plans
   set source_plan_id          = null,
       retest_reminder_sent_at = null,
       status                  = 'active',
       created_at              = least(created_at, now()),
       retest_date             = (least(created_at, now()) at time zone 'utc')::date + 21
 where user_id is null
   and (   source_plan_id is not null
        or retest_reminder_sent_at is not null
        or status is distinct from 'active'
        or created_at > clock_timestamp()
        or retest_date is null
        or retest_date not between (created_at at time zone 'utc')::date + 21 - 1
                               and (created_at at time zone 'utc')::date + 21 + 1);

-- 2. plans: a client inserts these six columns and nothing else.
-- (A table-level revoke also revokes any column-level grant.)
revoke insert, update, delete, truncate
  on public.plans
  from anon, authenticated;
grant insert (id, diagnosis_id, user_id, drill_ids, in_game_rule, retest_metric)
  on public.plans
  to anon, authenticated;

-- 3. assessments and diagnoses: a client inserts, and changes nothing after.
revoke update, delete, truncate
  on public.assessments, public.diagnoses
  from anon, authenticated;

-- 4. The policies say the same as the grants.
drop policy if exists "plans: update own"       on public.plans;
drop policy if exists "plans: delete own"       on public.plans;
drop policy if exists "diagnoses: update own"   on public.diagnoses;
drop policy if exists "diagnoses: delete own"   on public.diagnoses;
drop policy if exists "assessments: update own" on public.assessments;
drop policy if exists "assessments: delete own" on public.assessments;

alter policy "plans: insert own or anonymous"
  on public.plans
  with check (
    (user_id is null or auth.uid() = user_id)
    and source_plan_id is null
    and retest_reminder_sent_at is null
  );

commit;
