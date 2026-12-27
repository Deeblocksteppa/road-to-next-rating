"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Analytics, type BeforeSendEvent } from "@vercel/analytics/react";

import { ownDevice, routeTemplate, viewToSend, withoutOwnDeviceParam } from "@/lib/analytics-scrub";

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
 * The owner's own browsers send nothing: opening any page with `?me=1` marks
 * the browser, `?me=0` unmarks it, and the page says which (`OwnDeviceNotice`).
 * The URL the script hands over is built from the route and has no query, so
 * the query is read from the address bar.
 *
 * This uses the React component, not `@vercel/analytics/next`: the Next one
 * builds the route itself and can't be given one.
 *
 * Checked in Vercel's script (v1, 2026-12-04): besides these, a view carries
 * the referrer only when it is another host's, and a user id or traits only
 * after an `identify` call, which the app never makes.
 *
 * All of that is the request's body. The script sends with a plain `fetch`
 * and no referrer policy of its own, so the request's Referer header follows
 * the page's: `next.config.mjs` sets `Referrer-Policy: strict-origin` on
 * every page, which keeps the page's path and query out of that header.
 *
 * What this code can't keep out: the request goes to this site's own origin,
 * so the browser attaches this site's cookies to it, as it does to every
 * request to the site, and a signed-in player's session cookie holds their
 * email and user id. Vercel receives that cookie on every page load anyway,
 * as the host. That analytics doesn't use it is Vercel's statement about its
 * product, not something this code enforces.
 */
function beforeSend(event: BeforeSendEvent): BeforeSendEvent | null {
  // Custom events are dropped too: page views only, on purpose.
  return viewToSend(event, {
    search: window.location.search,
    storage: () => window.localStorage,
    referrer: document.referrer,
    origin: window.location.origin,
  });
}

/**
 * One line at the top of the page after `?me=1` or `?me=0`, until the next
 * page. In the page's flow, so it covers nothing. It also sets the flag on
 * load, so a browser is marked even if the analytics script never runs, and
 * then takes `me` out of the address bar: a link copied from there must not
 * mark somebody else's browser.
 */
export function OwnDeviceNotice() {
  const pathname = usePathname();
  const [notice, setNotice] = useState<{ pathname: string; counted: boolean } | null>(null);

  useEffect(() => {
    const device = ownDevice(window.location.search, () => window.localStorage);
    if (!device.asked) {
      // Left the page it was shown on: gone for good, on Back too.
      setNotice((shown) => (shown?.pathname === pathname ? shown : null));
      return;
    }
    setNotice({ pathname, counted: device.counted });
    // After this commit, not in it: the router starts following
    // `replaceState` in an effect of its own, which runs after this one.
    const timer = setTimeout(() => {
      window.history.replaceState(null, "", withoutOwnDeviceParam(window.location.href));
    });
    return () => clearTimeout(timer);
  }, [pathname]);

  if (notice?.pathname !== pathname) return null;
  return (
    <p role="status" className="border-b border-line px-6 py-3 text-[16px] text-ink-2">
      {notice.counted ? "This device is counted" : "This device is not counted"}
    </p>
  );
}

export function PageAnalytics() {
  const pathname = usePathname();
  const route = pathname ? routeTemplate(pathname) : null;
  // A defined route turns off the script's own tracking; a view is sent from
  // here whenever the template changes.
  return <Analytics framework="next" beforeSend={beforeSend} route={route} path={route} />;
}
