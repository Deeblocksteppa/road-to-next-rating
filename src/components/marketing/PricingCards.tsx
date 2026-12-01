"use client";

import { useState } from "react";

import {
  ANNUAL_SAVING_TAG,
  DEFAULT_PLAN,
  PERIOD,
  PLAN_NAME,
  PLAN_ORDER,
  PRICE,
  landingPriceNote,
  type BillingPlan,
} from "@/lib/pricing";
import { Cta, GhostCta } from "./primitives";

/*
 * The landing's two tiers. A client component only for the Monthly / Annual
 * switch on the paid card; the lists and the links arrive as props from
 * `Pricing` (sections.tsx).
 *
 * The switch changes what the card says, nothing else: prices here are
 * information, and both buttons go to the assessment (CLAUDE.md rule 7).
 */

function TierList({ items, tone }: { items: string[]; tone: "ink-1" | "ink-2" }) {
  return (
    <ul className="flex flex-col gap-3.5">
      {items.map((item) => (
        <li
          key={item}
          className={`flex gap-3 text-[16px] leading-[1.55] ${tone === "ink-1" ? "text-ink-1" : "text-ink-2"}`}
        >
          <span
            aria-hidden="true"
            className="mt-[10px] h-[5px] w-[5px] shrink-0 rounded-full bg-ink-3"
          />
          {item}
        </li>
      ))}
    </ul>
  );
}

/**
 * A tier's name: a short mono label. Neutral on the free card; optic on the
 * paid card, which is the section's one marked thing (owner, 2026-11-30).
 */
function TierName({ children, accent = false }: { children: React.ReactNode; accent?: boolean }) {
  return (
    <h3
      className={`font-mono text-[11px] uppercase leading-[1.6] tracking-[0.16em] ${accent ? "text-optic" : "text-ink-2"}`}
    >
      {children}
    </h3>
  );
}

/**
 * Monthly / Annual, as two native radios drawn as one segmented control:
 * arrow keys move between them and assistive tech hears "Monthly, radio
 * button, 1 of 2". Each segment is 44px tall. The selected one is a raised
 * neutral, never the accent: the card's outline, label and button carry it.
 */
function BillingSwitch({ plan, onChange }: { plan: BillingPlan; onChange: (plan: BillingPlan) => void }) {
  return (
    <div
      role="radiogroup"
      aria-label="Billing period"
      className="grid grid-cols-2 gap-1 rounded-lg border border-line-strong bg-background p-1"
    >
      {PLAN_ORDER.map((option) => {
        const selected = plan === option;
        return (
          <label
            key={option}
            className={[
              "flex h-11 cursor-pointer items-center justify-center gap-2 rounded-md px-2 text-[15px] font-semibold transition-colors",
              "has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-optic",
              selected ? "bg-line-strong text-ink" : "text-ink-2 hover:text-ink",
            ].join(" ")}
          >
            <input
              type="radio"
              name="landing-billing"
              value={option}
              checked={selected}
              onChange={() => onChange(option)}
              className="sr-only"
            />
            {PLAN_NAME[option]}
            {option === "annual" && (
              <span className="shrink-0 rounded-xs bg-optic px-1.5 py-1 font-mono text-[10px] leading-none tracking-[0.08em] text-optic-ink">
                {ANNUAL_SAVING_TAG}
              </span>
            )}
          </label>
        );
      })}
    </div>
  );
}

export function PricingCards({
  free,
  paid,
  startHref,
  paidCta,
}: {
  /** What the free tier is, from `Pricing`. */
  free: string[];
  /** What the Full program adds. */
  paid: string[];
  /** The assessment. Both buttons go there. */
  startHref: string;
  /** The paid card's button, worded from the free allowance (`startFreeSessionsLabel`). */
  paidCta: string;
}) {
  const [plan, setPlan] = useState<BillingPlan>(DEFAULT_PLAN);

  return (
    <>
      <div className="flex flex-col rounded-2xl border border-line bg-surface p-6 md:p-8">
        <TierName>Free</TierName>
        <p className="mt-6 font-display text-[48px] font-extrabold leading-none tabular-nums text-ink">
          $0
        </p>
        <p className="mt-3 text-[16px] leading-[1.5] text-ink-2">No card needed.</p>
        <div className="mt-8">
          <TierList items={free} tone="ink-1" />
        </div>
        <div className="mt-auto pt-8">
          <GhostCta href={startHref} className="w-full">
            Start the assessment
          </GhostCta>
        </div>
      </div>

      {/* The paid card is the marked one: 1.5px optic outline on the raised
          surface, its label in optic, and the optic button. */}
      <div className="flex flex-col rounded-2xl border-[1.5px] border-optic bg-surface-2 p-6 md:p-8">
        <TierName accent>Full program</TierName>
        <div className="mt-5">
          <BillingSwitch plan={plan} onChange={setPlan} />
        </div>
        <div aria-live="polite">
          <p className="mt-6 font-display text-[48px] font-extrabold leading-none tabular-nums text-ink">
            {PRICE[plan]}
            <span className="text-[17px] font-semibold tracking-normal text-ink-2"> {PERIOD[plan]}</span>
          </p>
          <p className="mt-3 text-[16px] leading-[1.5] tabular-nums text-ink-2">
            {landingPriceNote(plan)}
          </p>
        </div>
        <p className="mt-7 text-pretty text-[17px] font-semibold leading-[1.4] text-ink">
          The whole three weeks, and the re-test that shows what changed.
        </p>
        <div className="mt-5">
          <TierList items={paid} tone="ink-2" />
        </div>
        <div className="mt-auto pt-8">
          <Cta href={startHref} className="w-full">
            {paidCta}
          </Cta>
        </div>
      </div>
    </>
  );
}
