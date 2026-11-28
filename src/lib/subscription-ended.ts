import type { SupabaseClient } from "@supabase/supabase-js";

import type { SessionAccess } from "@/lib/session-gate";
import { FREE_SESSIONS } from "@/lib/session-plan";
import { getStripe } from "@/lib/stripe";

/**
 * Whether a player without a subscription once had one. Server only (it can
 * ask Stripe). For wording only: Home and the plan say "Your subscription has
 * ended." to such a player where a never-subscribed one reads "Your free
 * session is done." It decides nothing about access; `log_drill_session` and
 * `saveRetest` do that from `profiles.subscription_status`.
 *
 * The profile keeps no record of a past subscription (`clearSubscription`
 * resets every billing column but the Stripe customer), so:
 *
 *   1. More sessions on the account than the free allowance: only a
 *      subscriber can log those. Certain, and no network call.
 *   2. Otherwise, a Stripe customer on the profile with a canceled
 *      subscription. The customer id alone proves nothing: the paywall writes
 *      it when Checkout is opened, paid or not. A subscription Stripe lists
 *      as `canceled` was live once (one that never got its first payment
 *      ends `incomplete_expired`).
 *
 * Any failure answers false, and the player reads the free line, which is
 * also true of them: the screen never waits long on Stripe or errors on it.
 * Call it only for a blocked player, so the Stripe read is rare.
 */
export async function subscriptionHasEnded(
  supabase: SupabaseClient,
  userId: string,
  access: Pick<SessionAccess, "known" | "subscribed" | "sessionsCompleted">,
  freeSessions: number = FREE_SESSIONS
): Promise<boolean> {
  if (!access.known || access.subscribed) return false;
  if (access.sessionsCompleted > freeSessions) return true;
  try {
    const { data, error } = await supabase
      .from("profiles")
      .select("stripe_customer_id")
      .eq("id", userId)
      .maybeSingle();
    if (error) throw error;
    const customer = typeof data?.stripe_customer_id === "string" ? data.stripe_customer_id : null;
    if (!customer) return false;
    const subscriptions = await getStripe().subscriptions.list(
      { customer, status: "canceled", limit: 1 },
      { timeout: 2500, maxNetworkRetries: 0 }
    );
    return subscriptions.data.length > 0;
  } catch (error) {
    console.error("subscriptionHasEnded: could not check, showing the free line", error);
    return false;
  }
}
