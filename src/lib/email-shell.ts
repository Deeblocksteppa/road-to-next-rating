/**
 * The one HTML shell every email is built in: the reminders sent through
 * Resend (`email.ts`) and the Supabase Auth templates
 * (`scripts/email-supabase-templates.ts`).
 *
 * Email HTML is not web HTML. Many mail clients drop <style> blocks, flexbox
 * and web fonts, so the layout is tables with inline styles and system fonts.
 *
 * Light is the design, and it is written inline, so it is what every client
 * shows. Dark is an extra: one <style> block in the <head> restyles the page
 * by class when the reader's device is in dark mode. A client that drops the
 * block (Gmail) shows the light email exactly as before, so nothing may ever
 * depend on a class to look right in light.
 *
 * Optic (#D8E34C) is only ever a fill, behind near-black bold text: the code
 * block or the button. It is never a text or link color, since it is
 * unreadable on white.
 *
 * Pure: no imports, no environment. Text is HTML-escaped here. An `href` is
 * written as given, so a signed link stays the bytes its caller built and a
 * Supabase template variable ("{{ .TokenHash }}") stays literal.
 */

/**
 * The logo tile, on the production site: mail clients need an absolute URL.
 * Its alt text is empty on purpose: the name sits beside it as text.
 */
export const EMAIL_LOGO_URL = "https://roadtonextrating.com/email/logo.png";
export const SUPPORT_EMAIL = "support@roadtonextrating.com";
export const BRAND_NAME = "Road to Next Rating";

const INK = "#0B0B0C";
const INK_2 = "#3A3A38";
const INK_3 = "#6B6B67";
const PAGE = "#F4F4F1";
const CARD = "#FFFFFF";
const LINE = "#E4E4E0";
const OPTIC = "#D8E34C";

// Dark mode, by class. The button and the code block have no class: they
// stay optic with near-black text in both.
const DARK_PAGE = "#0B0B0C";
const DARK_CARD = "#131315";
const DARK_LINE = "#2A2A2D";
const DARK_INK = "#F2F2EF";
const DARK_INK_2 = "#A1A19B";

/** The preview script swaps this for "@media all" to show the dark version. */
export const DARK_MEDIA_QUERY = "@media (prefers-color-scheme: dark)";

const STYLE = `<style>
:root { color-scheme: light dark; }
${DARK_MEDIA_QUERY} {
.rtnr-page { background-color: ${DARK_PAGE} !important; }
.rtnr-card { background-color: ${DARK_CARD} !important; border-color: ${DARK_LINE} !important; }
.rtnr-ink { color: ${DARK_INK} !important; }
.rtnr-muted { color: ${DARK_INK_2} !important; }
.rtnr-rule { border-top-color: ${DARK_LINE} !important; }
.rtnr-link { color: ${DARK_INK} !important; text-decoration: underline !important; }
}
</style>`;

const SANS = "font-family:Arial,Helvetica,sans-serif;";
const MONO = "font-family:'Courier New',Courier,monospace;";

/** A sentence that may hold a link: the copy, the link, then what closes the sentence. */
export interface ShellLine {
  copy: string;
  link?: { label: string; href: string };
  /** Written straight after the link, e.g. the full stop. */
  tail?: string;
}

export interface EmailShell {
  /** The document <title>. Most clients never show it. */
  title: string;
  /**
   * Left out by the reminders: their subject already says it, and their
   * first sentence would say it a third time.
   */
  heading?: string;
  /** Paragraphs under the heading. */
  text: string[];
  /** Either a code to type or a button to press, never both. */
  action?: { code: string } | { button: { label: string; href: string } };
  /** Quieter lines under the action. */
  after?: ShellLine[];
  /**
   * The unsubscribe line in the footer: the sentence, then a short link
   * ("Unsubscribe"). The address itself is not shown in the HTML; the
   * plain-text version writes it out.
   */
  unsubscribe?: { copy: string; label: string; href: string };
  /** Previews point this at a local file. Real emails leave it alone. */
  logoUrl?: string;
}

function esc(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function paragraph(html: string, style: string, darkClass: string): string {
  return `<p class="${darkClass}" style="margin:0 0 16px;${style}">${html}</p>`;
}

const TABLE = 'role="presentation" cellpadding="0" cellspacing="0" border="0"';

function actionHtml(action: NonNullable<EmailShell["action"]>): string {
  if ("code" in action) {
    return `<table ${TABLE} style="margin:8px 0 24px;"><tr><td bgcolor="${OPTIC}" style="background-color:${OPTIC};border-radius:6px;padding:14px 22px;${MONO}font-size:30px;line-height:1.2;font-weight:bold;letter-spacing:6px;color:${INK};">${esc(action.code)}</td></tr></table>`;
  }
  // "Bulletproof": the fill is on the cell, so the button keeps its color
  // where a client strips the link's own background, and the padding is on
  // the link, so the whole fill is the tap target.
  const { label, href } = action.button;
  return `<table ${TABLE} style="margin:8px 0 24px;"><tr><td bgcolor="${OPTIC}" style="background-color:${OPTIC};border-radius:6px;"><a href="${href}" style="display:inline-block;padding:14px 24px;${SANS}font-size:16px;line-height:1.25;font-weight:bold;color:${INK};text-decoration:none;border-radius:6px;">${esc(label)}</a></td></tr></table>`;
}

function lineHtml({ copy, link, tail = "" }: ShellLine): string {
  const anchor = link
    ? ` <a class="rtnr-link" href="${link.href}" style="color:${INK};text-decoration:underline;">${esc(link.label)}</a>`
    : "";
  return paragraph(
    `${esc(copy)}${anchor}${esc(tail)}`,
    `${SANS}font-size:16px;line-height:1.6;color:${INK_3};`,
    "rtnr-muted"
  );
}

export function renderEmailShell(shell: EmailShell): string {
  const { title, heading, text, action, after = [], unsubscribe, logoUrl = EMAIL_LOGO_URL } = shell;
  const footer = `${SANS}font-size:15px;line-height:1.6;color:${INK_3};`;
  const footerLink = `color:${INK_3};text-decoration:underline;`;

  const unsubscribeHtml = unsubscribe
    ? `<p class="rtnr-muted" style="margin:12px 0 0;${SANS}font-size:16px;line-height:1.6;color:${INK_3};">${esc(unsubscribe.copy)} <a class="rtnr-link" href="${unsubscribe.href}" style="${footerLink}">${esc(unsubscribe.label)}</a></p>`
    : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${esc(title)}</title>
${STYLE}
</head>
<body class="rtnr-page" style="margin:0;padding:0;background-color:${PAGE};">
<table class="rtnr-page" ${TABLE} width="100%" bgcolor="${PAGE}" style="background-color:${PAGE};">
<tr>
<td align="center" style="padding:24px 12px;">
<table ${TABLE} width="480" style="width:100%;max-width:480px;">
<tr>
<td class="rtnr-card" align="left" bgcolor="${CARD}" style="background-color:${CARD};border:1px solid ${LINE};border-radius:6px;padding:24px;">
<table ${TABLE} style="margin:0 0 28px;">
<tr>
<td width="36" valign="middle" style="width:36px;"><img src="${logoUrl}" width="36" height="36" alt="" style="display:block;width:36px;height:36px;border:0;border-radius:6px;"></td>
<td class="rtnr-ink" valign="middle" style="padding-left:12px;${SANS}font-size:16px;line-height:1.25;font-weight:bold;color:${INK};">${BRAND_NAME}</td>
</tr>
</table>
${heading ? `<h1 class="rtnr-ink" style="margin:0 0 16px;${SANS}font-size:22px;line-height:1.3;font-weight:bold;color:${INK};">${esc(heading)}</h1>` : ""}
${text.map((p) => paragraph(esc(p), `${SANS}font-size:16px;line-height:1.6;color:${INK_2};`, "rtnr-ink")).join("\n")}
${action ? actionHtml(action) : ""}
${after.map(lineHtml).join("\n")}
<table ${TABLE} width="100%" style="margin:12px 0 0;">
<tr>
<td class="rtnr-rule" style="border-top:1px solid ${LINE};padding-top:20px;">
<p class="rtnr-muted" style="margin:0;${footer}">${BRAND_NAME}</p>
<p class="rtnr-muted" style="margin:0;${footer}"><a class="rtnr-link" href="mailto:${SUPPORT_EMAIL}" style="${footerLink}">${SUPPORT_EMAIL}</a></p>
${unsubscribeHtml}
</td>
</tr>
</table>
</td>
</tr>
</table>
</td>
</tr>
</table>
</body>
</html>
`;
}
