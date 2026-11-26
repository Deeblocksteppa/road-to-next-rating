import type { SupabaseClient } from "@supabase/supabase-js";

import type { WeeklyProgress } from "@/lib/drill-sessions";
import { DRILLS_PER_SESSION, FREE_SESSIONS } from "@/lib/session-plan";
import { createAdminClient } from "@/lib/supabase/admin";

// Nothing enforces "server only" at build time (the `server-only` package is
// not a dependency), so fail loudly if this module is ever loaded in a browser.
if (typeof window !== "undefined") {
  throw new Error("session-log.ts is server only.");
}

/**
 * Saving a logged drill. Server only: this file holds the service-role client,
 * so it is imported by the server action and by nothing a client component
 * imports (`drill-sessions.ts` is reachable from client components through
 * `week-status.ts`, which is why the write no longer lives there).
 *
 * The write is one call to the Postgres function `log_drill_session`
 * (`supabase/migrations/20261126120000_session_counter.sql`). In a single
 * transaction it checks that the plan is the player's and the drill is on it,
 * decides whether the player may save a new row (a subscription, free sessions
 * left, or a sitting already started), writes the `drill_sessions` row, and
 * raises `profiles.sessions_completed` on the one insert that finishes a
 * session. Nothing else in the app writes `drill_sessions`.
 *
 * Its idea of "the current sitting" is `countSessions`'s (`session-plan.ts`):
 * the plan's latest group of logs, anchored on the group's first log. That is
 * stricter than `startOfSittingUTC`'s sliding window, which the screens still
 * use for "done today": a few hours after a finished session the window can
 * show one of its drills as not done, and the function will treat a log then
 * as the start of a new sitting.
 *
 * The function is executable by the service role only, because the free
 * allowance and the drills in a session are passed in: `FREE_SESSIONS` and
 * `DRILLS_PER_SESSION` stay constants in TypeScript, and a function the
 * player's own client could call would let them pass any number. So `userId` must come from `supabase.auth.getUser()` on the server,
 * never from the request.
 */

/** Why the function refused. Only `needs_subscription` is about paying. */
export type DrillLogRefusal = "needs_subscription" | "not_owner" | "not_on_plan" | "no_profile";

export type DrillLogOutcome =
  | {
      /**
       * `inserted`: a new row. `updated`: the drill was already logged, in this
       * sitting (which can have begun before midnight UTC) or earlier today;
       * a non-null score replaces that row's, and no session is started or finished.
       */
      status: "inserted" | "updated";
      /** This call's insert finished a session. */
      sessionCompleted: boolean;
      /** The account's counter after the call. */
      sessionsCompleted: number;
    }
  | { status: "refused"; reason: DrillLogRefusal };

/**
 * What `logGuidedSession` tells the guided flow. "logged" is only ever said
 * about a saved number; every other status wrote nothing.
 */
export type LogGuidedResult =
  | { status: "logged"; weekly: WeeklyProgress }
  | { status: "signed_out" }
  /** Past the free allowance with no subscription. The gate screen is built on this. */
  | { status: "needs_subscription" }
  /** Not this player's plan, not a drill on it, or not a number. */
  | { status: "refused" };

const REFUSALS: readonly DrillLogRefusal[] = ["needs_subscription", "not_owner", "not_on_plan", "no_profile"];

/** The function's jsonb, checked: an unexpected shape throws, it is never read as a save. */
export function parseDrillLogOutcome(data: unknown): DrillLogOutcome {
  const row = (data ?? {}) as Record<string, unknown>;
  if (row.status === "refused" && REFUSALS.includes(row.reason as DrillLogRefusal)) {
    return { status: "refused", reason: row.reason as DrillLogRefusal };
  }
  if (
    (row.status === "inserted" || row.status === "updated") &&
    typeof row.session_completed === "boolean" &&
    typeof row.sessions_completed === "number"
  ) {
    return {
      status: row.status,
      sessionCompleted: row.session_completed,
      sessionsCompleted: row.sessions_completed,
    };
  }
  throw new Error(`log_drill_session returned an unexpected result: ${JSON.stringify(data)}`);
}

/**
 * Save one drill of today's session, deduped per (plan, drill, UTC day).
 *
 * `resultValue` is the guided-session score. When the drill is already logged
 * in this sitting or today, a non-null score is written onto that row and a
 * null one never clears it.
 * The function clamps the score to 0–10 as well.
 *
 * Throws on any database error (nothing was written: the function is one
 * transaction). A refusal is returned, not thrown.
 */
export async function recordDrillSession(
  userId: string,
  planId: string,
  drillId: string,
  resultValue?: number | null,
  admin: SupabaseClient = createAdminClient()
): Promise<DrillLogOutcome> {
  const { data, error } = await admin.rpc("log_drill_session", {
    p_user_id: userId,
    p_plan_id: planId,
    p_drill_id: drillId,
    p_result: resultValue ?? null,
    p_free_sessions: FREE_SESSIONS,
    p_drills_per_session: DRILLS_PER_SESSION,
  });
  if (error) throw error;
  return parseDrillLogOutcome(data);
}
