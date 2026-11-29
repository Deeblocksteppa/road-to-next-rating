import Link from "next/link";
import { redirect } from "next/navigation";
import { Fragment } from "react";

import { signOut } from "@/app/auth/actions";
import { FULL_PROGRAM_LINK, paywallHref } from "@/components/session/SessionGate";
import { DrillReminderToggle } from "@/components/settings/DrillReminderToggle";
import { RetestReminderToggle } from "@/components/settings/RetestReminderToggle";
import { healSubscription } from "@/lib/billing";
import { SUPPORT_MAILTO } from "@/lib/contact";
import { monthYear } from "@/lib/date-format";
import { FREE_SESSIONS, freeRemindersLine } from "@/lib/session-plan";
import { LEGAL_LINKS } from "@/lib/legal";
import { createClient } from "@/lib/supabase/server";

/**
 * The line Settings shows after a subscription turned out to have ended in
 * Stripe already: from Manage subscription (`?billing=`), or found on this load.
 * A URL alone only counts for a player who has had a subscription.
 */
function endedNotice(
  billing: string | undefined,
  healed: boolean,
  hadSubscription: boolean
) {
  if (healed) return "Your subscription had already ended. Nothing more will be charged.";
  if (!hadSubscription) return null;
  if (billing === "resume_ended") {
    return "Your subscription has ended, so it can't be resumed. Your account is free now.";
  }
  if (billing === "ended") {
    return "Your subscription had already ended. Nothing more will be charged.";
  }
  return null;
}

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: { billing?: string };
}) {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect("/login?next=/settings");
  }

  // A paid row past its renewal date is where a missed webhook shows: check it
  // against Stripe before rendering. Any failure renders the stored state.
  const healed =
    (await healSubscription(user.id, user.email ?? null, { onlyIfPastRenewal: true })) === "ended";

  const { data: profile } = await supabase
    .from("profiles")
    .select("email, display_name, subscription_status, retest_reminder_enabled, stripe_customer_id")
    .eq("id", user.id)
    .single();

  // Best-effort: these ship in their own migrations. Treated as absent rather
  // than breaking the page if one hasn't been applied yet.
  const { data: planFields, error: planFieldsError } = await supabase
    .from("profiles")
    .select("plan_type, renews_at, cancel_at_period_end")
    .eq("id", user.id)
    .maybeSingle();
  const plan = planFieldsError ? null : planFields;

  // Best-effort too — drill_reminder_enabled ships in its own migration.
  const { data: drillPref, error: drillPrefError } = await supabase
    .from("profiles")
    .select("drill_reminder_enabled")
    .eq("id", user.id)
    .maybeSingle();
  const drillReminderEnabled = drillPrefError
    ? true
    : drillPref?.drill_reminder_enabled ?? true;

  const isPaid = profile?.subscription_status === "active";

  // Whether a session reminder can reach this account at all: a subscription,
  // or a free session still to do (`sessionReminderFor`). When it can't, the
  // switch would control nothing, so the row is not shown. Best-effort like
  // the reads above: if the count can't be read, the row shows.
  const { data: counter, error: counterError } = await supabase
    .from("profiles")
    .select("sessions_completed")
    .eq("id", user.id)
    .maybeSingle();
  const sessionsCompleted = counterError ? null : counter?.sessions_completed;
  const canGetSessionReminders =
    isPaid || typeof sessionsCompleted !== "number" || sessionsCompleted < FREE_SESSIONS;
  // Only ever on the free state, so a stale or hand-typed URL can't contradict
  // a live subscription.
  const notice = isPaid ? null : endedNotice(searchParams.billing, healed, !!profile?.stripe_customer_id);
  const planLabel = plan?.plan_type === "monthly" ? "Monthly" : "Annual";

  return (
    <main className="mx-auto flex min-h-app w-full max-w-md flex-col gap-7 bg-background px-6 py-8 text-ink">
      <header className="flex items-center gap-4 pt-4">
        <Link
          href="/home"
          aria-label="Back"
          className="relative after:absolute after:-inset-1 after:content-[''] flex h-9 w-9 items-center justify-center rounded-md border border-line-strong text-[16px] text-ink-2 transition-colors hover:border-line-hover hover:text-ink"
        >
          ‹
        </Link>
        <h1 className="font-display text-2xl font-bold tracking-[-0.01em]">Settings</h1>
      </header>

      {/* ACCOUNT */}
      <section className="flex flex-col gap-2.5">
        <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-ink-3">Account</p>
        <div className="flex flex-col rounded-2xl border border-line bg-surface">
          {/* user.email is the live session value; profile.email is a
              signup-time snapshot that can go stale — prefer the live one. */}
          <Row label="Email" value={user.email ?? profile?.email ?? ""} stacked />
          <div className="h-px bg-line" />
          <Row
            label="Display name"
            value={profile?.display_name ?? "Add your name"}
            muted={!profile?.display_name}
          />
        </div>
      </section>

      {/* SUBSCRIPTION */}
      <section className="flex flex-col gap-2.5">
        <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-ink-3">
          Subscription
        </p>
        <div className="flex flex-col rounded-2xl border border-line bg-surface">
          {isPaid ? (
            <>
              <Row
                label="Subscription"
                value={
                  plan?.renews_at
                    ? `${planLabel} · ${plan.cancel_at_period_end ? "cancels" : "renews"} ${monthYear(plan.renews_at)}`
                    : planLabel
                }
              />
              <div className="h-px bg-line" />
              <Link
                href="/settings/manage"
                className="flex items-center justify-between rounded-b-2xl px-[18px] py-[15px] transition-colors hover:bg-[#17171A]"
              >
                {/* Neutral: the reminder toggles below carry the screen's accent. */}
                <span className="text-[15px] text-ink">Manage subscription</span>
                <span className="text-ink-3">›</span>
              </Link>
            </>
          ) : (
            // From the first day: the price should be findable before it is
            // needed. A quiet row, the same shape as "Manage subscription".
            <>
              <Row label="Subscription" value="Free" />
              <div className="h-px bg-line" />
              <Link
                href={paywallHref("/settings")}
                className="flex items-center justify-between rounded-b-2xl px-[18px] py-[15px] transition-colors hover:bg-[#17171A]"
              >
                <span className="text-[15px] text-ink">{FULL_PROGRAM_LINK}</span>
                <span className="text-ink-3">›</span>
              </Link>
            </>
          )}
        </div>
        {notice && (
          <p role="status" className="pl-0.5 text-[16px] leading-[1.5] text-ink-2">
            {notice}
          </p>
        )}
        {/* Says only what Manage subscription does: cancel, or resume a
            scheduled cancellation. It used to promise "change plan, or
            update billing", and neither exists. Sentence case: at this
            length, spaced mono caps have to be decoded, not read. */}
        {isPaid && (
          <p className="pl-0.5 text-[16px] leading-[1.5] text-ink-3">
            {plan?.cancel_at_period_end
              ? "Scheduled to cancel. You can resume it anytime before then."
              : "Cancel anytime. You keep the Full program until the end of the period you've paid for."}
          </p>
        )}
      </section>

      {/* NOTIFICATIONS. A subscriber has both rows. Without a subscription
          there is no re-test email, and once the free session is used there
          is no session reminder either: with nothing to switch, the group is
          not shown. */}
      {canGetSessionReminders && (
      <section className="flex flex-col gap-2.5">
        <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-ink-3">
          Notifications
        </p>
        <div className="flex flex-col rounded-2xl border border-line bg-surface">
          {/* Subscribers only: the re-test email goes to no one else
              (`findRetestReminders`), so the switch would promise nothing. */}
          {isPaid && (
            <>
              <div className="flex items-center justify-between gap-4 px-[18px] py-[15px]">
                <span className="text-[16px] leading-[1.4] text-ink">
                  Email me when my re-test opens
                </span>
                <RetestReminderToggle
                  initialEnabled={profile?.retest_reminder_enabled ?? true}
                />
              </div>
              <div className="h-px bg-line" />
            </>
          )}
          <div className="flex items-center justify-between gap-4 px-[18px] py-[15px]">
            {/* The real cadence (`reminders.ts`): one email on any day with
                nothing logged, until the week's two sessions are done, none
                after the re-test date. Without a subscription: three at most,
                on days 1, 3 and 7 after sign-up, while the free session is
                unused. */}
            <span className="flex flex-col gap-1">
              <span className="text-[16px] leading-[1.4] text-ink">Session reminders</span>
              <span id="session-reminder-cadence" className="text-pretty text-[16px] leading-[1.5] text-ink-2">
                {isPaid
                  ? "One email a day while you have a session to do this week. Stops at your re-test."
                  : freeRemindersLine()}
              </span>
            </span>
            <DrillReminderToggle
              initialEnabled={drillReminderEnabled}
              describedBy="session-reminder-cadence"
            />
          </div>
        </div>
      </section>
      )}

      {/* SUPPORT */}
      <section className="flex flex-col gap-2.5">
        <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-ink-3">Support</p>
        <div className="flex flex-col rounded-2xl border border-line bg-surface">
          <a
            href={SUPPORT_MAILTO}
            className="flex items-center justify-between rounded-2xl px-[18px] py-[15px] transition-colors hover:bg-[#17171A]"
          >
            <span className="text-[15px] text-ink">Contact support</span>
            <span className="text-ink-3">›</span>
          </a>
        </div>
      </section>

      {/* LEGAL */}
      <section className="flex flex-col gap-2.5">
        <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-ink-3">Legal</p>
        <div className="flex flex-col rounded-2xl border border-line bg-surface">
          {LEGAL_LINKS.map((link, i) => (
            <Fragment key={link.href}>
              {i > 0 && <div className="h-px bg-line" />}
              <Link
                href={link.href}
                className="flex items-center justify-between rounded-2xl px-[18px] py-[15px] transition-colors hover:bg-[#17171A]"
              >
                <span className="text-[15px] text-ink">{link.label}</span>
                <span className="text-ink-3">›</span>
              </Link>
            </Fragment>
          ))}
        </div>
      </section>

      <div className="flex-1" />

      {/* FOOTER */}
      <div className="flex flex-col gap-3">
        <form action={signOut}>
          <button
            type="submit"
            className="flex h-[52px] w-full items-center justify-center rounded-lg border border-line-strong bg-surface-2 text-[15px] font-semibold text-ink transition-colors hover:border-line-hover"
          >
            Log out
          </button>
        </form>
        {/* A link to the confirmation step. This was a styled button with no
            handler — it looked destructive and did nothing at all. */}
        <Link
          href="/settings/delete"
          className="flex h-11 items-center justify-center text-[15px] text-danger transition-colors hover:text-danger-hover"
        >
          Delete account
        </Link>
      </div>
    </main>
  );
}

function Row({
  label,
  value,
  muted,
  stacked,
}: {
  label: string;
  value: string;
  muted?: boolean;
  /** Label above value, for values too long to share a line (an email). */
  stacked?: boolean;
}) {
  if (stacked) {
    return (
      <div className="flex flex-col gap-1 px-[18px] py-[15px]">
        <span className="text-[15px] text-ink-2">{label}</span>
        <span className={`min-w-0 break-words text-[15px] ${muted ? "text-ink-3" : "text-ink"}`}>
          {value}
        </span>
      </div>
    );
  }
  return (
    <div className="flex items-center justify-between px-[18px] py-[15px]">
      <span className="text-[15px] text-ink-2">{label}</span>
      <span className="flex items-center gap-2 text-[15px]">
        {/* No chevron: this row isn't a link, so it mustn't look like one. */}
        <span className={muted ? "text-ink-3" : "text-ink"}>{value}</span>
      </span>
    </div>
  );
}
