import type { SupabaseClient } from "@supabase/supabase-js";

import { FREE_REMINDER_DAYS, FREE_SESSIONS } from "@/lib/session-plan";

/**
 * What a screen needs to know about the session gate.
 *
 * This is for display only. The gate itself is `log_drill_session`
 * (`session-log.ts`): it decides whether a drill log is saved, whatever a
 * screen showed. These answer the same question from the same two columns
 * (`profiles.subscription_status` and `profiles.sessions_completed`, both
 * writable only by the server), so that no screen offers a button the
 * database will refuse: a new drill log is saved for an account with an
 * active subscription, or with free sessions left, and for no one else.
 * There is no "finish the sitting you started" exception.
 */
export interface SessionAccess {
  /** An active subscription. */
  subscribed: boolean;
  /** Whole sessions finished on the account, across every plan. */
  sessionsCompleted: number;
  /** Free sessions not yet used. */
  freeLeft: number;
  /** A new drill log would be saved. */
  canLog: boolean;
  /**
   * False when the profile could not be read, or has no row. `canLog` is
   * then true: the start button shows and the database decides (with no
   * profile row it refuses every log, and the player reads the save error). A
   * wrong "yes" costs one refusal; a wrong "no" would hide a paying player's
   * session. The other fields carry no information then: check `known`
   * before stating the allowance or a subscription.
   */
  known: boolean;
}

/** The answer from the two numbers. Pure, so it can be checked without a database. */
export function sessionAccessFrom(
  subscribed: boolean,
  sessionsCompleted: number,
  freeSessions: number = FREE_SESSIONS
): SessionAccess {
  const freeLeft = Math.max(0, freeSessions - sessionsCompleted);
  return { subscribed, sessionsCompleted, freeLeft, canLog: subscribed || freeLeft > 0, known: true };
}

/**
 * The recap's gate: set for a player with no subscription who has used the
 * free allowance, with the count their headline's ordinal comes from. Null
 * for a subscriber, for a player with free sessions left, and on an unknown
 * answer. Plain data in and out, so the server page and the client flow (which
 * learns the new count from each log's answer) decide it the same way.
 */
export function recapGate(
  access: Pick<SessionAccess, "subscribed" | "sessionsCompleted" | "known">,
  freeSessions: number = FREE_SESSIONS
): { sessionsCompleted: number } | null {
  return access.known && !access.subscribed && access.sessionsCompleted >= freeSessions
    ? { sessionsCompleted: access.sessionsCompleted }
    : null;
}

/**
 * The signed-in player's access, read with their own client (RLS lets a
 * player read their own profile row; they cannot write either column).
 */
export async function getSessionAccess(supabase: SupabaseClient, userId: string): Promise<SessionAccess> {
  const { data, error } = await supabase
    .from("profiles")
    .select("subscription_status, sessions_completed")
    .eq("id", userId)
    .maybeSingle();
  if (error || !data) {
    console.error("getSessionAccess: could not read the profile", error?.code ?? "no row");
    return { subscribed: false, sessionsCompleted: 0, freeLeft: 0, canLog: true, known: false };
  }
  return sessionAccessFrom(
    data.subscription_status === "active",
    typeof data.sessions_completed === "number" ? data.sessions_completed : 0
  );
}

/**
 * Which session reminder an account gets today, if any. Pure, so the cron's
 * decision can be checked without a database.
 *
 *   - "none": nothing to remind about. The week's sessions are done, or the
 *     account can't start one (no subscription, no free sessions left): a
 *     reminder that leads to the paywall is marketing, and the toggle was
 *     switched on for reminders.
 *   - "free": no subscription and the free allowance untouched. The email
 *     says the free session is ready, not "2 sessions left this week". It
 *     goes out only on `FREE_REMINDER_DAYS` (days 1, 3 and 7 after sign-up),
 *     so at most three times; on any other day the answer is "none", and so
 *     it is on or after the plan's re-test date. A subscriber's daily cadence
 *     is unchanged (the cron handles their re-test day itself).
 *   - "weekly": the count left this week. For an account without a
 *     subscription it is capped at the free sessions left.
 */
export type SessionReminder =
  | { kind: "none" }
  | { kind: "free" }
  | { kind: "weekly"; sessionsLeft: number };

export function sessionReminderFor(
  access: Pick<SessionAccess, "subscribed" | "sessionsCompleted" | "freeLeft" | "canLog">,
  sessionsLeftThisWeek: number,
  /** Whole UTC days since the account was made; null when unknown (no free reminder then). */
  daysSinceSignup: number | null,
  /** Days until the plan's re-test date: 0 on the date, negative after it; null with no date. */
  daysUntilRetest: number | null = null
): SessionReminder {
  if (sessionsLeftThisWeek <= 0 || !access.canLog) return { kind: "none" };
  if (access.subscribed) return { kind: "weekly", sessionsLeft: sessionsLeftThisWeek };
  // Without a subscription: nothing on or after the re-test date. The date
  // is a re-test they can't take, and no reminder should arrive beside it.
  if (daysUntilRetest !== null && daysUntilRetest <= 0) return { kind: "none" };
  if (access.sessionsCompleted === 0) {
    return daysSinceSignup !== null && FREE_REMINDER_DAYS.includes(daysSinceSignup)
      ? { kind: "free" }
      : { kind: "none" };
  }
  return { kind: "weekly", sessionsLeft: Math.min(sessionsLeftThisWeek, access.freeLeft) };
}

/** Whole UTC days from one moment to another: 0 on the same UTC day. Null for a time that doesn't parse. */
export function utcDaysBetween(fromIso: string, to: Date = new Date()): number | null {
  const from = new Date(fromIso);
  if (Number.isNaN(from.getTime())) return null;
  const day = (d: Date) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  return Math.round((day(to) - day(from)) / (24 * 60 * 60 * 1000));
}

/**
 * The key a session reminder is sent under, so a second cron run on the same
 * day sends nothing twice (the email provider drops a repeat of a key for 24
 * hours). Stable for an account within a UTC day, different the next day:
 *
 *   - "weekly" (a subscriber's daily reminder, or a partly used allowance):
 *     the account and the UTC day;
 *   - "free": the account and which of the scheduled days it is, so the three
 *     reminders can never become four.
 *
 * Undefined when there is nothing to send.
 */
export function sessionReminderKey(
  userId: string,
  reminder: SessionReminder,
  daysSinceSignup: number | null,
  now: Date = new Date()
): string | undefined {
  if (reminder.kind === "free") return `free-session-reminder/${userId}/day-${daysSinceSignup}`;
  if (reminder.kind === "weekly") return `session-reminder/${userId}/${now.toISOString().slice(0, 10)}`;
  return undefined;
}
