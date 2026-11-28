"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { logGuidedSession } from "@/app/(app)/plan/actions";
import type { WeeklyProgress } from "@/lib/drill-sessions";
import { practiceTargetCount, type RecapRow } from "@/lib/session-recap";
import {
  DrillPageBody,
  DrillPageHeader,
  NextDrillLine,
  type DrillPageDrill,
} from "@/components/session/DrillPage";
import { RETEST_DATE_BODY, RETEST_DATE_HEADING } from "@/components/retest/RetestOpen";
import { FULL_PROGRAM_LINK, paywallHref } from "@/components/session/SessionGate";
import { scoringRule } from "@/lib/drills";
import { recapGate } from "@/lib/session-gate";
import { freeSessionsGateLine, sessionLoggedLine } from "@/lib/session-plan";
import { recapSupportLine, type WeekContext } from "@/lib/week-status";

type Step = "brief" | "active" | "log";

/** One drill of the session, as the flow needs it: its page, plus the timer and log screens. */
export interface GuidedDrill extends DrillPageDrill {
  /** Full technique instructions, behind "View instructions" on the timer. */
  instructions: string;
  /** One technique cue for the timer screen. */
  cue: string;
  durationMinutes: number;
  logPrompt: string;
}

/** A row of the session outline — every drill on the plan, done or not. */
export interface OutlineItem {
  id: string;
  name: string;
  duration: string;
  doneToday: boolean;
}

/**
 * What could come after this session, from the server. The recap picks one
 * with the weekly count it has, which the last log may have just changed.
 */
export interface NextStep {
  /** The re-test is open: it is the next thing to do, whatever the week says. */
  retestOpen: boolean;
  /** Where today sits in the week and the plan, for the line under the count. */
  week: WeekContext;
  /** Something was logged on the current UTC day as of page load (`loggedThisUtcDay`). */
  loggedToday: boolean;
}

export interface GuidedSessionProps {
  planId: string;
  /** Every drill in today's session, in order, with what is already logged. */
  outline: OutlineItem[];
  /** The drills still to run today, in order. */
  drills: GuidedDrill[];
  /** Weekly count as of page load, shown until a log returns the count after its write. */
  fallbackWeekly: WeeklyProgress;
  /** Every plan drill as the recap shows it, with today's results as of page load. */
  recap: RecapRow[];
  next: NextStep;
  /**
   * The account as of page load, for the recap's gate (`getSessionAccess`):
   * whether it has a subscription, and how many sessions it has finished.
   * `known` false (the profile couldn't be read) shows no gate. Display only:
   * the save itself is decided by the database.
   */
  access: { subscribed: boolean; sessionsCompleted: number; known: boolean };
  /** The write. Defaults to the real server action; a fixture can substitute one. */
  log?: typeof logGuidedSession;
}


/** "9:05" — mono countdown, per the design system's "countdown is mono" rule. */
function formatClock(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

/**
 * One session = every drill on the plan, same sitting (`session-plan.ts`).
 * The flow loops brief → timer → log once per remaining drill and reaches the
 * confirmation only after the last one, because that is the moment the
 * session counts. Each drill is written as it is logged, so quitting halfway
 * loses nothing: the route resumes at the first drill not yet logged today.
 *
 * Which drill is current is DERIVED, never stored as an index into `drills`.
 * The log action calls `revalidatePath`, and Next answers a revalidating
 * action by re-rendering the current route and handing this component fresh
 * props — with the drill just logged removed from `drills`. The old code kept
 * `index` in state and advanced it to 1 while the array shrank to one entry,
 * so `drills[1].id` threw on a real phone the moment drill 1 was logged (a
 * retry worked because the fresh mount started at 0). Now the current drill
 * is the first in `drills` that this visit has not logged, which is the same
 * drill whether or not the refreshed props have arrived.
 */
export function GuidedSession(props: GuidedSessionProps) {
  const [step, setStep] = useState<Step>("brief");
  const [selected, setSelected] = useState<number | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [weekly, setWeekly] = useState<WeeklyProgress>(props.fallbackWeekly);
  // The account's session count, kept current by each log's answer, so the
  // recap can show its gate the moment the last free session is logged.
  const [sessionsCompleted, setSessionsCompleted] = useState(props.access.sessionsCompleted);
  // The server refused the save because the account has no subscription and
  // no free sessions left. Shown in place of the log button, never as an error.
  const [refused, setRefused] = useState(false);
  // Drill ids whose write was CONFIRMED during this visit.
  const [loggedNow, setLoggedNow] = useState<string[]>([]);
  // The number each of those writes saved, so the recap shows it at once,
  // before the refreshed props arrive.
  const [loggedValues, setLoggedValues] = useState<Record<string, number>>({});
  // A ref, not only state: two taps in one frame both read the same stale
  // `pending`, and the server's per-day dedup should be the last line, not
  // the first.
  const inFlight = useRef(false);

  const outline = props.outline.map((item) => ({
    ...item,
    doneToday: item.doneToday || loggedNow.includes(item.id),
  }));
  const drill = props.drills.find((d) => !loggedNow.includes(d.id));

  // Every drill confirmed: the session is complete. `next.week` is from page
  // load; the route's re-render after the last log brings a fresh one, and
  // that server render is the authority if the day rolled over meanwhile.
  // This is also what the
  // route renders on a fresh load once everything is logged, so the swap Next
  // makes after the last log (fresh props, no drills left) lands on the same
  // screen this is already showing.
  if (!drill) {
    return (
      <main className="mx-auto flex min-h-app w-full max-w-md flex-col gap-6 bg-background px-6 py-8 text-ink">
        <SessionCompleteScreen
          weekly={weekly}
          recap={props.recap.map((row) => ({ ...row, result: loggedValues[row.id] ?? row.result }))}
          next={{ ...props.next, loggedToday: props.next.loggedToday || loggedNow.length > 0 }}
          gate={recapGate({ ...props.access, sessionsCompleted })}
          subscribed={!props.access.known || props.access.subscribed}
        />
      </main>
    );
  }

  const position = outline.findIndex((item) => item.id === drill.id) + 1;
  const next = outline.find((item, i) => i >= position && !item.doneToday) ?? null;

  return (
    <main className="mx-auto flex min-h-app w-full max-w-md flex-col gap-6 bg-background px-6 py-8 text-ink">
      {step === "brief" && (
        <BriefScreen
          drill={drill}
          position={position}
          total={outline.length}
          next={next}
          onBegin={() => setStep("active")}
        />
      )}

      {step === "active" && (
        // Keyed by drill so each drill gets its own fresh clock.
        <ActiveScreen key={drill.id} drill={drill} onFinish={() => setStep("log")} />
      )}

      {step === "log" && (
        <LogScreen
          drill={drill}
          isLast={next === null}
          selected={selected}
          onSelect={setSelected}
          pending={pending}
          error={error}
          refused={
            refused
              ? { loggedBefore: position - 1, wasSubscribed: props.access.known && props.access.subscribed }
              : null
          }
          onSubmit={async () => {
            if (selected === null || inFlight.current) return;
            inFlight.current = true;
            setPending(true);
            setError(null);
            try {
              const result = await (props.log ?? logGuidedSession)(props.planId, drill.id, selected);
              // Anything but "logged" wrote nothing. Nothing below may run
              // until the write is confirmed: "logged" is only ever said
              // about a saved number.
              if (result.status === "needs_subscription") {
                // Not an error and not retryable: the log button gives way
                // to the reason and the way on.
                setRefused(true);
                return;
              }
              if (result.status !== "logged") {
                setError(
                  result.status === "signed_out"
                    ? "Couldn't save that. You may have been logged out. Log in and try again."
                    : // Not this player's plan, or not a drill on it.
                      "Couldn't save that."
                );
                return;
              }
              setWeekly(result.weekly);
              setSessionsCompleted(result.sessionsCompleted);
              setLoggedValues((values) => ({ ...values, [drill.id]: selected }));
              setLoggedNow((ids) => [...ids, drill.id]);
              setSelected(null);
              setStep("brief");
            } catch {
              // Keep them on the log screen with their number intact — a failed
              // write should never look like a successful session.
              setError("Couldn't save that. Check your connection and try again.");
            } finally {
              inFlight.current = false;
              setPending(false);
            }
          }}
        />
      )}
    </main>
  );
}

/* ── Screen 1: the drill page ───────────────────────────────────── */
/**
 * The drill's page (`DrillPage`: diagram, name, one sentence, its facts, the
 * scoring rule), then Begin and the next drill. The same page a plan row
 * opens read-only; here it has the one button that starts the clock.
 */
function BriefScreen({
  drill,
  position,
  total,
  next,
  onBegin,
}: {
  drill: GuidedDrill;
  position: number;
  total: number;
  next: OutlineItem | null;
  onBegin: () => void;
}) {
  return (
    <>
      <DrillPageHeader backHref="/plan" backLabel="Back to my plan" position={position} total={total} />

      <DrillPageBody drill={drill} />

      <div className="flex-1" />

      <div className="flex flex-col gap-3">
        <button
          onClick={onBegin}
          className="flex h-[52px] w-full items-center justify-center rounded-lg bg-optic text-[15px] font-semibold text-optic-ink transition-colors hover:bg-optic-hover active:scale-[0.98]"
        >
          Begin
        </button>
        <NextDrillLine next={next} />
      </div>
    </>
  );
}

/* ── Screen 2 — Active / timer ──────────────────────────────────── */
/**
 * The clock counts against a wall-clock deadline rather than decrementing
 * once per tick: a 15-minute drill often runs with the phone locked, where
 * timers are throttled hard, and deriving from Date.now() keeps the clock
 * right when they look back at it. Pause stores what is left and drops the
 * deadline; Resume sets a new one from what is left.
 */
function ActiveScreen({ drill, onFinish }: { drill: GuidedDrill; onFinish: () => void }) {
  const total = Math.max(1, Math.round(drill.durationMinutes * 60));

  const [deadline, setDeadline] = useState<number | null>(() => Date.now() + total * 1000);
  const [remaining, setRemaining] = useState(total);
  const [showInstructions, setShowInstructions] = useState(false);
  const paused = deadline === null;

  // onFinish in a ref so the countdown effect doesn't re-run (and restart the
  // timer) on every parent render.
  const onFinishRef = useRef(onFinish);
  onFinishRef.current = onFinish;

  useEffect(() => {
    if (deadline === null) return;
    const tick = () => setRemaining(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [deadline]);

  // Advancing is a side effect of hitting zero, so it belongs in its own
  // effect — firing it from inside the state updater above would be a
  // setState during another component's render.
  useEffect(() => {
    if (remaining === 0) onFinishRef.current();
  }, [remaining]);

  const elapsedPct = ((total - remaining) / total) * 100;

  return (
    <>
      <header className="flex items-center justify-between pt-4">
        <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-ink-2">
          {paused ? "Paused" : "In session"}
        </span>
        <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-ink-2">
          {drill.name}
        </span>
      </header>

      <div className="flex flex-col items-center gap-5 pt-6">
        <p
          className={`font-mono text-[64px] font-medium leading-none tabular-nums ${
            paused ? "text-ink-2" : ""
          }`}
          aria-live="off"
        >
          {formatClock(remaining)}
        </p>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-line">
          <div
            className="h-full rounded-full bg-optic transition-[width] duration-1000 ease-linear"
            style={{ width: `${elapsedPct}%` }}
          />
        </div>
      </div>

      {/* One cue and the scoring rule, not the paragraph again. */}
      <div className="flex flex-col gap-3">
        <p className="font-display text-[20px] font-bold leading-[1.3] tracking-[-0.01em]">
          {drill.cue}
        </p>
        <p className="text-pretty text-[16px] leading-[1.55] text-ink-2">
          {scoringRule(drill.unit)} Falling short of {drill.practiceTarget} still counts.
        </p>
        <button
          type="button"
          onClick={() => setShowInstructions((v) => !v)}
          aria-expanded={showInstructions}
          className="relative self-start font-mono text-[11px] uppercase tracking-[0.12em] text-ink-2 underline after:absolute after:-inset-x-2 after:-inset-y-3.5 after:content-[''] decoration-line-hover underline-offset-4 hover:text-ink"
        >
          {showInstructions ? "Hide instructions" : "View instructions"}
        </button>
        {showInstructions && (
          <p className="text-[16px] leading-[1.6] text-ink-2">{drill.instructions}</p>
        )}
      </div>

      <div className="flex-1" />

      <div className="flex flex-col gap-3">
        <button
          type="button"
          onClick={() =>
            setDeadline((d) => (d === null ? Date.now() + remaining * 1000 : null))
          }
          className="flex h-[52px] w-full items-center justify-center rounded-lg bg-optic text-[15px] font-semibold text-optic-ink transition-colors hover:bg-optic-hover active:scale-[0.98]"
        >
          {paused ? "Resume" : "Pause"}
        </button>
        <button
          type="button"
          onClick={onFinish}
          className="flex h-[44px] w-full items-center justify-center rounded-lg text-[15px] font-medium text-ink-2 transition-colors hover:text-ink"
        >
          Finish drill
        </button>
      </div>
    </>
  );
}

const PRIMARY =
  "flex h-[52px] w-full items-center justify-center rounded-lg bg-optic text-[15px] font-semibold text-optic-ink transition-colors hover:bg-optic-hover active:scale-[0.98]";
const SECONDARY =
  "flex h-[52px] w-full items-center justify-center rounded-lg border border-line-strong bg-surface-2 text-[15px] font-semibold text-ink transition-colors hover:border-line-hover active:scale-[0.98]";

/* ── Screen 3 — Log result ──────────────────────────────────────── */
function LogScreen({
  drill,
  isLast,
  selected,
  onSelect,
  pending,
  error,
  refused,
  onSubmit,
}: {
  drill: GuidedDrill;
  isLast: boolean;
  selected: number | null;
  onSelect: (n: number) => void;
  pending: boolean;
  error: string | null;
  /**
   * The save was refused for want of a subscription: how many of this
   * session's drills were logged before it, and whether the account had a
   * subscription when the page loaded (so it ended since). The usual case is
   * a subscription that ended between two drills of one sitting.
   */
  refused: { loggedBefore: number; wasSubscribed: boolean } | null;
  onSubmit: () => void;
}) {
  // The log button had focus and is gone once the save is refused: put focus
  // on the way forward, not back at the top of the document.
  const wayOn = useRef<HTMLAnchorElement>(null);
  const isRefused = refused !== null;
  useEffect(() => {
    if (isRefused) wayOn.current?.focus();
  }, [isRefused]);

  return (
    <>
      <header className="pt-4">
        <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-ink-3">
          Log your result · {drill.name}
        </span>
      </header>

      <h1 className="font-display text-2xl font-bold leading-[1.25] tracking-[-0.01em]">
        {drill.logPrompt}
      </h1>
      <p className="-mt-3 text-[16px] leading-[1.5] text-ink-2">{drill.counts}</p>

      {/* 0–10 across two rows. Option-select visual language (radius-xl,
          surface/line default, accent border + 8% fill when selected) sized
          down to a square tap target. */}
      <div className="grid grid-cols-6 gap-2.5">
        {Array.from({ length: 11 }, (_, n) => {
          const isSelected = selected === n;
          return (
            <button
              key={n}
              onClick={() => onSelect(n)}
              // Nothing to pick a number for once the save has been refused.
              disabled={isRefused}
              aria-pressed={isSelected}
              className={[
                "flex h-[52px] items-center justify-center rounded-xl border font-display text-[17px] font-semibold tabular-nums transition-all duration-150 active:scale-[0.97] disabled:pointer-events-none disabled:text-ink-3",
                isSelected
                  ? "border-optic bg-optic/[0.08] text-ink"
                  : "border-line bg-surface text-ink hover:border-line-hover hover:bg-[#17171A]",
              ].join(" ")}
            >
              {n}
            </button>
          );
        })}
      </div>

      <div className="flex-1" />

      {refused ? (
        // No log button once the answer is known: it would only refuse again.
        <div className="flex flex-col gap-4">
          <p role="alert" className="text-pretty text-[16px] leading-[1.6] text-ink">
            {refusalLine(refused)}
          </p>
          <div className="flex flex-col gap-3">
            {/* Back to the plan after checkout or Back, not to /session: an
                unpaid /session only redirects here again. The plan offers
                "Continue session" once the subscription is live. */}
            <Link ref={wayOn} href={paywallHref("/plan")} className={PRIMARY}>
              {FULL_PROGRAM_LINK}
            </Link>
            <Link href="/plan" className={SECONDARY}>
              Back to my plan
            </Link>
          </div>
        </div>
      ) : (
        <>
          {error && <p className="text-[16px] text-danger">{error}</p>}

          <button
            onClick={onSubmit}
            disabled={selected === null || pending}
            className="flex h-[52px] w-full items-center justify-center rounded-lg border border-transparent bg-optic text-[15px] font-semibold text-optic-ink transition-colors hover:bg-optic-hover active:scale-[0.98] disabled:pointer-events-none disabled:border-line disabled:bg-surface disabled:text-ink-3"
          >
            {pending ? "Saving…" : isLast ? "Log and finish session" : "Log and go to next drill"}
          </button>
        </>
      )}
    </>
  );
}

/**
 * Why a drill wasn't saved.
 *
 * The account had a subscription when this page loaded and the save is
 * refused now: it ended in between, and the line says so, followed by what
 * of this session is already logged. Otherwise the account is past the free
 * allowance (an old tab, say), and the line is the one Home and the plan
 * show, after the plain fact that nothing was saved.
 */
function refusalLine(refused: { loggedBefore: number; wasSubscribed: boolean }): string {
  if (!refused.wasSubscribed) return `This drill wasn't saved. ${freeSessionsGateLine()}`;
  const ended = "Your subscription has ended, so this drill wasn't saved.";
  if (refused.loggedBefore <= 0) return ended;
  return refused.loggedBefore === 1
    ? `${ended} Your first drill is logged.`
    : `${ended} Your first ${refused.loggedBefore} drills are logged.`;
}

/* ── Screen 4 — Recap ───────────────────────────────────────────── */

/**
 * Shown only once every drill's write has been confirmed. Exported so the
 * /session route renders the identical screen when it loads with nothing
 * left to do, which is also what Next swaps in after the last log.
 *
 * The week's count is the main line ("1 of 2 sessions this week."), with what
 * comes next under it as supporting text: another day, next Monday, or, in
 * the plan's final week, the re-test date. Then each drill's number against
 * its target and the last one before today (numbers in ink, labels in ink-3,
 * nothing marked for hitting the target, no praise; no "last time" on a
 * drill's first logged session), and the way back, as one group with no gap
 * pushing them apart.
 *
 * With the re-test open the screen has one headline, and it is the re-test:
 * "Your re-test is open.", how long it takes, the same results, then "Take
 * your re-test" as the one accent and "Back to my plan" secondary. No weekly
 * count there: two headlines of the same weight competed, and the re-test is
 * what comes next whatever the week says.
 *
 * With `gate` (no subscription, and this session used the last of the free
 * allowance) the screen is the hard gate. The headline is the session they
 * just logged ("Your first session is logged."), with no weekly count and no
 * line about a next session: both would promise what the account can't do.
 * The results are unchanged, and directly under them: what the Full program
 * is, "See the Full program" as the screen's one accent, and "Back to my
 * plan" secondary. The gate wins over an open re-test, which needs a
 * subscription too.
 */
export function SessionCompleteScreen({
  weekly,
  recap,
  next,
  gate = null,
  subscribed = true,
}: {
  weekly: WeeklyProgress;
  recap: RecapRow[];
  next: NextStep;
  gate?: { sessionsCompleted: number } | null;
  /**
   * False for a player known to have no subscription. With the re-test's
   * date reached and no gate (free sessions still left), the headline is the
   * date and the button is the paywall, never "Take your re-test".
   */
  subscribed?: boolean;
}) {
  const retestLocked = next.retestOpen && !subscribed;
  if (gate) {
    const retestOn = next.week.retestLabel && !next.week.retestOpen ? ` on ${next.week.retestLabel}` : "";
    return (
      <>
        <header className="flex flex-col gap-3 pt-4">
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink-3">Session complete</p>
          <h1 className="font-display text-[28px] font-extrabold leading-[1.15] tracking-[-0.01em] tabular-nums">
            {sessionLoggedLine(gate.sessionsCompleted)}
          </h1>
        </header>

        <ul className="border-b border-line">
          {recap.map((row) => (
            <RecapItem key={row.id} row={row} />
          ))}
        </ul>

        <p className="text-pretty text-[16px] leading-[1.6] text-ink">
          The Full program is the rest of your plan: every session from here, and your re-test{retestOn}.
        </p>

        <div className="flex flex-col gap-3">
          <Link href={paywallHref("/plan")} className={PRIMARY}>
            {FULL_PROGRAM_LINK}
          </Link>
          <Link href="/plan" className={SECONDARY}>
            Back to my plan
          </Link>
        </div>
      </>
    );
  }

  return (
    <>
      <header className="flex flex-col gap-3 pt-4">
        <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink-3">Session complete</p>
        <h1 className="font-display text-[28px] font-extrabold leading-[1.15] tracking-[-0.01em] tabular-nums">
          {retestLocked
            ? RETEST_DATE_HEADING
            : next.retestOpen
              ? "Your re-test is open."
              : `${weekly.completed} of ${weekly.total} sessions this week.`}
        </h1>
        <p className="text-pretty text-[16px] leading-[1.6] text-ink-2">
          {retestLocked
            ? RETEST_DATE_BODY
            : next.retestOpen
              ? "Same twelve questions, about four minutes."
              : recapSupportLine(next.week, weekly, next.loggedToday)}
        </p>
      </header>

      <ul className="border-b border-line">
        {recap.map((row) => (
          <RecapItem key={row.id} row={row} />
        ))}
      </ul>

      {next.retestOpen ? (
        <div className="flex flex-col gap-3">
          {retestLocked ? (
            <Link href={paywallHref("/plan", "retest")} className={PRIMARY}>
              {FULL_PROGRAM_LINK}
            </Link>
          ) : (
            <Link href="/retest" className={PRIMARY}>
              Take your re-test
            </Link>
          )}
          <Link href="/plan" className={SECONDARY}>
            Back to my plan
          </Link>
        </div>
      ) : (
        <Link href="/plan" className={PRIMARY}>
          Back to my plan
        </Link>
      )}
    </>
  );
}

function RecapItem({ row }: { row: RecapRow }) {
  const count = practiceTargetCount(row.target);
  return (
    <li className="flex items-start justify-between gap-4 border-t border-line py-5">
      <div className="flex min-w-0 flex-col gap-2">
        <p className="text-[16px] font-semibold leading-[1.3] text-ink">{row.name}</p>
        <p className="font-mono text-[11px] uppercase tabular-nums tracking-[0.1em] text-ink-3">
          Target {count ?? row.target}
          {row.lastTime !== null && <> · Last time {row.lastTime}</>}
        </p>
      </div>
      {row.result === null ? (
        <p className="shrink-0 font-mono text-[11px] uppercase tracking-[0.1em] text-ink-2">Logged</p>
      ) : (
        <p className="shrink-0 font-display text-[32px] font-extrabold leading-none tabular-nums text-ink">
          {row.result}
          <span className="font-mono text-[13px] font-normal tracking-[0.1em] text-ink-3">/10</span>
        </p>
      )}
    </li>
  );
}
