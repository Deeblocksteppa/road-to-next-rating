/**
 * Checks for `analytics-scrub.ts`: what a page view may send to Vercel Web
 * Analytics (route templates only) and when it is dropped (a referrer that
 * is another site's full address).
 *
 *   npx tsx src/lib/analytics-scrub.test.ts
 *
 * Exits non-zero if any check fails. No browser, no network.
 */
import { readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

import {
  ROUTE_TEMPLATES,
  UNKNOWN_ROUTE,
  referrerLeaks,
  routeTemplate,
  scrubEvent,
  scrubbedUrl,
} from "./analytics-scrub";

let failed = 0;
let passed = 0;
function check(name: string, actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) === JSON.stringify(expected)) {
    passed++;
  } else {
    failed++;
    console.error(`✗ ${name}\n    expected ${JSON.stringify(expected)}\n    got      ${JSON.stringify(actual)}`);
  }
}

const SITE = "https://roadtonextrating.com";
const ID = "3f2b8c1e-9a4d-4e7f-b6a5-0c1d2e3f4a5b";

// ── Rule 1: route templates ────────────────────────────────────────────

// Every template matches itself (":id" given a UUID).
for (const t of ROUTE_TEMPLATES) {
  check(`template ${t}`, routeTemplate(t.replace(":id", ID)), t);
}

// The list covers every page in src/app, and nothing that isn't one.
function pages(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...pages(full));
    else if (name === "page.tsx") out.push(full);
  }
  return out;
}
const appDir = join(__dirname, "..", "app");
const fromDisk = pages(appDir)
  .map((f) => {
    const segs = relative(appDir, f).split(sep).slice(0, -1);
    const kept = segs
      .filter((s) => !/^\(.*\)$/.test(s)) // route groups add no segment
      .map((s) => (s === "[id]" ? ":id" : s));
    return "/" + kept.join("/");
  })
  .sort();
check("ROUTE_TEMPLATES lists every page in src/app", [...ROUTE_TEMPLATES].sort(), fromDisk);

// IDs and unknown values in :id.
check("re-test id", routeTemplate(`/retest/${ID}`), "/retest/:id");
check("re-test id, upper case", routeTemplate(`/retest/${ID.toUpperCase()}`), "/retest/:id");
check("re-test next", routeTemplate(`/retest/${ID}/next`), "/retest/:id/next");
check(":id must be a UUID", routeTemplate("/retest/abc"), UNKNOWN_ROUTE);
check(":id must be a whole UUID", routeTemplate(`/retest/${ID}x`), UNKNOWN_ROUTE);
check("an email in :id", routeTemplate("/retest/someone@example.com"), UNKNOWN_ROUTE);

// Unknown paths, ids, emails and tokens anywhere else.
check("unknown page", routeTemplate("/admin"), UNKNOWN_ROUTE);
check("UUID under a static page", routeTemplate(`/privacy/${ID}`), UNKNOWN_ROUTE);
check("UUID as a page", routeTemplate(`/${ID}`), UNKNOWN_ROUTE);
check("email as a page", routeTemplate("/someone@example.com"), UNKNOWN_ROUTE);
check("encoded email", routeTemplate("/someone%40example.com"), UNKNOWN_ROUTE);
check("token as a page", routeTemplate("/eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.abc.def"), UNKNOWN_ROUTE);
check("extra segment after a page", routeTemplate("/plan/extra"), UNKNOWN_ROUTE);
check("API route is not a page", routeTemplate("/api/stripe/webhook"), UNKNOWN_ROUTE);
check("auth confirm is not a page", routeTemplate("/auth/confirm"), UNKNOWN_ROUTE);
check("case matters", routeTemplate("/Plan"), UNKNOWN_ROUTE);
check("double slash", routeTemplate("/plan//x"), UNKNOWN_ROUTE);
check("leading double slash", routeTemplate("//evil.com"), UNKNOWN_ROUTE);
check("not a path", routeTemplate("plan"), UNKNOWN_ROUTE);
check("empty", routeTemplate(""), UNKNOWN_ROUTE);
check("one trailing slash", routeTemplate("/plan/"), "/plan");

// Queries and hashes never survive.
check("query dropped", routeTemplate("/plan?saved=1"), "/plan");
check("hash dropped", routeTemplate("/reset-password#access_token=abc"), "/reset-password");
check("redirect with ?next=", routeTemplate(`/login?next=%2Fretest%2F${ID}`), "/login");
check("email in a query", routeTemplate("/login?email=someone@example.com"), "/login");
check("unsubscribe token", routeTemplate("/unsubscribe?token=abc.def"), "/unsubscribe");
check("checkout session", routeTemplate("/paywall/success?session_id=cs_test_123&from=/plan"), "/paywall/success");

// The URL sent: origin and template only.
check("url, plan", scrubbedUrl(`${SITE}/plan?saved=1#x`, SITE), `${SITE}/plan`);
check("url, re-test", scrubbedUrl(`${SITE}/retest/${ID}?x=1`, SITE), `${SITE}/retest/:id`);
check("url, login with next", scrubbedUrl(`${SITE}/login?next=/retest/${ID}`, SITE), `${SITE}/login`);
check("url, unknown", scrubbedUrl(`${SITE}/someone@example.com`, SITE), `${SITE}/404`);
check("url, credentials stripped", scrubbedUrl(`https://user:pw@roadtonextrating.com/plan`, SITE), `${SITE}/plan`);
check("url, unreadable", scrubbedUrl("not a url", SITE), `${SITE}/404`);

// What the script actually hands beforeSend: a URL built from the route
// PageAnalytics passed, so its path is already a template. It must survive.
for (const t of ROUTE_TEMPLATES) {
  check(`url, template in ${t}`, scrubbedUrl(`${SITE}${t}`, SITE), `${SITE}${t}`);
  check(`url, relative template ${t}`, scrubbedUrl(t, SITE), t);
}
check("url, relative with query", scrubbedUrl(`/retest/${ID}?x=1`, SITE), "/retest/:id");
check("url, template with a trailing slash", scrubbedUrl(`${SITE}/retest/:id/`, SITE), `${SITE}/retest/:id`);
check("url, relative unknown", scrubbedUrl("/someone@example.com", SITE), "/404");
check("url, protocol-relative", scrubbedUrl("//evil.com/plan", SITE), `${SITE}/404`);
check("url, another origin", scrubbedUrl("https://evil.com/plan", SITE), `${SITE}/404`);

// ── Rule 2: referrers ──────────────────────────────────────────────────

const keeps = (ref: string) => check(`keeps view, referrer ${JSON.stringify(ref)}`, referrerLeaks(ref, SITE), false);
const drops = (ref: string) => check(`drops view, referrer ${JSON.stringify(ref)}`, referrerLeaks(ref, SITE), true);

keeps("");
keeps("https://www.google.com/");
keeps("https://www.google.com");
keeps("https://checkout.stripe.com/");
keeps("https://l.facebook.com/");
keeps("http://localhost:3000/"); // another origin, bare
keeps(`${SITE}/retest/${ID}?next=/plan`); // this site's: never sent by the script
keeps(`http://roadtonextrating.com/plan?x=1`); // this site over http
drops(`https://www.roadtonextrating.com/login?next=/plan`); // www is not treated as this site
keeps(`https://roadtonextrating.com:8443/plan`); // this site, another port
keeps(`https://RoadToNextRating.com/plan?x=1`); // hostnames are case-insensitive
keeps("https://www.roadtonextrating.com/"); // www, bare: kept by the ordinary rule

drops("https://www.google.com/search?q=pickleball");
drops("https://example.com/some/article");
drops("https://example.com/?ref=newsletter");
drops("https://example.com/#section");
drops("https://example.com/#");
drops("https://example.com/?");
drops(`https://example.com/u/${ID}`);
drops("https://mail.example.com/inbox/someone@example.com");
drops("https://someone@example.com/");
drops("https://user:pass@example.com/");
drops("https://example.com/?email=someone%40example.com");
drops("https://example.com/reset?token_hash=abc123");
drops(`https://${ID}.example.com/`);
drops("https://0123456789abcdef0123456789abcdef.example.com/");
drops("https://abcdefghijklmnopqrstuvwxyz.example.com/");
drops("not a url");
drops("https://roadtonextrating.com.evil.com/path"); // not this origin
drops("https://evilroadtonextrating.com/path"); // not this origin
drops("https://www.evil.com/?q=roadtonextrating.com"); // our name in the query
drops("https://checkout.stripe.com/c/pay/cs_test_a1b2c3"); // Stripe with a path

// ── beforeSend ─────────────────────────────────────────────────────────

check(
  "page view, no referrer",
  scrubEvent({ type: "pageview", url: `${SITE}/retest/${ID}?x=1` }, "", SITE),
  { type: "pageview", url: `${SITE}/retest/:id` }
);
check(
  "page view, bare referrer",
  scrubEvent({ type: "pageview", url: `${SITE}/login?next=/plan` }, "https://www.google.com/", SITE),
  { type: "pageview", url: `${SITE}/login` }
);
check(
  "page view, referrer with a path: dropped",
  scrubEvent({ type: "pageview", url: `${SITE}/` }, "https://example.com/post/1", SITE),
  null
);
check(
  "page view, referrer with a query: dropped",
  scrubEvent({ type: "pageview", url: `${SITE}/` }, "https://example.com/?utm=x", SITE),
  null
);
check(
  "page view, unknown path",
  scrubEvent({ type: "pageview", url: `${SITE}/someone@example.com` }, "", SITE),
  { type: "pageview", url: `${SITE}/404` }
);
check(
  "page view as the script sends it: re-test template kept",
  scrubEvent({ type: "pageview", url: `${SITE}/retest/:id` }, "", SITE),
  { type: "pageview", url: `${SITE}/retest/:id` }
);
check(
  "page view as the script sends it: relative template kept",
  scrubEvent({ type: "pageview", url: "/retest/:id/next" }, "", SITE),
  { type: "pageview", url: "/retest/:id/next" }
);
check(
  "stale referrer with a path drops a later client-side view too",
  scrubEvent({ type: "pageview", url: `${SITE}/plan` }, "https://example.com/post/1", SITE),
  null
);
check(
  "custom event: dropped",
  scrubEvent({ type: "event", url: `${SITE}/plan` }, "", SITE),
  null
);

console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
