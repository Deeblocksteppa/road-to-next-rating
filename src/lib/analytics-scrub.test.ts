/**
 * Checks for `analytics-scrub.ts`: what a page view may send to Vercel Web
 * Analytics (route templates only) and when it is dropped (a referrer that
 * is another site's full address, or the owner's own browser), plus the
 * site-wide Referrer-Policy that keeps page addresses out of the request's
 * header.
 *
 *   npx tsx src/lib/analytics-scrub.test.ts
 *
 * Exits non-zero if any check fails. No browser, no network.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";

import {
  OWN_DEVICE_KEY,
  ROUTE_TEMPLATES,
  UNKNOWN_ROUTE,
  ownDevice,
  ownDeviceParam,
  ownDeviceQuery,
  referrerLeaks,
  routeTemplate,
  scrubEvent,
  scrubbedUrl,
  viewToSend,
  withoutOwnDeviceParam,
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
keeps(`https://roadtonextrating.com:443/plan?x=1`); // the default port written out is the same host
drops(`https://roadtonextrating.com:8443/plan`); // this hostname on another port is another site
keeps("https://roadtonextrating.com:8443/"); // another port, bare: kept by the ordinary rule
// The script looks for the host as written, so a spelling it wouldn't match
// is not exempt (a browser always hands over lower case).
drops(`https://RoadToNextRating.com/plan?x=1`);
keeps("https://www.roadtonextrating.com/"); // www, bare: kept by the ordinary rule

// A site on a port of its own (local, or a host that isn't on 443): the
// script compares `location.host`, port included, so the exemption must too.
const LOCAL = "http://localhost:3000";
const LOCAL_ID = `/paywall/success?session_id=cs_test_a1b2c3`;
check("own port: this site's referrer keeps the view", referrerLeaks(`${LOCAL}${LOCAL_ID}`, LOCAL), false);
check("own port: another port with a path drops", referrerLeaks(`http://localhost:4000${LOCAL_ID}`, LOCAL), true);
check("own port: no port with a path drops", referrerLeaks(`http://localhost${LOCAL_ID}`, LOCAL), true);
check("own port: another port, bare, keeps", referrerLeaks("http://localhost:4000/", LOCAL), false);
check("own port: a longer port is not this one", referrerLeaks(`http://localhost:30000${LOCAL_ID}`, LOCAL), true);
// Every referrer the exemption keeps must be one the script leaves out, by
// its own test: `referrer.includes(location.host)`.
for (const [own, ref] of [
  [SITE, `${SITE}/retest/${ID}?next=/plan`],
  [SITE, "http://roadtonextrating.com/plan?x=1"],
  [SITE, "https://roadtonextrating.com:443/plan?x=1"],
  [LOCAL, `${LOCAL}${LOCAL_ID}`],
] as const) {
  check(`exempt referrer is one the script skips: ${ref}`, [referrerLeaks(ref, own), ref.includes(new URL(own).host)], [false, true]);
}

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

// ── Rule 3: the owner's own browsers ───────────────────────────────────

/** A stand-in for localStorage that also counts writes. */
function fakeStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const log = { writes: 0 };
  const store = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void (log.writes++, data.set(k, v)),
    removeItem: (k: string) => void (log.writes++, data.delete(k)),
  };
  return { open: () => store, data, log };
}
const blocked = () => {
  throw new Error("SecurityError");
};

{
  const s = fakeStorage();
  check("no flag: counted, no notice", ownDevice("", s.open), { asked: false, counted: true });
  check("another query: counted, no notice", ownDevice("?saved=1&x=me", s.open), { asked: false, counted: true });
  check("an ordinary visit writes nothing", [s.log.writes, s.data.size], [0, 0]);

  check("?me=1 on first load: already not counted", ownDevice("?me=1", s.open), { asked: true, counted: false });
  check("?me=1 saves the flag", s.data.get(OWN_DEVICE_KEY), "1");
  check("flag set: later pages not counted, no notice", ownDevice("", s.open), { asked: false, counted: false });
  check("flag set: ?me=1 again changes nothing", ownDevice("?next=/plan&me=1", s.open), { asked: true, counted: false });

  check("?me=0: counted from that view on", ownDevice("?me=0", s.open), { asked: true, counted: true });
  check("?me=0 removes the flag", s.data.has(OWN_DEVICE_KEY), false);
  check("after ?me=0: counted, no notice", ownDevice("", s.open), { asked: false, counted: true });
}
check("?me=0 with no flag: counted", ownDevice("?me=0", fakeStorage().open), { asked: true, counted: true });
check("a flag with another value is not the flag", ownDevice("", fakeStorage({ [OWN_DEVICE_KEY]: "0" }).open).counted, true);

check("storage blocked: counted", ownDevice("", blocked), { asked: false, counted: true });
check("storage blocked, ?me=1: counted, and says so", ownDevice("?me=1", blocked), { asked: true, counted: true });
check("storage blocked, ?me=0: counted", ownDevice("?me=0", blocked), { asked: true, counted: true });
{
  // Reads work, writes don't (storage full, some private modes).
  const s = fakeStorage().open();
  const readOnly = () => ({ ...s, setItem: blocked, removeItem: blocked });
  check("writes blocked, ?me=1: counted, and says so", ownDevice("?me=1", readOnly), { asked: true, counted: true });
}

for (const [search, me] of [
  ["?me=1", "1"],
  ["?me=0", "0"],
  ["?a=b&me=1", "1"],
  ["", null],
  ["?me=", null],
  ["?me=2", null],
  ["?me=true", null],
  ["?ME=1", null],
  ["?me=1%26next%3D/evil", null],
] as const) {
  check(`ownDeviceParam ${JSON.stringify(search)}`, ownDeviceParam(search), me);
  // A signed-in "/" goes to /home with this and nothing else from the query.
  check(`ownDeviceQuery ${JSON.stringify(search)}`, ownDeviceQuery(search), me ? `?me=${me}` : "");
}

// Deleting an account clears every "rtnr:" key; the flag must outlive that.
check("the flag is outside the app's cleared prefix", OWN_DEVICE_KEY.startsWith("rtnr:"), false);

// The whole decision, as `beforeSend` makes it.
{
  const send = (search: string, storage: Parameters<typeof ownDevice>[1], referrer = "") =>
    viewToSend({ type: "pageview", url: `${SITE}/plan${search}` }, { search, storage, referrer, origin: SITE });
  const sent = { type: "pageview", url: `${SITE}/plan` };
  const s = fakeStorage();
  check("beforeSend, flag absent: sent", send("", s.open), sent);
  check("beforeSend, ?me=1 on first load: dropped", send("?me=1", s.open), null);
  check("beforeSend, flag set: dropped", send("", s.open), null);
  check("beforeSend, ?me=0: sent, with no query", send("?me=0", s.open), sent);
  check("beforeSend, after ?me=0: sent", send("", s.open), sent);
  check("beforeSend, storage blocked: sent", send("", blocked), sent);
  check("beforeSend, storage blocked, ?me=1: sent, with no query", send("?me=1", blocked), sent);
  check("beforeSend, leaking referrer still dropped", send("", s.open, "https://example.com/post/1"), null);
  check(
    "beforeSend, custom event still dropped",
    viewToSend({ type: "event", url: `${SITE}/plan` }, { search: "", storage: s.open, referrer: "", origin: SITE }),
    null
  );
}

// `me` leaves the address bar; nothing else does.
check("address, me only", withoutOwnDeviceParam(`${SITE}/?me=1`), `${SITE}/`);
check("address, others and hash kept", withoutOwnDeviceParam(`${SITE}/login?a=1&me=0&b=2#x`), `${SITE}/login?a=1&b=2#x`);
check("address, no me", withoutOwnDeviceParam(`${SITE}/plan?drill=x`), `${SITE}/plan?drill=x`);

// ── The Referer header ─────────────────────────────────────────────────

// The rules above cover the request's body. Its Referer header is the
// browser's, and only the page's referrer policy keeps a path or a query out
// of it: `next.config.mjs` must send strict-origin on every route. These read
// the config and the source, not a served response.
type HeaderRule = {
  source: string;
  has?: unknown;
  missing?: unknown;
  headers: { key: string; value: string }[];
};

/** Every source file under a directory. */
function sources(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...sources(full));
    else if (/\.(tsx?|mjs)$/.test(name) && !name.endsWith(".test.ts")) out.push(full);
  }
  return out;
}

async function referrerPolicyChecks() {
  const configFile = join(__dirname, "..", "..", "next.config.mjs");
  const config = (await import(pathToFileURL(configFile).href)).default;
  const rules: HeaderRule[] = typeof config.headers === "function" ? await config.headers() : [];
  // One rule, every path, no condition that could switch it off for a request.
  const everyRoute = rules.find((r) => r.source === "/:path*" && !r.has && !r.missing);
  const policy = everyRoute?.headers.find((h) => h.key.toLowerCase() === "referrer-policy")?.value;
  check("next.config: an unconditional header rule covers every route", Boolean(everyRoute), true);
  // strict-origin exactly. Site-wide no-referrer would also keep the path out,
  // but it makes a form posted before the page's script loads send
  // `Origin: null`, which Next's server actions and the auth actions can't read.
  check("next.config: Referrer-Policy is strict-origin", policy, "strict-origin");
  // No other rule may loosen it for some of the routes.
  const others = rules
    .filter((r) => r !== everyRoute)
    .flatMap((r) => r.headers)
    .filter((h) => h.key.toLowerCase() === "referrer-policy")
    .map((h) => h.value);
  check("next.config: no looser Referrer-Policy elsewhere", others.filter((v) => !["strict-origin", "no-referrer"].includes(v)), []);

  // A page's own `metadata.referrer` (a meta tag) overrides the header for
  // that page, and a `referrerPolicy` on a link, script, image or fetch
  // overrides it for that request. Only "no-referrer" is allowed, anywhere.
  const srcDir = join(__dirname, "..");
  const looser: string[] = [];
  let found = 0;
  for (const file of sources(srcDir)) {
    const text = readFileSync(file, "utf8");
    for (const m of Array.from(text.matchAll(/\breferrer(?:Policy)?\s*[:=]\s*\{?\s*(["'`])([^"'`]*)\1/g))) {
      found++;
      if (m[2] !== "no-referrer") looser.push(`${relative(srcDir, file)}: ${m[2]}`);
    }
    for (const m of Array.from(text.matchAll(/name=["']referrer["'][^>]*content=["']([^"']*)["']/g))) {
      found++;
      if (m[1] !== "no-referrer") looser.push(`${relative(srcDir, file)}: ${m[1]}`);
    }
  }
  check("src: no page or request sets a referrer policy looser than no-referrer", looser, []);
  // `/unsubscribe` sets no-referrer; finding none means the scan has stopped seeing it.
  check("src: the scan finds the unsubscribe page's no-referrer", found >= 1, true);
}

referrerPolicyChecks().then(() => {
  console.log(`${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
});
