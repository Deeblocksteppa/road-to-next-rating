# Batch E plan: first paywall after week 1

Read-only investigation, 2026-11-23, on `main` at `4efa2fe`. Nothing in the code was changed. This file is the only output.

**Proposed model (revised request, 2026-11-23).** Free: assessment, reveal, the full plan view, and the first guided session. Paid: every session after that, the re-test and its result, a day-0 four-skill breakdown, the next plan, Progress history. The free allowance is one constant in code, set to 1, so it can change later. On day 0 the plan carries one quiet text line stating the deal, with a link to the paywall (not a second button). The hard gate sits directly under the results on the session 1 recap.

**The constant.** `FREE_SESSIONS = 1`, exported from `src/lib/session-plan.ts` beside `SESSIONS_PER_WEEK` and `PLAN_SESSIONS` (that file is already "the one definition every surface reads from"). The gate, the reminder cron, the day-0 line, the recap and every count shown to a free player read it; no copy hard-codes "one" or "two". Copy that has to say the number in words gets a small helper (`freeSessionsPhrase()`: "your first session" / "your first 2 sessions"), so a change to the constant can't leave a sentence wrong. Everything below says N for the constant and 1 for today's value.

**What changes in the rules.** This reverses three things the product states today. They have to change in `PRODUCT.md` before any code, because `CLAUDE.md` rule 8 says "Free paths have no tier checks (PRODUCT.md lists what is paid)":
- `PRODUCT.md` "Freemium monetization": guided sessions, logging, re-tests and every plan are listed as free "with no tier check anywhere in those paths".
- `PRODUCT.md` Principle 3: the paywall sits "right after a player has just seen their free delta move", and "nothing is sold before the first re-test".
- `PRODUCT.md` re-test delta paragraph: the headline and the trained skill are free.

---

## 1. Where free vs. paid is decided today

The only entitlement signal in the app is `profiles.subscription_status === "active"` (`past_due` and `unpaid` map to `active`, `src/lib/stripe.ts:104-118`). The second signal, "has the player finished a re-test", decides only whether anything is *offered*.

| # | Where | file:line | What it decides today |
|---|---|---|---|
| 1 | `hasCompletedRetest` | `src/lib/retest-gate.ts:46-55` | True once the player owns a plan with `source_plan_id` set. Decides whether Progress shows Day One or Locked, and whether Settings offers the upgrade. **Reads a client-writable column** (see §7). |
| 2 | `openRetestPlan` / `isRetestOpen` | `src/lib/retest-gate.ts:16-32`, `:57-59` | Re-test open when the newest plan's `retest_date` has passed. Date check only, no tier check. Reads `plans.retest_date` and `plans.created_at`, both client-writable. |
| 3 | `/retest` page | `src/app/retest/page.tsx:22-24` | Redirects to `/plan` if not open. No tier check. |
| 4 | `saveRetest` (via `submitRetest`) | `src/lib/retest-save.ts:42-45`; `src/app/retest/actions.ts:24-40` | Refuses if not open. No tier check. Writes the new assessment, diagnosis and plan with the **user's** client. |
| 5 | `loadRetestView` / `isPaidUser` | `src/lib/retest-result.ts:126-133`, `:164`, `:205` | The tier decision for the result screen: free gets the headline comparison and the trained skill; `skills` (the other three) only when paid. |
| 6 | `DeltaScreen` | `src/components/retest/DeltaScreen.tsx:44`, `:133-150` | Renders the breakdown if `view.isPaid`, otherwise the placeholder and the upgrade link. |
| 7 | `/retest/[id]/next` | `src/app/retest/[id]/next/page.tsx:30-45` | The new-focus reveal after a re-test. No tier check. |
| 8 | Progress page | `src/app/(app)/progress/page.tsx:55-75` (reads), `:94-127` (Day One, every tier; streak only for paid at `:126`), `:128-141` (Locked, free after a re-test), `:142+` (Full, paid) | Which of four states renders, and which data is loaded at all. |
| 9 | `ProgressView` | `src/components/progress/ProgressView.tsx:248-286` | The Locked state's "Unlock Progress" link to `/paywall?from=/progress`. |
| 10 | Settings | `src/app/settings/page.tsx:80-93` (`isPaid`, `offerUpgrade = hasCompletedRetest`), `:134-167` (row: Manage, static "Free", or "Upgrade to unlock Progress"), `:178-184` | Subscription row and its line. |
| 11 | `/settings/manage` | `src/app/settings/manage/page.tsx:33-35` | Redirects anyone not `active`. |
| 12 | `/settings/delete` | `src/app/settings/delete/page.tsx:26-29`, `:74` | Paid-only warning. |
| 13 | `/paywall` | `src/app/paywall/page.tsx:30-37` | An `active` player is sent on to `from`. No other gate: anyone signed in can reach it by URL. |
| 14 | `startCheckout` | `src/app/paywall/actions.ts:44-50` | Refuses a second checkout for an `active` profile. |
| 15 | `PaywallView` | `src/components/paywall/PaywallView.tsx:29-33` (features), `:41-58` (pitch by re-test direction), `:19-22` (disclosure) | What the paywall sells. |
| 16 | Session start: `/session` | `src/app/session/page.tsx:38-58` | **No tier check.** Signed in + has a plan = the guided flow. |
| 17 | Session log: `logGuidedSession` → `recordDrillSession` | `src/app/(app)/plan/actions.ts:35-64`; `src/lib/drill-sessions.ts:60-108` | **No tier check.** Ownership check, per-day dedup, insert with the **user's** client. The only app write path to `drill_sessions`. |
| 18 | Session recap | `src/components/session/GuidedSession.tsx:434-473` (re-test-open variant); `src/app/session/page.tsx:93-99` | No tier check. Re-test-open recap leads with "Take your re-test". |
| 19 | Home | `src/app/(app)/home/page.tsx:153-161`; `src/components/home/TodaySession.tsx:114` | No tier check. "Start session" links to `/session`; `RetestOpen` block when open. |
| 20 | Plan | `src/app/(app)/plan/page.tsx:107-139`; `src/components/plan/PlanView.tsx:108` (`canStart`), `:188-203` | No tier check. Read-only drill pages (`?drill=`, `:48-62`) are open to everyone. |
| 21 | Drill reminders | `src/lib/reminders.ts:30-47` (rules), `:60-65` (profiles), `:134-172` (decide) | No tier check. Opted in, active plan, nothing logged today, under 2 sessions this week, before the re-test date. |
| 22 | Re-test reminders | `src/lib/retest-reminders.ts:47-58` (`findRetestReminders`); sent from `src/app/api/cron/drill-reminders/route.ts` | No tier check. |
| 23 | Landing pricing | `src/components/marketing/sections.tsx:362-397` (the comment that records what is gated, and the FREE / PAID lists) | Information only (rule 7). |
| 24 | Stripe webhook / billing | `src/lib/billing.ts` (`syncSubscription`, `applySubscriptionUpdated/Deleted`), `src/app/api/stripe/webhook/route.ts` | Writes `subscription_status` with the service role. Unchanged by this batch. |

The "day-0 four-skill breakdown" does not exist today. The reveal shows only the bottleneck and readiness (`src/components/diagnosis/Reveal.tsx`); the four levels sit in `diagnoses.skill_scores` and reach the browser nowhere outside the paid re-test breakdown. It is new paid UI to design, not a gate on something already built.

## 2. The server-side choke point

**Recommendation (revised 2026-11-24): one Postgres function, `log_drill_session`, that does the gate check, the `drill_sessions` write and the `profiles.sessions_completed` increment in a single transaction. `recordDrillSession` (`src/lib/drill-sessions.ts:60`) becomes a thin caller of it, and nothing else can write `drill_sessions`.** The first version of this plan did the write and then updated the counter in a second step from TypeScript; two steps can leave a session logged with no count (a crash or timeout in between) or count one twice (two requests both seeing "complete"). One function closes both.

Why there:
- **Logging is the paid thing.** Drill instructions stay free: the plan's read-only drill pages (`src/app/(app)/plan/page.tsx:48-62`) show the full drill to everyone, by design ("full plan view"). What a subscription adds is the guided flow's record: the logged number, the session count, the recap, "Last time". A gate on rendering `/session` alone protects nothing that matters.
- **Server actions are public endpoints.** `logGuidedSession` can be called directly with a plan id and drill id, whatever page is showing. That is the same hole the batch-2 fix round closed for the re-test: the page redirected, but `submitRetest` didn't check (STATUS, "Batch 2 fix round"). The check has to sit where the write happens.
- **`recordDrillSession` is already the only write path** in the app (grep: one insert, one update, `src/lib/drill-sessions.ts:86-101`; no other caller writes `drill_sessions`). Putting the gate inside it means no future caller can skip it.
- **But the database still lets the player's own client write.** The `drill_sessions` insert and update policies (`supabase/migrations/20261029180000_profiles_column_grants.sql:76-97`) only check that the row and plan are the caller's. A signed-in player can POST rows to the REST API and skip the server action entirely. So the gate needs a migration that revokes `insert, update, delete` on `drill_sessions` from `anon` and `authenticated` (M2, §8). After it, the function is the only writer; it is `security definer`, so it writes past the revoke.

### The function

`public.log_drill_session(p_user_id uuid, p_plan_id uuid, p_drill_id text, p_result integer, p_free_sessions integer, p_drills_per_session integer)`, `security definer`, `set search_path = ''`, executable by `service_role` only (`revoke all … from public, anon, authenticated`), the same pattern as `retention_sweep` (`20261101120000_retention_sweep_function.sql:254-255`).

Why service role and parameters, not `auth.uid()` and a grant to `authenticated`: the allowance has to stay one constant in TypeScript (`FREE_SESSIONS` in `session-plan.ts`) and reach the function as `p_free_sessions`. A function the player's own client could call would let them pass 999. So `logGuidedSession` reads the user from `supabase.auth.getUser()` (verified by Supabase on the server, as today), and `recordDrillSession` calls the function through the service-role client (`src/lib/supabase/admin.ts`) with that id and the constant. The browser can't reach it.

Inside, in one transaction, in order:
1. **Lock the player:** `select subscription_status, sessions_completed from public.profiles where id = p_user_id for update`. No profile → `refused` (`no_profile`). Every log by this player now runs one at a time, which is what makes the steps below race-free. The log's time is read with `clock_timestamp()` after the lock is held, not `now()` (as built, from the phase 1 review): `now()` is when the transaction began, which can be earlier than a row written by a call that took the lock first, and step 4 would then not see that row.
2. **Own the plan:** `select drill_ids from public.plans where id = p_plan_id and user_id = p_user_id`. None → `refused` (`not_owner`), the check `recordDrillSession` does today (`:68-75`). `p_drill_id` must be in `drill_ids`, else `refused` (`not_on_plan`): new, and closes logging made-up drill ids.
3. **Clamp** `p_result` to 0–10 (null stays null), as `logGuidedSession` does (`plan/actions.ts:47-48`); the action keeps its own check too.
4. **Read the current sitting** (corrected in the phase 1 build, 2026-11-26): walk the plan's logs in time order and group them as `countSessions` does (`src/lib/session-plan.ts:90-128`): a log joins the group if it is on the same UTC day as the group's **first** log, or within six hours of it. The current sitting is the last group, if this call joins it by the same test; otherwise the call starts a new, empty sitting. As first written this step used the sliding window `startOfSittingUTC` gives the screens (`least(midnight UTC, now − 6 hours)`), and the phase 1 review showed that was wrong: a session finished at 23:40 and 23:55 UTC reads as "one drill done" at 05:45 the next morning, once the first drill has slid out of the window, which let a free player finish it again and be counted again. Anchoring on the first log closes that. The screens still use the sliding window for "done today"; phase 4's `sessionAccess` must use the anchored sitting, so that no screen offers "Finish today's session" for a sitting the function considers over.
5. **Existing row first:** is the drill already logged, either in the current sitting (5a: today, or before midnight UTC in a sitting that runs across it) or on today's UTC date in an older sitting (5b)? Yes → if `p_result` is not null, `update … set result_value = p_result` on that row; status `updated`; skip to step 8. Always allowed, for everyone: it can't start or complete a session, and it is what a retried or doubled submit turns into. (As built: 5a was added in the phase 1 review. Before it, a retry that crossed midnight UTC made a second row for the drill, which took the next day's slot under the one-row-per-day index.) The sitting's set holds every drill id logged in it, whatever `plans.drill_ids` says now, so editing the list after a log can't take a drill out of the sitting.
6. **Gate (inserts only):** allowed if `subscription_status = 'active'`, or if `sessions_completed < p_free_sessions`. Nothing else. Otherwise `refused` (`needs_subscription`), nothing written. (Changed by the Codex review of `6d200a4`, 2026-11-27. As first built there was a third way through: a sitting already started and not finished. With it, a player could log the first drill on several plans while the counter was still under the allowance, then finish every one of them. Removing it reverses decision 9: a subscriber who lapses mid-sitting can't log the remaining drill.) Then `insert` (`completed_at` defaults to `now()`); status `inserted`. A `unique_violation` from `drill_sessions_one_per_day` (`20260717194800_drill_session_dedup.sql:10-15`) is caught and handled as the update, as `recordDrillSession` treats 23505 today (`:103-105`); with the lock it shouldn't happen, but the index stays the hard guarantee.
7. **Count:** increment `sessions_completed` by 1 if and only if this call inserted a row, its drill was **not** already in the sitting (step 4), the sitting was short of a session before it, and is not short after it. "A session" is `p_drills_per_session` distinct drills (the app passes `DRILLS_PER_SESSION = 2`, the number `generateRoadmap` takes), or every drill on the plan if it has fewer. The number is passed in, not read from `plans.drill_ids` alone, because the player's own client can write that column (§7): an id added there would otherwise make a session impossible to finish and so impossible to count. That is the one write that turns an incomplete sitting into a complete one, so it can happen once per session. The count's upper bound is `p_drills_per_session` itself, so a list shortened between two logs can't turn the finishing insert into one that doesn't count.
8. **Return** `(status, session_completed boolean, sessions_completed integer)`. `logGuidedSession` maps `refused / needs_subscription` to a distinct result (not `null`, which the client today reads as "logged out", `GuidedSession.tsx:169-171`) so the screen shows the gate instead of an error, and still returns the week's count for `inserted` and `updated` as now.

Any error rolls back the whole call: no row, no count. The server action throws, and the guided flow shows its existing "Couldn't save that" line with the number kept.

**Double submit.** The guided flow already blocks a second tap while a write is in flight (`inFlight`, `GuidedSession.tsx:160-162`); the function makes it safe anyway:
- Same drill twice at once (two tabs, a retry after a lost response): the second call waits on the profile lock until the first commits, then finds today's row, so it updates instead of inserting (`updated`). It didn't insert, so it can't count. One row, at most one increment.
- Drill 1 and drill 2 of the same session at once: they run one after the other. Whichever goes second sees the other's committed row (each statement in Postgres's default READ COMMITTED reads what is committed when it starts, and the lock wait ends after that commit), completes the sitting, and is the only one that counts.
- Two submits at the edge of the allowance (a free player's last drill of session 1 sent twice): the first inserts, completes the session and counts (0 → 1). The second, after the lock, finds today's row at step 5 and becomes an `updated` before the gate is reached, so it isn't refused and the player sees the recap from either response. Count stays 1.
- A retry after a timeout whose first attempt did commit: same as "same drill twice": `updated`, no second count.

### Display checks

A TypeScript `sessionAccess(userId)` in a new `src/lib/session-gate.ts` reads the same two columns (`subscription_status`, `sessions_completed`) and answers the same step 6 question for screens (the gate no longer depends on the sitting; the screens still need the anchored sitting to know which drills are already logged in it): `/session` (redirect or blocked screen), Home and Plan (button state), the day-0 line, and in a batch form the drill-reminder cron. It decides what is shown, never what is saved; only the function decides that. On those screens a failed read shows the start button and lets the function refuse; a wrong "yes" costs one refusal, a wrong "no" would hide a paying player's session.

The re-test gets its own server check: a paid check added to `saveRetest` (`src/lib/retest-save.ts:42`, beside the date check) and to the `/retest` page (`src/app/retest/page.tsx:22`). `loadRetestView` (`src/lib/retest-result.ts:164`) is **not** changed (revised after decision 5): a result that already exists keeps its free view, headline and trained skill, and only a subscriber can make a new one. The re-test's inserts stay on the user's client: a free player can still write a plan with `source_plan_id` through the API and make `hasCompletedRetest` true, but that only switches their own Progress screen from Day One to Locked over rows they wrote themselves. It unlocks nothing, so it isn't worth a migration here (§7).

## 3. Defining the allowance: count vs. calendar week 1

**Recommendation: by count. The first `FREE_SESSIONS` (1) completed sessions on the account, across every plan it ever had, counted by the existing definition (`countSessions`, `src/lib/session-plan.ts:90-128`: every drill on the plan logged in one sitting).** With an allowance of 1 the case for counting is even stronger: "week 1" would hand a Monday sign-up up to two sessions and a Sunday sign-up possibly none, while the product now promises exactly one.

Why not calendar week 1:
- **Weeks are cut on UTC Monday** (`startOfWeekUTC`, `src/lib/drill-sessions.ts:18`) **and missed sessions don't carry over.** A player who saves a plan on a Saturday evening in the US gets one or two days of "week 1", maybe zero after the UTC rollover. The same product would be generous to a Monday sign-up and stingy to a weekend one, which is when most recreational players sign up.
- **"Week 1" would be anchored on a client-writable date.** Plan week numbers come from `plans.created_at` (`getPlanTimeline`). The browser inserts the plan itself (`src/lib/persistence.ts:125-133`, anonymous insert policy) and could set `created_at`; `plans: update own` lets a signed-in player change it later (`supabase/migrations/20260717185014_init_schema.sql:166-170`, the open RLS backlog item). A count needs only `drill_sessions.completed_at`, which the server stamps (`default now()`) and which, after the §2 migration, no client can write.
- **A count matches the promise.** "Your first session is free" is checkable by the player, and stays true if the constant changes. "Week 1 is free" needs a definition of week 1 that the UI has avoided showing.

How to store it: a new column `profiles.sessions_completed integer not null default 0`, written only by `log_drill_session` (§2). Not client-writable without any extra grant: table UPDATE on `profiles` is revoked and only the two reminder toggles are granted (`20261029180000_profiles_column_grants.sql:71-73`), so a new column is closed by default; `profiles` has no delete policy. The counter is the record, not a cache of the rows: it goes up only inside the function, in the same transaction as the write that completed the session, and nothing ever lowers it. Deleting plans or drill sessions (still possible through `plans: delete own`, which cascades to `drill_sessions`) leaves it alone, so it can't hand back free sessions. (The first version of this plan recomputed it as `greatest(stored, countSessions(rows))` after each log; dropped, because that was the second step outside the write's transaction.)

Because the function only counts sessions it sees complete, players who already have sessions need a **backfill** in the same migration. It counts from the logs exactly as the function does (changed by the Codex review, 2026-11-27). One SQL function, `plan_sittings(plan, up_to)`, is the database's single definition of a sitting: the plan's logs in time order, a log joining the sitting if it is on the same UTC day as the sitting's first log or within six hours of it. `log_drill_session` takes its current sitting from it, and `count_completed_sessions(user, drills_per_session)` counts an account's sittings that reach the same threshold the function uses (the app's drills per session, or every drill on the plan if it lists fewer). `reconcile_sessions_completed(drills_per_session)` raises every counter that is behind that count and never lowers one; M1's backfill is one call to it and M2 calls it again. The first version of the backfill counted per (plan, UTC day), and this plan called that an undercount. Codex showed it could overcount: both drills at 23:00 and 23:05 UTC and again at 01:00 and 01:05 are one sitting, but two UTC days with every drill logged, so two "sessions". With 14 drill sessions on production as of 2026-11-01, the before/after check can list every account.

**When the counter goes up, exactly.** On the write that logs the last missing drill of a session: the `insert` of a new `drill_sessions` row for a drill that wasn't yet in the current sitting, when after it the sitting holds every drill on the plan. With today's two-drill plans that is the insert for whichever drill is logged second in the sitting (normally drill 2, since the guided flow runs them in plan order and always starts at the first one not yet logged, `src/app/session/page.tsx:30-36`). Never on drill 1's insert, never on an `update` of a score already logged, never on a re-log of a drill already in the sitting (the midnight case: drill 1 at 23:50 UTC and again at 00:10 makes a second row but not a second session), and never on a refused call.

**Drill 1 logged, drill 2 later.** A free player who logged drill 1 of session 1 still has `sessions_completed = 0`, so step 6's second rule (under the allowance) lets drill 2 through whenever they come back. Coming back inside the same sitting (the same UTC day, or within six hours across midnight) completes session 1: drill 2 is inserted, the counter goes to 1, and the recap shows with the gate under it. Coming back after the sitting has closed (say drill 1 on Monday, drill 2 on Wednesday) also isn't blocked, but by the existing definition of a session that is two unfinished sittings, not one session (`session-plan.ts:7-12`): the guided flow starts a new sitting at drill 1 (`src/app/session/page.tsx:87`, `remaining` comes from the sitting window), the counter stays at 0, and the player still has their free session. Nothing a free player does before finishing one whole session can use the allowance up or lock them out.

Edge cases this definition settles:
- Half sessions don't count and don't use the allowance. While the count is under N, a free player may log any number of half sittings; harmless (they get a number for one drill, nothing more).
- The log that completes session 1 is allowed, so the session 1 recap renders with its real numbers, and the gate sits under them. Every later start is refused.
- A subscriber's sessions count too. A lapsed subscriber is past N and is blocked like any free player who used theirs.
- Raising the constant later gives existing free players the difference automatically (the stored value is a count of sessions done, not a "used up" flag). Lowering it never takes away a session already logged.

## 4. Stopping more free sessions through a retake or a new plan

With the count on the account, not the plan:
- **Signed-in retake on `/start`:** makes a new diagnosis and plan (the retake path, `PlanView` "This plan isn't on your account yet…", `src/components/plan/PlanView.tsx:174`). The new plan starts at 0 on Progress (`getPlanSessions`, per plan) but the account's `sessions_completed` is unchanged, so no new sessions. Nothing about retakes needs blocking: the assessment, reveal and plan view stay free under the model.
- **A plan inserted through the API, or a re-test plan written by hand:** same, the count is per account.
- **Deleting old plans or drill sessions:** the counter isn't derived from the rows, so it doesn't move.
- **A new account** (a second email, or a plus-tag of the same inbox) gets its own free session. This is the one way round it. Closing it needs something that outlives account deletion (for example a hash of the normalised email), which cuts against the Privacy page's deletion promise. See open question 4.
- **Deleting the account and signing up again with the same address:** same as a new account; `profiles` cascades away.

What a retake does show for free: the reveal's readiness for the new answers. A free player can therefore "re-test" by retaking and remembering the old number. Under this model that is acceptable (the paid re-test is the comparison, the trained skill's before and after, and the next plan built from it), but it should be a conscious choice: open question 6.

## 5. What a blocked player sees

The rule for every entry: never a "Start session" that leads to a refusal, never an error where an offer belongs, and the offer is one link to `/paywall?from=<this screen>` (the paywall already returns there after checkout). The offer takes the screen's one accent only when there is nothing else to do on that screen.

**Free player, allowance used (1 session done, not subscribed):**

| Entry | Today | Proposed |
|---|---|---|
| Home | "Start session" (`TodaySession.tsx:114`) | Drill rows stay (plain text), showing each drill's last logged number once the sitting has closed. In place of the button: one line ("Your free session is done." or KC's wording) and the offer link. Week line and caption that talk about "next sessions open Monday" are dropped: they promise something the player can't do. Full description per state under "Never locked" below. |
| Plan | "Start session" / status line (`PlanView.tsx:188-203`) | The plan and its read-only drill pages stay. The action becomes the same line and offer. Rows PLAN / SESSION / THIS WEEK / RE-TEST stay as information. |
| `/session` (typed, bookmarked, from an email) | Guided flow | Server redirect to `/paywall?from=/plan`, with a paywall pitch for "sessions" (new variant in `pitchFor`, `PaywallView.tsx:41`). A finished sitting still shows its recap. A sitting started and not finished gives no right to continue (decision 9 reversed, 2026-11-27): the redirect applies. |
| Session 1 recap (the hard gate) | "1 of 2 sessions this week." (28px), `recapSupportLine` ("Next session: any other day this week."), the result rows, optic "Back to my plan" (`GuidedSession.tsx`, `SessionCompleteScreen`; also server-rendered at `src/app/session/page.tsx:93-99`) | Headline and result rows as now. The support line goes: "Next session: any other day this week." is false for a free player. **Directly under the results:** the gate block (what a subscription adds, one sentence), optic "See plans" (or KC's label) to `/paywall?from=/plan`, then "Back to my plan" as the secondary. The one place the offer is the accent. The weekly headline "1 of 2 sessions this week." reads as a target the player can't reach; for a free player who just used the allowance, reword (copy table, row 37). Both render paths (the client recap after the last log and the server page on reload) must show the same gate, as they do today. |
| `/retest` | Date check only | Free: redirect to `/paywall?from=/plan` with a re-test pitch. `RetestOpen` on Home and Plan (`RetestOpen.tsx:29-54`) for a free player says the re-test date has come and links to the paywall instead of "Take your re-test". |
| `/retest/[id]` | Headline + trained skill free | No new free player can reach one (the re-test is paid). For older results see lapsed subscribers below. |
| Progress | Day One: "SESSIONS DONE n of 6", readiness, re-test row | Day One stays (baseline readiness is not history), but "n of 6" can't be reached free. Drop the target for free players, or show it against `FREE_SESSIONS` (copy table). Locked state's "Unlock Progress" stays. |
| Settings | "Plan · Free", upgrade only after a re-test | Upgrade row from day 0 (open question 2). `offerUpgrade` stops using `hasCompletedRetest`. |
| Drill reminder email | Sent while sessions are left this week | Not sent once the allowance is used. With an allowance of 1, a free player gets at most the reminders before their first session, and "2 sessions left this week" (`email.ts:73`) is false for them: cap at the free sessions left ("1 session left") or don't remind free players at all (open question 7). |
| Re-test reminder email | "Your re-test is open now. Take it and see what changed" (`email.ts:91`) | False for a free player. Skip free players (recommended), or a variant that says the re-test needs a subscription (open question 7). |

**Free player on day 0 (allowance unused):** one quiet text line on the plan stating the deal, with an inline text link to the paywall. Not a button, not boxed, not the accent: "Start session" (or "Save my plan" on `/start`) keeps the screen's one accent. Body text, at least 15px (secondary line, rule 3), `ink-2`, the link underlined like the legal pages' back link, 44px tap height. Placement: directly under the one action, above "In your games", so it is read with the button it qualifies. The wording is KC's; it has to name the allowance through `freeSessionsPhrase()`, say what a subscription adds, and carry no price (prices stay on the paywall, like every in-app entry point today, `ProgressView.tsx:273-276`). It has no dismiss control (a single line doesn't need one) and stops showing once the allowance is used, when the blocked state replaces it.

Which plan screens: the signed-in `/plan` gets the line with the link. The signed-out `/start` plan gets an information-only line with no link, worded "Your first session is free with an account." (KC's decision on question 3, 2026-11-24; it replaces the earlier "First session free." wherever that appears below). Home has no plan block of its own, so neither, unless KC wants it.

**Signed-out `/start` line.** Placement: in the "One action" block (`PlanView.tsx:170-187`), only in the signed-out branch (`anon && !anon.signedIn && !anon.pendingEmail`), above "Save my plan" with the existing account sentence, plain `ink-2` text, no link, no accent, no price. Built from the constant (`freeSessionsPhrase()`), not typed in. Not shown in the signed-in retake branch ("This plan isn't on your account yet…", `:174`), whose account may already have used its session, or in the pending-code state, whose block is replaced by `PendingStatus`. It should replace, not sit beside, copy row 15 ("A free account keeps your plan and lets you start your sessions."), which is false under this model; two lines saying half of the deal each would read as two different offers. "Your first session is free with an account." is the fixed sentence (decision 3); what stays of row 15 beside it is still KC's to word.

**Lapsed subscriber mid-plan** (`subscription_status` goes to `free` by webhook, cancel, refund or a heal):
- Sessions: blocked as above, because their count is past N. That includes the second drill of a sitting they had started when the subscription ended (decision 9 reversed by the Codex review, 2026-11-27): the drill they already logged keeps its row and its score can still be corrected, but the remaining drill needs a subscription. If they subscribe again inside the sitting, it saves and the session counts. The blocked screen must say this plainly, since it can arrive mid-session.
- Plan view, drill pages, logged numbers: still visible; see "Never locked" below.
- Re-test: blocked, paywall.
- Their earlier re-test results at `/retest/[id]`: today a lapsed player sees the free view (headline + trained skill). Recommended: keep that, so a result they once saw isn't taken back; lock only the breakdown, as today (open question 5).
- Progress: falls to Day One or Locked by `hasCompletedRetest`, as today.
- Settings: "Plan · Free" with the upgrade link; the ended-subscription notices from batch A are unchanged.

### Never locked

The gate is on **saving a new session** and on **the re-test**. Nothing else a player already has is taken away. For a free player past the allowance and for a lapsed subscriber alike, these four stay open, each checked against today's code (none of these paths has a tier check now, and this batch adds none):

1. **Open their plan.** `/plan` (`src/app/(app)/plan/page.tsx:23-44`) reads the newest plan for the signed-in user and renders `PlanView` with the skill, PLAN / SESSION / THIS WEEK / RE-TEST rows, both drill rows, and the In your games and Re-test goal sentences. Only the action under the rows changes: `canStart` (`PlanView.tsx:108`) gets a new input from `sessionAccess`, and when it says blocked the "Start session" link (`:188-199`) is replaced by the status line and the paywall text link. The RE-TEST row keeps its date (information; the re-test itself is the paid part). Home's header keeps "Your focus", the skill, the insight line, "Week n of 3" and "DAY n / 21" (`home/page.tsx:117-121`, `:136-149`).
2. **Open both read-only drill pages.** `/plan?drill=<id>` (`plan/page.tsx:48-62`) renders `DrillPageReadOnly` for any drill on the plan, with the diagram, the task sentence, TIME / WHO / COUNTS / LOG / TARGET and the scoring rule, no "Begin". Nothing in it reads the profile. Unchanged. A player can read a drill and do it on court unlogged; question 10 keeps that on purpose.
3. **See their logged session results.** Today a logged number shows in three places, none gated: the plan's and Home's drill rows during the sitting ("TODAY · 7/10", `DrillRow.tsx:29-30`, from `getTodayLog`); the recap at `/session` while the sitting is still open (`session/page.tsx:93-99`, rendered before the guided flow and so before any gate); and "Last time" in the next session's recap (`GuidedSession.tsx:496`), which a blocked player won't reach. The chart's logged-sessions series is paid and stays paid. **Gap:** once the sitting closes, a free player's numbers from session 1 are shown nowhere, today or under this plan as first written. That is the dead end to avoid, so this plan adds one free row: Home's drill rows show the last logged number for each drill once "today" has passed ("LAST · 7/10 · Nov 24", the same `DrillRow` slot as "TODAY · 7/10"; `getScoredSessionsByDrill` already returns it per drill, `drill-sessions.ts:147`). It is the player's own count, the same number the recap showed them, so no new data reaches the browser. Question 15 asks whether KC wants it on Progress Day One as well.
4. **Retake the assessment.** `/start` with nothing stored on the device and a signed-in session goes straight to the assessment (`src/app/start/page.tsx:155-168`), and "Save my plan" claims the new result to the account and lands on `/home` (batch D Phase 5). No profile read anywhere on that path; unchanged. The new plan replaces the old one as current (newest `created_at`), starts at 0 sessions on Progress, and inherits the account's counter, so the retake gives a new reveal and a new plan but no new free session (§4). The reveal shows the new readiness number; question 6 keeps that free.

Also never locked: Progress's Day One block (sessions done on this plan, the baseline readiness, the re-test date), Settings, account deletion, the landing, and for a lapsed subscriber the free view of their old re-test results (above).

**Home for a free player after session 1**, so it isn't a dead end. The tab bar (Home / Plan / Progress) is unchanged on every state, so the plan and drill pages are always one tap away. Three states:

- **The day of the session** (sitting still open): as today. Header; the two drill rows reading "TODAY · 7/10" and "TODAY · 6/10"; the disabled "Today's session done ✓" button (`TodaySession.tsx:103-111`). Changes: the week line "1 of 2 sessions this week" under the SESSION label goes (question 13), and the caption "1 more session this week. Pick any other day." (`week-status.ts:133-134`) is replaced by the gate line in the body voice ("Your free session is done." + what a subscription adds, one sentence) with the paywall text link. No accent: Home's done states carry none today (batch D Phase 7), and the recap has already made the offer with the accent.
- **The next day until the re-test date:** header unchanged. The drill rows, now with each drill's last number ("LAST · 7/10 · Nov 24"), so the session they did is still on the screen. Where "Start today's session" would be (`TodaySession.tsx:112-125`), the same status line and text link; nothing disabled, nothing that promises a session. No "Re-test opens in N days" caption (`week-status.ts:140-141`): the re-test is paid, so the countdown would be a countdown to a paywall. The RE-TEST date stays on the plan's row as information.
- **The re-test date onward:** the `RetestOpen` block (`home/page.tsx:153`) in its free variant (§5 table: says the date has come, links to the paywall instead of `/retest`), the rows with their last numbers under it, and nothing else to start.

In every state the screen has the player's skill, why it was chosen, both drills with what they scored, and one honest link onward. What it never has is a button that leads to a refusal.

## 6. Copy that becomes false

"False" means false for at least one free player under the new model. Wording is KC's; the right-hand column says only what has to change.

| # | Where (file:line) | Current string | Why it breaks |
|---|---|---|---|
| 1 | `src/components/marketing/sections.tsx:432` | "The diagnosis is free. So is every plan after it." | Plans after the first come from a paid re-test. |
| 2 | `sections.tsx:435-436` | "No card to start. Everything you need to train stays free; paying adds the record of what changed, skill by skill." | Every session after the first is paid. "No card to start" stays true. |
| 3 | `sections.tsx:453` | "No trial clock." | One free session is a usage limit; at best misleading. |
| 4 | `sections.tsx:387` | "A three-week plan, and a new one after every re-test" | New plans come from a paid re-test. |
| 5 | `sections.tsx:388` | "Guided sessions with drill demos and logging (free account)" | Only the first (`FREE_SESSIONS`). |
| 6 | `sections.tsx:389` | "Re-tests showing your new score and how your trained skill moved" | Re-test is paid. |
| 7 | `sections.tsx:390` | "Your current readiness" | After the baseline, readiness changes only through a paid re-test. True only as "your baseline readiness". |
| 8 | `sections.tsx:393-397` (PAID list) | "How the other skills moved on each re-test", chart, history, weeks with both sessions | Incomplete, not false: must add every session after the first, the re-test and the next plan. The day-0 four-skill breakdown is added only in that phase's own commit, if it ships (decision 12). |
| 9 | `sections.tsx:484` | "See how every skill moved, every re-test." | Undersells; the paid card is now mainly sessions and the re-test. |
| 10 | `sections.tsx:493` | "Offered inside the app after a re-test, right beside the change it explains." | Offered on day 0 (a text line) and under the session 1 recap. |
| 11 | `sections.tsx:362-382` (code comment) | Records that `/retest`, `submitRetest` and `recordDrillSession` have no subscription check | Must be rewritten with the new facts (it is the landing's audit trail for rule 8). |
| 12 | `sections.tsx:256-257` | "Re-test after the plan and see how far it moved." | Needs a subscription. Must say so or move next to the price. |
| 13 | `sections.tsx:344-347` | "Re-test after three weeks. See what changed." / "…The next gap becomes the next plan." | Same. |
| 14 | `src/components/diagnosis/Reveal.tsx:393-394` | "…and the re-test in three weeks shows what moved." | Re-test is paid. |
| 15 | `src/components/plan/PlanView.tsx:175` | "A free account keeps your plan and lets you start your sessions." | Only the first one. |
| 16 | `src/components/auth/SaveGate.tsx:328` | "Free account. Your plan and session numbers stay with you." | Still true, but only the first session's numbers are free; check it doesn't imply more. |
| 17 | `src/components/paywall/PaywallView.tsx:29-33` | FEATURES list (other skills, chart, history) | Doesn't name what is now paid: sessions, re-test, next plan. No mention of the four-skill breakdown unless its phase ships (decision 12). |
| 18 | `PaywallView.tsx:45` | "See what every re-test changes." (pitch with no re-test) | Wrong pitch for a player sent from a blocked session. |
| 19 | `PaywallView.tsx:20-21` | "…keep Progress until the end of the year/month you paid for." | The subscription is no longer "Progress". |
| 20 | `src/app/settings/page.tsx:163` | "Upgrade to unlock Progress" | Same. |
| 21 | `settings/page.tsx:182` | "Cancel anytime. You keep Progress until the end of the period you've paid for." | Same. |
| 22 | `settings/page.tsx:209` | "One email a day while a session is left this week. Stops at your re-test." | Free players stop getting it after their free session (and it already has the "resumes on the next plan" gap, STATUS backlog). |
| 23 | `src/app/settings/manage/page.tsx:54-56` | "You'll keep Progress access until {date}… then move to the free plan." | Lapsing now also stops sessions and the re-test; "Progress access" undersells what ends. |
| 24 | `src/components/progress/ProgressView.tsx:120-123` | "SESSIONS DONE" "n of 6" | A free player can't pass `FREE_SESSIONS` (1). |
| 25 | `ProgressView.tsx:171` | "Your re-test gives you a new score to compare with this one." | Paid. |
| 26 | `src/components/retest/RetestOpen.tsx:29`, `:35`, `:44`, `:47-48`, `:54` | "Your re-test is open. See what moved." / "Find out if {skill} moved." / "…your next plan starts from the result." / "Take your re-test" | Free player can't take it. |
| 27 | `src/components/session/GuidedSession.tsx:454-473` | Re-test-open recap: "Your re-test is open.", "Same twelve questions, about four minutes.", "Take your re-test" | Same. |
| 28 | `src/components/retest/DeltaScreen.tsx:44` | "Unlock the other skills, readiness history and weeks with both sessions" | A subscriber is the only one who reaches a new re-test result; the line only shows to lapsed players on old results. Reword or keep for that case. |
| 29 | `src/lib/email.ts:73` | "You have {n} session(s) left this week… Log it when you're ready." | Free player with 1 or 0 free sessions left. |
| 30 | `email.ts:91` | "Your re-test is open now. Take it and see what changed:" | Free player can't. |
| 31 | `src/app/terms/page.tsx:78` | "Our paid plan ("Progress") is a subscription." | Name and scope. Terms should say what the free tier includes (the first session, by the constant's value at the time) so the limit is in the agreement. |
| 32 | `terms/page.tsx:45-46` | "…a training plan, guided practice sessions, and a re-test." | Not false as a description of the Service, but §5 should then say which of these need the paid plan. |
| 33 | `src/app/privacy/page.tsx:126-128` | "Session reminders are on by default while your plan is active, and they stop after your re-test date. We send one re-test reminder when your re-test opens." | Free players stop getting session reminders after their free session and, if skipped, get no re-test reminder. |
| 34 | `src/app/refunds/page.tsx:16`, `:23`, `:37`, `:41` | "paid features end" / "keep paid features" | Still true. No change. |
| 35 | `src/app/page.tsx:24`, `:28`, `:36` (metadata) | "…a three-week plan to work on it. Free." / "Free, no signup." | Still true for the assessment and plan. No change, but read them once with the new landing. |
| 36 | Internal docs | `PRODUCT.md` (Freemium, Principle 3, re-test delta), `Design/DESIGN_SYSTEM.md` paywall, session-complete, Progress Day One and locked sections, `CLAUDE.md` rule 8 wording | The rules other work is checked against. Update first. |
| 37 | `src/components/session/GuidedSession.tsx:455` | "{n} of {total} sessions this week." (recap headline) | For a free player who just used the allowance, "1 of 2" sets a weekly target they can't reach without paying. Needs a free-player headline, or a gate line right under the results that says the next one needs a subscription. |
| 38 | `src/lib/week-status.ts:96-108` (`recapSupportLine`) | "Next session: any other day this week." and the "Next sessions open Monday…" / final-week lines | False for a free player at the allowance. Replaced on the recap by the gate block. |
| 39 | `src/lib/week-status.ts` (`homeCaption`, `planStatusLine`) | "1 more session this week. Pick any other day." and the Monday lines on Home and Plan | Same, on Home and Plan after the free session. |
| 40 | `src/app/session/page.tsx:111-115` | "You're done for the week." / "All {n} sessions logged. Rest counts too." | Not reachable by a free player at N=1 (the redirect comes first), but wrong if N is ever raised to 2: the gate check must come before this dead-end. |
| 41 | `src/app/paywall/success/page.tsx:94` | "You're in. Progress is unlocked." | The product is the Full program now (decision 11), and it unlocks sessions and the re-test, not just Progress. |
| 42 | `src/app/settings/page.tsx:155`, `:161` | Row label "Plan" ("Plan · Free") | Becomes "Subscription" (decision 11). "Plan" also now collides with the training plan, whose full view is free. |

**Naming (decision 11) across rows 17 to 23, 28, 31, 41 and 42:** in the app the product is "Full program" (paywall headline and features, Settings upgrade row, Settings and Manage "you keep…" lines, the checkout success screen, the Stripe product's display name). The paywall's disclosure under the button and the Terms say "the subscription" and never the product name. "Progress" survives only as the tab's name and where a sentence is about that screen.

Terms and Privacy were reviewed legal text; every change there needs KC's read before merge.

## 7. Does the gate depend on anything the player's client can write?

| Table / column | Client can write? | Used by the proposed gate? |
|---|---|---|
| `profiles.subscription_status` | No. Table UPDATE revoked, only the two reminder toggles granted; confirmed live (STATUS header, "rls-profiles"). | Yes, the paid check. Safe. |
| `profiles.sessions_completed` (new) | No, by the same revoke; no delete policy on `profiles`. | Yes, the stored count. Safe. |
| `drill_sessions` (all columns) | **Yes today**: insert and update for own rows on own plans (`20261029180000…sql:76-97`), delete own (`20260717185014…sql:194-197`). Not yet confirmed on production with after-checks (STATUS, Batch 2 item). | Not for the count: `sessions_completed` is raised only inside `log_drill_session`, so a row written straight to the table never counts and can't be used to get free sessions. But direct inserts **bypass the paid feature** (a hand-logged number shows on Home, Plan, recap and Progress). Hence the revoke in §2. |
| `plans.drill_ids` | **Yes**: set on the browser's own insert, and `plans: update own` covers it. | Yes, and this was missed until the phase 1 review. The function reads it for "is this drill on the plan" and for how many drills make a session. Unbounded, an extra id never logged would keep every sitting incomplete and the counter at 0. Closed by `p_drills_per_session`: a session is complete at the app's own number of distinct drills whatever the row says. What remains is decision 8's accepted case (half sittings, including one drill per sitting or drills split across two plans, never count). Three smaller leftovers from the phase 1 reviews, none of which gives a player a session they wouldn't otherwise have had beyond the first day: (1) a one-drill plan that gets a second drill added mid-sitting is counted twice for that sitting (the player's loss); (2) ~~with the counter still at 0, a player who makes several plans through the API can start a sitting on each and finish each under the "finishing a started sitting" rule~~ closed 2026-11-27: Codex raised it as a blocker and the rule is gone from the gate; (3) ~~a future-dated row reads as a started sitting~~ no longer matters to the gate for the same reason. Until M2 a directly written row is still possible; M2's reconciliation counts it, and M2's check 5 looks for rows with `completed_at > now()`. |
| `plans.created_at`, `plans.retest_date` | **Yes**: insert own or anonymous, update own on every column (`init_schema.sql:156-175`; the open RLS backlog item "plans: update own"). | Not by a count-based gate. A calendar-week gate would depend on them, one more reason to count. The re-test date gate already does (backlog). |
| `plans.source_plan_id` | **Yes**, on insert. | `hasCompletedRetest` reads it. Today that only unlocks an *offer*, so it's harmless. Under this batch it must not become an entitlement; Progress's state choice should keep treating it as presentation only. |
| `plans` delete | **Yes** (`plans: delete own`), cascades to `drill_sessions`. | Can't lower the counter (it isn't derived from the rows). Leave it; `saveRetest`'s losing-submit cleanup (`retest-save.ts:114`) uses it. |
| `diagnoses`, `assessments` | Yes (insert own or anonymous, update own). | No. |

The two RLS backlog items in `docs/STATUS.md` ("plans: update own lets a player change any column" and "confirm `20261029180000` is fully applied, `drill_sessions` policies not checked") don't block a count-based gate, but the second should be closed in the same batch since this batch replaces those policies with a revoke anyway. The first is worth doing alongside: once the re-test is paid, opening it early by editing `retest_date` is a paid player's problem only, but it is the same few lines.

## 8. Migrations and rollout order

Two migrations.

**M1 `20261126120000_session_counter.sql`: add `profiles.sessions_completed integer not null default 0`; create `plan_sittings`, `count_completed_sessions`, `reconcile_sessions_completed` and `log_drill_session` (§2 and §3, all four service role only); and backfill the counter with one call to `reconcile_sessions_completed`.** Additive: old code ignores the column and never calls the functions. The new code needs them, so under our rule ("if the code needs the migration to work, run it before merge") it runs **first**. **It ran on production on 2026-11-27 (KC): clean, every before and after check matched.** The backfill only ever raises a count, so it can be re-run safely. The migration passes `2` for drills per session: a migration can't read the TypeScript constant, and its header says to change the number if `DRILLS_PER_SESSION` has changed. (The checks listed next are as first planned; the file's header has the current ten.) Before/after checks: the column exists; `authenticated` has no UPDATE on it (`information_schema.column_privileges`) and the toggles still update; all four functions executable by `service_role` only; the accounts the backfill can touch listed before and the counters it wrote after (production is small enough to read them all); no counter behind its logs; in PGlite, the function against the §2 cases (same drill twice at once, drill 1 and 2 at once, the edge of the allowance, a re-log across midnight UTC, a refused insert writes and counts nothing, an error mid-call leaves neither row nor count).

**M2 ran on production on 2026-11-30 (KC), after the merge; checks 6 and 9 confirmed.**

**M2 `20261126130000_drill_sessions_server_writes.sql` (written 2026-11-27, at Codex's request, as one script in one transaction): first revoke `insert, update, delete` (and `truncate`) on `public.drill_sessions` from `anon, authenticated`; then call `reconcile_sessions_completed` again.** In one transaction, so both happen or neither does. The transaction opens with `lock table public.drill_sessions in share row exclusive mode`, because a revoke isn't seen by other sessions until the commit: the lock waits for any write under way and holds every new one until the commit, so no row can land while the reconciliation reads (reviewer, 2026-11-27). M2's check 9 (no counter behind its logs) is the gate: if it is not 0, M2 is run again. Safe to re-run. It is what makes the gate unbypassable, but the code deployed before batch E writes `drill_sessions` with the user's client, so running it before the new code is live breaks logging for everyone. The new code writes only through `log_drill_session`, a `security definer` function the revoke doesn't touch, so it works with and without M2. So: **merge and deploy, then run M2 the same day, and treat the deploy as not live until M2's checks pass: no announcement, no posting, no real traffic before then.** Between the deploy and M2 the app's own path is gated, but a signed-in player can still write rows straight to the REST API; the reconciliation counts those, and sessions logged by the old code between M1 and the deploy, which never counted. The file's header has its eleven before and after checks; check 11 is the deploy-day replacement for the §11 query. Before/after checks: `has_table_privilege('authenticated','public.drill_sessions','INSERT')` false; a test user's JWT gets 42501 on insert; a real guided session still logs (through the function) and the counter moves once, on the second drill; account deletion still cascades.

Before launch, one read-only count on production for KC: free players (not `active`) who already have `FREE_SESSIONS` (1) or more completed sessions on their account, i.e. who would be blocked mid-plan on deploy day (decision 1). The SQL is in §11. As of 2026-11-01 production had 14 drill sessions in all, most from test accounts, so this is likely a handful. (Run 2026-11-26: one row, a test account; see the result under §11.)

The full order, phase by phase and step by step, is in §10.


## 9. Open questions for KC (all decided, 2026-11-24)

### Decisions

| # | Decision (KC, 2026-11-24) |
|---|---|
| 1 | **Accepted.** No grandfathering. KC runs the count in §11 first; only if a real player shows up are plans created before the deploy exempted (one date constant, removed later). **Closed 2026-11-26:** the count returned one row, KC's own test account, since deleted; zero real accounts. No exemption and no date constant are built. |
| 2 | **Accepted.** Settings offers the subscription from day 0 as a quiet row; the day-0 text line on the plan; the accent offer only under the session 1 recap results. |
| 3 | **Both versions.** Signed-in `/plan`: the line with its paywall link. Signed-out `/start`: information only, no link, worded **"Your first session is free with an account."**, built from the constant (`freeSessionsPhrase()` gives "Your first session is" / "Your first 2 sessions are"). This replaces "First session free." everywhere it appears earlier in this plan. The second half of the sentence beside it today ("…and lets you start your sessions.", `PlanView.tsx:175`) is false under the model and goes; what remains ("A free account keeps your plan.") next to the new sentence is not yet worded by KC. |
| 4 | **Accepted.** A new account gets a fresh free session; nothing is kept after deletion to prevent it. |
| 5 | **Accepted.** A lapsed subscriber's old re-test results keep the headline and trained skill; the breakdown locks, as today. |
| 6 | **Accepted.** A signed-in retake stays free, new readiness number included. |
| 7 | **Accepted.** Session reminders only while free sessions are left, capped at that number; no re-test reminder for a player without a subscription. **Codex, 2026-11-28, declined by KC:** Codex asked about free-session reminders reaching a lapsed subscriber who never used the free allowance. KC's reason: the free reminder goes only on days 1, 3 and 7 after sign-up, and those days have passed before any subscription period can end. One caveat from the reviewer subagent, so the reason isn't overstated: a subscription can end inside the first week without a period ending (a yearly refund cancels at once; a cancel-now in the Stripe dashboard; a dispute), and that account, with no session done, would get the day-3 or day-7 email. The email is true when sent, since the account does have a free session it can log. No change. |
| 8 | **Accepted.** Half sittings are unlimited until the first complete session. |
| 9 | ~~**Accepted.** A sitting already started can be finished after a subscription ends.~~ **Reversed 2026-11-27 (KC, on the Codex review of `6d200a4`).** The gate is a subscription or free sessions left, nothing else. A subscriber who lapses mid-sitting cannot log the remaining drill. The exception was the opening for the multi-plan bypass (start a sitting on several plans while under the allowance, finish them all). Score updates to a drill already logged stay allowed for everyone. |
| 10 | **Accepted.** The read-only drill pages stay free; the paywall sells the guided record and the re-test, not "more drills". |
| 11 | **"Full program"**, not "full plan" (the full plan view is free, so that name would be false). In the app and as the Stripe product's display name: "Full program". Terms and the paywall disclosure say **"the subscription"**, with no product name. The Settings row label ("Plan" today, `settings/page.tsx:155`, `:161`) becomes **"Subscription"**. The Progress tab keeps its name: it is a screen, no longer the product. The Stripe rename is a dashboard step for KC, not code (same place as the batch 1 leftover H6, the product description). |
| 12 | **Cut from this batch (KC, 2026-11-28).** The day-0 four-skill breakdown is not built and phase 12 is removed from batch E. No copy mentions it: checked 2026-11-28 across `src/` (the only "skills" wording is the re-test result's existing breakdown, the landing's explanation of how the score is worked out, and one story). Not copy, and on the backlog in `docs/STATUS.md` beside the cut phase (KC, 2026-11-28): the landing's example readouts (the hero card and step one, both tagged as examples) draw all four skills with their levels, which no day-0 screen in the app shows a player. Originally: own phase, last in the batch, cuttable. No paywall or landing copy may mention the four-skill breakdown unless that phase ships; the line is added to the paywall's list and the landing's paid list inside that phase's own commit, so cutting the phase cuts the claim. Copy rows 8 and 17 are bound by this. |
| 13 | **Accepted.** The plan's rows stay as they are; Home and the recap drop the weekly count for a free player once the session is used. |
| 14 | **Accepted.** "See plans" on the recap goes to `/paywall?from=/plan`, with a session pitch variant. |
| 15 | **Home only.** The last number and date on Home's drill rows ("LAST · 7/10 · Nov 24"), for every tier. Not on Progress. |

Not yet KC's wording, to be read before merge (rule: branch when committing copy the owner hasn't read): the gate line on Home, Plan and the recap ("Your free session is done." plus one sentence on what the Full program adds); the signed-in day-0 line; the recap button label ("See plans"); the free variant of the re-test-open block; the paywall's session and re-test pitches and its feature list; the Settings upgrade row's text; the landing pricing section; the reminder email's capped wording; "LAST · 7/10 · Nov 24" as a label; every sentence in §12.

### Copy decisions (KC, 2026-11-27)

The unworded list above, worded. "{first}" is built from `FREE_SESSIONS` by the helpers in `src/lib/session-plan.ts` ("first" today, "first 2" if the constant were 2); nothing types the number. "See the Full program" replaces "See plans" everywhere: "plans" would collide with the training plan. Rows 1 to 7 and 34 are built in phases 5 and 6; the rest belong to phases 7 to 10 and are recorded here so those phases don't reopen them.

| # | Screen | Final wording | Decision |
|---|---|---|---|
| 1 | Home, where the start button was | "Your free session is done. The Full program is every session after it, and your re-test." Link: "See the Full program" | KC's wording |
| 2 | Plan, where "Start session" was | Same sentence and link as 1 | KC's wording |
| 3 | Session recap headline, for a player who just used the allowance | "Your first session is logged." The ordinal comes from the account's session count, not from `FREE_SESSIONS` | KC's wording |
| 4 | Session recap, under the results | "The Full program is the rest of your plan: every session from here, and your re-test on {date}." Button: "See the Full program". Second button: "Back to my plan" | Approved |
| 5 | Log screen, a lapsed subscriber's second drill | "Your subscription has ended, so this drill wasn't saved. Your first drill is logged." Link: "See the Full program" | Approved |
| 6 | Plan, under "Start session", while free sessions are left | "Your {first} session is free. The rest is the Full program." The link is on "Full program" | KC's wording |
| 7 | `/start` plan, signed out, above "Save my plan" | "A free account keeps your plan and includes your {first} session." | KC's wording |
| 8 | Home and Progress, re-test date reached, no subscription | Label "RE-TEST DATE". Heading "Your re-test date is here." Body "The re-test is part of the Full program. Same twelve questions, about four minutes, and your next plan starts from the result." Link "See the Full program" | Approved |
| 9 | Plan banner, same state | "Your re-test date is here. It's part of the Full program." Link "See the Full program" | Approved |
| 10 | Progress, RE-TEST row, before the first re-test | "With the Full program, your re-test gives you a new score to compare with this one." | Approved |
| 11 | Progress, sessions target, before the first re-test | Keep "1 of 6", and add "Sessions 2 to 6 are part of the Full program." (numbers computed) | Approved |
| 12 | Reveal, closing line | "{n} is your baseline from these answers. The plan starts on {skill}." (the re-test clause is dropped) | KC: first suggestion |
| 13 | Paywall, reached from a blocked session | Label "FULL PROGRAM". Headline "Every session, and the re-test that shows what changed." | KC's wording |
| 14 | Paywall, reached from a blocked re-test | Label "RE-TEST". Headline "Take the re-test and see what moved." | Approved |
| 15 | Paywall, feature list | "Every guided session after your {first}, with your numbers saved" · "Your re-test, its result, and the plan built from it" · "Your readiness chart, re-test history and weeks with both sessions" | Approved |
| 16 | Paywall, disclosure under the button | As today, with "keep Progress" changed to "keep the subscription" in both versions | Approved |
| 17 | Checkout success | "You're in. The Full program is open." / "Every session is open now. Your re-test opens {date}." (Built with two variants KC has not worded: "Your re-test is open too." once the date has come, and the first sentence alone when the plan has no date.) | KC, second design check, 2026-11-28 (was "Every session, your re-test and your progress history are open now.") |
| 18 | Settings, upgrade row | Label "Subscription". Value "Free". Link text "See the Full program" | Approved |
| 19 | Settings, paid line | "Cancel anytime. You keep the Full program until the end of the period you've paid for." | Approved |
| 20 | Manage subscription, cancel screen | "You'll keep the Full program until {date}, the time you've already paid for. After that your plan and what you've logged stay, and new sessions and the re-test need a subscription. Nothing is charged again." | Approved |
| 21 | Old re-test result, lapsed player | "See the Full program: every session, the re-test, and how the other skills moved" | Approved |
| 22 | Landing, pricing heading | "The diagnosis is free. So is your {first} session." | Approved |
| 23 | Landing, pricing body | "No card to start. You get the diagnosis, the whole plan and one guided session free. The Full program is every session after it, and the re-test." | Approved |
| 24 | Landing, free card subline | "No card needed." | KC, second design check, 2026-11-28 (was "No card. No time limit.") |
| 25 | Landing, free list | "The 12-question assessment and your diagnosis" · "Your full three-week plan, with every drill page" · "Your {first} guided session, with your numbers saved (free account)" · "Your baseline readiness" | Approved |
| 26 | Landing, paid card | Name "Full program". Tagline "The whole three weeks, and the re-test that shows what changed." | KC's wording |
| 27 | Landing, paid list | "Every guided session after your {first}" · "The re-test after three weeks, and its result" · "The next plan, built from your re-test" · "Your readiness chart, re-test history and weeks with both sessions" | Approved |
| 28 | Landing, pricing | "Offered inside the app, on your plan and after your {first} session." | Approved |
| 29 | Landing, pricing caption | "Cancel anytime. Your plan and what you've logged stay." | Approved |
| 30 | Landing, walkthrough step three | "Your skill and practice answers roll up into one readiness score. With the Full program, re-test after the plan and see how far it moved." | Approved |
| 31 | Landing, re-test section | One sentence added after the existing two: "The re-test is part of the Full program." | Approved |
| 32 | Session reminder email, before the free session | Subject "Your {first} session is ready". Body "Your {first} session is ready when you are. One session is {shape}: {drills}. Log it when you're ready." | Approved |
| 33 | Settings, reminder description | Subscribed: "One email a day while you have a session to do this week. Stops at your re-test." Without a subscription: "Up to three reminders to start your {first} session.", and the re-test reminder row is hidden. | KC, second design check, 2026-11-28 |
| 34 | Home drill rows | "LAST · 7/10 · Nov 24" | Approved |

Row 23 says "one guided session" in words: when it is built (phase 10) it has to come from the constant like the rest. Still not worded by KC, and built in phases 5 and 6 as drafts: the log screen's line when a save is refused for a player with nothing logged in the sitting (a stale tab past the allowance); and what a lapsed subscriber reads on Home and Plan, which for now is row 1's sentence. The Terms, Privacy and Refunds sentences are in §12 and still need the parent's read.

**Second design check (KC, 2026-11-28), built in `de04175`.** Beyond the three rows above: on Home, when a blocked player's re-test date has come, the gate line under the drill rows is removed (the re-test block is the one offer); the header's day counter stops at its total; the free-session reminder (row 32) goes out at most three times, on days 1, 3 and 7 after sign-up, and never on or after the re-test date, with the subscriber's cadence unchanged; and the lapsed-subscriber check was confirmed to ask Stripe only when the profile has a Stripe customer id.

**Codex review of `4909e02` (2026-11-28), one fix round, no new migration.** Fixed: a subscriber's session reminder carries the same idempotency key the free one has (account and UTC day). Accepted for launch: the forged `source_plan_id` case on `/retest/<id>` (§7; first item of the post-launch backlog in `docs/STATUS.md`, with Codex's remedy: server-controlled re-test provenance that clients can't insert or update). Declined: decision 7's note above. With the same round, KC's leftovers: Settings hides the session-reminder row for an account that can't receive reminders; "You're on the free plan now." is "Your account is free now."; and on the plan, blocked with the re-test date reached, the sentence under the banner is removed.

### The questions as asked

1. **Players mid-plan on launch day.** A free player who has done 1 or more sessions is blocked the next time they open a session. Recommendation: no grandfathering, given the production numbers; run the count in §8 first, and if any real player shows up, give them their current plan's sessions by exempting plans created before the deploy (one date constant, removed later).
2. **When Settings and Progress start offering the subscription.** Recommendation: from day 0, as a quiet row in Settings ("Plan · Free", link to the paywall), so the price is findable before it's needed; the day-0 text line on the plan; the accent offer only under the session 1 recap results.
3. **Which plan screens carry the day-0 text line.** Recommendation: two versions. (a) Signed-in `/plan`: the line with its paywall link, directly under "Start session", no dismiss control, gone once the free session is used. (b) Signed-out `/start`: "First session free." as information only, no link (a link would hit `/paywall`'s sign-in redirect before there is an account), in the signed-out branch only, merged with the existing account sentence above "Save my plan" (§5). Reasons (b) could be a bad idea, none of them fatal:
   - **It can be false for the person reading it.** Signed out doesn't mean new. A returning player who logged out and retook the assessment, or who is on a second device, already used their session; after "Save my plan" they log in to an account with no free session left, the exact surprise the line was meant to prevent. The page can't know who they are before they log in. Mitigation: word it as the rule, not a promise to this reader ("Your first session is free with an account." reads as the rule; "First session free." reads like a coupon), and make sure the blocked state on `/plan` explains it calmly.
   - **It raises a question the screen can't answer.** "What does the second cost?" has no answer on `/start`: no price, no link. The landing's pricing section answers it, but a player who came straight to `/start` hasn't read it. Acceptable if the signed-in line on `/plan` (with the link) comes right after saving.
   - **It sells on the screen whose job is to save.** Principle 2 says the save comes after value; a pricing fact beside "Save my plan" makes the save read as the start of a trial. Kept to one plain line with no accent and no link, it informs rather than sells.
   - **It must come from the constant.** "First" is right only while `FREE_SESSIONS` is 1; typed in, it goes wrong the day the constant changes. Use `freeSessionsPhrase()`.
   - **Two lines about the same deal** if row 15's sentence stays beside it. Merge them.
4. **New accounts get a fresh free session.** Recommendation: accept it for launch. Closing it means keeping something (an email hash) after deletion, which contradicts the Privacy page; the cost of the hole is a new email and a retaken assessment for one session.
5. **Lapsed subscribers' old re-test results.** Recommendation: keep showing the headline and trained skill they already saw; lock the breakdown, as today.
6. **Signed-in retake as a free "re-test".** A retake shows a new readiness number for free. Recommendation: allow it (the plan view is free under the model); the paid re-test is the comparison, the trained skill's before and after, and the next plan built from it. If you'd rather not, a retake's reveal for a free player who already has a plan would have to hide the number, which weakens the free reveal.
7. **Emails to free players.** Recommendation: drill reminders only while free sessions are left, capped at that number (with N=1: "1 session left", and none after the first session); no re-test reminder for free players. A reminder that leads to a paywall reads as marketing, and the toggles were opted into as reminders.
8. **Half sessions while free.** Recommendation: allow unlimited half sittings until the first complete session (harmless, and blocking them would punish someone whose partner left after one drill).
9. **Finishing a sitting after a lapse.** Recommendation: yes, a sitting already started can be finished even if the subscription ended in between; the gate applies to starting one. (Accepted 2026-11-24, reversed 2026-11-27: see the Decisions table.)
10. **The plan's read-only drill pages stay free.** A free player can still read every drill and do it unlogged. Recommendation: keep it ("full plan view" in the model, and hiding instructions after showing them on day 0 would feel like a takeaway). The subscription is sold as the guided record and the re-test, so the paywall copy should say that, not "more drills".
11. **What the subscription is called.** Terms, the paywall disclosure, Settings and Manage call it "Progress". Recommendation: rename it (for example "the full plan") everywhere at once, Terms included, so the name covers sessions and the re-test.
12. **The day-0 four-skill breakdown.** It doesn't exist yet. Recommendation: build it as its own phase after the gate ships, on the reveal or the plan, with the levels sent to the browser only for a subscriber (same withheld-not-blurred rule as the re-test breakdown).
13. **The plan still says "2 sessions a week" to a free player.** The plan's SESSION and THIS WEEK rows and Home's "0 of 2 sessions this week" describe the paid plan, but a free player can do one. Recommendation: keep the plan's rows as they are (the plan is the plan; the day-0 line states the deal under it), and drop the weekly count from Home and the recap for a free player once the session is used.
14. **Where "See plans" sends a player from the recap.** Recommendation: `/paywall?from=/plan` (not back to `/session`, which would show the finished recap again), with a session pitch variant in `pitchFor` so the paywall doesn't open on "See what every re-test changes."
15. **Where a free player's session 1 numbers live after the day.** Today they show only during the sitting and in the next recap's "Last time", so after the day they are gone from every free screen. Recommendation: Home's drill rows carry each drill's last number and date ("LAST · 7/10 · Nov 24") once the sitting closes, for every tier (a subscriber with no session today sees the same). Optional: the same two lines on Progress Day One under SESSIONS DONE. Not the chart, which stays paid.

## 10. Phases

One commit per phase on a branch `ux-batch-e`, a reviewer subagent pass after each, as in batch D. Phase 1 puts the server gate in before any screen knows about it, so the branch is not shippable between phases 1 and 6; it merges only whole. Copy KC hasn't read stays on the branch until read.

| Phase | Commit | What it changes | Checked by |
|---|---|---|---|
| 0 | Rules first | `PRODUCT.md` (free vs paid paragraph, Principle 3, the re-test delta paragraph), `CLAUDE.md` rule 8's wording. Docs only. | Read against the model at the top of this file. |
| 1 | **`log_drill_session` and its tests** | Migration M1 (`sessions_completed`, the function, the backfill). `FREE_SESSIONS` and `freeSessionsPhrase()` in `src/lib/session-plan.ts`. `recordDrillSession` becomes a call to the function through the service-role client (as built it moved to a new server-only file, `src/lib/session-log.ts`: `drill-sessions.ts` is reachable from client components through `week-status.ts`, and the service-role client must not be). `DRILLS_PER_SESSION` in `session-plan.ts`, used by `generateRoadmap` and passed to the function. `logGuidedSession` (`src/app/(app)/plan/actions.ts`) returns a typed refusal. The only client change: `GuidedSession` shows its generic "Couldn't save that" line for a refusal instead of "You may have been logged out" (the real gate screen is phase 5). **No gate UI.** | The function in Postgres (PGlite, with every migration applied; PGlite is not a project dependency, so it is installed in the scratchpad and the script stays there, with the case count recorded in STATUS as in earlier batches). Cases: free first drill inserts, no count; free second drill inserts and counts 0 → 1; a third call that day is an update; next-day insert refused, nothing written; subscriber never refused, counter still rises; lapsed mid-sitting may finish, may not start; same drill twice at once → one row, one count; drill 1 and 2 at once → one count; last drill sent twice → second is an update, not a refusal; re-log across midnight UTC → an update on the sitting's row, no second count (as built; first planned as a second row); not the owner, drill not on the plan, no profile → refused; result clamped; a forced error mid-call leaves no row and no count; `authenticated` and `anon` can't execute it; backfill on seeded history, run twice, same numbers. Then the real guided session with `/test-user`: two drills, counter 1, weekly count right. tsc, lint, build. |
| 2 | Server-only writes | Migration M2: revoke `insert, update, delete` on `drill_sessions` from `anon, authenticated`; re-run the reconciliation. **Written and tested with the Codex fixes to phase 1 (2026-11-27), ahead of its place in this list.** File only; it runs on production the day of the deploy (§8). | PGlite with PostgREST-style requests (`set local role` + JWT claims, as in `rls-profiles`): insert, update and delete refused with 42501 for the owner; select still works; the function still writes; account deletion still cascades. |
| 3 | Re-test server gate | Paid check in `saveRetest` (`src/lib/retest-save.ts`) and on `/retest` (`src/app/retest/page.tsx`, redirect to `/paywall?from=/plan`). `loadRetestView` untouched. | `submitRetest` called directly as a free player on an open date: refused, no rows; as a subscriber: saved, lands on `/retest/[id]`. A lapsed player's old result still opens with its free view. |
| 4 | `sessionAccess` and `/session` | New `src/lib/session-gate.ts` (display check). `/session`: a finished sitting still shows its recap; a blocked start redirects to `/paywall?from=/plan`; the "done for the week" dead-end comes after the gate check (copy row 40). | `/session` as free day 0, free mid-sitting, free after session 1 (same day: recap; next day: paywall), subscriber, lapsed mid-sitting. |
| 5 | The hard gate on the recap | `SessionCompleteScreen` (`GuidedSession.tsx`) and the server-rendered path: for a player who just used the allowance, the gate block directly under the results, optic "See plans" to `/paywall?from=/plan`, "Back to my plan" secondary; support line and weekly headline per decisions 13 and 14 (`week-status.ts`). | The real guided session to the end of session 1 as a free player, both render paths (after the last log, and on reload). Subscriber recap unchanged. `/verify` at 375 and 1440. |
| 6 | Home, Plan and `/start` | Home's three states after session 1 and "LAST · 7/10 · Nov 24" on its rows for every tier (decision 15; `TodaySession`, `DrillRow`, `home/page.tsx`). Plan: blocked action; the signed-in day-0 line with its link. `/start`: "Your first session is free with an account." in the signed-out branch (decision 3). | Each Home state, Plan day 0 and blocked, `/start` signed out, signed-in retake (no line), pending code (no line). `/verify`. From here the branch is coherent end to end. |
| 7 | Paywall, naming, Settings | "Full program" in the app (decision 11): paywall pitches for sessions and the re-test (`pitchFor`), feature list, disclosure saying "the subscription", checkout success screen, Settings row label "Subscription" with the upgrade link from day 0 (`offerUpgrade` no longer reads `hasCompletedRetest`), Settings and Manage "you keep…" lines, `DeltaScreen`'s link text. No four-skill line (decision 12). | Paywall reached from the recap, a blocked `/session`, a blocked `/retest`, Progress and Settings: right pitch each time. Stripe test Checkout once, back to `from`. `/verify`. |
| 8 | Re-test entries without a subscription | `RetestOpen`'s free variant on Home, Plan, Progress and the re-test-open recap; Progress Day One for a free player (the "of 6" target, the re-test row's sentence); the reveal's closing line (`Reveal.tsx:393-394`). | Free and subscriber with the re-test open, at 375 and 1440. Payload check as in batch C: nothing paid in a free player's HTML or RSC. |
| 9 | Reminders | `src/lib/reminders.ts` (no email to a player who can't start a session; count capped at free sessions left), `src/lib/retest-reminders.ts` (subscribers only), `src/lib/email.ts` wording, the Settings reminder description. | Both crons in dry-run against seeded accounts: free day 0 (would send, "1 session left"), free after session 1 (skipped), subscriber (unchanged), free on the re-test date (skipped). |
| 10 | Landing | Pricing section: heading, body, FREE and PAID lists, "No trial clock.", the "offered inside the app…" line, the gating comment (`sections.tsx:362-397`, `:432-502`); the two re-test sections' wording. Still no checkout link (rule 7); every example keeps its `ExampleTag` (rule 6). | `/verify` on the landing at 375 and 1440. Each line read against the gates as built, and the comment rewritten from that read. |
| 11 | Legal pages | Terms and Privacy as in §12 (Refunds: wording only, if the parent wants it); `LEGAL_EFFECTIVE_DATE` in `src/lib/legal.ts` (which is also `TERMS_VERSION`). | The parent's read of §12, sentence by sentence. `/verify` on the three pages. |
| 12 | ~~Four-skill breakdown~~ **Cut from this batch (KC, 2026-11-28).** Not built. | The day-0 breakdown for subscribers, levels sent only to a subscriber; and, in this same commit, its one line in the paywall's list and the landing's PAID list. Cutting this phase cuts those lines with it. | Payload check: a free player's HTML and RSC carry no levels. `/verify`. |
| — | Docs | `docs/STATUS.md`, `Design/DESIGN_SYSTEM.md` and `DESIGN.md` for the changed screens. | — |

Then: `/verify` across every changed screen with `/test-user` accounts (free day 0, free after session 1 the same day and the next, subscriber, lapsed), cleanup confirmed, and "Codex review recommended: `ux-batch-e`" (it touches free vs paid, the paywall, and rebuilds Home's states).

**Outside the commits, in order** (this replaces the short list in §8):
1. ~~KC runs the §11 count and decides on the exemption (decision 1).~~ **Done 2026-11-26:** one row, KC's own test account, now deleted; zero real accounts. No grandfathering.
2. ~~Existing accounts are told about the change before it takes effect.~~ **Decided 2026-11-26 (KC): no notice email.** Terms §9 promises notice to existing accounts before a material change, and the §11 result shows no real account to tell. See the result under §11 for what that query does and doesn't cover.
3. ~~M1 run on production with its checks (after phase 1 is reviewed, before merge).~~ **Done 2026-11-27 (KC):** M1 (`20261126120000_session_counter.sql`, as rewritten in `7b2dda4`) ran cleanly on production; all four before checks and all six after checks matched.
4. Merge and deploy. The landing, legal pages and app change in the same deploy. **Nothing is announced or posted and no real traffic is sent yet.**
5. ~~M2 run on production **the same day**, as one script, with its before and after checks.~~ **Done 2026-11-30 (KC):** M2 ran on production the day of the merge (`main` at `58a3415`). KC confirmed check 6 (the two roles can read `drill_sessions` and nothing else) and check 9, the gate (no counter behind its logs: 0). The other checks' results were not reported back. **Step 6, same day, on production with one new test account:** a whole guided session saved both drills and took the counter to 1 on the second; the recap showed the gate; an insert sent straight to the REST API with the account's own token was refused (403, 42501), as were an update and a delete. Still open from step 6: the §11 SQL and check 11 read in the editor. Details in `docs/STATUS.md`.
6. Still that day, before anything goes out: M2's check 9 is 0 (if not, M2 is run again); the §11 query is re-run as written, and M2's check 11 (the same question asked of the counter: accounts without a subscription whose `sessions_completed` is at the allowance or more) is read beside it, and both show only test accounts; a whole guided session on production with a test account (the counter goes to 1 on the second drill); an insert sent straight to the REST API with that account's token is refused (403, 42501).
7. Only when step 6 passes is the deploy treated as live: announcements, posts and real traffic may follow.
8. KC renames the Stripe product's display name to "Full program", sandbox and live, and checks Checkout shows it.

## 11. The question 1 count, for KC

For the Supabase SQL Editor on production. **It only reads.** It lists every account that is not subscribed and already has at least one completed session, which is who would meet the gate on deploy day. Written against the schema in `supabase/migrations/`; it has not been run (there is no local Postgres in this project to try it on), so if the editor reports an error, send it back rather than editing it.

```sql
-- Batch E, question 1. Read-only: selects only.
-- Accounts without a subscription that already have FREE_SESSIONS (1) or more
-- completed sessions. If FREE_SESSIONS changes, change the two ">= 1" below.
with plan_need as (
  -- every owned plan and how many different drills it asks for
  select p.id as plan_id,
         p.user_id,
         p.drill_ids,
         (select count(distinct d) from unnest(p.drill_ids) as d) as drills_needed
  from public.plans p
  where p.user_id is not null
    and coalesce(cardinality(p.drill_ids), 0) > 0
),
by_day as (
  -- Rule A, the first backfill's rule (since replaced: the backfill now groups as Rule B):
  -- every drill on the plan logged on one UTC day
  select pn.user_id,
         pn.plan_id,
         (ds.completed_at at time zone 'utc')::date as utc_day
  from plan_need pn
  join public.drill_sessions ds
    on ds.plan_id = pn.plan_id
   and ds.drill_id = any (pn.drill_ids)
  group by pn.user_id, pn.plan_id, pn.drills_needed,
           (ds.completed_at at time zone 'utc')::date
  having count(distinct ds.drill_id) >= pn.drills_needed
),
per_user as (
  select user_id, count(*) as sessions_by_day_rule
  from by_day
  group by user_id
),
by_sitting as (
  -- Rule B, close to what the app calls a session: the same UTC day,
  -- or within 6 hours of the sitting's first log (an evening across midnight UTC)
  select distinct pn.user_id
  from plan_need pn
  join public.drill_sessions a
    on a.plan_id = pn.plan_id
   and a.drill_id = any (pn.drill_ids)
  join public.drill_sessions o
    on o.plan_id = a.plan_id
   and o.drill_id = any (pn.drill_ids)
   and o.completed_at >= a.completed_at
   and (
        (o.completed_at at time zone 'utc')::date = (a.completed_at at time zone 'utc')::date
        or o.completed_at <= a.completed_at + interval '6 hours'
       )
  group by pn.user_id, pn.plan_id, pn.drills_needed, a.id
  having count(distinct o.drill_id) >= pn.drills_needed
)
select pr.id                                   as user_id,
       pr.email,
       pr.subscription_status,
       (pr.email like 'rtnr-test+%' or pr.email like '%+rtnr-%') as looks_like_test,
       coalesce(pu.sessions_by_day_rule, 0)    as sessions_by_day_rule,
       (bs.user_id is not null)                as has_session_by_app_rule,
       (select max(p.created_at) from public.plans p
         where p.user_id = pr.id)              as newest_plan_created,
       (select p.retest_date from public.plans p
         where p.user_id = pr.id
         order by p.created_at desc limit 1)   as newest_plan_retest,
       (select max(ds.completed_at) from public.drill_sessions ds
         where ds.user_id = pr.id)             as last_log
from public.profiles pr
left join per_user   pu on pu.user_id = pr.id
left join by_sitting bs on bs.user_id = pr.id
where pr.subscription_status is distinct from 'active'
  and (coalesce(pu.sessions_by_day_rule, 0) >= 1 or bs.user_id is not null)
order by last_log desc nulls last;
```

How to read the result:
- **One row per account that would be blocked.** No rows means nobody is affected and decision 1 needs no exemption.
- `looks_like_test` is true for `/test-user` addresses (`rtnr-test+…`) and plus-tagged test sign-ups (`…+rtnr-…`). The two dev accounts whose ids start `73f35f36` and `7bede4e3` (STATUS, batch C) are also test accounts whatever their address says.
- `sessions_by_day_rule` was the number the backfill would write when this was run (2026-11-26). It no longer is: since the Codex review the backfill counts sittings the way `has_session_by_app_rule` does (§3), so an account with `has_session_by_app_rule` true is counted, including a session that ran across midnight UTC. `has_session_by_app_rule` is a close match to the app's own rule (it can say yes in a rare case the app would not).
- `newest_plan_retest` shows who is mid-plan (a date in the future) and who finished long ago. A real account with a future date is the case the exemption in decision 1 is for.
- The result contains email addresses. Read it in the editor; don't paste it into a ticket, a chat or this repo.

### Result (KC, production, 2026-11-26)

- **One row:** KC's own test account, made with a real address (so `looks_like_test` didn't flag it). It has since been deleted. **Zero real accounts** would meet the gate on deploy day.
- **No grandfathering** (decision 1 closed): no exemption for plans created before the deploy, no date constant.
- **No notice email** (KC): there is no real account to send it to.
- What the query covers: accounts without a subscription that have a completed session. It does not list a real account that signed up and never finished a session; such an account wouldn't be blocked on deploy day, but Terms §9's notice is owed to any existing account, with or without a session. KC's "zero real accounts" is recorded here as covering those too. If that is to be checked rather than known, it is a count of `public.profiles` rows that aren't test addresses, read in the editor.
- **`auth.users` check (KC, production, 2026-11-27):** it showed only KC's own accounts. That settles the point above by looking, not by memory: there is no real account, with or without a session, so nobody is owed notice under Terms §9 and the "no notice email" decision stands. `auth.users` is the wider list (it also holds sign-ups never confirmed), so it covers what the query above and `public.profiles` could miss.
- The result is a snapshot. A real sign-up between now and the deploy would be an existing account under the old Terms; re-run the query on deploy day, before the merge, and expect no rows.
- The query above is the record of what was run on 2026-11-26, and it is re-run as written on deploy day (rollout step 6 in §10). Its "Rule A" is the first backfill's per-UTC-day count, which the Codex review replaced (§3); its "Rule B" is the grouping the backfill now uses. Once M1 and M2 have run, the counter is the record, so M2's check 11 (in the migration's header) is read beside it that day: accounts without a subscription whose `sessions_completed` is at the allowance or more.

## 12. Terms, Privacy and Refunds: every sentence that changes

**Read and approved by the parent (KC, 2026-11-28), with these decisions. Built in phase 11.**

- **Generic wording, no number.** No legal sentence says "first". The allowance is "a limited number of free guided sessions, shown in the app". T2 and T4 as built are below; they replace the "Proposed" column for those rows.
- **T6 is dropped.** The Terms make no promise about what stays after a subscription ends; the "Cancel anytime" paragraph is unchanged. The app behaves the same.
- **The sign-up fine print is included** (`ConsentLine.tsx`): "We'll email you session reminders; turn them off anytime."
- **Effective date: set at deploy.** `LEGAL_EFFECTIVE_DATE` in `src/lib/legal.ts` is one constant with a "SET AT DEPLOY" note; its value is not changed in phase 11.
- **The two bracketed drafting notes are not touched** (Privacy, "[CONFIRM: Supabase and Vercel regions]"; Refunds, "[TRUE ONCE STRIPE'S RENEWAL EMAILS ARE ON IN THE LIVE ACCOUNT]"). They are a separate fix. R5 changes the sentence before the Refunds note and leaves the note as it is.
- **R1 to R5 are applied** (the wording-only rows), with the rest of the table.

**As built, where it differs from the table's "Proposed" column:**

| # | As built |
|---|---|
| T2 | "…guided practice sessions, and a re-test. The assessment, your diagnosis and your training plan are free. An account includes a limited number of free guided sessions, shown in the app. More guided sessions, and the re-test, need a subscription (section 5)." |
| T4 | "Some parts of the Service need a subscription: guided sessions beyond the limited number of free guided sessions shown in the app, the re-test and the plan that follows it, and your progress history. What the subscription includes, its price and its billing period (monthly or yearly) are shown before you buy." |
| T6 | Not added. |
| P3 | "Session reminders are on by default. With a subscription, we send them while you have a session to do, and they stop after your re-test date; we also send one re-test reminder when your re-test opens. Without a subscription, we send at most three session reminders after you sign up, and only while you have a free guided session left. You can turn reminders off in Settings, and every reminder has an unsubscribe link that works without signing in." |

**The parent approved P3 as built (KC, 2026-11-28).** What follows is why it had to differ from the table.

**P3 needed the parent's read again.** The approved sentence said reminders go out "while you have a session you can start … until you have used your free session", and that Settings turns "either" off. Two things changed after the approval (KC's second design check, 2026-11-28): a player without a subscription now gets at most three reminders, on days 1, 3 and 7 after sign-up; and the re-test reminder switch shows only to a subscriber. The approved sentence would have promised more email than is sent and named a switch a free player doesn't have, so P3 was rewritten to say what happens. It names "at most three" and no window (the third reminder, on day 7 by UTC days, can arrive a little over seven days after sign-up): if `FREE_REMINDER_DAYS` or `FREE_SESSIONS` changes, this sentence is re-read.

Not in the table and left as it is: Privacy, "your plan type (monthly or yearly)", where "plan" means the billing period.

For the parent to read. Left is the text on the site today, right is the proposed text. Nothing here is final until read. Three kinds of change: **Needed** (the old sentence would be false or would leave out what is now paid), **Added** (a new sentence), and **Wording** (true either way; "paid plan" becomes "subscription" so one word means one thing, now that the training plan is free to view and the word "plan" would otherwise mean both).

The new text names no product ("Full program" appears nowhere in it), per decision 11, and says nothing about a four-skill breakdown, per decision 12.

### Terms of Service (`src/app/terms/page.tsx`)

| # | Where | Kind | Now | Proposed |
|---|---|---|---|---|
| T1 | §1 Who can use the Service (`:30-31`) | Wording | "…and only a parent or guardian may buy a paid plan." | "…and only a parent or guardian may buy a subscription." |
| T2 | §3 What the Service is (`:45-46`) | Needed | "Road to Next Rating gives you an assessment, a diagnosis of the skill most likely holding you back, a training plan, guided practice sessions, and a re-test." | "Road to Next Rating gives you an assessment, a diagnosis of the skill most likely holding you back, a training plan, guided practice sessions, and a re-test. The assessment, your diagnosis and your training plan are free. Your first guided session is free with an account. More guided sessions, and the re-test, need a subscription (section 5)." |
| T3 | §5 heading (`:76`) | Needed | "5. Paid plan" | "5. Subscription" |
| T4 | §5 first paragraph (`:78-79`) | Needed | "Our paid plan ("Progress") is a subscription. The price and billing period (monthly or yearly) are shown before you buy." | "Some parts of the Service need a subscription: guided sessions after your first, the re-test and the plan that follows it, and your progress history. What the subscription includes, its price and its billing period (monthly or yearly) are shown before you buy." |
| T5 | §5 It renews automatically (`:83-84`) | Wording | "Your plan renews at the end of each billing period at the then-current price until you cancel." | "Your subscription renews at the end of each billing period at the then-current price until you cancel." |
| T6 | §5 Cancel anytime (`:87-89`) | Added | "…Cancelling stops the next renewal, and you keep paid features until the end of the period you already paid for." | The same sentence, then: "After that you keep your account, your training plan and the results you logged. Starting new guided sessions and taking the re-test need a subscription again." |
| T7 | §8 Deleting your account (`:134-139`) | Wording | "Deleting your account cancels any paid plan right away, and paid features end immediately. … so if you only want to stop paying, cancel your plan instead and keep using it until the period ends." | "Deleting your account cancels any subscription right away, and paid features end immediately. … so if you only want to stop paying, cancel your subscription instead and keep using it until the period ends." |
| T8 | Effective date (top of all three pages, `src/lib/legal.ts:7`) | Needed | "Effective October 30, 2026" | The date the change takes effect. |

Unchanged and still true: §2 ("Some features need a free account."), §6 ("try to unlock paid features without paying"), §9, §10, §11 and the rest.

### Privacy Policy (`src/app/privacy/page.tsx`)

| # | Where | Kind | Now | Proposed |
|---|---|---|---|---|
| P1 | What we collect, Your practice (`:52-53`) | Added | "The drill results you log and when you logged them, plus your re-test answers and results." | "The drill results you log and when you logged them, a count of the sessions you have completed, plus your re-test answers and results." |
| P2 | What we collect, Payments (`:56`) | Wording | "If you buy a paid plan, Stripe collects your payment details." | "If you buy a subscription, Stripe collects your payment details." |
| P3 | Emails, second item (`:126-129`) | Needed | "Session reminders are on by default while your plan is active, and they stop after your re-test date. We send one re-test reminder when your re-test opens. You can turn either off in Settings, and every reminder has an unsubscribe link that works without signing in." | "Session reminders are on by default. We send them while you have a session you can start, and they stop after your re-test date. Without a subscription, that is until you have used your free session. If you have a subscription, we send one re-test reminder when your re-test opens. You can turn either off in Settings, and every reminder has an unsubscribe link that works without signing in." |
| P4 | Deleting your account (`:164`) | Wording | "It also cancels any paid plan right away (see our Terms)." | "It also cancels any subscription right away (see our Terms)." |

Unchanged and still true: "How we use it" (the list of emails still describes what is sent), "How long we keep it" (the new count is deleted with the account, like the rest of the account data), and everything else.

### Refund Policy (`src/app/refunds/page.tsx`)

**No sentence becomes false.** Refunds, cancelling and deletion work as they do today. Only if the parent wants the same vocabulary as the Terms:

| # | Where | Kind | Now | Proposed |
|---|---|---|---|---|
| R1 | Heading and paragraph (`:12`, `:16`) | Wording | "Yearly plan" / "…we also cancel the plan, so it won't renew and paid features end." | "Yearly subscription" / "…we also cancel the subscription, so it won't renew and paid features end." |
| R2 | Heading (`:20`) | Wording | "Monthly plan" | "Monthly subscription" |
| R3 | Mistakes on our side (`:30`) | Wording | "…we'll refund it, whichever plan you're on." | "…we'll refund it, whether you pay monthly or yearly." |
| R4 | How to cancel (`:41`) | Wording | "Deleting your account also cancels your plan, but it ends paid features right away." | "Deleting your account also cancels your subscription, but it ends paid features right away." |
| R5 | Heading and paragraph (`:46`, `:48`) | Wording | "Before your yearly plan renews" / "We'll email you before your yearly plan renews…" | "Before your yearly subscription renews" / "We'll email you before your yearly subscription renews…" |

**Also changes with phase 9, and not in the tables above (found in review, 2026-11-28):** the sign-up form's fine print (`src/components/legal/ConsentLine.tsx:14-15`) says "We'll email you session reminders while your plan is active; turn them off anytime." A player without a subscription stops getting them once the free session is used, with the plan still active. Proposed for phase 11, to be read with P3: "We'll email you session reminders; turn them off anytime."

### Four things for the parent to know (written before the decisions above; notes 1 and 2 are settled by them)

1. **"Your first" is written into T2, T4 and P3.** In the app the free allowance is one number that can be changed in code. The legal text can't follow it by itself and shouldn't: if the number ever changes, these three sentences must be re-read and the effective date moved. A comment beside the constant will say so.
2. **T6 is a promise.** It writes the "Never locked" list (§5) into the Terms: after a subscription ends, the account, the plan and the logged results stay. If you'd rather not commit to that in the agreement, drop T6; the app behaves the same either way.
3. **Telling existing accounts (Terms §9).** The Terms already promise notice "by email or in the app" before a material change takes effect, and this is one. Not decided yet: who is told, how, and how many days before the deploy. With production as small as it is (§11 will show exactly who), my recommendation is a plain email from the support address to each real account at least 7 days before, saying what changes and on what date, and that what they have logged stays. That is one more sentence to word and one more thing for the parent to read. Accounts created after the deploy accept the new version when they sign up (`consentMetadata`, `src/lib/legal.ts:26`). **Decided 2026-11-26 (KC): no notice email is needed.** The §11 count found zero real accounts (its one row was KC's own test account, now deleted), so there is nobody to notify and nothing more to word. The effective date (T8) still moves to the deploy date.
4. **Two bracketed notes are showing on the live pages today**, unrelated to this batch but in the text a parent would read: Privacy, "Your data is stored and processed in the United States [CONFIRM: Supabase and Vercel regions]." (`privacy/page.tsx:192-193`), and Refunds, "…so a renewal never comes as a surprise. [TRUE ONCE STRIPE'S RENEWAL EMAILS ARE ON IN THE LIVE ACCOUNT]" (`refunds/page.tsx:48-49`). Both should be settled or removed before a new effective date goes on the pages.

## What this means

Today the app checks "has this person paid?" only on Progress and part of the re-test screen; sessions and re-tests have no check at all. Moving the paywall earlier means adding that check at the one place where a session is actually recorded, on the server, and taking away the player's browser's ability to write those records directly, so the check can't be walked around. The free allowance is best counted as "finished sessions per account", checked against one constant (set to 1), stored in a column only the server can change, because counting by calendar week would depend on dates the browser can edit and would be unfair to people who sign up late in the week.
