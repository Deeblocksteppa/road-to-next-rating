/**
 * Checks for `retest-save.ts` with a stubbed client: what is sent to
 * `save_retest`, how each of its answers is read, and which answers from the
 * browser are accepted. No database.
 *
 *   npx tsx src/lib/retest-save.test.ts
 *
 * Exits non-zero if any check fails.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";

import type { SupabaseClient } from "@supabase/supabase-js";

import { diagnose, scoreSkills } from "./engine";
import { QUESTIONS } from "./questions";
import { openRetestPlan } from "./retest-gate";
import { parseRetestAnswers, parseRetestOutcome, saveRetest } from "./retest-save";
import { generateRoadmap } from "./roadmap";
import { PLAN_WEEKS } from "./session-plan";

let pass = 0;
let fail = 0;

function eq(name: string, got: unknown, want: unknown) {
  if (isDeepStrictEqual(got, want)) {
    pass++;
    return;
  }
  fail++;
  console.error(`FAIL ${name}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
}

const USER = "11111111-1111-4111-8111-111111111111";
const RESULT = "22222222-2222-4222-8222-222222222222";

/** What `Assessment` sends: every question, the optional one left blank. */
const ANSWERS: Record<string, string> = {
  rating: "3.5 DUPR",
  plateau_duration: "c",
  play_frequency: "3x a week, 2 hours each",
  open_play_ratio: "b",
  drilling_quality: "c",
  partner_access: "b",
  net_hold: "c",
  third_shot: "c",
  transition_reset: "b",
  net_defense: "b",
  dink_patience: "a",
  lose_reason: "",
};

type Call = { fn: string; args: Record<string, unknown> };

/** A client whose one `rpc` answers with `reply` and records the call. */
function stub(reply: { data?: unknown; error?: unknown }) {
  const calls: Call[] = [];
  const client = {
    rpc: (fn: string, args: Record<string, unknown>) => {
      calls.push({ fn, args });
      return Promise.resolve({ data: reply.data ?? null, error: reply.error ?? null });
    },
  };
  return { calls, client: client as unknown as SupabaseClient };
}

/** The message (or whatever was thrown), or "no error". */
async function thrown(run: () => unknown): Promise<unknown> {
  try {
    await run();
    return "no error";
  } catch (error) {
    return error instanceof Error ? error.message : error;
  }
}

const reply = (status: string, reason: string | null, diagnosis_id: string | null) => ({
  data: { status, reason, diagnosis_id },
});

async function main() {
  // --- What is sent ---------------------------------------------------------
  {
    const { calls, client } = stub(reply("saved", null, RESULT));
    eq("saved: the new result", await saveRetest(USER, ANSWERS, client), { diagnosisId: RESULT });
    const diagnosis = diagnose(ANSWERS);
    const roadmap = generateRoadmap(diagnosis, ANSWERS);
    eq("one call, with the engine's output", calls, [
      {
        fn: "save_retest",
        args: {
          p_user_id: USER,
          p_answers: ANSWERS,
          p_band: "3.5 DUPR",
          p_bottleneck: diagnosis.bottleneck,
          p_runners_up: diagnosis.runnersUp,
          p_root_cause: diagnosis.rootCause,
          p_story_id: diagnosis.storyId,
          p_readiness: diagnosis.readiness,
          p_skill_scores: scoreSkills(ANSWERS),
          p_drill_ids: roadmap.weeklyDrills.map((d) => d.id),
          p_in_game_rule: roadmap.inGameRule,
          p_retest_metric: roadmap.retestMetric,
          p_plan_days: PLAN_WEEKS * 7,
        },
      },
    ]);
  }
  {
    // The arguments are the function's, by name, and none is undefined, for
    // every option of every question.
    const sql = readFileSync(
      join(__dirname, "../../supabase/migrations/20261221120000_save_retest.sql"),
      "utf8"
    );
    const signature = sql.slice(sql.indexOf("function public.save_retest("), sql.indexOf("returns jsonb"));
    const names = Array.from(signature.matchAll(/^\s+(p_\w+)\s/gm), (m) => m[1]).sort();
    eq("the migration's signature was read", names.length, 13);
    for (const question of QUESTIONS) {
      for (const value of question.options?.map((o) => o.id) ?? ["some text"]) {
        const { calls, client } = stub(reply("saved", null, RESULT));
        await saveRetest(USER, { ...ANSWERS, [question.id]: value }, client);
        const args = calls[0].args;
        eq(`${question.id}=${value}: every argument sent`, Object.keys(args).sort(), names);
        eq(`${question.id}=${value}: none undefined`, Object.values(args).includes(undefined), false);
      }
    }
  }

  // --- Each answer from the function ---------------------------------------
  const outcome = (data: unknown) => {
    const { client } = stub({ data });
    return thrown(async () => {
      throw await saveRetest(USER, ANSWERS, client);
    });
  };
  const row = (status: unknown, reason: unknown, diagnosis_id: unknown) => ({ status, reason, diagnosis_id });

  eq("already_saved: the earlier result", await outcome(row("already_saved", null, RESULT)), {
    diagnosisId: RESULT,
  });
  eq("needs_subscription", await outcome(row("refused", "needs_subscription", null)), {
    needsSubscription: true,
  });
  eq("not_open", await outcome(row("refused", "not_open", null)), "Your re-test isn't open yet.");
  eq(
    "no_profile throws",
    await outcome(row("refused", "no_profile", null)),
    "save_retest found no profile for the signed-in user"
  );

  const unexpected: [string, unknown][] = [
    ["null", null],
    ["a string", "saved"],
    ["an empty object", {}],
    ["a list", [row("saved", null, RESULT)]],
    ["an unknown status", row("done", null, RESULT)],
    ["saved with no id", row("saved", null, null)],
    ["already_saved with no id", row("already_saved", null, null)],
    ["saved with an id that isn't a uuid", row("saved", null, "42")],
    ["saved with a number for an id", row("saved", null, 42)],
    ["saved with a reason", row("saved", "not_open", RESULT)],
    ["saved with the reason missing", { status: "saved", diagnosis_id: RESULT }],
    ["saved with a refusal's reason", row("saved", "needs_subscription", null)],
    ["refused with no reason", row("refused", null, null)],
    ["refused with an unknown reason", row("refused", "busy", null)],
    ["a refusal's reason as the status", row("needs_subscription", null, null)],
  ];
  for (const [name, data] of unexpected) {
    const message = await thrown(() => parseRetestOutcome(data));
    eq(
      `unexpected (${name}) throws`,
      String(message).startsWith("save_retest returned an unexpected result:"),
      true
    );
  }

  {
    const dbError = { code: "PGRST202", message: "no such function" };
    const { client } = stub({ data: row("saved", null, RESULT), error: dbError });
    eq("a database error is thrown, whatever else came back", await thrown(() => saveRetest(USER, ANSWERS, client)), dbError);
  }

  // --- The answers ----------------------------------------------------------
  eq("the assessment's answers pass unchanged", parseRetestAnswers(ANSWERS), ANSWERS);
  eq("in a new object", parseRetestAnswers(ANSWERS) !== ANSWERS, true);
  eq("spaces around it included", parseRetestAnswers({ ...ANSWERS, rating: " 3.5 " }).rating, " 3.5 ");
  const words = "Lost focus.\n“Late” dinks, 11–9 🏓";
  eq("free text is kept as typed", parseRetestAnswers({ ...ANSWERS, lose_reason: words }).lose_reason, words);
  eq(
    "free text up to the limit",
    parseRetestAnswers({ ...ANSWERS, lose_reason: "x".repeat(20_000) }).lose_reason.length,
    20_000
  );

  const without = (key: string) => Object.fromEntries(Object.entries(ANSWERS).filter(([k]) => k !== key));
  const rejected: [string, unknown][] = [
    ["undefined", undefined],
    ["null", null],
    ["a string", "a"],
    ["a list", Object.values(ANSWERS)],
    ["a Map", new Map(Object.entries(ANSWERS))],
    ["an empty object", {}],
    ["one question too many", { ...ANSWERS, extra: "a" }],
    ["an unknown question in place of a known one", { ...without("lose_reason"), extra: "a" }],
    ["inherited answers", Object.create(ANSWERS)],
    ["an own __proto__ key", JSON.parse(`{"__proto__":"a",${JSON.stringify(without("lose_reason")).slice(1)}`)],
    ["text over the limit", { ...ANSWERS, lose_reason: "x".repeat(20_001) }],
  ];
  for (const question of QUESTIONS) {
    rejected.push([`${question.id} missing`, without(question.id)]);
    for (const [name, value] of [
      ["null", null],
      ["undefined", undefined],
      ["a number", 3],
      ["a list", ["a"]],
      ["an object", { id: "a" }],
    ] as const) {
      rejected.push([`${question.id} is ${name}`, { ...ANSWERS, [question.id]: value }]);
    }
    if (question.options) {
      for (const value of ["", "z", "A", " a", "ab", "toString"]) {
        rejected.push([`${question.id} is ${JSON.stringify(value)}`, { ...ANSWERS, [question.id]: value }]);
      }
    } else if (question.required) {
      for (const value of ["", "  \n"]) {
        rejected.push([`${question.id} is blank`, { ...ANSWERS, [question.id]: value }]);
      }
    }
  }
  for (const [name, input] of rejected) {
    const { calls, client } = stub(reply("saved", null, RESULT));
    const message = await thrown(() => saveRetest(USER, input, client));
    eq(`rejected (${name}): throws before any call`, [String(message).startsWith("saveRetest: "), calls.length], [true, 0]);
  }

  // --- The page's check picks the same plan as the function ------------------
  {
    const order: [string, boolean | undefined][] = [];
    const query = {
      select: () => query,
      eq: () => query,
      order: (column: string, options?: { ascending?: boolean }) => {
        order.push([column, options?.ascending]);
        return query;
      },
      limit: () => query,
      maybeSingle: () =>
        Promise.resolve({
          data: { id: RESULT, retest_date: "2026-01-22", created_at: "2026-01-01T00:00:00Z" },
          error: null,
        }),
    };
    const plan = await openRetestPlan({ from: () => query } as unknown as SupabaseClient, USER);
    eq("openRetestPlan: newest first, then by id", order, [["created_at", false], ["id", false]]);
    eq("openRetestPlan: the open plan", plan?.id, RESULT);
  }

  // --- Server only -----------------------------------------------------------
  {
    const file = require.resolve("./retest-save");
    delete require.cache[file];
    (globalThis as { window?: unknown }).window = {};
    eq("loading it in a browser throws", await thrown(() => import("./retest-save")), "retest-save.ts is server only.");
    delete (globalThis as { window?: unknown }).window;
  }

  console.log(`${pass}/${pass + fail} checks passed`);
  if (fail > 0) process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
