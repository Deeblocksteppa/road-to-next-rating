import type { DrillResult } from "@/lib/drill-sessions";
import { groupSittings } from "@/lib/session-plan";

/** One drill on the session recap: what was logged, against what. */
export interface RecapRow {
  id: string;
  name: string;
  /** Today's logged number, or null when the drill was logged without one. */
  result: number | null;
  /** The drill's practice target as written ("7 of 10"). */
  target: string;
  /** The most recent scored log before this sitting. Null on a drill's first logged session. */
  lastTime: number | null;
}

/**
 * The count a practice target asks for: "7 of 10" → 7. Null when the string
 * doesn't start with a number, so the recap can show the target as written.
 */
export function practiceTargetCount(target: string): number | null {
  const n = parseInt(target, 10);
  return Number.isFinite(n) ? n : null;
}

/**
 * A drill's "last time": the newest scored log from before this sitting
 * opened, so tonight's own number is never its own "last time". History
 * spans plans, so a drill carried into a new plan keeps its previous number.
 */
/**
 * A drill's last scored log from before the current sitting, with its date:
 * what Home's row shows once "today" has passed ("LAST · 7/10 · Nov 24"). The
 * player's own number, the one the recap showed them; free for every tier.
 */
export function lastResultBefore(
  history: DrillResult[],
  sittingStart: Date
): { result: number; completedAt: string } | null {
  const cutoff = sittingStart.getTime();
  for (let i = history.length - 1; i >= 0; i--) {
    if (new Date(history[i].completedAt).getTime() < cutoff) {
      return { result: history[i].resultValue, completedAt: history[i].completedAt };
    }
  }
  return null;
}

/** The session Home shows a blocked player once its day has passed. */
export interface LastSession {
  /** ISO time of that session's first log: the date in "LAST SESSION · NOV 24". */
  at: string;
  /**
   * Per drill, its last number. `at` is null for a drill logged in that
   * session, whose row then reads just "6/10" under the dated label. A drill
   * last logged in an earlier sitting carries its own time, and its row adds
   * the date ("6/10 · NOV 20").
   */
  rows: Record<string, { result: number; at: string | null }>;
}

/**
 * From each drill's last scored log (`lastResultBefore`), the last session:
 * the newest sitting among those logs, grouped the way every sitting is
 * (`groupSittings`). Null when no drill has a scored log.
 */
export function lastSessionOf(
  lastByDrill: Record<string, { result: number; completedAt: string }>
): LastSession | null {
  const entries = Object.entries(lastByDrill).map(([drillId, v]) => ({ drillId, ...v }));
  const sittings = groupSittings(entries);
  const latest = sittings[sittings.length - 1];
  if (!latest) return null;
  const inLatest = new Set(latest.map((e) => e.drillId));
  const rows: LastSession["rows"] = {};
  for (const e of entries) {
    rows[e.drillId] = { result: e.result, at: inLatest.has(e.drillId) ? null : e.completedAt };
  }
  return { at: latest[0].completedAt, rows };
}

export function lastTimeBefore(history: DrillResult[], sittingStart: Date): number | null {
  const cutoff = sittingStart.getTime();
  for (let i = history.length - 1; i >= 0; i--) {
    if (new Date(history[i].completedAt).getTime() < cutoff) return history[i].resultValue;
  }
  return null;
}
