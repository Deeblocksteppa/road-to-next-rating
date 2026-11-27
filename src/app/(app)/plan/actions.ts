"use server";

import { revalidatePath } from "next/cache";

import { createClient } from "@/lib/supabase/server";
import { getWeeklyProgress } from "@/lib/drill-sessions";
import { recordDrillSession, type LogGuidedResult } from "@/lib/session-log";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/*
 * There is deliberately no bare "mark done" action here any more. The Plan
 * tab used to log a drill on one tap, writing the same drill_sessions row the
 * guided session writes after a timed drill and a scored result — so a casual
 * tap produced a performance record indistinguishable from a real one. The
 * guided session is the only logging path.
 */

/**
 * Log a guided session: one drill_sessions row for the drill, plus
 * the number the user recorded (e.g. 6 of 10 drops landed). The save, its
 * ownership check, the per-day dedup and the free-allowance gate are one
 * database function (`recordDrillSession`, `session-log.ts`); if the drill was
 * already logged today, the score is written onto that existing row.
 *
 * `resultValue` is clamped to 0–10 — the caller is a 0–10 tap grid, but this
 * is a server action and the input is untrusted. The user id is the verified
 * session's, never an argument.
 *
 * "logged" carries the week's session count *after* the write so the guided
 * flow's confirmation screen can show a real "1 of 2 this week" without a
 * round trip back to the server. A session only counts once every drill on the
 * plan is logged for the day, so this number moves on the last drill, not on
 * each one. Every other status wrote nothing.
 */
export async function logGuidedSession(
  planId: string,
  drillId: string,
  resultValue: number
): Promise<LogGuidedResult> {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { status: "signed_out" };

  // A plan id that isn't a uuid can't be anyone's plan; refuse it here rather
  // than let the database raise on the cast.
  if (typeof planId !== "string" || !UUID.test(planId) || typeof drillId !== "string") {
    return { status: "refused" };
  }
  if (typeof resultValue !== "number" || !Number.isFinite(resultValue)) return { status: "refused" };
  const score = Math.min(10, Math.max(0, Math.round(resultValue)));

  const outcome = await recordDrillSession(user.id, planId, drillId, score);
  if (outcome.status === "refused") {
    return outcome.reason === "needs_subscription" ? { status: "needs_subscription" } : { status: "refused" };
  }

  revalidatePath("/plan");
  revalidatePath("/home");

  // Drills per session = the plan's prescribed drill count.
  const { data: plan } = await supabase
    .from("plans")
    .select("drill_ids")
    .eq("id", planId)
    .maybeSingle();
  const drillsPerSession = ((plan?.drill_ids as string[] | null) ?? []).length;

  return {
    status: "logged",
    weekly: await getWeeklyProgress(supabase, planId, drillsPerSession),
    sessionsCompleted: outcome.sessionsCompleted,
  };
}
