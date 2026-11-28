import Link from "next/link";

import { RetestOpen } from "@/components/retest/RetestOpen";
import { paywallHref } from "@/components/session/SessionGate";
import { LocalDay } from "@/components/ui/LocalDay";
import { LockedCard } from "@/components/ui/locked-card";
import type { HistoryRow, ReadinessPoint, SessionSeries } from "@/lib/progress";
import { retestHref } from "@/lib/retest-view";
import { ReadinessChart } from "./ReadinessChart";

export interface StreakData {
  streakCount: number;
  weeks: boolean[];
}

interface ChartData {
  series: ReadinessPoint[];
  weeksSpan: number;
  totalChange: number;
  /** ISO times of the first and latest readings: the chart's two ends. */
  startAt: string;
  endAt: string;
  /** Practice series under the readiness line; absent when < 2 scored sessions. */
  sessions?: SessionSeries | null;
}

export type ProgressViewData =
  | { kind: "empty" }
  | {
      /**
       * Before the first completed re-test, every tier. Three facts and no
       * more: nothing here carries an earlier reading, a re-test's history or
       * a logged result.
       */
      kind: "day-one";
      /** Completed sessions on the current plan. */
      sessionsDone: number;
      /** What the plan asks for in all: six. */
      sessionsTotal: number;
      /** No subscription: "Sessions 2 to 6 are part of the Full program." Null for a subscriber. */
      fullProgramLine: string | null;
      /** No subscription: the RE-TEST row says the re-test comes with the Full program. */
      retestNeedsProgram: boolean;
      /** The reading the plan was built from. Null only if the row has no scores. */
      baselineReadiness: number | null;
      /** Null when the plan has no retest_date: the row says "Not scheduled". */
      retest: { dateLabel: string; daysUntilRetest: number } | null;
      /**
       * Subscribers only (null for free): weeks with both sessions, live
       * before any re-test. Its presence also adds the history empty state.
       * Free players get the top block alone: no locked card or button before
       * there is a re-test to show.
       */
      paidStreak: StreakData | null;
    }
  | ({ kind: "full"; history: HistoryRow[]; streak: StreakData } & ChartData)
  | {
      /**
       * Free tier. Carries only what the screen shows unlocked — the paid
       * chart, history and streak are never loaded for a free player, so the
       * locked cards render placeholders shaped by `readingCount`.
       */
      kind: "locked";
      currentReadiness: number;
      totalChange: number;
      /** Diagnoses on the account, baseline included. */
      readingCount: number;
    };

export function ProgressView({
  data,
  retestOpenFor = null,
  retestLocked = false,
}: {
  data: ProgressViewData;
  /** No subscription: the re-test block says its date has come and leads to the paywall. */
  retestLocked?: boolean;
  /**
   * The current plan's re-test is open: the in-sentence skill it tests
   * ("your third-shot drop"). Progress then leads with it in every state.
   */
  retestOpenFor?: string | null;
}) {
  const retestOpen = Boolean(retestOpenFor) && data.kind !== "empty";
  return (
    <main className="flex min-h-app-tabbed flex-col gap-8 px-6 py-8">
      <header className="pt-4">
        <h1 className="font-display text-2xl font-bold tracking-[-0.01em]">Progress</h1>
      </header>

      {/* Open re-test: the screen's main element and its one accent, in every
          state. Anything else that would be optic goes quiet under it. */}
      {retestOpen && (
        <RetestOpen
          variant="block"
          skillPhrase={retestOpenFor ?? undefined}
          locked={retestLocked}
          from="/progress"
        />
      )}

      {data.kind === "empty" && <EmptyPrompt />}
      {data.kind === "day-one" && <DayOneState data={data} retestOpen={retestOpen} />}
      {data.kind === "full" && <FullState data={data} retestOpen={retestOpen} />}
      {data.kind === "locked" && (
        <LockedState data={data} retestOpen={retestOpen} offerAbove={retestOpen && retestLocked} />
      )}
    </main>
  );
}

/* ── State 1: before the first re-test ────────────────────────── */
/**
 * The sessions are the page: this plan's count out of six, with a segment for
 * each. Under it, two readings in rows: the baseline readiness, and when the
 * re-test gives the score to compare it with. No date countdown as a
 * headline, no week or day count, no chart mark.
 *
 * The lit segments are the screen's one accent. An open re-test takes it (the
 * block above), so they go neutral, and the RE-TEST row gives way to that
 * block. Past six sessions the count holds at six.
 */
function DayOneState({
  data,
  retestOpen,
}: {
  data: Extract<ProgressViewData, { kind: "day-one" }>;
  /** The re-test block above already says it is open and how to take it. */
  retestOpen: boolean;
}) {
  const { retest } = data;
  const done = Math.max(0, Math.min(data.sessionsDone, data.sessionsTotal));
  const showReadiness = data.baselineReadiness !== null;
  // The re-test block above says it is open; this row would only repeat it.
  const showRetest = !retestOpen;
  return (
    <>
      <section className="flex flex-col gap-4">
        <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink-3">Sessions done</p>
        <p className="font-display text-[56px] font-extrabold leading-none tabular-nums">
          {done}
          <span className="text-[24px] font-bold text-ink-3"> of {data.sessionsTotal}</span>
        </p>
        {/* Decoration for the count above, so it is read once. */}
        <div className="flex gap-1.5" aria-hidden="true">
          {Array.from({ length: data.sessionsTotal }).map((_, i) => (
            <span
              key={i}
              className={`h-1.5 flex-1 rounded-full ${
                i < done ? (retestOpen ? "bg-ink-2" : "bg-optic") : "bg-line"
              }`}
            />
          ))}
        </div>
        {data.fullProgramLine && (
          <p className="text-pretty text-[16px] leading-[1.6] tabular-nums text-ink-2">{data.fullProgramLine}</p>
        )}
      </section>

      <div className="flex flex-col">
        {(showReadiness || showRetest) && (
          <div className={data.paidStreak ? "" : "border-b border-line"}>
            {showReadiness && (
              <div className="flex flex-col gap-2 border-t border-line py-5">
                <dl className="flex items-baseline justify-between gap-4">
                  <dt className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink-3">Readiness</dt>
                  <dd className="font-display text-[32px] font-extrabold leading-none tabular-nums">
                    {data.baselineReadiness}
                    <span className="font-mono text-[13px] font-normal tracking-[0.1em] text-ink-3"> /100</span>
                  </dd>
                </dl>
                <p className="text-pretty text-[16px] leading-[1.6] text-ink-2">
                  A score from your answers, not a DUPR estimate.
                </p>
              </div>
            )}
            {showRetest && (
              <div className="flex flex-col gap-2 border-t border-line py-5">
                <dl className="flex items-baseline justify-between gap-4">
                  <dt className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink-3">Re-test</dt>
                  <dd className="text-[16px] font-semibold leading-[1.3] tabular-nums text-ink">
                    {!retest
                      ? "Not scheduled"
                      : retest.daysUntilRetest > 0
                        ? `${retest.dateLabel} · in ${retest.daysUntilRetest} day${
                            retest.daysUntilRetest === 1 ? "" : "s"
                          }`
                        : // Not reached while the block above shows; never "in 0 days".
                          `${retest.dateLabel} · open now`}
                  </dd>
                </dl>
                <p className="text-pretty text-[16px] leading-[1.6] text-ink-2">
                  {data.retestNeedsProgram
                    ? "With the Full program, your re-test gives you a new score to compare with this one."
                    : "Your re-test gives you a new score to compare with this one."}
                </p>
              </div>
            )}
          </div>
        )}

        {data.paidStreak && <PaidBeforeRetest streak={data.paidStreak} retest={retest} />}
      </div>
    </>
  );
}

/**
 * A subscriber before their first re-test: what they pay for, unlocked, under
 * the same top block everyone gets. Weeks with both sessions is live; re-test
 * history (each row of which opens that re-test's breakdown) needs a re-test,
 * so it says when its first entry arrives. Neutral, no lock: nothing here is
 * withheld.
 */
function PaidBeforeRetest({
  streak,
  retest,
}: {
  streak: StreakData;
  retest: Extract<ProgressViewData, { kind: "day-one" }>["retest"];
}) {
  // A date only while it is ahead. Open (today or past) or unscheduled, the
  // line names the re-test instead; the block above says it is open.
  const when = retest && retest.daysUntilRetest > 0 ? retest.dateLabel : null;
  return (
    <div className="flex flex-col">
      <Section label="Re-test history">
        <p className="mt-2 text-pretty text-[16px] leading-[1.6] text-ink-2">
          {when ? `Your first entry lands ${when}.` : "Your first entry comes from your re-test."}
        </p>
      </Section>
      <StreakContent streak={streak} />
    </div>
  );
}

/* ── State 2: Full (paid) ─────────────────────────────────────── */
function FullState({
  data,
  retestOpen,
}: {
  data: Extract<ProgressViewData, { kind: "full" }>;
  retestOpen: boolean;
}) {
  const now = data.series.at(-1)?.readiness ?? 0;
  return (
    <>
      <section className="flex flex-col">
        <ReadinessNow now={now} totalChange={data.totalChange} />
        <p className="mt-6 font-mono text-[11px] uppercase tracking-[0.14em] text-ink-3">
          Readiness · {data.weeksSpan} week{data.weeksSpan === 1 ? "" : "s"}
        </p>
        <div className="mt-4">
          {/* The rising line is the screen's accent, unless the re-test holds it. */}
          <ReadinessChart points={data.series} muted={retestOpen} />
        </div>
        <div className="mt-3 flex min-h-[1.5em] justify-between font-mono text-[11px] uppercase leading-[1.5] tabular-nums tracking-[0.1em] text-ink-3">
          <span>
            <LocalDay iso={data.startAt} />
          </span>
          <span>
            <LocalDay iso={data.endAt} />
          </span>
        </div>
      </section>

      <div className="flex flex-col">
        {data.sessions && <SessionSeriesBlock sessions={data.sessions} />}
        <HistoryContent rows={data.history} />
        <StreakContent streak={data.streak} />
      </div>
    </>
  );
}

/* ── State 3: Locked (free) ───────────────────────────────────── */
function LockedState({
  data,
  retestOpen,
  offerAbove,
}: {
  data: Extract<ProgressViewData, { kind: "locked" }>;
  /** A re-test the player can take is the screen's one primary above; Unlock goes secondary. */
  retestOpen: boolean;
  /**
   * The block above is the locked one: its button already leads to the
   * paywall, so "Unlock Progress" is left out. One offer per screen.
   */
  offerAbove: boolean;
}) {
  return (
    <>
      <ReadinessNow now={data.currentReadiness} totalChange={data.totalChange} />

      <div className="flex flex-col gap-3.5">
        <LockedCard teaser="Your readiness line across every re-test, whichever way it went.">
          <ChartPlaceholder readings={data.readingCount} />
        </LockedCard>

        <LockedCard teaser="Re-test history, with how every skill moved each time.">
          <HistoryPlaceholder readings={data.readingCount} />
        </LockedCard>
      </div>

      {!offerAbove && <div className="flex-1" />}

      {/* No price on an entry point. The paywall this opens shows both plans
          with their full terms; a single price here picked one for the
          player and hid the other. The same rule holds for the Delta screen
          and Settings upgrade buttons. Only the paywall's own Continue
          button names a price, because it confirms the plan just chosen. */}
      {!offerAbove && (
      <Link
        href={paywallHref("/progress")}
        className={
          retestOpen
            ? "flex h-[52px] w-full items-center justify-center rounded-lg border border-line-strong bg-surface-2 text-[15px] font-semibold text-ink transition-colors hover:border-line-hover active:scale-[0.98]"
            : "flex h-[52px] w-full items-center justify-center rounded-lg bg-optic text-[15px] font-semibold text-optic-ink transition-colors hover:bg-optic-hover active:scale-[0.98]"
        }
      >
        Unlock Progress
      </Link>
      )}
    </>
  );
}

/**
 * The current readiness, set on the page: free and paid see the same number,
 * the same change since the first reading, and the same caveat.
 */
function ReadinessNow({ now, totalChange }: { now: number; totalChange: number }) {
  return (
    <section className="flex flex-col gap-3">
      <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink-3">Readiness now</p>
      <p className="font-display text-[72px] font-extrabold leading-none tabular-nums">
        {now}
        <span className="font-mono text-[15px] font-normal tracking-[0.1em] text-ink-3"> /100</span>
      </p>
      <SinceStart start={now - totalChange} now={now} />
      <p className="text-pretty text-[16px] leading-[1.6] text-ink-2">
        A score from your answers, not a DUPR estimate.
      </p>
    </section>
  );
}

/**
 * Both readings and what changed between them. An equal pair says NO CHANGE
 * in a neutral tone: "+0" in the accent read as a gain.
 */
function SinceStart({ start, now }: { start: number; now: number }) {
  const change = now - start;
  return (
    <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1 font-mono text-[13px] uppercase tabular-nums tracking-[0.1em]">
      <span className="text-ink-3">Since start</span>
      <span>
        <span className="text-ink-3">{start}</span>
        <span aria-hidden="true" className="px-1.5 text-ink-3">
          →
        </span>
        <span className="sr-only"> to </span>
        <span className="text-ink">{now}</span>
      </span>
      <ChangeText change={change} />
    </p>
  );
}

/** "+6", "−4" or NO CHANGE. Gains in ink: the accent belongs to the line or the button. */
function ChangeText({ change }: { change: number }) {
  if (change === 0) return <span className="text-ink-3">No change</span>;
  return (
    <span className={change > 0 ? "text-ink" : "text-danger"}>
      {change > 0 ? `+${change}` : `−${Math.abs(change)}`}
    </span>
  );
}

/* ── Full-state sections ──────────────────────────────────────── */
/** A section under the readiness block: a hairline, a mono label, its content. */
function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col border-t border-line py-6">
      <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink-3">{label}</p>
      {children}
    </section>
  );
}

/**
 * The subordinate practice series under the readiness line: the scores the
 * player logged in drill sessions over the same span. Context beside the
 * climb, not an input to it — readiness is computed from assessment answers
 * alone, and nothing logged here feeds the engine or the re-test delta.
 * Neutral, so the readiness line keeps the screen's one accent.
 */
function SessionSeriesBlock({ sessions }: { sessions: SessionSeries }) {
  const { drillName, values, max } = sessions;

  // Keep the readable progression short: the full chain when it's brief, else
  // just the endpoints so it never wraps into a wall of numbers.
  const progression =
    values.length <= 7
      ? values.join(" → ")
      : `${values[0]} → … → ${values[values.length - 1]}`;

  return (
    <Section label="Logged sessions">
      <p className="mt-2 text-[16px] font-semibold leading-[1.4] text-ink">{drillName}</p>
      <div className="mt-4">
        <SessionSparkline values={values} max={max} />
      </div>
      <div className="mt-3 flex items-baseline justify-between gap-4">
        <span className="font-mono text-[13px] tabular-nums text-ink-2">{progression}</span>
        <span className="font-mono text-[11px] uppercase tracking-[0.1em] text-ink-3">Of {max}</span>
      </div>
    </Section>
  );
}

/** Session-by-session dots on a thin line — subordinate to the readiness line. */
function SessionSparkline({ values, max }: { values: number[]; max: number }) {
  const n = values.length;
  const LEFT = 6;
  const RIGHT = 294;
  const TOP = 7;
  const BOTTOM = 33;

  const xFor = (i: number) =>
    n <= 1 ? (LEFT + RIGHT) / 2 : LEFT + (i / (n - 1)) * (RIGHT - LEFT);
  const yFor = (v: number) =>
    BOTTOM - (Math.max(0, Math.min(max, v)) / max) * (BOTTOM - TOP);

  const poly = values
    .map((v, i) => `${xFor(i).toFixed(1)},${yFor(v).toFixed(1)}`)
    .join(" ");

  return (
    <svg
      width="100%"
      height="40"
      viewBox="0 0 300 40"
      preserveAspectRatio="none"
      style={{ display: "block" }}
      aria-hidden="true"
    >
      <polyline
        points={poly}
        fill="none"
        stroke="#80807B"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {values.map((v, i) => {
        const last = i === n - 1;
        return (
          <circle
            key={i}
            cx={xFor(i)}
            cy={yFor(v)}
            r={last ? 3 : 2.2}
            fill={last ? "#F4F4F2" : "#B0B0AB"}
          />
        );
      })}
    </svg>
  );
}

/**
 * Every re-test row opens that re-test's full result, per-skill breakdown
 * included, at `/retest/[id]`. The baseline has nothing before it to compare
 * against, so it stays a plain row.
 */
function HistoryContent({ rows }: { rows: HistoryRow[] }) {
  return (
    <Section label="Re-test history">
      <ul className="mt-2 flex flex-col">
        {rows.map((row, i) => {
          const body = (
            <>
              <div className="flex flex-col gap-1">
                <span className="text-[16px] font-semibold leading-[1.3]">{row.label}</span>
                {/* The day is filled in by the browser: the line is held open so
                    the row doesn't grow when it arrives. */}
                <span className="min-h-[1.5em] font-mono text-[11px] uppercase leading-[1.5] tabular-nums tracking-[0.1em] text-ink-3">
                  <LocalDay iso={row.at} />
                </span>
              </div>
              <span className="flex items-baseline gap-3">
                {row.delta !== null && (
                  <span className="font-mono text-[13px] uppercase tabular-nums tracking-[0.1em]">
                    <ChangeText change={row.delta} />
                  </span>
                )}
                <span className="font-display text-[20px] font-bold tabular-nums">
                  <span className="sr-only">readiness </span>
                  {row.score}
                </span>
                {/* The baseline opens nothing; a hidden chevron keeps its score in the column. */}
                <span aria-hidden="true" className={row.id && i > 0 ? "text-ink-3" : "invisible"}>
                  ›
                </span>
              </span>
            </>
          );
          return (
            <li key={row.id ?? `${row.label}-${i}`} className={i > 0 ? "border-t border-line" : ""}>
              {row.id && i > 0 ? (
                <Link
                  href={retestHref(row.id)}
                  className="-mx-2 flex items-center justify-between gap-4 rounded-lg px-2 py-4 transition-colors hover:bg-[#17171A]"
                >
                  {body}
                  {/* The link's name comes from its content, so the day is
                      read with it once the browser has filled it in. */}
                  <span className="sr-only">. See the breakdown</span>
                </Link>
              ) : (
                <div className="flex items-center justify-between gap-4 py-4">{body}</div>
              )}
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

/**
 * A run of consecutive weeks in which both sessions were logged (see
 * `getWeeklyStreak`): a week counts when it holds `SESSIONS_PER_WEEK`
 * complete sessions, and an unfinished current week doesn't break the run.
 */
function StreakContent({ streak }: { streak: StreakData }) {
  return (
    <section className="flex items-end justify-between gap-4 border-y border-line py-6">
      <div className="flex flex-col gap-2">
        <p className="text-[16px] font-semibold leading-[1.3] text-ink">Weeks with both sessions</p>
        {/* A count of zero reads as a failure on a run not started yet. */}
        {streak.streakCount > 0 ? (
          <p className="flex items-baseline gap-2.5">
            <span className="font-display text-[32px] font-extrabold leading-none tabular-nums">
              {streak.streakCount}
            </span>
            <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink-3">In a row</span>
          </p>
        ) : (
          <p className="text-[16px] leading-[1.6] text-ink-2">Your first full week starts it.</p>
        )}
      </div>
      <span className="flex shrink-0 gap-1.5 pb-1.5" aria-hidden="true">
        {streak.weeks.map((hit, i) => (
          <span
            key={i}
            className={
              hit
                ? "h-2.5 w-2.5 rounded-full bg-ink-2"
                : "box-border h-2.5 w-2.5 rounded-full border border-line-strong"
            }
          />
        ))}
      </span>
    </section>
  );
}

/* ── Locked placeholders ──────────────────────────────────────── */
/**
 * Decoys for the locked cards: the right shape, no values. A flat run of
 * readings rather than a rising line — the placeholder shouldn't promise a
 * climb the player's own chart may not show.
 */
function ChartPlaceholder({ readings }: { readings: number }) {
  const n = Math.max(2, Math.min(readings, 8));
  const xs = Array.from({ length: n }, (_, i) => 12 + (i / (n - 1)) * 276);
  return (
    <>
      <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink-3">Readiness</p>
      <svg width="100%" height="120" viewBox="0 0 300 120" preserveAspectRatio="none" className="mt-3.5 block">
        <line x1="12" y1="24" x2="288" y2="24" stroke="#2E2E33" strokeDasharray="3 4" />
        <polyline points={xs.map((x) => `${x},70`).join(" ")} fill="none" stroke="#80807B" strokeWidth="2" />
        {xs.map((x) => (
          <circle key={x} cx={x} cy={70} r="3.5" fill="#80807B" />
        ))}
      </svg>
    </>
  );
}

function HistoryPlaceholder({ readings }: { readings: number }) {
  const rows = Math.max(2, Math.min(readings, 4));
  return (
    <>
      <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink-3">Re-test history</p>
      <div className="mt-2 flex flex-col">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className={`flex items-center justify-between py-4 ${i > 0 ? "border-t border-line" : ""}`}>
            <span className="text-[16px] font-semibold">{i === 0 ? "Baseline" : "Re-test"}</span>
            <span className="font-display text-[20px] font-bold text-ink-3">––</span>
          </div>
        ))}
      </div>
    </>
  );
}

function EmptyPrompt() {
  return (
    <p className="border-y border-line py-5 text-[16px] leading-[1.6] text-ink-2">
      No diagnosis yet.{" "}
      <Link href="/start" className="text-ink underline underline-offset-4">
        Take the assessment
      </Link>
      .
    </p>
  );
}
