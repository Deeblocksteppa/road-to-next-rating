/**
 * Made-up data for the email preview and send-test scripts. Nothing here is
 * read from the database, and the unsubscribe token is not a real one: the
 * links open the "invalid link" page and change nothing.
 */
import {
  type RenderedEmail,
  renderDrillReminder,
  renderFreeSessionReminder,
  renderRetestReminder,
} from "../src/lib/email";

const ORIGIN = "https://roadtonextrating.com";
const FAKE_TOKEN = "TEST-NOT-A-REAL-TOKEN";

/** `page` goes in the body, `oneClick` in the List-Unsubscribe header, as in `unsubscribeLinks`. */
export const FIXTURE_UNSUBSCRIBE = {
  page: `${ORIGIN}/unsubscribe?token=${FAKE_TOKEN}`,
  oneClick: `${ORIGIN}/api/unsubscribe?token=${FAKE_TOKEN}`,
};

const session = {
  shape: "25 minutes, 2 drills",
  drillList: "Reset Ladder (15 min), Wall Reset (10 min)",
  unsubscribeUrl: FIXTURE_UNSUBSCRIBE.page,
};

/** Every email the app sends through Resend, once each (the weekly one in both its counts). */
export function fixtureEmails(): Record<string, RenderedEmail> {
  return {
    "session-reminder-weekly": renderDrillReminder({ sessionsLeft: 2, ...session }),
    "session-reminder-weekly-one-left": renderDrillReminder({ sessionsLeft: 1, ...session }),
    "session-reminder-free": renderFreeSessionReminder(session),
    "retest-reminder": renderRetestReminder({
      skill: "your third-shot drop",
      retestUrl: `${ORIGIN}/retest`,
      unsubscribeUrl: FIXTURE_UNSUBSCRIBE.page,
    }),
  };
}
