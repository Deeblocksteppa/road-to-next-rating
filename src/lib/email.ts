import { Resend } from "resend";

import { BRAND_NAME, SUPPORT_EMAIL, renderEmailShell } from "@/lib/email-shell";
import { freeSessionsReadyPhrase } from "@/lib/session-plan";

/**
 * Transactional email via Resend.
 *
 * Sender: hello@roadtonextrating.com. Resend only sends from a domain that is
 * verified in the Resend account, so roadtonextrating.com must be verified
 * there or every send fails.
 *
 * Rendering is separate from sending, so an email can be read without one
 * going out.
 */
const FROM = "Road to Next Rating <hello@roadtonextrating.com>";

let client: Resend | null = null;
function resend(): Resend {
  if (!client) {
    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) throw new Error("RESEND_API_KEY is not set.");
    client = new Resend(apiKey);
  }
  return client;
}

export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
}

/** Why the email came, and the signed link that turns these reminders off. */
type UnsubscribeLine = { reason: string; link: string };

/**
 * One reminder, both ways. The plain-text version is the body, then the
 * unsubscribe line, each link written out after its sentence ("…are on.
 * Unsubscribe: https://…"), then the footer's two lines. The HTML version is
 * the same words in the shared shell, with no heading (the subject and the
 * first sentence already say it); a body link becomes the button, and the
 * unsubscribe address sits behind the word "Unsubscribe".
 */
function render(
  subject: string,
  body: { copy: string; button?: { label: string; href: string } },
  unsubscribe: UnsubscribeLine
): RenderedEmail {
  const bodyText = body.button ? `${body.copy} ${body.button.href}` : body.copy;
  return {
    subject,
    text: [
      bodyText,
      `${unsubscribe.reason} Unsubscribe: ${unsubscribe.link}`,
      `${BRAND_NAME}\n${SUPPORT_EMAIL}`,
    ].join("\n\n"),
    html: renderEmailShell({
      title: subject,
      text: [body.copy],
      action: body.button ? { button: body.button } : undefined,
      unsubscribe: { copy: unsubscribe.reason, label: "Unsubscribe", href: unsubscribe.link },
    }),
  };
}

/** Under both session reminders: why it came, and the way out. */
function sessionReminderFooter(unsubscribeUrl: string): UnsubscribeLine {
  return { reason: "You're getting this because session reminders are on.", link: unsubscribeUrl };
}

/**
 * Nudge that today's drill is still open. Deliberately plain and factual —
 * states what's due and that they can log it when ready. No exclamation, no
 * guilt, matching the app's restrained coach voice.
 */
export function renderDrillReminder(opts: {
  /** Sessions still to do this week, e.g. 2. */
  sessionsLeft: number;
  /** "25 minutes, 2 drills" */
  shape: string;
  /** "Reset Ladder (15 min), Wall Reset (10 min)" */
  drillList: string;
  unsubscribeUrl: string;
}): RenderedEmail {
  const { sessionsLeft, shape, drillList, unsubscribeUrl } = opts;
  return render(
    sessionsLeft === 1 ? "One session left this week" : `${sessionsLeft} sessions left this week`,
    {
      copy: `You have ${sessionsLeft} session${sessionsLeft === 1 ? "" : "s"} left this week. One session is ${shape}: ${drillList}. Log it when you're ready.`,
    },
    sessionReminderFooter(unsubscribeUrl)
  );
}

/**
 * The session reminder for a player without a subscription who hasn't used
 * the free allowance: it says the free session is ready. They can't do "2
 * sessions this week", so the weekly count would be false for them. The
 * allowance is worded from `FREE_SESSIONS`.
 */
export function renderFreeSessionReminder(opts: {
  /** "25 minutes, 2 drills" */
  shape: string;
  /** "Reset Ladder (15 min), Wall Reset (10 min)" */
  drillList: string;
  unsubscribeUrl: string;
}): RenderedEmail {
  const ready = freeSessionsReadyPhrase();
  return render(
    ready,
    {
      copy: `${ready} when you are. One session is ${opts.shape}: ${opts.drillList}. Log it when you're ready.`,
    },
    sessionReminderFooter(opts.unsubscribeUrl)
  );
}

export function renderRetestReminder(opts: {
  /** The in-sentence name, from `SKILL_LABELS`: "your third-shot drop". */
  skill: string;
  retestUrl: string;
  unsubscribeUrl: string;
}): RenderedEmail {
  return render(
    "Your re-test is open",
    {
      copy: `Three weeks ago you started training ${opts.skill}. Your re-test is open now. Take it and see what changed:`,
      // The app's own label for this step.
      button: { label: "Take your re-test", href: opts.retestUrl },
    },
    {
      reason: "You're getting this because re-test reminders are on.",
      link: opts.unsubscribeUrl,
    }
  );
}

/**
 * Sends a reminder with the one-click unsubscribe headers mail providers ask
 * of bulk senders. `idempotencyKey` makes Resend drop a repeat of the same key
 * for 24 hours.
 */
export async function sendReminder(
  to: string,
  email: RenderedEmail,
  oneClickUrl: string,
  idempotencyKey?: string
) {
  const { data, error } = await resend().emails.send(
    {
      from: FROM,
      to,
      subject: email.subject,
      text: email.text,
      html: email.html,
      headers: {
        "List-Unsubscribe": `<${oneClickUrl}>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      },
    },
    idempotencyKey ? { idempotencyKey } : undefined
  );

  if (error) throw error;
  return data;
}
