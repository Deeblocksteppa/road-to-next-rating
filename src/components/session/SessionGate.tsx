import Link from "next/link";

import { freeSessionsGateLine } from "@/lib/session-plan";

/** The one label for every link to the paywall from a blocked state. */
export const FULL_PROGRAM_LINK = "See the Full program";

/** The paywall, returning to `from` after checkout or Back. */
export function paywallHref(from: string): string {
  return `/paywall?from=${encodeURIComponent(from)}`;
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
 */
export function SessionGate({ from }: { from: string }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-pretty text-[16px] leading-[1.6] text-ink">
        {freeSessionsGateLine()}
      </p>
      <Link
        href={paywallHref(from)}
        className="inline-flex min-h-11 items-center self-start text-[15px] text-ink-2 underline decoration-line-hover underline-offset-4 transition-colors hover:text-ink"
      >
        {FULL_PROGRAM_LINK}
      </Link>
    </div>
  );
}
