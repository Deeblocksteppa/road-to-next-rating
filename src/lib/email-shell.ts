/**
 * The one HTML shell every email is built in: the reminders sent through
 * Resend (`email.ts`) and the Supabase Auth templates
 * (`scripts/email-supabase-templates.ts`).
 *
 * Email HTML is not web HTML. Mail clients drop <style> blocks, flexbox and
 * web fonts, so this is tables with inline styles and system fonts. The page
 * is light on purpose: a dark background is what mail clients' own dark modes
 * invert worst.
 *
 * Optic (#D8E34C) is only ever a fill, behind near-black bold text: the code
 * block or the button. It is never a text or link color, since it is
 * unreadable on white.
 *
 * Pure: no imports, no environment. Text is HTML-escaped here. An `href` is
 * written as given, so a signed link stays the bytes its caller built and a
 * Supabase template variable ("{{ .TokenHash }}") stays literal.
 */

/** The logo tile, on the production site: mail clients need an absolute URL. */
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

const SANS = "font-family:Arial,Helvetica,sans-serif;";
const MONO = "font-family:'Courier New',Courier,monospace;";

/** A sentence that may end in a link. */
export interface ShellLine {
  copy: string;
  link?: { label: string; href: string };
}

export interface EmailShell {
  /** The document <title>. Most clients never show it. */
  title: string;
  heading: string;
  /** Paragraphs under the heading. */
  text: string[];
  /** Either a code to type or a button to press, never both. */
  action?: { code: string } | { button: { label: string; href: string } };
  /** Quieter lines under the action. */
  after?: ShellLine[];
  /**
   * The unsubscribe line in the footer: the sentence, then the link shown as
   * its own address, as the plain-text version has it.
   */
  unsubscribe?: { copy: string; href: string };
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

function paragraph(html: string, style: string): string {
  return `<p style="margin:0 0 16px;${style}">${html}</p>`;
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

function lineHtml({ copy, link }: ShellLine): string {
  const anchor = link
    ? ` <a href="${link.href}" style="color:${INK};text-decoration:underline;">${esc(link.label)}</a>`
    : "";
  return paragraph(`${esc(copy)}${anchor}`, `${SANS}font-size:16px;line-height:1.6;color:${INK_3};`);
}

export function renderEmailShell(shell: EmailShell): string {
  const { title, heading, text, action, after = [], unsubscribe, logoUrl = EMAIL_LOGO_URL } = shell;
  const footer = `${SANS}font-size:15px;line-height:1.6;color:${INK_3};`;
  const footerLink = `color:${INK_3};text-decoration:underline;`;

  const unsubscribeHtml = unsubscribe
    ? `<p style="margin:12px 0 0;${SANS}font-size:16px;line-height:1.6;color:${INK_3};">${esc(unsubscribe.copy)} <a href="${unsubscribe.href}" style="${footerLink}word-break:break-all;">${esc(unsubscribe.href)}</a></p>`
    : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${esc(title)}</title>
</head>
<body style="margin:0;padding:0;background-color:${PAGE};">
<table ${TABLE} width="100%" bgcolor="${PAGE}" style="background-color:${PAGE};">
<tr>
<td align="center" style="padding:24px 12px;">
<table ${TABLE} width="480" style="width:100%;max-width:480px;">
<tr>
<td align="left" bgcolor="${CARD}" style="background-color:${CARD};border:1px solid ${LINE};border-radius:6px;padding:24px;">
<table ${TABLE} style="margin:0 0 28px;">
<tr>
<td width="36" valign="middle" style="width:36px;"><img src="${logoUrl}" width="36" height="36" alt="${BRAND_NAME} logo" style="display:block;width:36px;height:36px;border:0;border-radius:6px;"></td>
<td valign="middle" style="padding-left:12px;${SANS}font-size:16px;line-height:1.25;font-weight:bold;color:${INK};">${BRAND_NAME}</td>
</tr>
</table>
<h1 style="margin:0 0 16px;${SANS}font-size:22px;line-height:1.3;font-weight:bold;color:${INK};">${esc(heading)}</h1>
${text.map((p) => paragraph(esc(p), `${SANS}font-size:16px;line-height:1.6;color:${INK_2};`)).join("\n")}
${action ? actionHtml(action) : ""}
${after.map(lineHtml).join("\n")}
<table ${TABLE} width="100%" style="margin:12px 0 0;">
<tr>
<td style="border-top:1px solid ${LINE};padding-top:20px;">
<p style="margin:0;${footer}">${BRAND_NAME}</p>
<p style="margin:0;${footer}"><a href="mailto:${SUPPORT_EMAIL}" style="${footerLink}">${SUPPORT_EMAIL}</a></p>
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
