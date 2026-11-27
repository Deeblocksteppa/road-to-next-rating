import type { SupabaseClient } from "@supabase/supabase-js";

import {
  SESSIONS_PER_WEEK,
  countSessions,
  doneForNow,
  type LoggedDrill,
} from "@/lib/session-plan";

/**
 * Drill-session queries. "Week" and "today" are computed in UTC (simplest, and
 * consistent with the per-UTC-day dedup index on drill_sessions). Pass any
 * Supabase client whose session belongs to the plan's owner — RLS scopes every
 * read to the current user's own rows.
 */

/** Midnight UTC at the start of the current ISO week (Monday). */
export function startOfWeekUTC(now: Date = new Date()): Date {
  const d = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  );
  const day = d.getUTCDay(); // 0 = Sunday … 6 = Saturday
  const shiftToMonday = day === 0 ? -6 : 1 - day;
  d.setUTCDate(d.getUTCDate() + shiftToMonday);
  return d;
}

/** Midnight UTC at the start of today. */
export function startOfTodayUTC(now: Date = new Date()): Date {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  );
}

/*
 * Reads only. The one write to drill_sessions is `recordDrillSession` in
 * `session-log.ts`, a server-only file: this one is reachable from client
 * components (through `week-status.ts`), and the write needs the service role.
 */

export interface DrillResult {
  /** ISO timestamp of the session. */
  completedAt: string;
  /** The logged number, e.g. 6 (of 10). */
  resultValue: number;
}

/**
 * A user's scored sessions for one drill, oldest → newest. Sessions logged
 * without a number are omitted, so the caller gets a clean series to render as
 * "3/10 → 6/10". Spans plans (RLS scopes to the caller), so a re-test that
 * issues a new plan doesn't reset the history for a drill that carries over.
 */
export async function getDrillResultHistory(
  supabase: SupabaseClient,
  drillId: string
): Promise<DrillResult[]> {
  const { data, error } = await supabase
    .from("drill_sessions")
    .select("completed_at, result_value")
    .eq("drill_id", drillId)
    .not("result_value", "is", null)
    .order("completed_at", { ascending: true });
  if (error) throw error;

  return (data ?? []).map((row) => ({
    completedAt: row.completed_at as string,
    resultValue: row.result_value as number,
  }));
}

/**
 * Scored sessions for several drills at once, grouped by drill_id, each list
 * oldest → newest. One query (RLS scopes to the caller, so it spans plans).
 * Used to pull a bottleneck skill's practice history for the Progress chart
 * without a query per drill.
 */
export async function getScoredSessionsByDrill(
  supabase: SupabaseClient,
  drillIds: string[]
): Promise<Map<string, DrillResult[]>> {
  const out = new Map<string, DrillResult[]>();
  if (drillIds.length === 0) return out;

  const { data, error } = await supabase
    .from("drill_sessions")
    .select("drill_id, completed_at, result_value")
    .in("drill_id", drillIds)
    .not("result_value", "is", null)
    .order("completed_at", { ascending: true });
  if (error) throw error;

  for (const row of data ?? []) {
    const id = row.drill_id as string;
    const list = out.get(id) ?? [];
    list.push({
      completedAt: row.completed_at as string,
      resultValue: row.result_value as number,
    });
    out.set(id, list);
  }
  return out;
}

export interface WeeklyProgress {
  /** Sessions completed since Monday — see `session-plan.ts` for what counts. */
  completed: number;
  /** Sessions the plan asks for each week. */
  total: number;
}

function toLogged(rows: Record<string, unknown>[] | null): LoggedDrill[] {
  return (rows ?? []).map((row) => ({
    planId: (row.plan_id as string | null) ?? null,
    drillId: row.drill_id as string,
    completedAt: row.completed_at as string,
  }));
}

/**
 * This week's completed sessions for a plan. A session is every drill on the
 * plan logged in one sitting (`countSessions`), so `drillsPerSession` is the
 * plan's drill count. Drives the "X/2 sessions" indicator on Home, Plan and the guided
 * flow's confirmation — all three read this one function.
 */
export async function getWeeklyProgress(
  supabase: SupabaseClient,
  planId: string,
  drillsPerSession: number
): Promise<WeeklyProgress> {
  const { data, error } = await supabase
    .from("drill_sessions")
    .select("plan_id, drill_id, completed_at")
    .eq("plan_id", planId)
    .gte("completed_at", startOfWeekUTC().toISOString());
  if (error) throw error;

  return {
    completed: countSessions(toLogged(data), drillsPerSession),
    total: SESSIONS_PER_WEEK,
  };
}

/**
 * Sessions completed on one plan, over its whole run. Progress's "n of 6"
 * before the first re-test: the plan's own sessions, so a player who retook
 * the assessment starts the new plan at 0 rather than with the old plan's
 * sessions already counted toward it.
 */
export async function getPlanSessions(
  supabase: SupabaseClient,
  planId: string,
  drillsPerSession: number
): Promise<number> {
  const { data, error } = await supabase
    .from("drill_sessions")
    .select("plan_id, drill_id, completed_at")
    .eq("plan_id", planId);
  if (error) throw error;
  return countSessions(toLogged(data), drillsPerSession);
}

/** One drill logged in the current sitting, with the number recorded (if any). */
export interface TodayLogEntry {
  drillId: string;
  result: number | null;
  /** ISO timestamp. The sitting can reach back past midnight UTC, so this isn't always today. */
  completedAt: string;
}

/**
 * Whether anything in the sitting's log falls on the current UTC day. A drill
 * can be logged once per UTC day, so when this is true no further session can
 * be completed today; when the sitting's logs are all from before midnight
 * UTC, today is still open. Lines about "the week's last day" need this, not
 * just "the sitting is done".
 */
export function loggedThisUtcDay(entries: Pick<TodayLogEntry, "completedAt">[], now: Date = new Date()): boolean {
  const today = startOfTodayUTC(now).getTime();
  return entries.some((e) => new Date(e.completedAt).getTime() >= today);
}

/** What is logged for now on a plan, and when the earliest of it was logged. */
export interface SittingLog {
  /** One entry per drill that counts as done now (its latest such log, if there are two). */
  log: TodayLogEntry[];
  /** ISO time of the earliest of those logs. Null when nothing is done now. */
  startedAt: string | null;
}

/**
 * What Home, Plan and the guided flow treat as "done today" on a plan
 * (`doneForNow`, `session-plan.ts`):
 *
 *   - the current sitting: the plan's latest group of logs, anchored on the
 *     group's first log (the same UTC day, or within six hours of it), while a
 *     log made now would still join it. This is the sitting
 *     `log_drill_session` uses, so a finished session never reads as half
 *     done a few hours later;
 *   - and any drill already logged earlier on the current UTC day in an older
 *     sitting. A drill has one row per UTC day, so the database would turn a
 *     second log today into an update of that row; the screens don't offer it.
 *
 * A drill listed here is one the database would not insert a new row for
 * now; a drill not listed is one it would (if the gate allows).
 *
 * Reads the whole plan's logs: grouping has to start from the first one. A
 * plan runs three weeks at two drills a session, so that is a few dozen rows.
 */
export async function getSittingLog(
  supabase: SupabaseClient,
  planId: string,
  now: Date = new Date()
): Promise<SittingLog> {
  const { data, error } = await supabase
    .from("drill_sessions")
    .select("drill_id, result_value, completed_at")
    .eq("plan_id", planId)
    .order("completed_at", { ascending: true });
  if (error) throw error;

  const rows = (data ?? []).map((row) => ({
    drillId: row.drill_id as string,
    result: (row.result_value as number | null) ?? null,
    completedAt: row.completed_at as string,
  }));
  const done = doneForNow(rows, now);
  // In time order, so a drill logged twice keeps its latest log.
  const latest = new Map<string, TodayLogEntry>();
  for (const row of done) latest.set(row.drillId, row);
  return { log: Array.from(latest.values()), startedAt: done[0]?.completedAt ?? null };
}

/** What is done for now, with results (`getSittingLog`), for Home and the Plan tab. */
export async function getTodayLog(
  supabase: SupabaseClient,
  planId: string
): Promise<TodayLogEntry[]> {
  return (await getSittingLog(supabase, planId)).log;
}

export interface StreakResult {
  /** Consecutive weeks (up to now) hitting the session target. */
  streakCount: number;
  /** Per-week hit/miss for the last `weeksToShow` weeks, oldest → newest. */
  weeks: boolean[];
}

/**
 * Weekly streak across ALL of the user's drill sessions (RLS scopes to the
 * caller, so no plan filter — this spans the plan history). A week is "hit"
 * when it holds at least `SESSIONS_PER_WEEK` completed sessions, a session
 * being `drillsPerSession` distinct drills logged on one day for one plan.
 * The current (possibly in-progress) week never breaks the streak.
 */
export async function getWeeklyStreak(
  supabase: SupabaseClient,
  drillsPerSession: number,
  weeksToShow = 6
): Promise<StreakResult> {
  const weekMs = 7 * 24 * 60 * 60 * 1000;
  const currentWeekStart = startOfWeekUTC();
  const lookback = new Date(currentWeekStart.getTime() - (weeksToShow - 1) * weekMs);

  const { data, error } = await supabase
    .from("drill_sessions")
    .select("plan_id, drill_id, completed_at")
    .gte("completed_at", lookback.toISOString());
  if (error) throw error;

  const byWeek: LoggedDrill[][] = Array.from({ length: weeksToShow }, () => []);
  for (const row of toLogged(data)) {
    const ws = startOfWeekUTC(new Date(row.completedAt));
    const idx = Math.round((ws.getTime() - lookback.getTime()) / weekMs);
    if (idx >= 0 && idx < weeksToShow) byWeek[idx].push(row);
  }

  const weeks = byWeek.map(
    (rows) => countSessions(rows, drillsPerSession) >= SESSIONS_PER_WEEK
  );

  // Trailing consecutive hits; the current (last) week being a miss doesn't
  // break it (it may just be mid-week).
  let streakCount = 0;
  for (let i = weeks.length - 1; i >= 0; i--) {
    if (weeks[i]) streakCount++;
    else if (i === weeks.length - 1) continue;
    else break;
  }

  return { streakCount, weeks };
}
