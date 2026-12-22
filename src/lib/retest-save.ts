import type { SupabaseClient } from "@supabase/supabase-js";

import { diagnose, scoreSkills } from "@/lib/engine";
import { QUESTIONS } from "@/lib/questions";
import { generateRoadmap } from "@/lib/roadmap";
import { PLAN_WEEKS } from "@/lib/session-plan";
import { createAdminClient } from "@/lib/supabase/admin";
import type { AnswerMap } from "@/lib/types";

// Nothing enforces "server only" at build time (the `server-only` package is
// not a dependency), so fail loudly if this module is ever loaded in a browser.
if (typeof window !== "undefined") {
  throw new Error("retest-save.ts is server only.");
}

/**
 * Saving a re-test. Server only: this file holds the service-role client, so
 * it is imported by the server action (`submitRetest`) and by nothing a client
 * component imports.
 *
 * The write is one call to the Postgres function `save_retest`
 * (`supabase/migrations/20261221120000_save_retest.sql`). In a single
 * transaction it checks that the player's newest plan has reached its
 * retest_date and that they have a subscription, writes the assessment, the
 * diagnosis and the new plan (`source_plan_id` is the plan the re-test was
 * taken against, unique), and retires the older plans.
 *
 * The engine runs here and its output is passed in, so the function is
 * executable by the service role only, and `userId` must come from
 * `supabase.auth.getUser()` on the server, never from the request.
 */

/**
 * Longest free-text answer accepted, in characters. Far past anything typed:
 * the fields have no limit of their own, and a refusal costs the player all
 * twelve answers.
 */
const MAX_TEXT_ANSWER = 20_000;

/**
 * The answers as the browser sent them, checked: exactly the assessment's
 * questions (`questions.ts`), each with one of its option ids or, for a text
 * question, a string (empty only where the question is optional). Anything
 * else throws. Returns a new object holding those answers and nothing more.
 * `Assessment` always sends all of them, with "" for a skipped one.
 */
export function parseRetestAnswers(input: unknown): AnswerMap {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new Error("saveRetest: the answers are not an object");
  }
  const given = input as Record<string, unknown>;
  if (Object.keys(given).length !== QUESTIONS.length) {
    throw new Error("saveRetest: the answers don't match the questions");
  }

  const answers: AnswerMap = {};
  for (const question of QUESTIONS) {
    const value = Object.prototype.hasOwnProperty.call(given, question.id) ? given[question.id] : undefined;
    const allowed =
      typeof value === "string" &&
      (question.options
        ? question.options.some((option) => option.id === value)
        : value.length <= MAX_TEXT_ANSWER && (!question.required || value.trim() !== ""));
    if (!allowed) throw new Error(`saveRetest: no allowed answer for "${question.id}"`);
    answers[question.id] = value;
  }
  return answers;
}

export type RetestSaveOutcome =
  /** The re-test's result: this submit's, or the earlier one's if it was already saved. */
  | { diagnosisId: string }
  /** No active subscription. Nothing was written. */
  | { needsSubscription: true };

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** The function's jsonb, checked: an unexpected shape throws, it is never read as a save. */
export function parseRetestOutcome(data: unknown): RetestSaveOutcome {
  const row = (data ?? {}) as Record<string, unknown>;
  if (
    (row.status === "saved" || row.status === "already_saved") &&
    row.reason === null &&
    typeof row.diagnosis_id === "string" &&
    UUID.test(row.diagnosis_id)
  ) {
    return { diagnosisId: row.diagnosis_id };
  }
  if (row.status === "refused" && row.reason === "needs_subscription") {
    return { needsSubscription: true };
  }
  if (row.status === "refused" && row.reason === "not_open") {
    throw new Error("Your re-test isn't open yet.");
  }
  if (row.status === "refused" && row.reason === "no_profile") {
    throw new Error("save_retest found no profile for the signed-in user");
  }
  throw new Error(`save_retest returned an unexpected result: ${JSON.stringify(data)}`);
}

/**
 * Save a re-test for `userId`, or return the result already saved for it. One
 * re-test per plan: while the player's newest plan is one a re-test made and
 * its date hasn't come, any further submit gets that re-test's result and
 * writes nothing.
 *
 * Throws on answers that aren't the assessment's, a re-test that isn't open, a
 * missing profile, an answer from the function it doesn't know, and any
 * database error. The function is one transaction, so nothing is left half
 * written, and if only its reply was lost, trying again returns the saved
 * result.
 */
export async function saveRetest(
  userId: string,
  input: unknown,
  admin: SupabaseClient = createAdminClient()
): Promise<RetestSaveOutcome> {
  const answers = parseRetestAnswers(input);
  const diagnosis = diagnose(answers);
  const roadmap = generateRoadmap(diagnosis, answers);

  // Every argument is sent, null when empty: an undefined one is dropped from
  // the request, and the database then finds no function with those arguments.
  const { data, error } = await admin.rpc("save_retest", {
    p_user_id: userId,
    p_answers: answers,
    p_band: answers["rating"] ?? null,
    p_bottleneck: diagnosis.bottleneck,
    p_runners_up: diagnosis.runnersUp,
    p_root_cause: diagnosis.rootCause,
    p_story_id: diagnosis.storyId,
    p_readiness: diagnosis.readiness,
    p_skill_scores: scoreSkills(answers),
    p_drill_ids: roadmap.weeklyDrills.map((drill) => drill.id),
    p_in_game_rule: roadmap.inGameRule ?? null,
    p_retest_metric: roadmap.retestMetric ?? null,
    p_plan_days: PLAN_WEEKS * 7,
  });
  if (error) throw error;
  return parseRetestOutcome(data);
}
