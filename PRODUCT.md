# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Recreational pickleball players plateaued at a 3.0–4.0 rating (DUPR or self-rated) who have felt stuck for months to years. They play regularly — often several times a week — but spend most of their court time in open play / games rather than structured, deliberate drilling. They came in believing their game has many scattered weaknesses; the product's core promise is that it isn't ten problems, it's one.

## Product Purpose

A free 12-question diagnostic assessment identifies the single skill bottleneck holding a player's rating down (from a fixed taxonomy: third-shot drop, the reset/transition-zone game, hands at the net, dink/soft-game patience), explains *why* it hasn't improved despite regular play, and generates a 3-week plan of targeted drills to fix it. A re-test loop measures whether the plan moved the player's readiness score, and progress (chart, history, streaks) is tracked over time.

Success = a player accepts the single-bottleneck diagnosis as true and personal, follows the 3-week plan, and sees a measurable readiness delta on re-test.

## Positioning

Most improvement content (open play, generic drill videos, one-size courses) treats a plateaued player as having many weaknesses to grind on. This product's mechanism is causal, not encyclopedic: a fixed scoring model maps 12 answers to skill levels + a root cause (why the skill never developed — pure open play, unfocused drilling, or a coached-but-not-transferring gap), and pairs that specific (bottleneck × root cause) combination with a pre-written diagnostic story — mirror of the player's own answers, verdict, insight into the mechanism, absolution (it's a structure problem, not a talent ceiling), and a readiness score. A neighboring "here are 10 drills" app cannot truthfully claim this same causal specificity.

## Operating Context

- Web app (Next.js), dark-only, mobile-first at 375px per the design spec.
- Core loop: Landing → 12-question Assessment → Computing (choreographed ~5s interstitial, no spinner) → Reveal (5 story beats: mirror, verdict, insight, absolution, readiness score) → Roadmap (3-week plan) → Save Gate (account creation, post-value) → Home / Plan / Progress (tabbed) → the first guided session, free → the subscription offer under its results → with a subscription: drill sessions logged against the plan → Re-test → Delta screen → Progress updates.
- Auth via Supabase: email/password, with a password-reset flow (`/forgot-password` → emailed link → `/reset-password`). Google OAuth is fully coded but hidden behind `NEXT_PUBLIC_GOOGLE_AUTH_ENABLED` until the provider is enabled in the Supabase project — see `src/lib/auth-flags.ts` for the steps. Account deletion lives at `/settings/delete`; it cancels any live Stripe subscription, then deletes the auth user, and every app table cascades from `profiles`. Payments via Stripe (subscription). Email via Resend (drill reminders via cron).
- Diagnosis and drill-session data persist to Supabase; assessment/diagnosis are saved as unclaimed rows immediately (before auth) and claimed at Save Gate.

## Capabilities and Constraints

- **Diagnosis mechanism is rule-based, not AI/ML.** `src/lib/engine.ts` deterministically scores 4 skills from answer options (skillLevel + importance weighting → gap), infers one of a fixed set of root causes via a vote/master-variable scheme, and looks up a matching pre-written `DiagnosisStory` from `src/lib/diagnoses.ts` by (bottleneck × rootCause). Marketing copy ("cross-checked against 3.5 plateau patterns") is narrative flavor over this deterministic engine — future work must not imply a real AI/ML model exists.
- **A "session" is one sitting containing every drill on the plan, and the plan asks for two a week** (`src/lib/session-plan.ts` is the single definition). A `drill_sessions` row is still one drill on one day; a session is derived from the rows and counts once all of the plan's drills are logged in the same sitting — the same UTC day, or within six hours when an evening runs across midnight UTC. Every surface (plan preview, Home, Plan tab, guided flow, counters, streaks, reminder email) reads from that module. The app's "day" is UTC throughout (which sitting a log joins, when a week starts, when the re-test opens); per-user time zones are not modelled. The one exception is display: the day something was logged or a re-test was taken is shown in the reader's own time zone, filled in by the browser.
- The final assessment question (free text) is optional and is not scored: no rule reads it. Its only use is the mirror beat, which quotes it back.
- Skill taxonomy is fixed at 4 entries (`third_shot_drop`, `reset`, `net_defense`, `dink_patience`); adding a skill means adding scoring, importance weight, labels, and a full story matrix, not just copy.
- Readiness score (0–100: the four skill levels as a share of the maximum, so the worst possible answers score 0 and the best 100; `src/lib/readiness.ts`) and the 3-week roadmap are generated, not fetched from any external rating authority — DUPR itself is only ever self-reported by the user, never verified or synced.
- **Free vs. paid (batch E, `audit/batch-e-plan.md`).** Free: the assessment, the reveal, the full plan view (both read-only drill pages included), Home, and the first guided session with a free account. The number of free sessions is one constant, `FREE_SESSIONS` in `src/lib/session-plan.ts` (1 today), counted per account as completed sessions across every plan it ever had; a retake or a new plan does not add to it. Paid (the subscription, named "Full program" in the app, and on the Stripe product once it is renamed at deploy; Terms and the paywall's disclosure say "the subscription"): every guided session after the free allowance, the re-test and its result, the plan a re-test builds, and Progress history (readiness chart, re-test history, weeks with both sessions, the other skills' rows on a re-test result). $79/year (default, "SAVE 17%") or $7.99/month, via Stripe. Prices live on Stripe Price objects referenced by `STRIPE_PRICE_ANNUAL` / `STRIPE_PRICE_MONTHLY`; the code only carries them as copy. Public copy avoids "always"/"forever": no permanent commitment has been made.
- **Paid checks are made on the server, where the write happens.** A session is saved only through the Postgres function `log_drill_session`, which checks the subscription and the allowance, writes the row and raises the account's counter in one transaction; the re-test is refused in `saveRetest`. Screens only reflect those answers. Paid data is withheld on the server, never sent to the browser and hidden there. Columns a player's own browser can write (a plan's dates, for instance) decide timing and which state Progress shows, never whether a subscription is needed; the counter and the subscription status are writable only by the server.
- **Never locked.** The paywall blocks only two things: saving a new drill log when the account has no active subscription and no free sessions left, and taking a re-test. None of the following gets a paid check, for a free player past the allowance or for a lapsed subscriber: opening their plan; opening both read-only drill pages; seeing the results they logged (once a player can't start a session, Home's drill rows show their last session's numbers under its date; a player who can start one sees each drill's minutes and who it needs instead, and their numbers on the recap); retaking the assessment; Progress before the first re-test (this plan's sessions, the baseline readiness, the re-test date); Settings and account deletion; and the free view of any re-test result that already exists (the headline change and the trained skill). What stays paid on screens they can still open: the other skills' rows on a re-test result, and Progress's chart, history and weeks with both sessions, including for a lapsed subscriber who saw them while subscribed. A drill already logged can have its score corrected on any tier, but a sitting already started gives no right to finish it: if a subscription ends between two drills, the second needs a subscription. No screen that knows the player is blocked offers a button that leads to a refusal (if that read fails, the button shows and the server refuses).
- **Where the subscription is offered.** Until the allowance is used, one quiet text line stating the deal, with a link to the paywall, on the plan and under Home's start button (on the signed-out `/start` plan the same fact with no link). The offer with the accent sits directly under the results on the recap of the last free session. Past the allowance, Home and the plan carry a status line with a text link where the start button was; a blocked `/session` or `/retest` redirects to the paywall; an open re-test's block links to the paywall for a player without a subscription. Progress's locked state keeps its unlock link, and Settings carries a quiet row from the first day. Before the first re-test, Progress tells a player without a subscription in two plain sentences, with no link, which sessions and that the re-test come with the Full program. The landing shows prices as information only.
- Free users see their baseline readiness on the Progress screen from the first day: the reading their current plan was built from, so a free signed-in retake shows a new one. Once a re-test exists, a player without a subscription still sees the current number and the change since the start on Progress's locked state. Taking a re-test is paid.
- A day-0 breakdown of all four skills is planned as a paid feature and is not built. No surface may mention it until it ships.

## Evidence on Hand

No real testimonials, case studies, press, or usage data exist yet — none should be fabricated or implied in any surface. The design spec's example copy (specific weeks/scores/dates) is placeholder content, not real user data.

## Product Principles

1. **One bottleneck, not ten weaknesses.** Every surface — copy, diagnosis, plan — reinforces a single causal explanation, never a checklist of flaws.
2. **Save comes after value, not before it.** Auth is framed as "keep what you found," placed at the Save Gate after the free diagnosis and plan are already delivered — never a signup wall blocking the reveal.
3. **The paywall sits right after the first session, not at entry.** A player gets the diagnosis, the whole plan and the free allowance of guided sessions (`FREE_SESSIONS`) before they are asked to pay. The offer comes under that session's results, when they know what a session is and have a number to beat. It is stated plainly beforehand (one line on the plan), so it isn't sprung on them, and it blocks only new sessions and the re-test: not the plan, the drill pages or what the player has logged.
4. **Never overclaim the mechanism.** The product is a deterministic diagnostic model with authored narrative content, not an AI coach — internal docs and any future user-facing claims should stay honest about that.
5. **Structure, not talent, is the frame.** Every diagnostic story reframes the plateau as a fixable practice-structure problem, never a player deficiency — this is core to the emotional arc (mirror → verdict → insight → absolution → readiness), not just copy tone.

## Accessibility & Inclusion

No product-specific accessibility requirement has been established beyond the design system's own contrast fixes (`ink-2`/`ink-3` were already raised to clear WCAG AA for small text — see Design/DESIGN_SYSTEM.md).
