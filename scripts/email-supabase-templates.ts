/**
 * Writes the five Supabase Auth email templates to emails/supabase/, in the
 * same shell as the reminders (src/lib/email-shell.ts).
 *
 *   npx tsx scripts/email-supabase-templates.ts
 *
 * Supabase sends these itself; the app never does. Each file is pasted by
 * hand into the dashboard (Authentication > Emails). Until then nothing
 * changes for anyone.
 *
 * Supabase fills in the Go template variables ({{ .Token }}, {{ .SiteURL }},
 * {{ .Email }}, …) when it sends, so they are left as literal text here.
 *
 * HREF_FROM_LIVE_TEMPLATE marks a link whose address must be copied from the
 * template that is live in the dashboard today: the repo has no record of
 * those. Confirm signup is the exception. Its link is recorded
 * (audit/signup-otp-plan.md) and written out in full.
 *
 * A file pasted with the marker still in it sends a button that goes nowhere,
 * so the script names every file that has one.
 *
 * The files hold the body only. Each email's subject is set in its own field
 * in the dashboard and is not touched by pasting: leave them as they are
 * ("{{ .Token }} is your Road to Next Rating code" for Confirm signup).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { type EmailShell, renderEmailShell } from "../src/lib/email-shell";

export const HREF_MARKER = "HREF_FROM_LIVE_TEMPLATE";

const IGNORE = "If you didn't ask for this, you can ignore this email.";

export const SUPABASE_TEMPLATES: Record<string, EmailShell> = {
  // The wording is the live template's (audit/signup-otp-plan.md). "1 hour"
  // must match the OTP expiry set in the dashboard (3600 seconds).
  "confirm-signup": {
    title: "Your Road to Next Rating code",
    heading: "Your sign-up code",
    text: ["Your code to finish creating your Road to Next Rating account:"],
    action: { code: "{{ .Token }}" },
    after: [
      { copy: "Enter it on the screen where you signed up. It expires in 1 hour." },
      {
        copy: "Or open this link:",
        link: {
          label: "Confirm my account",
          href: "{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email&next=/home",
        },
      },
      { copy: "If you didn't sign up, you can ignore this email." },
    ],
  },
  "reset-password": {
    title: "Reset your password",
    heading: "Reset your password",
    text: ["Choose a new password for your Road to Next Rating account."],
    action: { button: { label: "Reset password", href: HREF_MARKER } },
    after: [{ copy: IGNORE }],
  },
  "magic-link": {
    title: "Log in to Road to Next Rating",
    heading: "Log in",
    text: ["Use this button to log in to Road to Next Rating."],
    action: { button: { label: "Log in", href: HREF_MARKER } },
    after: [{ copy: IGNORE }],
  },
  "change-email": {
    title: "Confirm your new email",
    heading: "Confirm your new email",
    text: [
      "You asked to change the email on your Road to Next Rating account from {{ .Email }} to {{ .NewEmail }}.",
    ],
    action: { button: { label: "Confirm new email", href: HREF_MARKER } },
    after: [{ copy: IGNORE }],
  },
  invite: {
    title: "You're invited to Road to Next Rating",
    heading: "You're invited",
    text: ["You've been invited to create a Road to Next Rating account."],
    action: { button: { label: "Accept invite", href: HREF_MARKER } },
    after: [{ copy: "If you weren't expecting this, you can ignore this email." }],
  },
};

function main() {
  const dir = resolve(dirname(fileURLToPath(import.meta.url)), "../emails/supabase");
  mkdirSync(dir, { recursive: true });
  for (const [name, shell] of Object.entries(SUPABASE_TEMPLATES)) {
    const file = resolve(dir, `${name}.html`);
    const html = renderEmailShell(shell);
    writeFileSync(file, html);
    console.log(
      html.includes(HREF_MARKER)
        ? `${file}\n  NOT READY: replace ${HREF_MARKER} with the live template's link before pasting`
        : file
    );
  }
  console.log(`Wrote ${Object.keys(SUPABASE_TEMPLATES).length} files.`);
}

// Only when run directly: the preview script imports the templates.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
