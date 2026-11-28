import Link from "next/link";
import { redirect } from "next/navigation";

import {
  GuidedSession,
  SessionCompleteScreen,
  type NextStep,
} from "@/components/session/GuidedSession";
import { toGuidedDrill } from "@/lib/drill-lookup";
import { loadPlanDrills } from "@/lib/plan-drills";
import {
  getScoredSessionsByDrill,
  getSittingLog,
  getWeeklyProgress,
  loggedThisUtcDay,
} from "@/lib/drill-sessions";
import { getPlanTimeline } from "@/lib/plan-timeline";
import { paywallHref } from "@/components/session/SessionGate";
import { getSessionAccess, recapGate } from "@/lib/session-gate";
import { lastTimeBefore, type RecapRow } from "@/lib/session-recap";
import { createClient } from "@/lib/supabase/server";
import { weekContext } from "@/lib/week-status";

/**
 * Guided session flow (drill page → timer → log → confirmation).
 *
 * Lives outside the (app) route group deliberately: this is a focused,
 * one-way flow, so it gets no tab bar — same reasoning as /settings.
 *
 * A session is every drill on the plan, same sitting (`session-plan.ts`), so
 * this route runs them all, in plan order, one page → timer → log loop per
 * drill. Drills already logged in the current sitting are skipped, so leaving
 * halfway and coming back resumes the session rather than restarting it. A
 * session always starts at the first drill not yet logged in the sitting:
 * there is no way to start at a later one.
 *
 * What this route shows, in order:
 *   1. the sitting is complete → its recap, for anyone. For a player with
 *      no subscription who has used the free allowance, the recap is the
 *      hard gate (`recapGate`);
 *   2. a drill is still to log, and a new log would be refused (no
 *      subscription and no free sessions left, `getSessionAccess`) → the
 *      paywall. A sitting already started gives no right to finish it;
 *   3. the week's sessions are done and nothing is half done → the
 *      "done for the week" page;
 *   4. otherwise → the guided flow.
 *
 * The redirect in 2 is for the player. What actually refuses the save is
 * `log_drill_session`, whatever this page showed.
 */
export default async function SessionPage() {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect("/login?next=/session");
  }

  const { data: plan } = await supabase
    .from("plans")
    .select("id, drill_ids, diagnosis_id, retest_date, created_at")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!plan) {
    redirect("/home");
  }

  // As prescribed: the solo version for a player without a partner. The drill
  // page, the timer cue and the log question all come from this.
  const planDrills = await loadPlanDrills(supabase, plan);

  // The recap's inputs come with the page so the screen is ready the moment
  // the last drill is logged: the sitting's numbers (a session resumed after
  // leaving halfway has drill 1 from an earlier visit) and each drill's last
  // number from before this sitting.
  const [sitting, weekly, scored, access] = await Promise.all([
    getSittingLog(supabase, plan.id),
    getWeeklyProgress(supabase, plan.id, planDrills.length),
    getScoredSessionsByDrill(
      supabase,
      planDrills.map((d) => d.id)
    ),
    getSessionAccess(supabase, user.id),
  ]);
  const todayLog = sitting.log;
  const completedToday = new Set(todayLog.map((e) => e.drillId));
  // "Last time" is the newest number from before this sitting began; with no
  // sitting yet, from before now.
  const sittingStart = sitting.startedAt ? new Date(sitting.startedAt) : new Date();
  const recap: RecapRow[] = planDrills.map((d) => ({
    id: d.id,
    name: d.name,
    result: todayLog.find((e) => e.drillId === d.id)?.result ?? null,
    target: d.practiceTarget,
    lastTime: lastTimeBefore(scored.get(d.id) ?? [], sittingStart),
  }));
  const next = nextStep(plan, loggedThisUtcDay(todayLog));

  const remaining = planDrills.filter((d) => !completedToday.has(d.id));
  const weekComplete = weekly.total > 0 && weekly.completed >= weekly.total;
  const startedToday = remaining.length < planDrills.length;

  // 1. Today's session is finished: the same screen the guided flow ends on,
  // so the re-render Next makes after the last log lands on identical content.
  if (remaining.length === 0 && planDrills.length > 0) {
    return (
      <main className="mx-auto flex min-h-app w-full max-w-md flex-col gap-6 bg-background px-6 py-8 text-ink">
        <SessionCompleteScreen
          weekly={weekly}
          recap={recap}
          next={next}
          gate={recapGate(access)}
          subscribed={!access.known || access.subscribed}
        />
      </main>
    );
  }

  // 2. A drill is left to log and the save would be refused: the paywall,
  // which returns to the plan. Before the "done for the week" page, which
  // would otherwise tell a player past the allowance to rest until Monday.
  if (remaining.length > 0 && !access.canLog) {
    redirect(paywallHref("/plan"));
  }

  // 3. The week's target is met and nothing is half-done: a restrained
  // dead-end rather than a flow that would dedup into a no-op.
  if (remaining.length === 0 || (weekComplete && !startedToday)) {
    return (
      <main className="mx-auto flex min-h-app w-full max-w-md flex-col gap-6 bg-background px-6 py-8 text-ink">
        <div className="flex-1" />
        <div className="flex flex-col gap-3">
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-ink-3">
            Nothing due
          </p>
          <h1 className="font-display text-[28px] font-extrabold leading-[1.15] tracking-[-0.01em]">
            You&apos;re done for the week.
          </h1>
          <p className="text-[16px] leading-[1.6] text-ink-2">
            All {weekly.total} sessions logged. Rest counts too.
          </p>
        </div>
        <div className="flex-1" />
        <Link
          href="/plan"
          className="flex h-[52px] w-full items-center justify-center rounded-lg bg-optic text-[15px] font-semibold text-optic-ink transition-colors hover:bg-optic-hover active:scale-[0.98]"
        >
          Back to my plan
        </Link>
      </main>
    );
  }

  return (
    <GuidedSession
      planId={plan.id as string}
      outline={planDrills.map((d) => ({
        id: d.id,
        name: d.name,
        duration: d.duration,
        doneToday: completedToday.has(d.id),
      }))}
      drills={remaining.map(toGuidedDrill)}
      fallbackWeekly={weekly}
      recap={recap}
      next={next}
      access={{
        subscribed: access.subscribed,
        sessionsCompleted: access.sessionsCompleted,
        known: access.known,
      }}
    />
  );
}

/**
 * What the recap can point to: the re-test once it is open; otherwise
 * another day this week, next Monday, or, in the plan's final week, the
 * re-test date. The recap chooses with its own weekly count (`recapSupportLine`).
 */
function nextStep(
  plan: { retest_date: string | null; created_at: string },
  loggedToday: boolean
): NextStep {
  const timeline = plan.retest_date ? getPlanTimeline(plan.created_at, plan.retest_date) : null;
  const retestOpen = timeline !== null && timeline.daysUntilRetest <= 0;
  return { retestOpen, week: weekContext(plan.retest_date), loggedToday };
}
