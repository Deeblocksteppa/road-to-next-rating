import type { Drill } from "@/lib/drills";

/**
 * What a "session" is — the one definition every surface reads from.
 *
 *   A session is one visit to the court (or the wall) in which the player does
 *   EVERY drill on their plan, back to back. The plan asks for
 *   `SESSIONS_PER_WEEK` of them. A session counts once all of its drills are
 *   logged in one sitting — the same UTC day, or within `SESSION_WINDOW_MS`
 *   of each other when an evening runs across midnight UTC. One drill on
 *   Monday and the other on Wednesday is two unfinished sessions, not one
 *   finished one.
 *
 * This replaced an accidental definition. The data model stores one
 * `drill_sessions` row per drill per day, and the weekly counter used to count
 * *distinct drills logged this week* out of *drills on the plan* — so with two
 * drills, "2 sessions a week" secretly meant "each drill once". Meanwhile the
 * plan preview promised "2× a week · 15 min each" (one drill is 10), Home
 * offered "today's session · 25 min" (both drills summed) and then opened a
 * guided flow that ran only one of them, and the Plan tab marked both drills
 * "due today" beside "0/2 sessions". Someone booking a court or a partner
 * could not tell what they had agreed to.
 *
 * The table is unchanged: a row is still one drill on one day, which is what
 * the per-day unique index guarantees. A session is derived from the rows —
 * see `countSessions` — so nothing needed migrating.
 */
export const SESSIONS_PER_WEEK = 2;

/**
 * How many drills a plan puts in one session (`generateRoadmap` takes this
 * many). Also passed to `log_drill_session` as the most drills a session can
 * need: a plan row's `drill_ids` is writable by the player's own client, and
 * an id added there must not make a session impossible to finish and count.
 */
export const DRILLS_PER_SESSION = 2;

/** How long a plan runs, and so how many sessions it asks for in all. */
export const PLAN_WEEKS = 3;
export const PLAN_SESSIONS = PLAN_WEEKS * SESSIONS_PER_WEEK;

/**
 * How many whole sessions an account gets without a subscription, counted
 * across every plan it ever had (`profiles.sessions_completed`). The one
 * definition: `recordDrillSession` passes it to `log_drill_session`, which is
 * where it is enforced, and every screen or email that states the allowance
 * reads it from here (`freeSessionsPhrase`). Never type the number by hand.
 *
 * Changing it: the Terms name no number (§3 and §5 say "a limited number of
 * free guided sessions, shown in the app"). The Privacy Policy's reminders
 * sentence ("at most three session reminders") is true only while the
 * allowance is 1: above 1, re-read it and move the legal effective date
 * (`src/lib/legal.ts`). Above 1,
 * two states exist that the owner has not worded: the session reminder for a
 * partly used allowance (`sessionReminderFor`, "One session left this week",
 * which is daily and not held to `FREE_REMINDER_DAYS`, so Settings' "Up to
 * three reminders" would then be false)
 * and the recap with the re-test date reached and a free session left
 * (`SessionCompleteScreen`).
 */
export const FREE_SESSIONS = 1;

/*
 * The allowance in words. Every sentence that states it is built here, so a
 * change to `FREE_SESSIONS` changes the copy with it: singular at 1, a number
 * and the plural above it. The wording is the owner's (`audit/batch-e-plan.md`
 * §9, "Copy decisions"); the row numbers below are that table's.
 */

/** "first session" / "first 2 sessions"; with an adjective, "first guided session". */
export function freeSessionsNoun(n: number = FREE_SESSIONS, adjective = ""): string {
  const adj = adjective ? `${adjective} ` : "";
  return n === 1 ? `first ${adj}session` : `first ${n} ${adj}sessions`;
}

/**
 * The allowance as the subject of a sentence: "Your first session is" or
 * "Your first 2 sessions are". For "… ready" (row 32). Row 6, "… free.", was
 * the deal line on Home and the plan, removed 2026-11-30.
 */
export function freeSessionsPhrase(n: number = FREE_SESSIONS): string {
  return `Your ${freeSessionsNoun(n)} ${n === 1 ? "is" : "are"}`;
}

/**
 * Rows 1 and 2, where the start button was once the allowance is used: "Your
 * free session is done. The Full program is every session after it, and your
 * re-test."
 */
export function freeSessionsGateLine(n: number = FREE_SESSIONS): string {
  return n === 1
    ? "Your free session is done. The Full program is every session after it, and your re-test."
    : `Your ${n} free sessions are done. The Full program is every session after them, and your re-test.`;
}

/**
 * The same place on Home and the plan, for a player whose subscription has
 * ended (`subscriptionHasEnded`): they are past the free session, so "your
 * free session is done" is not what changed for them. The owner's wording
 * (design check, 2026-11-28).
 */
export const SUBSCRIPTION_ENDED_GATE_LINE =
  "Your subscription has ended. The Full program is every session, and your re-test.";

/**
 * The days after sign-up on which a player without a subscription, with the
 * free allowance untouched, is reminded to start. Day 0 is the day the
 * account was made (UTC days). Three reminders, then none.
 *
 * The Privacy Policy states the count in words ("at most three session
 * reminders after you sign up"), and names no window, because day 7 by UTC
 * days can land a little over seven days after sign-up. Changing how many
 * days are listed means re-reading that sentence and moving the legal
 * effective date (`src/lib/legal.ts`).
 */
export const FREE_REMINDER_DAYS: readonly number[] = [1, 3, 7];

/**
 * Settings, under "Session reminders", for a player without a subscription:
 * "Up to three reminders to start your first session." The count comes from
 * `FREE_REMINDER_DAYS` and the allowance from `FREE_SESSIONS`.
 */
export function freeRemindersLine(n: number = FREE_SESSIONS): string {
  const words = ["zero", "one", "two", "three", "four", "five", "six", "seven"];
  const count = FREE_REMINDER_DAYS.length;
  return `Up to ${words[count] ?? count} reminder${count === 1 ? "" : "s"} to start your ${freeSessionsNoun(n)}.`;
}

/** "first", "second" … "tenth", then "11th", "22nd". */
export function ordinalWord(n: number): string {
  const words = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];
  if (Number.isInteger(n) && n >= 1 && n <= words.length) return words[n - 1];
  const tens = n % 100;
  const suffix = tens >= 11 && tens <= 13 ? "th" : n % 10 === 1 ? "st" : n % 10 === 2 ? "nd" : n % 10 === 3 ? "rd" : "th";
  return `${n}${suffix}`;
}

/**
 * Row 3, the recap's headline for a player who has just used the allowance:
 * "Your first session is logged." The ordinal is the account's own session
 * count (`profiles.sessions_completed`), not `FREE_SESSIONS`.
 */
export function sessionLoggedLine(sessionsCompleted: number): string {
  return `Your ${ordinalWord(Math.max(1, sessionsCompleted))} session is logged.`;
}

/** Row 7, on the signed-out plan: "A free account keeps your plan and includes your first session." */
export function freeAccountLine(n: number = FREE_SESSIONS): string {
  return `A free account keeps your plan and includes your ${freeSessionsNoun(n)}.`;
}

/**
 * The allowance as a bare ordinal, for "after your first": "first" at 1,
 * "first 2" above it.
 */
export function freeSessionsOrdinal(n: number = FREE_SESSIONS): string {
  return n === 1 ? "first" : `first ${n}`;
}

/**
 * Rows 15 and 27, the first thing the Full program is: "Every guided session
 * after your first". The paywall adds ", with your numbers saved".
 */
export function paidSessionsItem(n: number = FREE_SESSIONS, tail = ""): string {
  return `Every guided session after your ${freeSessionsOrdinal(n)}${tail}`;
}

/**
 * Row 11, under Progress's "1 of 6" for a player without a subscription:
 * which of this plan's sessions need the Full program. "Sessions 2 to 6 are
 * part of the Full program." The first paid one is the session after those
 * done on this plan and those still free on the account, so a player who
 * used the free session on an earlier plan reads "Sessions 1 to 6". Null
 * when none of the plan's sessions are left to pay for.
 */
export function fullProgramSessionsLine(
  doneOnPlan: number,
  freeLeft: number,
  total: number = PLAN_SESSIONS
): string | null {
  const from = Math.max(0, Math.min(doneOnPlan, total)) + Math.max(0, freeLeft) + 1;
  if (from > total) return null;
  return from === total
    ? `Session ${total} is part of the Full program.`
    : `Sessions ${from} to ${total} are part of the Full program.`;
}

/**
 * Row 23, the landing's pricing body: "No card to start. You get the
 * diagnosis, the whole plan and one guided session free. The Full program is
 * every session after it, and the re-test."
 */
export function landingPricingBody(n: number = FREE_SESSIONS): string {
  const free = n === 1 ? "one guided session" : `${n} guided sessions`;
  return `No card to start. You get the diagnosis, the whole plan and ${free} free. The Full program is every session after ${n === 1 ? "it" : "them"}, and the re-test.`;
}

/**
 * The landing's pricing caption, first sentence: where the offer is made.
 * "Offered inside the app after your first session." (It replaced row 28 when
 * the plan's and Home's deal line went: the recap of the last free session is
 * now the first place the offer appears.)
 */
export function offeredAfterFreeLine(n: number = FREE_SESSIONS): string {
  return `Offered inside the app after your ${freeSessionsNoun(n)}.`;
}

/** The landing's paid card button: "Start with your free session". It goes to the assessment. */
export function startFreeSessionsLabel(n: number = FREE_SESSIONS): string {
  return n === 1 ? "Start with your free session" : `Start with your ${n} free sessions`;
}

/**
 * The plan's meta row for a player with the allowance untouched: FIRST
 * SESSION · Free ("First 2 sessions" above 1). The label is set in mono caps.
 */
export function freeSessionsRow(n: number = FREE_SESSIONS): { label: string; value: string } {
  const noun = freeSessionsNoun(n);
  return { label: noun.charAt(0).toUpperCase() + noun.slice(1), value: "Free" };
}

/** Row 22, the landing's pricing heading, second sentence: "So is your first session." */
export function soAreFreeSessionsLine(n: number = FREE_SESSIONS): string {
  return n === 1 ? "So is your first session." : `So are your ${freeSessionsNoun(n)}.`;
}

/** Row 25, the landing's free list: "Your first guided session, with your numbers saved (free account)". */
export function freeGuidedSessionsItem(n: number = FREE_SESSIONS): string {
  return `Your ${freeSessionsNoun(n, "guided")}, with your numbers saved (free account)`;
}

/** Row 32, the reminder's subject and opening words: "Your first session is ready". */
export function freeSessionsReadyPhrase(n: number = FREE_SESSIONS): string {
  return `${freeSessionsPhrase(n)} ready`;
}

/** Whole minutes from a drill's duration string ("15 min" → 15). */
function minutesOf(duration: string): number {
  const n = parseInt(duration, 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** Total minutes for a set of drills — a whole session, or what is left of one. */
export function sessionMinutes(drills: Pick<Drill, "duration">[]): number {
  return drills.reduce((sum, d) => sum + minutesOf(d.duration), 0);
}

/** "25 minutes, 2 drills" — the shape of one session, for any surface. */
export function sessionShape(drills: Pick<Drill, "duration">[]): string {
  const n = drills.length;
  return `${sessionMinutes(drills)} minutes, ${n} drill${n === 1 ? "" : "s"}`;
}

/** "2 sessions a week · 25 minutes, 2 drills each" — the whole commitment. */
export function weeklyCommitment(drills: Pick<Drill, "duration">[]): string {
  return `${SESSIONS_PER_WEEK} sessions a week · ${sessionShape(drills)} each`;
}

/** A logged drill, reduced to what session-counting needs. */
export interface LoggedDrill {
  planId: string | null;
  drillId: string;
  /** ISO timestamp. */
  completedAt: string;
}

/** UTC calendar day of a timestamp, "2026-09-19". */
export function utcDay(iso: string): string {
  return new Date(iso).toISOString().slice(0, 10);
}

/**
 * How long one sitting can run. The app's "day" is UTC — that is what the
 * per-day unique index is built on — and midnight UTC is 8pm Eastern, right in
 * the middle of an evening session. Without this, a player who logs the first
 * drill at 7:55pm and the second at 8:10pm would have done two halves of two
 * different days and been credited with nothing. Drills logged within this
 * window of the sitting's first drill belong to that sitting even if the UTC
 * date rolled over in between.
 */
export const SESSION_WINDOW_MS = 6 * 60 * 60 * 1000;

/**
 * Completed sessions in a set of logged drills.
 *
 * Per plan, in time order, logs are gathered into sittings: a log joins the
 * current sitting if it falls on the same UTC day as the sitting's first log,
 * or within `SESSION_WINDOW_MS` of it. A sitting is a session once it holds at
 * least `drillsPerSession` distinct drills. Grouping by plan keeps a re-test
 * day honest — the old plan's drills and the new plan's never add up to one
 * session between them.
 */
export function countSessions(rows: LoggedDrill[], drillsPerSession: number): number {
  if (drillsPerSession <= 0) return 0;

  const byPlan = new Map<string, LoggedDrill[]>();
  for (const row of rows) {
    const key = row.planId ?? "";
    const list = byPlan.get(key) ?? [];
    list.push(row);
    byPlan.set(key, list);
  }

  let sessions = 0;
  byPlan.forEach((list) => {
    const sorted = [...list].sort(
      (a, b) => new Date(a.completedAt).getTime() - new Date(b.completedAt).getTime()
    );
    let firstAt = 0;
    let firstDay = "";
    let drills = new Set<string>();
    const close = () => {
      if (drills.size >= drillsPerSession) sessions++;
    };
    for (const row of sorted) {
      const at = new Date(row.completedAt).getTime();
      const sameSitting =
        drills.size > 0 &&
        (utcDay(row.completedAt) === firstDay || at - firstAt <= SESSION_WINDOW_MS);
      if (!sameSitting) {
        close();
        firstAt = at;
        firstDay = utcDay(row.completedAt);
        drills = new Set<string>();
      }
      drills.add(row.drillId);
    }
    close();
  });
  return sessions;
}

/**
 * One plan's logs, grouped into sittings, oldest first. The same grouping
 * `countSessions` does, and the one `plan_sittings` does in the database
 * (`supabase/migrations/20261126120000_session_counter.sql`): a log joins the
 * sitting if it falls on the same UTC day as the sitting's FIRST log, or
 * within `SESSION_WINDOW_MS` of it; otherwise it starts the next one.
 *
 * Give it the logs of one plan only (it does not split by plan).
 */
export function groupSittings<T extends { completedAt: string }>(rows: T[]): T[][] {
  const sorted = [...rows].sort(
    (a, b) => new Date(a.completedAt).getTime() - new Date(b.completedAt).getTime()
  );
  const sittings: T[][] = [];
  let firstAt = 0;
  let firstDay = "";
  for (const row of sorted) {
    const at = new Date(row.completedAt).getTime();
    const current = sittings[sittings.length - 1];
    if (current && (utcDay(row.completedAt) === firstDay || at - firstAt <= SESSION_WINDOW_MS)) {
      current.push(row);
    } else {
      sittings.push([row]);
      firstAt = at;
      firstDay = utcDay(row.completedAt);
    }
  }
  return sittings;
}

/**
 * The sitting a log made right now would join: the plan's latest sitting, if
 * `now` is on the same UTC day as its first log or within `SESSION_WINDOW_MS`
 * of it. Empty when there is none, which means a log now starts a new sitting.
 *
 * This is what "done today" means on every screen, and it is what
 * `log_drill_session` uses, so the screens and the database agree on which
 * drills the current session already has. A window that slides with the clock
 * does not: a few hours after a finished session it shows one of its drills
 * as not done.
 */
/**
 * The logs that count as "done" right now, for a screen: the current sitting
 * (`currentSitting`), plus any log made earlier on the current UTC day that
 * belongs to an older sitting.
 *
 * The second part is the one-row-per-drill-per-UTC-day rule
 * (`drill_sessions_one_per_day`). A session that ran across midnight UTC
 * leaves its last drill's row on the new day; that evening the sitting is
 * over, but the drill can't be logged again today: `log_drill_session`
 * answers such a log as a score update of the morning's row (its step 5b).
 * Offering the drill would overwrite a number from yesterday's session and
 * never finish today's, so the screens treat it as done for today.
 */
export function doneForNow<T extends { completedAt: string }>(rows: T[], now: Date = new Date()): T[] {
  const sitting = currentSitting(rows, now);
  const today = utcDay(now.toISOString());
  // Any row dated today, even one stamped later than now (only a direct
  // write could make one): the database's check is the date, not the time.
  const elsewhereToday = rows.filter((r) => !sitting.includes(r) && utcDay(r.completedAt) === today);
  return [...elsewhereToday, ...sitting].sort(
    (a, b) => new Date(a.completedAt).getTime() - new Date(b.completedAt).getTime()
  );
}

export function currentSitting<T extends { completedAt: string }>(rows: T[], now: Date = new Date()): T[] {
  const sittings = groupSittings(rows.filter((r) => new Date(r.completedAt).getTime() <= now.getTime()));
  const latest = sittings[sittings.length - 1];
  if (!latest) return [];
  const first = new Date(latest[0].completedAt);
  const joins =
    utcDay(now.toISOString()) === utcDay(latest[0].completedAt) ||
    now.getTime() - first.getTime() <= SESSION_WINDOW_MS;
  return joins ? latest : [];
}
