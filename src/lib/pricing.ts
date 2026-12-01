/**
 * The subscription's prices as copy, and which billing period is offered
 * first. Shared by the paywall and the landing's pricing section, so the two
 * can't drift apart.
 *
 * What Stripe charges comes from the Price objects named by
 * STRIPE_PRICE_MONTHLY and STRIPE_PRICE_ANNUAL (`priceIdFor`, `stripe.ts`):
 * a change there has to change here too. Nothing here is server-only.
 */

export type BillingPlan = "monthly" | "annual";

/** Monthly first, on the paywall's cards and the landing's switch. */
export const PLAN_ORDER: readonly BillingPlan[] = ["monthly", "annual"];

/** The option selected before the player touches anything. */
export const DEFAULT_PLAN: BillingPlan = PLAN_ORDER[0];

export const PLAN_NAME: Record<BillingPlan, string> = { monthly: "Monthly", annual: "Annual" };

/** Dollars, for the arithmetic checks in `pricing.test.ts`. */
export const PRICE_AMOUNT: Record<BillingPlan, number> = { monthly: 7.99, annual: 79 };

export const PRICE: Record<BillingPlan, string> = { monthly: "$7.99", annual: "$79" };

/** "a month" / "a year". */
export const PERIOD: Record<BillingPlan, string> = { monthly: "a month", annual: "a year" };

/** "$7.99 a month" / "$79 a year". */
export function priceLine(plan: BillingPlan): string {
  return `${PRICE[plan]} ${PERIOD[plan]}`;
}

/** The yearly price as a month's: $79 / 12. */
export const ANNUAL_PER_MONTH = "$6.58";

/** Twelve monthly payments against one yearly one, rounded down. */
export const ANNUAL_SAVING_PERCENT = 17;
export const ANNUAL_SAVING_TAG = `SAVE ${ANNUAL_SAVING_PERCENT}%`;

/** The paywall's button: "Continue · $7.99 a month". */
export function continueLabel(plan: BillingPlan): string {
  return `Continue · ${priceLine(plan)}`;
}

/**
 * The renewal notice under the paywall's button, for the chosen period. The
 * wording is the owner's, approved by the parent (2026-11-30). The refund
 * terms in full are on /refunds, linked on the line below it.
 */
export function renewalNotice(plan: BillingPlan): string {
  const base = `${priceLine(plan)}. Renews automatically until you cancel in Settings.`;
  return plan === "annual" ? `${base} Full refund within 14 days.` : base;
}

/** The line under each option on the paywall. */
export function planCardLine(plan: BillingPlan): string {
  return plan === "annual"
    ? `${priceLine("annual")} · ${ANNUAL_PER_MONTH} a month`
    : `${priceLine("monthly")} · billed monthly`;
}

/** The line under the price on the landing's paid card. */
export function landingPriceNote(plan: BillingPlan): string {
  return plan === "annual"
    ? `That is ${ANNUAL_PER_MONTH} a month, billed once a year.`
    : `Billed monthly. Or ${priceLine("annual")} to save ${ANNUAL_SAVING_PERCENT}%.`;
}
