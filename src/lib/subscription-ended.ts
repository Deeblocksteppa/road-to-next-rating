import { unstable_cache } from "next/cache";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { SessionAccess } from "@/lib/session-gate";
import { getStripe } from "@/lib/stripe";

/**
 * Whether this Stripe customer has a subscription that was live once and has
 * ended. A subscription Stripe lists as `canceled` was live (one that never
 * got its first payment ends `incomplete_expired`). Kept for ten minutes per
 * customer, so a blocked player's Home and plan don't ask Stripe on every
 * load; a thrown error is not kept.
 */
const hasCanceledSubscription = unstable_cache(
  async (customer: string): Promise<boolean> => {
    const subscriptions = await getStripe().subscriptions.list(
      { customer, status: "canceled", limit: 1 },
      { timeout: 2500, maxNetworkRetries: 0 }
    );
    return subscriptions.data.length > 0;
  },
  ["stripe-canceled-subscription"],
  { revalidate: 600 }
);

/**
 * Whether a player without a subscription once had one. Server only (it asks
 * Stripe). For wording only: Home and the plan say "Your subscription has
 * ended." to such a player where a never-subscribed one reads "Your free
 * session is done." It decides nothing about access; `log_drill_session` and
 * `saveRetest` do that from `profiles.subscription_status`.
 *
 * The profile keeps no record of a past subscription (`clearSubscription`
 * resets every billing column but the Stripe customer), and nothing else on
 * it is proof:
 *   - the customer id alone isn't: the paywall writes it when Checkout is
 *     opened, paid or not;
 *   - nor is a session count above the free allowance: the counter was
 *     backfilled from every log on the account, including sessions logged
 *     free before there was a gate.
 * So the answer is Stripe's: a canceled subscription on the account's
 * customer. No customer, no question asked.
 *
 * Any failure answers false, and the player reads the free line, which is
 * also true of them: the screen never errors on Stripe and waits on it at
 * most a couple of seconds. Call it only for a blocked player.
 */
export async function subscriptionHasEnded(
  supabase: SupabaseClient,
  userId: string,
  access: Pick<SessionAccess, "known" | "subscribed">
): Promise<boolean> {
  if (!access.known || access.subscribed) return false;
  try {
    const { data, error } = await supabase
      .from("profiles")
      .select("stripe_customer_id")
      .eq("id", userId)
      .maybeSingle();
    if (error) throw error;
    const customer = typeof data?.stripe_customer_id === "string" ? data.stripe_customer_id : null;
    if (!customer) return false;
    return await hasCanceledSubscription(customer);
  } catch (error) {
    console.error("subscriptionHasEnded: could not check, showing the free line", error);
    return false;
  }
}
