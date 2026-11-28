import type { SupabaseClient } from "@supabase/supabase-js";

import { getPlanTimeline } from "@/lib/plan-timeline";

/**
 * The player's current plan, when its re-test is open: the same plan (newest
 * by created_at) and the same day count Home, Plan and Progress use to show
 * it. Returns it (id and created_at), or null when closed. No plan, or a plan
 * with no retest_date, is closed.
 *
 * The /retest page redirects on this and `submitRetest` refuses on it, so an
 * early re-test can't be taken by typing the URL or calling the action. The
 * plan is the re-test's source (`plans.source_plan_id` on the plan it
 * creates).
 */
export async function openRetestPlan(
  supabase: SupabaseClient,
  userId: string
): Promise<{ id: string; created_at: string } | null> {
  const { data: plan, error } = await supabase
    .from("plans")
    .select("id, retest_date, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (!plan?.retest_date || !plan.created_at) return null;
  return getPlanTimeline(plan.created_at, plan.retest_date).daysUntilRetest <= 0
    ? { id: plan.id, created_at: plan.created_at }
    : null;
}

/**
 * Whether the player has finished a re-test: they own a plan a re-test made
 * (`source_plan_id` set). `saveRetest` writes that plan last, so a re-test
 * counts once it is complete, never while open or half saved. Counting
 * diagnoses doesn't work: a signed-in retake on /start adds one with no
 * re-test.
 *
 * Decides which state Progress shows (Day One before a re-test, history
 * after) and whether the paywall may pitch on a re-test result. Presentation
 * only, never an entitlement: the plan row is writable by the player. Settings
 * offers the subscription from the first day and no longer asks. Server only. Throws on error rather than guessing either way,
 * including on a database without migration 20261029120000 (no
 * `source_plan_id`), which `saveRetest` tolerates but this can't answer.
 */
export async function hasCompletedRetest(supabase: SupabaseClient, userId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from("plans")
    .select("id")
    .eq("user_id", userId)
    .not("source_plan_id", "is", null)
    .limit(1);
  if (error) throw error;
  return (data?.length ?? 0) > 0;
}

/**
 * Whether a diagnosis is a re-test's result: the player owns a plan made for
 * it by a re-test (`source_plan_id` set; `saveRetest` writes that plan with
 * the diagnosis). A signed-in retake of the assessment makes a diagnosis and
 * a plan too, but its plan has no source.
 *
 * Used to keep a retake from being read as a re-test result by a player
 * without a subscription (`loadRetestView`). Not an entitlement: a plan row
 * and its `source_plan_id` can be written by the player's own client through
 * the API, so this stops the typed URL, not a forged row. Closing that needs
 * a column only the server can write (`docs/STATUS.md`, backlog). Throws on a
 * failed read.
 */
export async function isRetestResult(
  supabase: SupabaseClient,
  userId: string,
  diagnosisId: string
): Promise<boolean> {
  const { data, error } = await supabase
    .from("plans")
    .select("id")
    .eq("user_id", userId)
    .eq("diagnosis_id", diagnosisId)
    .not("source_plan_id", "is", null)
    .limit(1);
  if (error) throw error;
  return (data?.length ?? 0) > 0;
}

/**
 * The diagnosis of the player's newest re-test: the newest plan a re-test
 * made. Null when they have none. For the paywall's headline from Progress,
 * so it follows a re-test's direction and never a later retake's.
 */
export async function latestRetestDiagnosisId(supabase: SupabaseClient, userId: string): Promise<string | null> {
  const { data, error } = await supabase
    .from("plans")
    .select("diagnosis_id")
    .eq("user_id", userId)
    .not("source_plan_id", "is", null)
    .not("diagnosis_id", "is", null)
    .order("created_at", { ascending: false })
    .limit(1);
  if (error) throw error;
  return (data?.[0]?.diagnosis_id as string | undefined) ?? null;
}

/**
 * Whether the account has an active subscription
 * (`profiles.subscription_status`, written only by the server). The re-test
 * needs one: `saveRetest` refuses without it and `/retest` redirects to the
 * paywall. Throws on a failed read, so the page or the action errors: a
 * guessed "no" would turn away a paying player, and a guessed "yes" in
 * `saveRetest` would save a re-test nothing else refuses.
 */
export async function hasActiveSubscription(supabase: SupabaseClient, userId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from("profiles")
    .select("subscription_status")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw error;
  return data?.subscription_status === "active";
}

/** What `saveRetest` throws for a player without a subscription. */
export const RETEST_NEEDS_SUBSCRIPTION = "The re-test is part of the Full program.";

export async function isRetestOpen(supabase: SupabaseClient, userId: string): Promise<boolean> {
  return (await openRetestPlan(supabase, userId)) !== null;
}
