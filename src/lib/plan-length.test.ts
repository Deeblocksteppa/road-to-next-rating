/**
 * Checks that the plan's length in the database matches the app's. The
 * database sets a new plan's retest_date, and a migration can't read the
 * TypeScript constant, so it carries `PLAN_WEEKS * 7` as a number of days.
 *
 *   npx tsx src/lib/plan-length.test.ts
 *
 * Exits non-zero if any check fails. If `PLAN_WEEKS` changes, the database
 * needs a new migration with the new number; list that file here instead.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { diagnose } from "./engine";
import { generateRoadmap } from "./roadmap";
import { PLAN_WEEKS } from "./session-plan";

/** The migrations whose number of days must match `PLAN_WEEKS` today. */
const MIGRATIONS = [
  "20261221120000_save_retest.sql",
  "20261221130000_plans_server_writes.sql",
];

let pass = 0;
let fail = 0;
function eq(name: string, got: unknown, want: unknown) {
  if (JSON.stringify(got) === JSON.stringify(want)) {
    pass++;
  } else {
    fail++;
    console.log(`FAIL ${name}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
  }
}

/** A migration's SQL, without its comments. */
const migration = (file: string) =>
  readFileSync(join(__dirname, "../../supabase/migrations", file), "utf8").replace(/--.*$/gm, "");

for (const file of MIGRATIONS) {
  const sql = migration(file);
  // The days added to a date, as in `(now() at time zone 'utc')::date + 21`.
  const days = Array.from(sql.matchAll(/::date\s*\+\s*(\d+)/g), (m) => Number(m[1]));
  eq(`${file}: carries the plan's length`, days.length > 0, true);
  eq(`${file}: PLAN_WEEKS * 7 days, everywhere`, days.filter((n) => n !== PLAN_WEEKS * 7), []);
}

// The two column defaults `savePlan` (`persistence.ts`) relies on.
const defaults = migration("20261221120000_save_retest.sql");
eq(
  "a new plan's date has a default",
  /alter column retest_date\s+set default \(\(now\(\) at time zone 'utc'\)::date \+ \d+\)/.test(defaults),
  true
);
eq("a new plan's status has a default", /alter column status\s+set default 'active'/.test(defaults), true);

// What the player is told ("In 3 weeks") is the same length.
eq("the roadmap's weeks", generateRoadmap(diagnose({}), {}).weeksTarget, PLAN_WEEKS);

console.log(`${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
