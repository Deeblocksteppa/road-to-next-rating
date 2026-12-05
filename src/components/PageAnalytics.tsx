"use client";

import { usePathname } from "next/navigation";
import { Analytics, type BeforeSendEvent } from "@vercel/analytics/react";

/*
 * Vercel Web Analytics, page views only (no custom events, no cookies).
 *
 * A page view carries two addresses: the URL, and a route. Both are scrubbed
 * before they leave the browser, so no player or record id and no token is
 * ever recorded:
 *   - the URL in `beforeSend`: any UUID in the path becomes ":id", and the
 *     query string and hash are dropped (auth links carry token_hash; ?next=,
 *     ?saved= and the like carry state);
 *   - the route here, from the pathname with the same UUID rule.
 * This uses the React component, not `@vercel/analytics/next`: the Next one
 * builds the route from the route's params, so a UUID that isn't a param (a
 * 404 such as /retest/<id>/anything) went out in the route untouched, and it
 * doesn't let the route be passed in.
 */
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

function scrubPath(path: string): string {
  return path.split(/[?#]/)[0].replace(UUID, ":id");
}

function scrubUrl(raw: string): string {
  try {
    const url = new URL(raw);
    return `${url.origin}${scrubPath(url.pathname)}`;
  } catch {
    return scrubPath(raw);
  }
}

/*
 * Checked in Vercel's script (v1, 2026-12-04): a view also carries the
 * referrer, but only when it is another site's (a same-host referrer is never
 * sent), and the browser's default policy gives other sites only their
 * origin. Nothing else in the payload names the visitor: the app never calls
 * identify, and there are no flags.
 */
function beforeSend(event: BeforeSendEvent): BeforeSendEvent | null {
  // Page views only: any custom event is dropped here on purpose.
  if (event.type !== "pageview") return null;
  return { ...event, url: scrubUrl(event.url) };
}

export function PageAnalytics() {
  const pathname = usePathname();
  const path = pathname ? scrubPath(pathname) : null;
  // A defined route turns off the script's own tracking; a view is sent
  // from here whenever the scrubbed path changes.
  return <Analytics framework="next" beforeSend={beforeSend} route={path} path={path} />;
}
