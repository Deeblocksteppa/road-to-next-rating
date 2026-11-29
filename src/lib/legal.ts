import { fullDate } from "@/lib/date-format";

/**
 * The date on all three legal pages, and the version a sign-up agrees to.
 * Re-dating is this one line.
 *
 * SET AT DEPLOY. The Terms, Privacy Policy and Refund Policy were rewritten
 * for batch E (a limited number of free guided sessions; the rest and the
 * re-test need a subscription). They take effect the day that ships, so this
 * must be changed to the deploy date in the deploy itself, not before: until
 * then the pages carry the new text under the old date. It is a deploy-day
 * step in `docs/STATUS.md`. Format: "YYYY-MM-DD".
 */
export const LEGAL_EFFECTIVE_DATE = "2026-10-30";

export const TERMS_VERSION = LEGAL_EFFECTIVE_DATE;

/** The pages, under the names `audit/legal-copy.md` gives them. */
export const LEGAL_LINKS = [
  { href: "/terms", label: "Terms" },
  { href: "/privacy", label: "Privacy Policy" },
  { href: "/refunds", label: "Refund Policy" },
];

/** "October 30, 2026" */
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
