import Link from "next/link";

import { SUBSCRIPTION_ENDED_GATE_LINE, freeSessionsGateLine, freeSessionsPhrase } from "@/lib/session-plan";

/** The one label for every link to the paywall from a blocked state. */
export const FULL_PROGRAM_LINK = "See the Full program";

/**
 * The paywall, returning to `from` after checkout or Back. `pitch` picks
 * its headline: "retest" for a player sent from a re-test they can't take;
 * otherwise the paywall opens on the Full program's sessions pitch.
 */
export function paywallHref(from: string, pitch?: "retest"): string {
  return `/paywall?from=${encodeURIComponent(from)}${pitch ? `&for=${pitch}` : ""}`;
}

/**
 * Where a start button was, for a player whose next drill log would be
 * refused (no subscription, no free sessions left): the line that says so,
 * and a text link to the paywall. Home and the plan both use it.
 *
 * Quiet on purpose: body text and an underlined link, no accent and no
 * button. The offer with the accent is on the recap of the last free session;
 * here the screen only has to be honest and leave one way on. It replaces the
 * start button and any line about "the next session": nothing on a blocked
 * screen promises one.
 *
 * `ended`: the player had a subscription and it has ended
 * (`subscriptionHasEnded`). They read that, not a line about a free session.
 */
export function SessionGate({
  from,
  ended = false,
  link = true,
}: {
  from: string;
  ended?: boolean;
  /**
   * False when the screen already carries the link to the paywall (the
   * locked re-test block): the sentence stays, so the player still reads
   * why there is no start button, and the screen makes one offer.
   */
  link?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-pretty text-[16px] leading-[1.6] text-ink">
        {ended ? SUBSCRIPTION_ENDED_GATE_LINE : freeSessionsGateLine()}
      </p>
      {link && (
        <Link
          href={paywallHref(from)}
          className="inline-flex min-h-11 items-center self-start text-[15px] text-ink-2 underline decoration-line-hover underline-offset-4 transition-colors hover:text-ink"
        >
          {FULL_PROGRAM_LINK}
        </Link>
      )}
    </div>
  );
}

/**
 * The deal, stated once and quietly while free sessions are left: "Your
 * first session is free. The rest is the Full program.", with the link on
 * "Full program". On the plan under "Start session" and on Home under its
 * start button, for a player with no subscription.
 *
 * Text with an inline link (its tap area widened, not its line), not a
 * second button: the start button keeps the screen's one accent.
 */
export function FreeDealLine({ from, className = "" }: { from: string; className?: string }) {
  return (
    <p className={`text-pretty text-[16px] leading-[1.6] text-ink-2 ${className}`}>
      {freeSessionsPhrase()} free. The rest is the{" "}
      <Link
        href={paywallHref(from)}
        className="relative whitespace-nowrap text-ink underline decoration-line-hover underline-offset-4 after:absolute after:-inset-x-2 after:-inset-y-3 after:content-['']"
      >
        Full program
      </Link>
      .
    </p>
  );
}
