/**
 * Sends each Resend email once, with made-up data, to one address, so it can
 * be read in a real mail client.
 *
 *   npx tsx --env-file=.env.local scripts/email-send-test.ts you@example.com
 *
 * Needs RESEND_API_KEY. Reads no database. Every subject starts with
 * "[TEST]". The unsubscribe links carry a token that is not real: they open
 * the "invalid link" page and change nothing.
 *
 * It goes through the app's own `sendReminder`, so the From address and the
 * List-Unsubscribe headers are the real ones. No idempotency key, so running
 * it twice sends twice.
 *
 * The logo is loaded from https://roadtonextrating.com/email/logo.png, which
 * exists only once this is deployed. Before that the emails show its alt
 * text.
 */
import { sendReminder } from "../src/lib/email";
import { FIXTURE_UNSUBSCRIBE, fixtureEmails } from "./email-fixtures";

async function main() {
  const to = process.argv[2];
  if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to) || process.argv.length > 3) {
    console.error("Usage: npx tsx --env-file=.env.local scripts/email-send-test.ts you@example.com");
    process.exit(1);
  }

  let failed = 0;
  for (const [name, email] of Object.entries(fixtureEmails())) {
    try {
      const sent = await sendReminder(
        to,
        { ...email, subject: `[TEST] ${email.subject}` },
        FIXTURE_UNSUBSCRIBE.oneClick
      );
      console.log(`sent    ${name}  ${sent?.id ?? ""}`);
    } catch (err) {
      failed++;
      console.error(`failed  ${name}`, err);
    }
  }
  process.exit(failed ? 1 : 0);
}

main();
