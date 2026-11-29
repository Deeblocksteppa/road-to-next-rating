import type { SupabaseClient } from "@supabase/supabase-js";

import { findDrillById } from "@/lib/drill-lookup";
import { startOfTodayUTC, startOfWeekUTC } from "@/lib/drill-sessions";
import { renderDrillReminder, renderFreeSessionReminder, sendReminder } from "@/lib/email";
import { loadPlanDrills } from "@/lib/plan-drills";
import { getPlanTimeline } from "@/lib/plan-timeline";
import {
  sessionAccessFrom,
  sessionReminderFor,
  sessionReminderKey,
  utcDaysBetween,
} from "@/lib/session-gate";
import {
  SESSIONS_PER_WEEK,
  countSessions,
  sessionShape,
  type LoggedDrill,
} from "@/lib/session-plan";
import { createAdminClient } from "@/lib/supabase/admin";
import { unsubscribeLinks } from "@/lib/unsubscribe";

export interface ReminderRunSummary {
  /** Profiles with the drill-reminder toggle on and an email address. */
  candidates: number;
  sent: number;
  /** Dry runs only: how many would have gone. */
  wouldSend: number;
  /** Dry runs only: how many of those are the "first session is ready" email. */
  wouldSendFree: number;
  /** Eligible profiles that didn't need a nudge (no plan, done today, all
   *  sessions done this week, the re-test date has arrived, or no session
   *  the account can start: no subscription and no free sessions left). */
  skipped: number;
  /** Sends that threw (bad address, Resend error) — logged, never fatal. */
  errors: number;
}

/**
 * Daily drill-reminder pass. Emails every user who:
 *   • has drill_reminder_enabled on,
 *   • has an active (not completed/abandoned) plan with drills,
 *   • has NOT logged anything today, and
 *   • has completed fewer than `SESSIONS_PER_WEEK` sessions this week,
 *   • can start a session: a subscription, or free sessions left
 *     (`sessionReminderFor`). A player who can't gets nothing: a reminder that
 *     leads to the paywall is marketing. One who hasn't used the free
 *     allowance gets "Your first session is ready", not a weekly count, and
 *     only on days 1, 3 and 7 after sign-up: three emails at most; and
 *   • hasn't passed the plan's re-test date. On the date itself the re-test
 *     email goes instead, for a subscriber with re-test reminders on. A
 *     player without a subscription gets nothing on or after the date.
 *
 * A session is every drill on the plan logged on one day (`session-plan.ts`),
 * so the email describes the whole session — its length and each drill —
 * rather than naming a single drill as "due".
 *
 * Runs with the service-role client (no auth context), so it reads across all
 * users. Batched into three queries (profiles → plans → this-week sessions)
 * rather than a query per user; only a user who is actually being emailed
 * costs more, to name their drills as prescribed (partner or solo).
 */
export async function runDrillReminders(
  { dryRun = false }: { dryRun?: boolean } = {},
  admin: SupabaseClient = createAdminClient()
): Promise<ReminderRunSummary> {
  const summary: ReminderRunSummary = {
    candidates: 0,
    sent: 0,
    wouldSend: 0,
    wouldSendFree: 0,
    skipped: 0,
    errors: 0,
  };

  // 1. Opted-in users with an address to send to.
  const { data: profiles, error: profilesError } = await admin
    .from("profiles")
    .select("id, email, retest_reminder_enabled, subscription_status, sessions_completed, created_at")
    .eq("drill_reminder_enabled", true)
    .not("email", "is", null);
  if (profilesError) throw profilesError;

  const users = profiles ?? [];
  summary.candidates = users.length;
  if (users.length === 0) return summary;

  // 2. Their plans, newest first → keep the most recent per user.
  const { data: plans, error: plansError } = await admin
    .from("plans")
    .select("id, user_id, diagnosis_id, drill_ids, status, retest_date, created_at")
    .in(
      "user_id",
      users.map((u) => u.id)
    )
    .order("created_at", { ascending: false });
  if (plansError) throw plansError;

  const planByUser = new Map<
    string,
    {
      id: string;
      diagnosisId: unknown;
      drillIds: string[];
      status: string | null;
      daysUntilRetest: number | null;
    }
  >();
  for (const p of plans ?? []) {
    const userId = p.user_id as string;
    if (planByUser.has(userId)) continue; // first = most recent
    planByUser.set(userId, {
      id: p.id as string,
      diagnosisId: p.diagnosis_id,
      drillIds: (p.drill_ids as string[] | null) ?? [],
      status: (p.status as string | null) ?? null,
      daysUntilRetest: p.retest_date
        ? getPlanTimeline(p.created_at as string, p.retest_date as string).daysUntilRetest
        : null,
    });
  }

  const planIds = Array.from(planByUser.values(), (p) => p.id);
  if (planIds.length === 0) return summary;

  // 3. This week's sessions for those plans, in one query.
  const weekStart = startOfWeekUTC().toISOString();
  const todayStart = startOfTodayUTC().toISOString();
  const { data: sessions, error: sessionsError } = await admin
    .from("drill_sessions")
    .select("plan_id, drill_id, completed_at")
    .in("plan_id", planIds)
    .gte("completed_at", weekStart);
  if (sessionsError) throw sessionsError;

  const loggedThisWeekByPlan = new Map<string, LoggedDrill[]>();
  const loggedTodayPlans = new Set<string>();
  for (const s of sessions ?? []) {
    const planId = s.plan_id as string;
    const list = loggedThisWeekByPlan.get(planId) ?? [];
    list.push({
      planId,
      drillId: s.drill_id as string,
      completedAt: s.completed_at as string,
    });
    loggedThisWeekByPlan.set(planId, list);
    if ((s.completed_at as string) >= todayStart) loggedTodayPlans.add(planId);
  }

  // 4. Decide + send per user.
  for (const user of users) {
    const plan = planByUser.get(user.id);
    if (!plan || plan.status === "completed" || plan.status === "abandoned") {
      summary.skipped++;
      continue;
    }

    // An account whose session count can't be read gets no email: a sent
    // sentence can't be taken back the way a start button's refusal can.
    if (typeof user.sessions_completed !== "number") {
      summary.skipped++;
      continue;
    }
    const access = sessionAccessFrom(user.subscription_status === "active", user.sessions_completed);

    // Session reminders stop after the re-test date. On the date itself, one
    // email is enough. This reads the toggle, not whether the re-test email went
    // out, so a rerun of the cron later that day doesn't send this one instead.
    // The re-test email goes only to a subscriber (`findRetestReminders`). A
    // player without one gets nothing on or after the date at all: that rule
    // is in `sessionReminderFor`, below.
    const days = plan.daysUntilRetest;
    const retestEmailToday = days === 0 && user.retest_reminder_enabled && access.subscribed;
    if (days !== null && (days < 0 || retestEmailToday)) {
      summary.skipped++;
      continue;
    }

    const planDrills = plan.drillIds
      .map((id) => findDrillById(id))
      .filter((d): d is NonNullable<typeof d> => Boolean(d));
    if (planDrills.length === 0) {
      summary.skipped++;
      continue;
    }

    // Already practiced today — no nudge needed.
    if (loggedTodayPlans.has(plan.id)) {
      summary.skipped++;
      continue;
    }

    // Sessions still owed this week; none left means no nudge.
    const done = countSessions(
      loggedThisWeekByPlan.get(plan.id) ?? [],
      planDrills.length
    );
    // And none the account can start means no nudge either.
    // A player on the free allowance hears from us on days 1, 3 and 7 after
    // they signed up, and not again.
    const daysSinceSignup = typeof user.created_at === "string" ? utcDaysBetween(user.created_at) : null;
    const reminder = sessionReminderFor(access, SESSIONS_PER_WEEK - done, daysSinceSignup, days);
    if (reminder.kind === "none") {
      summary.skipped++;
      continue;
    }

    if (dryRun) {
      summary.wouldSend++;
      if (reminder.kind === "free") summary.wouldSendFree++;
      continue;
    }

    try {
      // A solo version can have its own name, so the email names the drills
      // the player was actually given. Durations are the same either way.
      const prescribed = await loadPlanDrills(admin, {
        drill_ids: plan.drillIds,
        diagnosis_id: plan.diagnosisId,
      });
      const links = unsubscribeLinks(user.id, "drill");
      const session = {
        shape: sessionShape(planDrills),
        drillList: prescribed.map((d) => `${d.name} (${d.duration})`).join(", "),
        unsubscribeUrl: links.page,
      };
      await sendReminder(
        user.email as string,
        reminder.kind === "free"
          ? renderFreeSessionReminder(session)
          : renderDrillReminder({ sessionsLeft: reminder.sessionsLeft, ...session }),
        links.oneClick,
        // A second cron run that day sends nothing: each kind of reminder
        // has one key per account per day, and Resend drops a repeated key
        // for 24 hours. (If the email's content changed between the runs,
        // Resend refuses the repeat and it is counted in `errors`; no
        // second email either way.)
        sessionReminderKey(user.id as string, reminder, daysSinceSignup)
      );
      summary.sent++;
    } catch (err) {
      console.error(`drill reminder failed for ${user.id}`, err);
      summary.errors++;
    }
  }

  return summary;
}
