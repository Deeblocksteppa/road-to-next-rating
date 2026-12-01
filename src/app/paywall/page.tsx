import { redirect } from "next/navigation";

import { PaywallView } from "@/components/paywall/PaywallView";
import { isRetestResult, latestRetestDiagnosisId } from "@/lib/retest-gate";
import { loadRetestDirection } from "@/lib/retest-result";
import { DEFAULT_RETURN, safeReturn } from "@/lib/safe-return";
import { createClient } from "@/lib/supabase/server";

const RETEST_PATH = /^\/retest\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

export default async function PaywallPage({
  searchParams,
}: {
  searchParams: { from?: string; for?: string };
}) {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect("/login?next=/paywall");
  }

  // Sanitised here, not in the view: `from` is attacker-controllable and now
  // renders as the back link's href, not just as a server-side redirect target.
  const returnTo = safeReturn(searchParams.from);

  // A subscriber has nothing to buy here. Send them on to what they came for
  // rather than offering the plan they're already on (never back to /paywall).
  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("subscription_status")
    .eq("id", user.id)
    .maybeSingle();
  // A failed read must not show a subscriber the paywall.
  if (profileError) throw profileError;
  if (profile?.subscription_status === "active") {
    redirect(returnTo.startsWith("/paywall") ? DEFAULT_RETURN : returnTo);
  }

  // The pitch says what the player came for.
  //   - From a re-test's result (a lapsed subscriber's old one), or from
  //     Progress once a re-test exists: the score's actual direction, so a
  //     player whose score fell is never told they're improving. Only for a
  //     real re-test: a retake of the assessment also leaves two readings,
  //     and their difference is not a re-test result to sell on.
  //   - From a re-test they can't take (`for=retest`): the re-test.
  //   - Everything else (a blocked session, the plan's gate line, Settings): the
  //     Full program's sessions.
  // A failed read only costs the tailored headline.
  const retestId = RETEST_PATH.exec(returnTo)?.[1] ?? null;
  let reading: Awaited<ReturnType<typeof loadRetestDirection>> = null;
  try {
    if (retestId) {
      if (await isRetestResult(supabase, user.id, retestId)) {
        reading = await loadRetestDirection(supabase, user.id, retestId);
      }
    } else if (returnTo.startsWith("/progress")) {
      const latest = await latestRetestDiagnosisId(supabase, user.id);
      if (latest) reading = await loadRetestDirection(supabase, user.id, latest);
    }
  } catch (error) {
    console.error("paywall: could not read the re-test direction", error);
  }

  return (
    <PaywallView
      returnTo={returnTo}
      reading={reading}
      pitch={searchParams.for === "retest" ? "retest" : "sessions"}
    />
  );
}
