import { safeNextPath } from "@/lib/auth-redirect";

/** Where to send the user when `from` is missing or isn't a safe path. */
export const DEFAULT_RETURN = "/home";

/**
 * Clamp a `from`/`returnTo` value to a same-site relative path.
 *
 * This value arrives from the query string, so it's attacker-controllable. It
 * feeds both the paywall's back link and the post-checkout redirect — without
 * this, `/paywall?from=https://evil.com` would turn either into an open
 * redirect, which is a credible phishing vector on a page that has just sent
 * the user through a payment flow.
 *
 * The check is `safeNextPath`'s, the one the auth links use: a path that
 * starts with one `/`, has no control character or backslash anywhere (URL
 * parsing drops a tab, so `/%09/evil.com` would become `//evil.com`), and
 * still resolves to this site.
 */
export function safeReturn(returnTo: string | null | undefined): string {
  return safeNextPath(returnTo) ?? DEFAULT_RETURN;
}
