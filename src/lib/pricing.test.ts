/**
 * Checks for `pricing.ts`: the preselected billing period, the price it sends
 * to Stripe, and the copy built from the prices.
 *
 *   npx tsx src/lib/pricing.test.ts
 *
 * Exits non-zero if any check fails. No network: the Stripe price ids are
 * stand-ins set here, and `priceIdFor` only reads them.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  ANNUAL_PER_MONTH,
  ANNUAL_SAVING_PERCENT,
  ANNUAL_SAVING_TAG,
  DEFAULT_PLAN,
  PLAN_ORDER,
  PRICE,
  PRICE_AMOUNT,
  continueLabel,
  landingPriceNote,
  planCardLine,
  renewalNotice,
} from "./pricing";
import { priceIdFor } from "./stripe";

let pass = 0;
let fail = 0;
function eq(name: string, got: unknown, want: unknown) {
  if (JSON.stringify(got) === JSON.stringify(want)) {
    pass++;
  } else {
    fail++;
    console.log(`FAIL ${name}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
  }
}

/* ── The preselected option sends the monthly price ── */
process.env.STRIPE_PRICE_MONTHLY = "price_test_monthly";
process.env.STRIPE_PRICE_ANNUAL = "price_test_annual";

eq("preselected option is monthly", DEFAULT_PLAN, "monthly");
eq("monthly is listed first", PLAN_ORDER, ["monthly", "annual"]);
eq("preselected option sends the monthly price", priceIdFor(DEFAULT_PLAN), "price_test_monthly");
eq("annual sends the annual price", priceIdFor("annual"), "price_test_annual");

// The chain from the screen to Stripe, read from the source: the paywall
// starts on DEFAULT_PLAN and hands its selection to startCheckout, which
// asks priceIdFor for that plan's price. The landing's switch starts there too.
const src = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");
const paywall = src("components/paywall/PaywallView.tsx");
const checkout = src("app/paywall/actions.ts");
const landing = src("components/marketing/PricingCards.tsx");
eq("paywall starts on DEFAULT_PLAN", /useState<BillingPlan>\(DEFAULT_PLAN\)/.test(paywall), true);
eq("paywall sends its selection", /startCheckout\(plan,/.test(paywall), true);
eq("paywall lists the options from PLAN_ORDER", /PLAN_ORDER\.map/.test(paywall), true);
eq("checkout prices the plan it is sent", /price: priceIdFor\(plan\)/.test(checkout), true);
eq("landing switch starts on DEFAULT_PLAN", /useState<BillingPlan>\(DEFAULT_PLAN\)/.test(landing), true);
eq("landing has no link to the paywall or Stripe", /paywall|stripe|checkout/i.test(landing.replace(/\/\*[\s\S]*?\*\//g, "")), false);

/* ── Copy ── */
eq("button, monthly", continueLabel("monthly"), "Continue · $7.99 a month");
eq("button, annual", continueLabel("annual"), "Continue · $79 a year");
eq(
  "notice, monthly",
  renewalNotice("monthly"),
  "$7.99 a month. Renews automatically until you cancel in Settings."
);
eq(
  "notice, annual",
  renewalNotice("annual"),
  "$79 a year. Renews automatically until you cancel in Settings. Full refund within 14 days."
);
eq("card, annual", planCardLine("annual"), "$79 a year · $6.58 a month");
eq("card, monthly", planCardLine("monthly"), "$7.99 a month · billed monthly");
eq("landing, monthly", landingPriceNote("monthly"), "Billed monthly. Or $79 a year to save 17%.");
eq("landing, annual", landingPriceNote("annual"), "That is $6.58 a month, billed once a year.");
eq("tag", ANNUAL_SAVING_TAG, "SAVE 17%");

/* ── The numbers agree with each other ── */
eq("display prices match the amounts", [PRICE.monthly, PRICE.annual], [`$${PRICE_AMOUNT.monthly}`, `$${PRICE_AMOUNT.annual}`]);
eq("$79 a year is $6.58 a month", `$${(PRICE_AMOUNT.annual / 12).toFixed(2)}`, ANNUAL_PER_MONTH);
eq(
  "saving, rounded down",
  Math.floor((1 - PRICE_AMOUNT.annual / (PRICE_AMOUNT.monthly * 12)) * 100),
  ANNUAL_SAVING_PERCENT
);

// No em dash in anything a player reads.
const allCopy = PLAN_ORDER.flatMap((p) => [continueLabel(p), renewalNotice(p), planCardLine(p), landingPriceNote(p)]);
eq("no em dash", allCopy.filter((s) => s.includes("—")), []);

console.log(`${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
