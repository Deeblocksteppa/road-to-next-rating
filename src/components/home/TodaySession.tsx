import Link from "next/link";

import { DrillRow } from "@/components/plan/DrillRow";
import { SessionGate } from "@/components/session/SessionGate";
import { LocalDay } from "@/components/ui/LocalDay";
import type { Drill } from "@/lib/drills";
import type { TodayLogEntry } from "@/lib/drill-sessions";
import { sessionMinutes, sessionShape } from "@/lib/session-plan";
import { blockedHomeRows, type LastSession } from "@/lib/session-recap";

/**
 * Where today's session stands, derived once so the card, the button and the
 * page's caption all agree.
 *
 * A session is every drill on the plan, same sitting (`session-plan.ts`).
 */
export function todayState(drills: Drill[], completedToday: string[], weekComplete: boolean) {
  const done = new Set(completedToday);
  const remaining = drills.filter((d) => !done.has(d.id));
  const todayDone = drills.length > 0 && remaining.length === 0;
  const startedToday = !todayDone && remaining.length < drills.length;
  // The week's target is met. A session already under way today is still
  // worth finishing, so that case keeps the button live.
  const allDone = weekComplete && !startedToday;
  return { done, remaining, todayDone, startedToday, allDone };
}

/**
 * Home's "today" block, the page's dominant element: what the session is
 * made of, this week's count, then the button.
 *
 * The button used to promise "25 MIN" — both drills summed — with nothing on
 * the screen saying that was two drills, and then opened a flow that ran one.
 * Now the list names each drill with its own length, and the button's minutes
 * are what is LEFT of the session, so a half-finished one reads "Finish
 * today's session · 10 MIN" rather than offering the full 25 again.
 *
 * Under the label, the week's count in words: "1 of 2 sessions this week".
 * It counts sessions, not today's drills, and says so. Only a subscriber
 * sees it (`showWeek`): two a week is a target no one else can reach. Each
 * drill is the plan's own row (`DrillRow`): the name, and under it its
 * minutes and who it needs ("15 MIN · SOLO · WALL"), or "TODAY · 7/10" once
 * it is logged. Here the rows are not links: the button is the one way on.
 *
 * Accent: the button, when it is live and nothing else on the screen is the
 * main action. Otherwise (re-test open, or nothing left to start today)
 * nothing here is optic.
 *
 * A player whose next log would be refused (`blocked`) is never offered a
 * session, and nothing here is disabled or ticked off for them either:
 *   - the day of their session: "TODAY · DONE", the scored rows, then
 *     `SessionGate` (the gate line and a link to the paywall);
 *   - later days: "LAST SESSION · NOV 24" and each row's score ("6/10"), so
 *     the session they did is still on the screen, then `SessionGate`;
 *   - part of a session reading as today's (a subscription that ended
 *     between two drills, or the morning after a session that ran across
 *     midnight UTC): the session's shape as the label, "TODAY · 7/10" on the
 *     logged row, and the other row's last score with its date;
 *   - with nothing logged to show: the session's shape and the plain rows.
 * The week plays no part in what a blocked player sees. With the re-test
 * date reached, the locked re-test block above the rows is the screen's one
 * offer and `showGate` is false: the rows stand with no gate line under them.
 *
 * Presentational (the page does the querying) so its states can be rendered
 * and checked without a signed-in account.
 */
export function TodaySession({
  drills,
  todayLog,
  weekComplete,
  weekly,
  secondary = false,
  showWeek = true,
  free = false,
  blocked = false,
  ended = false,
  showGate = true,
  lastSession = null,
}: {
  drills: Drill[];
  /** The drills already logged today, each with the number it was logged with. */
  todayLog: Pick<TodayLogEntry, "drillId" | "result">[];
  /** This week's session target is already met. */
  weekComplete: boolean;
  /** Sessions done this week against the weekly target (free; not the paid streak). */
  weekly: { completed: number; total: number };
  /** Something else on the screen is the main action (an open re-test). */
  secondary?: boolean;
  /** Show the week's count. False for a player without a subscription. */
  showWeek?: boolean;
  /**
   * This session comes out of the free allowance (no subscription, free
   * sessions left): the start button's tag reads "25 MIN · FREE". That tag is
   * the whole statement of the deal here; there is no sentence and no link.
   */
  free?: boolean;
  /**
   * A new drill log would be refused: no subscription and no free sessions
   * left (`getSessionAccess`). Nothing here then offers a session.
   */
  blocked?: boolean;
  /** Blocked because a subscription ended, not because the free session is used: the gate says so. */
  ended?: boolean;
  /**
   * False when the screen already makes its one offer: the locked re-test
   * block above. The gate line is then left out whole, sentence and link.
   */
  showGate?: boolean;
  /** The last session and each drill's number in it. Passed only for a blocked player. */
  lastSession?: LastSession | null;
}) {
  const logged = new Map(todayLog.map((e) => [e.drillId, e.result]));
  const state = todayState(drills, Array.from(logged.keys()), weekComplete);
  const { remaining, todayDone, startedToday } = state;
  // The week's target doesn't apply to a blocked player.
  const allDone = state.allDone && !blocked;
  const minutesLeft = sessionMinutes(remaining);
  const buttonIsAccent = !(allDone || todayDone) && !secondary;
  // A blocked player: the last session's numbers on every row not logged
  // now, under a dated label when nothing is logged now (`blockedHomeRows`).
  const last = blockedHomeRows(
    blocked ? lastSession : null,
    drills.map((d) => d.id),
    Array.from(logged.keys())
  );

  return (
    <>
      <section className="flex flex-col">
        <div className="flex flex-col gap-1.5 pb-3">
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] tabular-nums text-ink-3">
            {allDone ? (
              "This week · done"
            ) : todayDone ? (
              "Today · done"
            ) : last.labelAt ? (
              <>
                Last session
                <LocalDay iso={last.labelAt} prefix=" · " />
              </>
            ) : blocked ? (
              `Session · ${sessionShape(drills)}`
            ) : (
              `Today · ${sessionShape(drills)}`
            )}
          </p>
          {weekly.total > 0 && showWeek && !blocked && (
            <p className="text-[16px] leading-[1.5] tabular-nums text-ink-2">
              {weekly.completed} of {weekly.total} sessions this week
            </p>
          )}
        </div>

        {drills.length > 0 && !allDone && (
          <ul className="border-b border-line">
            {drills.map((drill) => (
              <DrillRow
                key={drill.id}
                drill={drill}
                loggedToday={logged.has(drill.id) ? { result: logged.get(drill.id) ?? null } : null}
                last={last.rows[drill.id] ?? null}
              />
            ))}
          </ul>
        )}
      </section>

      <div className="flex-1" />

      {blocked ? (
        // Never a button, live or disabled: the line that says where things
        // stand, and the one link onward.
        showGate ? <SessionGate from="/home" ended={ended} /> : null
      ) : allDone || todayDone ? (
        <button
          type="button"
          disabled
          className="flex h-14 w-full items-center justify-center gap-2 rounded-lg border border-line bg-surface text-[15px] font-semibold text-ink-3"
        >
          {allDone ? "All sessions done this week" : "Today's session done"}
          <span aria-hidden="true">✓</span>
        </button>
      ) : (
        <Link
          href="/session"
          className={`flex h-14 w-full items-center justify-center gap-2.5 rounded-lg text-[15px] font-semibold transition-colors active:scale-[0.98] ${
            buttonIsAccent
              ? "bg-optic text-optic-ink hover:bg-optic-hover"
              : "border border-line-strong bg-surface-2 text-ink hover:border-line-hover"
          }`}
        >
          {startedToday ? "Finish today's session" : "Start today's session"}
          {minutesLeft > 0 && (
            <span className="font-mono text-[11px] tabular-nums opacity-75">
              {minutesLeft} MIN{free ? " · FREE" : ""}
            </span>
          )}
        </Link>
      )}
    </>
  );
}
