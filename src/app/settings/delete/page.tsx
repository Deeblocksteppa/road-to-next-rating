import Link from "next/link";
import { redirect } from "next/navigation";

import { DeleteAccountForm } from "@/components/settings/DeleteAccountForm";
import { fullDate } from "@/lib/date-format";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/**
 * Delete account — the confirmation step. Says exactly what goes, and what
 * happens to a live subscription, before anything is armed.
 */
export default async function DeleteAccountPage() {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect("/login?next=/settings/delete");
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("subscription_status, renews_at, cancel_at_period_end")
    .eq("id", user.id)
    .maybeSingle();
  const isPaid = profile?.subscription_status === "active";
  const endDate = profile?.renews_at ? fullDate(profile.renews_at) : null;

  return (
    <main className="mx-auto flex min-h-app w-full max-w-md flex-col gap-6 bg-background px-6 py-8 text-ink">
      <header className="flex items-center gap-4 pt-4">
        <Link
          href="/settings"
          aria-label="Back to settings"
          className="relative after:absolute after:-inset-1 after:content-[''] flex h-9 w-9 items-center justify-center rounded-md border border-line-strong text-[16px] text-ink-2 transition-colors hover:border-line-hover hover:text-ink"
        >
          ‹
        </Link>
        <h1 className="font-display text-2xl font-bold tracking-[-0.01em]">Delete account</h1>
      </header>

      <div className="flex flex-col gap-2.5">
        {/* Not uppercased: an email is read to be checked, and caps make that harder. */}
        <p className="font-mono text-[11px] text-ink-3">
          {user.email}
        </p>
        <p className="text-pretty text-[16px] leading-[1.6] text-ink-2">
          This permanently deletes your account and everything saved to it. It cannot be
          undone, and we cannot restore it afterwards.
        </p>
      </div>

      <section className="flex flex-col rounded-2xl border border-line bg-surface px-[18px]">
        {[
          "Your assessments and every diagnosis",
          "Your plans, in-game rules and re-test dates",
          "Every session and score you logged",
          "Your readiness history and weeks with both sessions",
        ].map((line, i) => (
          <p
            key={line}
            className={`py-3.5 text-[16px] leading-[1.45] text-ink ${
              i === 0 ? "" : "border-t border-line"
            }`}
          >
            {line}
          </p>
        ))}
      </section>

      {isPaid && (
        <p className="rounded-xl border border-line-strong bg-surface-2 px-[18px] py-3.5 text-[16px] leading-[1.5] text-ink-2">
          {profile?.cancel_at_period_end ? (
            <>
              {endDate ? `Your subscription already ends on ${endDate}.` : "Your subscription is already set to end."}{" "}
              Deleting your account now ends access today.
            </>
          ) : (
            <>
              Deleting your account cancels your subscription right away and ends access today. To stop
              paying but keep access until {endDate ?? "the end of your billing period"},{" "}
              <Link
                href="/settings/manage"
                className="text-ink underline decoration-line-hover underline-offset-4 transition-colors hover:decoration-ink-2"
              >
                cancel your subscription
              </Link>{" "}
              instead.
            </>
          )}
        </p>
      )}

      <div className="flex-1" />

      <DeleteAccountForm />
    </main>
  );
}
