/**
 * Renders every email with made-up data to audit/email-previews/ (gitignored),
 * to be opened in a browser.
 *
 *   npx tsx scripts/email-preview.ts
 *
 * Reads no database and sends nothing. Each reminder is written as .html and
 * .txt (the two versions a mail client chooses between); each Supabase
 * template as .html, with sample values in place of its template variables.
 *
 * Every .html comes twice: as sent, and "-dark", with the dark-mode styles
 * switched on whatever the device's setting (the media query is swapped for
 * one that always matches). A real email turns dark only on a dark device, in
 * a mail client that reads <style> blocks.
 *
 * Two more things differ from a real email, both only here: the logo is the local
 * file (embedded in the page), since the production address serves it only once this is deployed,
 * and the links in the Supabase templates point at example.com, never at the
 * real site.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { DARK_MEDIA_QUERY, EMAIL_LOGO_URL, renderEmailShell } from "../src/lib/email-shell";
import { fixtureEmails } from "./email-fixtures";
import { HREF_MARKER, SUPABASE_TEMPLATES } from "./email-supabase-templates";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = resolve(root, "audit/email-previews");
mkdirSync(out, { recursive: true });

// The logo is written into each file, so a preview is one self-contained page.
const logo = `data:image/png;base64,${readFileSync(resolve(root, "public/email/logo.png")).toString("base64")}`;
const localLogo = (html: string) => html.split(EMAIL_LOGO_URL).join(logo);

const SAMPLE: Record<string, string> = {
  "{{ .Token }}": "482913",
  "{{ .TokenHash }}": "sample-token-hash",
  "{{ .SiteURL }}": "https://example.com",
  "{{ .ConfirmationURL }}": "https://example.com/verify?token=sample-token",
  "{{ .Email }}": "player@example.com",
  "{{ .NewEmail }}": "new.address@example.com",
  [HREF_MARKER]: "#",
};

const forceDark = (html: string) => html.split(DARK_MEDIA_QUERY).join("@media all");

const written: string[] = [];
function write(name: string, content: string) {
  writeFileSync(resolve(out, name), content);
  written.push(name);
}

/** The email as sent, and its dark version. */
function writeHtml(name: string, html: string) {
  write(`${name}.html`, html);
  write(`${name}-dark.html`, forceDark(html));
}

for (const [name, email] of Object.entries(fixtureEmails())) {
  writeHtml(name, localLogo(email.html));
  write(`${name}.txt`, `Subject: ${email.subject}\n\n${email.text}\n`);
}

for (const [name, shell] of Object.entries(SUPABASE_TEMPLATES)) {
  let html = localLogo(renderEmailShell(shell));
  for (const [variable, value] of Object.entries(SAMPLE)) html = html.split(variable).join(value);
  writeHtml(`supabase-${name}`, html);
}

const links = written
  .map((name) => `<li><a href="${name}">${name}</a></li>`)
  .join("\n");
write(
  "index.html",
  `<!DOCTYPE html><html lang="en"><meta charset="utf-8"><title>Email previews</title><body style="font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.8;"><h1 style="font-size:20px;">Email previews (made-up data)</h1><ul>\n${links}\n</ul></body></html>\n`
);

console.log(`${written.length} files in ${out}`);
