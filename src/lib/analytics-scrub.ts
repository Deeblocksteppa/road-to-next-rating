/**
 * What a page view may tell Vercel Web Analytics. Pure functions, used by
 * `src/components/PageAnalytics.tsx` and tested in `analytics-scrub.test.ts`.
 *
 * Two rules:
 *   1. Only a known route template is ever sent, as both the URL's path and
 *      the route. Anything that matches none is "/404". Never a query, a hash
 *      or a path segment the app didn't write itself.
 *   2. A page view whose referrer is another site's full address (anything
 *      beyond its bare origin) is dropped whole, since Vercel would record
 *      that address.
 */

/**
 * Every page in `src/app` (route handlers under `/api` and `/auth/callback`,
 * `/auth/confirm` only redirect and never render). Add a page here when one is
 * added there; until then it is counted as "/404".
 */
export const ROUTE_TEMPLATES = [
  "/",
  "/start",
  "/signup",
  "/home",
  "/plan",
  "/progress",
  "/session",
  "/paywall",
  "/paywall/success",
  "/retest",
  "/retest/:id",
  "/retest/:id/next",
  "/settings",
  "/settings/manage",
  "/settings/delete",
  "/login",
  "/forgot-password",
  "/reset-password",
  "/auth/link-error",
  "/terms",
  "/privacy",
  "/refunds",
  "/unsubscribe",
] as const;

export const UNKNOWN_ROUTE = "/404";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TEMPLATES = ROUTE_TEMPLATES.map((t) => t.split("/").filter(Boolean));

/**
 * The route template a path belongs to, or "/404". ":id" takes a UUID only
 * (the app's ids are UUIDs). Matching is exact and case-sensitive, as Next's
 * routing is; one trailing slash is ignored. Query and hash are cut off first.
 */
export function routeTemplate(path: string): string {
  const pathname = path.split(/[?#]/)[0];
  if (!pathname.startsWith("/")) return UNKNOWN_ROUTE;
  const parts = pathname.split("/").filter(Boolean);
  // An empty segment in the middle ("/plan//x") is not a page.
  if (pathname !== "/" && pathname.replace(/\/$/, "").includes("//")) return UNKNOWN_ROUTE;

  for (let i = 0; i < TEMPLATES.length; i++) {
    const template = TEMPLATES[i];
    if (template.length !== parts.length) continue;
    const match = template.every((seg: string, j: number) =>
      seg === ":id" ? UUID.test(parts[j]) : seg === parts[j]
    );
    if (match) return ROUTE_TEMPLATES[i];
  }
  return UNKNOWN_ROUTE;
}

/**
 * A host label that looks like an id or a token rather than a name. The
 * length cut also catches long punycode (IDN) labels, which over-drops a few
 * real sites: acceptable, it only loses counts.
 */
function tokenLike(label: string): boolean {
  return (
    UUID.test(label) ||
    /^[0-9a-f]{32}$/i.test(label) ||
    label.length >= 24
  );
}

/**
 * True when a page view should be dropped because of its referrer: it is
 * another origin's, and has anything beyond the bare origin (a path other
 * than "/", a query, a hash, an "@", or an id- or token-like host label).
 * A referrer that can't be read is treated the same. An empty referrer, or one
 * whose hostname is exactly this site's (any scheme or port), keeps the view:
 * Vercel's script skips any referrer containing this site's host (read in
 * script.debug.js v1, 2026-12-04), and an exact hostname is a strict subset
 * of that. "www." is NOT treated as this site, so a www referrer with a path
 * still drops the view in case the script compares hosts exactly.
 */
export function referrerLeaks(referrer: string, ownOrigin: string): boolean {
  if (!referrer) return false;
  let ref: URL;
  try {
    ref = new URL(referrer);
  } catch {
    return true;
  }
  if (sameSite(ref.hostname, ownOrigin)) return false;
  if (referrer.includes("@")) return true;
  if (ref.username || ref.password) return true;
  if (ref.pathname !== "/" && ref.pathname !== "") return true;
  if (ref.search || referrer.includes("?")) return true;
  if (ref.hash || referrer.includes("#")) return true;
  if (ref.hostname.split(".").some(tokenLike)) return true;
  return false;
}

function sameSite(hostname: string, ownOrigin: string): boolean {
  let own: string;
  try {
    own = new URL(ownOrigin).hostname;
  } catch {
    return false;
  }
  return hostname !== "" && hostname.toLowerCase() === own.toLowerCase();
}

const KNOWN = new Set<string>(ROUTE_TEMPLATES);

/**
 * The URL to send: the origin and the route template, nothing else. The URL
 * the script hands over is built from the route `PageAnalytics` passes, so its
 * path is usually a template already ("/retest/:id") and is kept as it is;
 * any other path goes through `routeTemplate`. A relative URL is read against
 * this site's origin and sent back relative.
 */
export function scrubbedUrl(url: string, ownOrigin: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url, ownOrigin);
  } catch {
    return `${ownOrigin}${UNKNOWN_ROUTE}`;
  }
  // Only this site's own origin is ever sent.
  if (parsed.origin !== new URL(ownOrigin).origin) return `${ownOrigin}${UNKNOWN_ROUTE}`;
  const pathname =
    parsed.pathname.length > 1 ? parsed.pathname.replace(/\/$/, "") : parsed.pathname;
  const path = KNOWN.has(pathname) ? pathname : routeTemplate(pathname);
  return url.startsWith("/") && !url.startsWith("//") ? path : `${parsed.origin}${path}`;
}

type Event = { type: "pageview" | "event"; url: string };

/**
 * `beforeSend` as a pure function: page views only, the URL reduced to its
 * template, and the whole view dropped when the referrer would leak.
 */
export function scrubEvent<E extends Event>(
  event: E,
  referrer: string,
  ownOrigin: string
): E | null {
  if (event.type !== "pageview") return null;
  if (referrerLeaks(referrer, ownOrigin)) return null;
  return { ...event, url: scrubbedUrl(event.url, ownOrigin) };
}
