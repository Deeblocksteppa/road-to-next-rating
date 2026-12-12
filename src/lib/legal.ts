import { fullDate } from "@/lib/date-format";

/**
 * The date on all three legal pages, and the version a sign-up agrees to.
 * Re-dating is this one line.
 *
 * Set to the day funnel analytics shipped (2026-12-11): the Privacy Policy
 * changed for it (the short version, the cookie sentence, the Vercel Web
 * Analytics sentence, the Vercel provider line) and took effect that day.
 * The Terms and Refund Policy text did not change then; they share this date
 * because it is one constant. Before that it was 2026-11-30, the day batch E
 * shipped and all three pages were rewritten. Change it only in the deploy
 * that changes the pages' text. Format: "YYYY-MM-DD".
 */
export const LEGAL_EFFECTIVE_DATE = "2026-12-11";

export const TERMS_VERSION = LEGAL_EFFECTIVE_DATE;

/** The pages, under the names `audit/legal-copy.md` gives them. */
export const LEGAL_LINKS = [
  { href: "/terms", label: "Terms" },
  { href: "/privacy", label: "Privacy Policy" },
  { href: "/refunds", label: "Refund Policy" },
];

/** "December 11, 2026" */
export const LEGAL_EFFECTIVE_LABEL = fullDate(LEGAL_EFFECTIVE_DATE);

/**
 * What a sign-up records as agreement, in the user's auth metadata. Goes out
 * with the sign-up on both forms and is deleted with the account. Metadata is
 * merged on update, so clearing the pending ids after a claim leaves this alone.
 */
export function consentMetadata() {
  return {
    terms_accepted_at: new Date().toISOString(),
    terms_version: TERMS_VERSION,
  };
}
