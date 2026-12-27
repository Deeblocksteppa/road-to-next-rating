/**
 * What a page view may tell Vercel Web Analytics. Pure functions, used by
 * `src/components/PageAnalytics.tsx` and tested in `analytics-scrub.test.ts`.
 *
 * Three rules:
 *   1. Only a known route template is ever sent, as both the URL's path and
 *      the route. Anything that matches none is "/404". Never a query, a hash
 *      or a path segment the app didn't write itself.
 *   2. A page view whose referrer is another site's full address (anything
 *      beyond its bare origin) is dropped whole, since Vercel would record
 *      that address.
 *   3. A browser the owner marked as their own (`?me=1`) sends nothing at all
 *      (`ownDevice`, below).
 *
 * The first two are about the request's body. The request's Referer header is
 * the browser's, not this code's: `next.config.mjs` sets
 * `Referrer-Policy: strict-origin` on every page so it carries the origin only.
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
 * A referrer that can't be read is treated the same. An empty referrer keeps
 * the view, and so does this site's own (see `sameSite`), which Vercel's
 * script never sends. "www." is NOT treated as this site, and neither is this
 * hostname on another port: with a path, either drops the view.
 */
export function referrerLeaks(referrer: string, ownOrigin: string): boolean {
  if (!referrer) return false;
  let ref: URL;
  try {
    ref = new URL(referrer);
  } catch {
    return true;
  }
  if (sameSite(ref, referrer, ownOrigin)) return false;
  if (referrer.includes("@")) return true;
  if (ref.username || ref.password) return true;
  if (ref.pathname !== "/" && ref.pathname !== "") return true;
  if (ref.search || referrer.includes("?")) return true;
  if (ref.hash || referrer.includes("#")) return true;
  if (ref.hostname.split(".").some(tokenLike)) return true;
  return false;
}

/**
 * True only for a referrer Vercel's script leaves out by itself. The script's
 * test is `referrer.includes(location.host)` (read in script.js v1,
 * 2026-12-10), and `host` is the hostname plus any non-default port. So the
 * exemption needs the same host, port included (any scheme), and the host
 * written in the referrer as the script would look for it. Anything else goes
 * through the ordinary checks: this hostname on another port is another site.
 */
function sameSite(ref: URL, referrer: string, ownOrigin: string): boolean {
  let own: string;
  try {
    own = new URL(ownOrigin).host;
  } catch {
    return false;
  }
  return own !== "" && ref.host === own && referrer.includes(own);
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

/**
 * The flag that marks a browser as the owner's own. Not under the app's
 * "rtnr:" prefix, on purpose: deleting an account clears every "rtnr:" key
 * (`device-data.ts`), and deleting a test account must not quietly start
 * counting this browser again.
 */
export const OWN_DEVICE_KEY = "analytics-own-device";
const OWN_DEVICE_ON = "1";

type FlagStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** What an address asks for: "1" (`?me=1`), "0" (`?me=0`), or nothing. */
export function ownDeviceParam(search: string): "0" | "1" | null {
  const me = new URLSearchParams(search).get("me");
  return me === "0" || me === "1" ? me : null;
}

/** The query a redirect may carry on: `?me=1` or `?me=0`, never anything else. */
export function ownDeviceQuery(search: string): "" | "?me=0" | "?me=1" {
  const me = ownDeviceParam(search);
  return me ? `?me=${me}` : "";
}

/**
 * The same address without `me`, everything else kept. Once the flag is
 * stored the address has done its job, and a copied or shared link must not
 * mark somebody else's browser.
 */
export function withoutOwnDeviceParam(href: string): string {
  const url = new URL(href);
  url.searchParams.delete("me");
  return url.href;
}

/**
 * Whether this browser's page views are counted. `?me=1` sets the flag and
 * `?me=0` removes it before the flag is read, so the first `?me=1` view is
 * already left out. The answer is what storage holds afterwards, not what was
 * asked for: with storage blocked nothing can be remembered, so visits count
 * as normal, `?me=1` included.
 *
 * `storage` is a function because reading `window.localStorage` can itself
 * throw. Without `?me=` it only reads: other visitors get nothing stored.
 */
export function ownDevice(
  search: string,
  storage: () => FlagStorage
): { asked: boolean; counted: boolean } {
  const me = ownDeviceParam(search);
  try {
    if (me === "1") storage().setItem(OWN_DEVICE_KEY, OWN_DEVICE_ON);
    if (me === "0") storage().removeItem(OWN_DEVICE_KEY);
  } catch {
    // Blocked or full: the read below says where that leaves this browser.
  }
  let counted = true;
  try {
    counted = storage().getItem(OWN_DEVICE_KEY) !== OWN_DEVICE_ON;
  } catch {
    // Blocked: counted, like any visitor.
  }
  return { asked: me !== null, counted };
}

type Event = { type: "pageview" | "event"; url: string };

/**
 * `beforeSend` as a pure function, all three rules: nothing from the owner's
 * own browser, then `scrubEvent`.
 */
export function viewToSend<E extends Event>(
  event: E,
  page: { search: string; storage: () => FlagStorage; referrer: string; origin: string }
): E | null {
  if (!ownDevice(page.search, page.storage).counted) return null;
  return scrubEvent(event, page.referrer, page.origin);
}

/**
 * Rules 1 and 2: page views only, the URL reduced to its template, and the
 * whole view dropped when the referrer would leak.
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
