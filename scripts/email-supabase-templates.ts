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
 * Every link is the live template's, as the owner copied it from the
 * dashboard (2026-12-01; Confirm signup's is also recorded in
 * audit/signup-otp-plan.md). Links are written character for character, with
 * a raw "&": do not escape or reformat them. The wording is the live
 * templates' too, except what the owner set that day: the fallback line under
 * each button, and the magic link's heading and button.
 *
 * HREF_FROM_LIVE_TEMPLATE is the marker for a link nobody has filled in yet.
 * No template uses it today. If one ever does, the script says so, because a
 * file pasted with the marker in it sends a button that goes nowhere.
 *
 * Each file is a whole HTML document: the <head> holds the <style> block that
 * restyles the email in dark mode. Supabase's docs do not say whether the
 * dashboard keeps a pasted <head>. If it drops it, the email is the light
 * version, unchanged; check the source of a received email to know.
 *
 * The files hold no subject. Each email's subject is set in its own field
 * in the dashboard and is not touched by pasting: leave them as they are
 * ("{{ .Token }} is your Road to Next Rating code" for Confirm signup).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { type EmailShell, renderEmailShell } from "../src/lib/email-shell";

export const HREF_MARKER = "HREF_FROM_LIVE_TEMPLATE";

/**
 * Under each button, for a client that shows no button: the same address
 * behind a short text link. The address itself is never written out.
 */
function fallback(href: string) {
  return { copy: "Button not working?", link: { label: "Use this link", href }, tail: "." };
}

/** A button, its fallback link, then the closing line if the template has one. */
function linkTemplate(opts: {
  title: string;
  heading: string;
  body: string;
  button: string;
  href: string;
  last?: string;
}): EmailShell {
  return {
    title: opts.title,
    heading: opts.heading,
    text: [opts.body],
    action: { button: { label: opts.button, href: opts.href } },
    after: [fallback(opts.href), ...(opts.last ? [{ copy: opts.last }] : [])],
  };
}

const CONFIRMATION_URL = "{{ .ConfirmationURL }}";

export const SUPABASE_TEMPLATES: Record<string, EmailShell> = {
  // "1 hour" must match the OTP expiry set in the dashboard (3600 seconds).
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
  "reset-password": linkTemplate({
    title: "Reset your password",
    heading: "Reset your password",
    body: "We received a request to reset your password. Follow the link below to choose a new one.",
    button: "Reset password",
    href: "{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery&next=/reset-password",
    last: "If you didn't request this, you can safely ignore this email.",
  }),
  "magic-link": linkTemplate({
    title: "Your log-in link",
    heading: "Your log-in link",
    body: "Follow the link below to sign in. This link expires shortly and can only be used once.",
    button: "Log in",
    href: CONFIRMATION_URL,
  }),
  "change-email": linkTemplate({
    title: "Confirm your new email address",
    heading: "Confirm your new email address",
    body: "Follow the link below to confirm {{ .NewEmail }} as your new email address.",
    button: "Confirm new email address",
    href: CONFIRMATION_URL,
    last: "If you didn't request this change, you can safely ignore this email.",
  }),
  invite: linkTemplate({
    title: "You've been invited",
    heading: "You've been invited",
    body: "You've been invited to create an account. Follow the link below to accept.",
    button: "Accept invitation",
    href: CONFIRMATION_URL,
  }),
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
