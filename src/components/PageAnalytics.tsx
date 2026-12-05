"use client";

import { usePathname } from "next/navigation";
import { Analytics, type BeforeSendEvent } from "@vercel/analytics/react";

import { routeTemplate, scrubEvent } from "@/lib/analytics-scrub";

/*
 * Vercel Web Analytics, page views only (no custom events, no cookies).
 *
 * A page view carries two addresses, the URL and a route, and both are only
 * ever one of the app's route templates (`ROUTE_TEMPLATES`), or "/404":
 * never a query, a hash, an id or any other path the visitor typed. A view
 * whose referrer is another site's full address is dropped whole. Client-side
 * navigation doesn't change `document.referrer`, so that drop covers every
 * view until the next full page load, not just the first. The rules and their
 * tests: `src/lib/analytics-scrub.ts`.
 *
 * This uses the React component, not `@vercel/analytics/next`: the Next one
 * builds the route itself and can't be given one.
 *
 * Checked in Vercel's script (v1, 2026-12-04): besides these, a view carries
 * the referrer only when it is another host's, and a user id or traits only
 * after an `identify` call, which the app never makes.
 */
function beforeSend(event: BeforeSendEvent): BeforeSendEvent | null {
  // Custom events are dropped too: page views only, on purpose.
  return scrubEvent(event, document.referrer, window.location.origin);
}

export function PageAnalytics() {
  const pathname = usePathname();
  const route = pathname ? routeTemplate(pathname) : null;
  // A defined route turns off the script's own tracking; a view is sent from
  // here whenever the template changes.
  return <Analytics framework="next" beforeSend={beforeSend} route={route} path={route} />;
}
