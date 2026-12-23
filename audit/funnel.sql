-- Funnel counts for the Supabase SQL Editor.
--
-- READ ONLY: every query below is a single SELECT. Run ONE query at a time
-- (select it, then Run). Counts only: no email, id or answer is returned.
--
-- Weeks start Monday 00:00 in America/New_York; `week_of` is that Monday's
-- date. A week with nothing in it does not appear as a row.
--
-- Test accounts are left out of every account count by their address:
-- `/test-user`'s "rtnr-test+…@example.com" (and anything at example.com),
-- plus-tags containing "+rtnr-" (the owner's code-test prefix) or "+rntr-"
-- (an older spelling), and any address at roadtonextrating.com (the site's
-- own). Edit `real_accounts` in each query if the test addresses change.
-- Anonymous rows (no account) cannot be told apart from test runs.
--
-- What the database cannot answer:
--   * Deleted accounts take all their rows with them (every table cascades
--     from profiles), so past weeks can shrink.
--   * If retention is ever switched on, results never saved to an account are
--     deleted after 30 days, so past weeks of query 1 shrink too.
--   * Subscriptions have no history: a profile holds only its current state,
--     with no start or end date. Queries 5 and 6 are snapshots, not weekly.
--     Weekly new and ended subscriptions come from Stripe (Dashboard >
--     Billing > Subscriptions, filtered by status and date).
--   * subscription_status 'active' also covers Stripe's past_due and unpaid,
--     so "active" is not quite "paying".
--   * plans.source_plan_id (how query 1 spots a re-test) is written only by
--     the server once 20261221130000_plans_server_writes.sql has run; rows
--     from before that are not verified.


-- 1. Assessments completed, per week.
-- Every diagnosis is one finished assessment. Split into first assessments
-- and retakes (no re-test made them) and re-tests (a plan with
-- source_plan_id points at them), and by whether the row is on an account.
-- Anonymous rows include test runs; account rows exclude test accounts.
with real_accounts as (
  select id from public.profiles
  where coalesce(email, '') not ilike '%+rtnr-%'
    and coalesce(email, '') not ilike '%+rntr-%'
    and coalesce(email, '') not ilike '%@roadtonextrating.com'
    and coalesce(email, '') not ilike 'rtnr-test+%'
    and coalesce(email, '') not ilike '%@example.com'
),
retest_diagnoses as (
  select distinct diagnosis_id from public.plans where source_plan_id is not null
)
select
  date_trunc('week', d.created_at at time zone 'America/New_York')::date as week_of,
  count(*) filter (where r.diagnosis_id is null)                          as assessments,
  count(*) filter (where r.diagnosis_id is null and d.user_id is null)    as assessments_anonymous,
  count(*) filter (where r.diagnosis_id is null and d.user_id is not null) as assessments_on_account,
  count(*) filter (where r.diagnosis_id is not null)                      as retests
from public.diagnoses d
left join retest_diagnoses r on r.diagnosis_id = d.id
where d.user_id is null or d.user_id in (select id from real_accounts)
group by 1
order by 1;


-- 2. Accounts created, per week.
-- One row in profiles per account, dated when the account was made (sign-up,
-- before the email code is entered). Unconfirmed sign-ups are included.
with real_accounts as (
  select id, created_at from public.profiles
  where coalesce(email, '') not ilike '%+rtnr-%'
    and coalesce(email, '') not ilike '%+rntr-%'
    and coalesce(email, '') not ilike '%@roadtonextrating.com'
    and coalesce(email, '') not ilike 'rtnr-test+%'
    and coalesce(email, '') not ilike '%@example.com'
)
select
  date_trunc('week', created_at at time zone 'America/New_York')::date as week_of,
  count(*) as accounts_created
from real_accounts
group by 1
order by 1;


-- 3. Accounts with a first drill logged, per week.
-- An account counts once, in the week of its first drill log on any plan
-- (the first drill of its first session; nearly always that is drill 1).
with real_accounts as (
  select id from public.profiles
  where coalesce(email, '') not ilike '%+rtnr-%'
    and coalesce(email, '') not ilike '%+rntr-%'
    and coalesce(email, '') not ilike '%@roadtonextrating.com'
    and coalesce(email, '') not ilike 'rtnr-test+%'
    and coalesce(email, '') not ilike '%@example.com'
),
first_log as (
  select user_id, min(completed_at) as first_logged_at
  from public.drill_sessions
  where user_id in (select id from real_accounts)
  group by user_id
)
select
  date_trunc('week', first_logged_at at time zone 'America/New_York')::date as week_of,
  count(*) as accounts_with_first_drill
from first_log
group by 1
order by 1;


-- 4. Accounts with a finished session (saw the gate), per week.
-- profiles.sessions_completed >= 1: both drills of a session logged. For a
-- free account that is the free session, so the next screen was the gate.
-- The counter has no date, so the account is placed in the week of its first
-- drill log, as in query 3 (a session's two drills land within one sitting,
-- at most hours apart). Query 3 minus query 4 for a week is the accounts that
-- logged their first drill that week and never finished a session.
with real_accounts as (
  select id, sessions_completed from public.profiles
  where coalesce(email, '') not ilike '%+rtnr-%'
    and coalesce(email, '') not ilike '%+rntr-%'
    and coalesce(email, '') not ilike '%@roadtonextrating.com'
    and coalesce(email, '') not ilike 'rtnr-test+%'
    and coalesce(email, '') not ilike '%@example.com'
),
first_log as (
  select user_id, min(completed_at) as first_logged_at
  from public.drill_sessions
  group by user_id
)
select
  date_trunc('week', f.first_logged_at at time zone 'America/New_York')::date as week_of,
  count(*) as accounts_with_finished_session
from real_accounts a
join first_log f on f.user_id = a.id
where a.sessions_completed >= 1
group by 1
order by 1;


-- 5. Active subscriptions now, monthly vs annual (a snapshot, not weekly).
-- subscription_status 'active' covers Stripe's active, trialing, past_due and
-- unpaid. `set_to_cancel` are active until their period ends. The profile
-- keeps no start date, so this cannot be split by week; the second column
-- group shows the sign-up week of today's subscribers instead.
with real_accounts as (
  select * from public.profiles
  where coalesce(email, '') not ilike '%+rtnr-%'
    and coalesce(email, '') not ilike '%+rntr-%'
    and coalesce(email, '') not ilike '%@roadtonextrating.com'
    and coalesce(email, '') not ilike 'rtnr-test+%'
    and coalesce(email, '') not ilike '%@example.com'
)
select
  date_trunc('week', created_at at time zone 'America/New_York')::date as signed_up_week_of,
  count(*) filter (where plan_type = 'monthly')                        as monthly,
  count(*) filter (where plan_type = 'annual')                         as annual,
  count(*) filter (where plan_type is null or plan_type not in ('monthly', 'annual')) as unknown_plan,
  count(*) filter (where cancel_at_period_end)                         as set_to_cancel,
  count(*)                                                             as active_total
from real_accounts
where subscription_status = 'active'
group by rollup (1)
order by 1 nulls last;
-- The last row (signed_up_week_of empty) is the total.


-- 6. Accounts that opened Checkout and are not subscribed now (a snapshot).
-- This is NOT a count of ended subscriptions, and not a bound on one.
-- When a subscription ends the profile goes back to 'free' and keeps only its
-- Stripe customer id; nothing records that a subscription existed or when it
-- ended. A customer id is also written when a player merely opens Checkout,
-- so this mixes ended subscriptions with abandoned checkouts, misses an
-- account that ended and resubscribed (it is in active_now), counts two ended
-- subscriptions on one account once, and loses deleted accounts. For the
-- weekly number of ended subscriptions use Stripe (Subscriptions, status
-- Canceled, by cancel date).
with real_accounts as (
  select * from public.profiles
  where coalesce(email, '') not ilike '%+rtnr-%'
    and coalesce(email, '') not ilike '%+rntr-%'
    and coalesce(email, '') not ilike '%@roadtonextrating.com'
    and coalesce(email, '') not ilike 'rtnr-test+%'
    and coalesce(email, '') not ilike '%@example.com'
)
select
  count(*) filter (where stripe_customer_id is not null and subscription_status <> 'active')
    as opened_checkout_not_subscribed,
  count(*) filter (where stripe_customer_id is not null and subscription_status = 'active')
    as active_now,
  count(*) filter (where stripe_customer_id is not null)
    as ever_opened_checkout
from real_accounts;


-- 7. Optional: the funnel by sign-up week (cohort view).
-- Of the accounts created in a week, how many have by now logged a drill,
-- finished a session, and hold an active subscription. Later weeks have had
-- less time to move, so compare like ages.
with real_accounts as (
  select * from public.profiles
  where coalesce(email, '') not ilike '%+rtnr-%'
    and coalesce(email, '') not ilike '%+rntr-%'
    and coalesce(email, '') not ilike '%@roadtonextrating.com'
    and coalesce(email, '') not ilike 'rtnr-test+%'
    and coalesce(email, '') not ilike '%@example.com'
),
logged as (
  select distinct user_id from public.drill_sessions
)
select
  date_trunc('week', a.created_at at time zone 'America/New_York')::date as signed_up_week_of,
  count(*)                                                    as accounts,
  count(l.user_id)                                            as logged_drill_1,
  count(*) filter (where a.sessions_completed >= 1)           as finished_a_session,
  count(*) filter (where a.subscription_status = 'active')    as subscribed_now
from real_accounts a
left join logged l on l.user_id = a.id
group by 1
order by 1;
