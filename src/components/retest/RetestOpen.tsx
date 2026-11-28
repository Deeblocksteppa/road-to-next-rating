import Link from "next/link";

import { FULL_PROGRAM_LINK, paywallHref } from "@/components/session/SessionGate";

/** The re-test date has come for a player without a subscription. The owner's wording. */
export const RETEST_DATE_HEADING = "Your re-test date is here.";
export const RETEST_DATE_BODY =
  "The re-test is part of the Full program. Same twelve questions, about four minutes, and your next plan starts from the result.";

const BUTTON =
  "bg-optic text-[15px] font-semibold text-optic-ink transition-colors hover:bg-optic-hover active:scale-[0.98]";
const TEXT_LINK =
  "inline-flex min-h-11 items-center self-start text-[15px] text-ink-2 underline decoration-line-hover underline-offset-4 transition-colors hover:text-ink";

/**
 * The re-test, once its date has come. Shown wherever a player might look
 * for it, whatever else happened that day: Home used to offer it only in the
 * caption under the session button, and that caption gave way to "1 more
 * session this week" as soon as a session was logged, so on re-test day the
 * one entry point could disappear.
 *
 *   - `block`: the main element of a screen (Home, Progress). Flat:
 *     hairlines, no tinted card, and the button is its only accent. The
 *     session recap doesn't use it: there the re-test is the screen's own
 *     headline (`SessionCompleteScreen`).
 *   - `banner`: a compact line at the top of a screen (Plan), between
 *     hairlines, with the screen's one primary button.
 *
 * `locked`: the player has no subscription, and the re-test needs one
 * (`saveRetest` refuses, `/retest` redirects). Nothing here then says the
 * re-test is open or offers to take it. It says the date has come and that
 * the re-test is part of the Full program, and its one way on is the paywall
 * (re-test pitch, returning to `from`). That link is the screen's accent
 * only when nothing else on the screen is: with `quiet` (a session the player
 * can still start holds the accent) it is a text link.
 */
export function RetestOpen({
  skillPhrase,
  variant = "block",
  locked = false,
  quiet = false,
  from = "/plan",
}: {
  /** In-sentence skill label for the block: "your third-shot drop". */
  skillPhrase?: string;
  variant?: "block" | "banner";
  /** No subscription: the re-test can't be taken. */
  locked?: boolean;
  /** Locked only: something else on the screen is the main action. */
  quiet?: boolean;
  /** Locked only: where the paywall returns to. */
  from?: string;
}) {
  const offer = paywallHref(from, "retest");

  if (variant === "banner") {
    return (
      <section className="flex flex-col items-start gap-3 border-y border-line py-4">
        <p className="text-[16px] leading-[1.5] text-ink">
          {locked ? (
            <>
              <span className="font-semibold">{RETEST_DATE_HEADING}</span> It&apos;s part of the Full program.
            </>
          ) : (
            <>
              <span className="font-semibold">Your re-test is open.</span> See what moved.
            </>
          )}
        </p>
        {locked ? (
          <Link
            href={offer}
            className={
              quiet ? `-my-2.5 ${TEXT_LINK}` : `inline-flex h-11 items-center justify-center rounded-lg px-5 ${BUTTON}`
            }
          >
            {FULL_PROGRAM_LINK}
          </Link>
        ) : (
          <Link href="/retest" className={`inline-flex h-11 items-center justify-center rounded-lg px-5 ${BUTTON}`}>
            Take your re-test
          </Link>
        )}
      </section>
    );
  }

  if (locked) {
    return (
      <section className="flex flex-col gap-3 border-y border-line py-6">
        <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink-3">Re-test date</p>
        <h2 className="font-display text-[26px] font-extrabold leading-[1.15] tracking-[-0.01em]">
          {RETEST_DATE_HEADING}
        </h2>
        <p className="text-pretty text-[16px] leading-[1.6] text-ink-2">{RETEST_DATE_BODY}</p>
        <Link
          href={offer}
          className={
            quiet
              ? `-mb-2.5 ${TEXT_LINK}`
              : `mt-1 flex h-[52px] w-full items-center justify-center rounded-lg ${BUTTON}`
          }
        >
          {FULL_PROGRAM_LINK}
        </Link>
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-3 border-y border-line py-6">
      <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink-3">Re-test open</p>
      <h2 className="font-display text-[26px] font-extrabold leading-[1.15] tracking-[-0.01em]">
        {skillPhrase ? `Find out if ${skillPhrase} moved.` : "Find out what moved."}
      </h2>
      <p className="text-pretty text-[16px] leading-[1.6] text-ink-2">
        Answer the same twelve questions. It takes about four minutes, and your next plan
        starts from the result.
      </p>
      <Link href="/retest" className={`mt-1 flex h-[52px] w-full items-center justify-center rounded-lg ${BUTTON}`}>
        Take your re-test
      </Link>
    </section>
  );
}
