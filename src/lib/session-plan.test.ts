/**
 * Checks for `session-plan.ts` and `session-gate.ts`: the free-allowance copy at FREE_SESSIONS = 1
 * and = 2, and the sitting grouping the screens share with the database.
 *
 *   npx tsx src/lib/session-plan.test.ts
 *
 * Exits non-zero if any check fails.
 */
import {
  FREE_SESSIONS,
  countSessions,
  currentSitting,
  doneForNow,
  freeAccountLine,
  freeGuidedSessionsItem,
  freeRemindersLine,
  landingPricingBody,
  offeredAfterFreeLine,
  freeSessionsRow,
  startFreeSessionsLabel,
  fullProgramSessionsLine,
  paidSessionsItem,
  freeSessionsGateLine,
  freeSessionsNoun,
  freeSessionsPhrase,
  freeSessionsReadyPhrase,
  groupSittings,
  ordinalWord,
  sessionLoggedLine,
  soAreFreeSessionsLine,
} from "./session-plan";
import {
  recapGate,
  sessionAccessFrom,
  sessionReminderFor,
  sessionReminderKey,
  utcDaysBetween,
} from "./session-gate";
import { blockedHomeRows, lastResultBefore, lastSessionOf } from "./session-recap";

let pass = 0;
let fail = 0;
function eq(name: string, got: unknown, want: unknown) {
  if (JSON.stringify(got) === JSON.stringify(want)) {
    pass++;
  } else {
    fail++;
    console.log(`FAIL ${name}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
  }
}

/* ── Copy, at the allowance of 1 and of 2 ── */
eq("the constant", FREE_SESSIONS, 1);
eq("default argument is the constant", freeSessionsPhrase(), freeSessionsPhrase(FREE_SESSIONS));

eq("noun, 1", freeSessionsNoun(1), "first session");
eq("noun, 2", freeSessionsNoun(2), "first 2 sessions");
eq("noun with adjective, 1", freeSessionsNoun(1, "guided"), "first guided session");
eq("noun with adjective, 2", freeSessionsNoun(2, "guided"), "first 2 guided sessions");

eq("phrase, 1", freeSessionsPhrase(1), "Your first session is");
eq("phrase, 2", freeSessionsPhrase(2), "Your first 2 sessions are");

// Row 6, "… free.": the sentence left Home and the plan (2026-11-30); the phrase still builds row 32.
eq("row 6, 1", `${freeSessionsPhrase(1)} free.`, "Your first session is free.");
eq("row 6, 2", `${freeSessionsPhrase(2)} free.`, "Your first 2 sessions are free.");

// Rows 1 and 2.
eq(
  "rows 1 and 2, 1",
  freeSessionsGateLine(1),
  "Your free session is done. The Full program is every session after it, and your re-test."
);
eq(
  "rows 1 and 2, 2",
  freeSessionsGateLine(2),
  "Your 2 free sessions are done. The Full program is every session after them, and your re-test."
);

// Row 3: the ordinal is the account's session count.
eq("row 3, first", sessionLoggedLine(1), "Your first session is logged.");
eq("row 3, second", sessionLoggedLine(2), "Your second session is logged.");
eq("row 3, a count of 0 still reads as the first", sessionLoggedLine(0), "Your first session is logged.");
eq("ordinals", [3, 10, 11, 12, 13, 21, 22, 23, 101, 111].map(ordinalWord), [
  "third",
  "tenth",
  "11th",
  "12th",
  "13th",
  "21st",
  "22nd",
  "23rd",
  "101st",
  "111th",
]);

// Row 7.
eq("row 7, 1", freeAccountLine(1), "A free account keeps your plan and includes your first session.");
eq("row 7, 2", freeAccountLine(2), "A free account keeps your plan and includes your first 2 sessions.");

// Rows 15, 27, 11 and 22.
eq("row 15, 1", paidSessionsItem(1, ", with your numbers saved"), "Every guided session after your first, with your numbers saved");
eq("row 15, 2", paidSessionsItem(2, ", with your numbers saved"), "Every guided session after your first 2, with your numbers saved");
eq("row 27, 1", paidSessionsItem(1), "Every guided session after your first");
eq("row 27, 2", paidSessionsItem(2), "Every guided session after your first 2");
eq("row 11, free day 0", fullProgramSessionsLine(0, 1), "Sessions 2 to 6 are part of the Full program.");
eq("row 11, free session done", fullProgramSessionsLine(1, 0), "Sessions 2 to 6 are part of the Full program.");
eq("row 11, free session used on an earlier plan", fullProgramSessionsLine(0, 0), "Sessions 1 to 6 are part of the Full program.");
eq("row 11, lapsed after three", fullProgramSessionsLine(3, 0), "Sessions 4 to 6 are part of the Full program.");
eq("row 11, one left", fullProgramSessionsLine(5, 0), "Session 6 is part of the Full program.");
eq("row 11, plan finished", fullProgramSessionsLine(6, 0), null);
eq("row 11, past six", fullProgramSessionsLine(8, 0), null);
eq("row 11, allowance of 2, day 0", fullProgramSessionsLine(0, 2), "Sessions 3 to 6 are part of the Full program.");
eq(
  "row 23, 1",
  landingPricingBody(1),
  "No card to start. You get the diagnosis, the whole plan and one guided session free. The Full program is every session after it, and the re-test."
);
eq(
  "row 23, 2",
  landingPricingBody(2),
  "No card to start. You get the diagnosis, the whole plan and 2 guided sessions free. The Full program is every session after them, and the re-test."
);
eq("landing caption, 1", offeredAfterFreeLine(1), "Offered inside the app after your first session.");
eq("landing caption, 2", offeredAfterFreeLine(2), "Offered inside the app after your first 2 sessions.");
eq("landing paid button, 1", startFreeSessionsLabel(1), "Start with your free session");
eq("landing paid button, 2", startFreeSessionsLabel(2), "Start with your 2 free sessions");
eq("plan row, 1", freeSessionsRow(1), { label: "First session", value: "Free" });
eq("plan row, 2", freeSessionsRow(2), { label: "First 2 sessions", value: "Free" });
eq("plan row, default is the constant", freeSessionsRow(), freeSessionsRow(FREE_SESSIONS));
eq("row 22, 1", soAreFreeSessionsLine(1), "So is your first session.");
eq("row 22, 2", soAreFreeSessionsLine(2), "So are your first 2 sessions.");

// Row 25.
eq("row 25, 1", freeGuidedSessionsItem(1), "Your first guided session, with your numbers saved (free account)");
eq("row 25, 2", freeGuidedSessionsItem(2), "Your first 2 guided sessions, with your numbers saved (free account)");

// Row 32.
eq("row 32, 1", freeSessionsReadyPhrase(1), "Your first session is ready");
eq("row 32, 2", freeSessionsReadyPhrase(2), "Your first 2 sessions are ready");

// No em dash in anything a player reads.
const allCopy = [1, 2].flatMap((n) => [
  freeSessionsPhrase(n),
  freeSessionsGateLine(n),
  sessionLoggedLine(n),
  freeAccountLine(n),
  soAreFreeSessionsLine(n),
  freeGuidedSessionsItem(n),
  freeSessionsReadyPhrase(n),
]);
eq(
  "no em dashes",
  allCopy.filter((s) => s.includes("—")),
  []
);

/* ── Sittings ── */
const log = (drillId: string, completedAt: string) => ({ planId: "p", drillId, completedAt });
const ids = (rows: { drillId: string }[]) => rows.map((r) => r.drillId);
const at = (iso: string) => new Date(iso);

// A session finished late Monday (UTC) is over by Tuesday morning: the sitting
// is anchored on its first log, it does not slide with the clock.
const lateMonday = [log("a", "2026-11-30T23:40:00Z"), log("b", "2026-11-30T23:55:00Z")];
eq("23:40 + 23:55, at 23:58: both in the sitting", ids(currentSitting(lateMonday, at("2026-11-30T23:58:00Z"))), ["a", "b"]);
eq(
  "at 05:30 next day (5h50 after the first): still that sitting",
  ids(currentSitting(lateMonday, at("2026-12-01T05:30:00Z"))),
  ["a", "b"]
);
eq("at 05:45 next day (6h05 after the first): a new sitting", ids(currentSitting(lateMonday, at("2026-12-01T05:45:00Z"))), []);

const morningAndNight = [log("a", "2026-11-30T10:00:00Z"), log("b", "2026-11-30T23:00:00Z")];
eq("10:00 + 23:00 the same day: one sitting", ids(currentSitting(morningAndNight, at("2026-11-30T23:30:00Z"))), ["a", "b"]);
eq("00:30 the next day: a new sitting", ids(currentSitting(morningAndNight, at("2026-12-01T00:30:00Z"))), []);

eq("23:50, then 00:05: same sitting", ids(currentSitting([log("a", "2026-11-30T23:50:00Z")], at("2026-12-01T00:05:00Z"))), ["a"]);
eq("20:00, then 03:00 (7h): a new sitting", ids(currentSitting([log("a", "2026-11-30T20:00:00Z")], at("2026-12-01T03:00:00Z"))), []);
eq("exactly six hours: same sitting", ids(currentSitting([log("a", "2026-11-30T22:00:00Z")], at("2026-12-01T04:00:00Z"))), ["a"]);
eq("six hours and a second: a new sitting", ids(currentSitting([log("a", "2026-11-30T22:00:00Z")], at("2026-12-01T04:00:01Z"))), []);
eq("no logs: no sitting", currentSitting([], at("2026-12-01T04:00:00Z")), []);
eq("a log dated after now is not part of it", ids(currentSitting([log("a", "2026-12-02T10:00:00Z")], at("2026-12-01T10:00:00Z"))), []);

// A row inside the old sliding window that belongs to an earlier sitting.
const tail = [log("a", "2026-11-30T23:40:00Z"), log("b", "2026-11-30T23:55:00Z"), log("a", "2026-12-01T05:45:00Z")];
eq("a new sitting holds only its own logs", ids(currentSitting(tail, at("2026-12-01T05:50:00Z"))), ["a"]);

// Grouping, and that it agrees with countSessions.
const history = [
  log("a", "2026-12-10T18:00:00Z"),
  log("b", "2026-12-10T18:20:00Z"),
  log("a", "2026-12-11T23:50:00Z"),
  log("b", "2026-12-12T00:05:00Z"),
  log("a", "2026-12-12T21:00:00Z"),
  log("a", "2026-12-14T09:00:00Z"),
  log("b", "2026-12-15T16:00:00Z"),
  log("a", "2026-12-15T16:30:00Z"),
];
eq("groups, out of order in, in order out", groupSittings([...history].reverse()).map(ids), [
  ["a", "b"],
  ["a", "b"],
  ["a"],
  ["a"],
  ["b", "a"],
]);
eq(
  "whole sittings equal countSessions",
  groupSittings(history).filter((s) => new Set(ids(s)).size >= 2).length,
  countSessions(history, 2)
);
// Both drills at 23:00/23:05 and again at 01:00/01:05 UTC.
const twice = [
  log("a", "2026-11-02T23:00:00Z"),
  log("b", "2026-11-02T23:05:00Z"),
  log("a", "2026-11-03T01:00:00Z"),
  log("b", "2026-11-03T01:05:00Z"),
];
eq("23:00/23:05 then 01:00/01:05 is one sitting", groupSittings(twice).length, 1);
eq("and one session", countSessions(twice, 2), 1);

/* ── What counts as done right now: the sitting, plus anything logged earlier today ── */
// A session across midnight UTC leaves drill b's row on Tuesday. That evening
// the sitting is over, but b can't be logged again on Tuesday: the database
// would only update the 00:10 row. The screens must not offer it.
const overnight = [log("a", "2026-11-30T23:50:00Z"), log("b", "2026-12-01T00:10:00Z")];
eq("Tuesday 00:20: both done, one sitting", ids(doneForNow(overnight, at("2026-12-01T00:20:00Z"))), ["a", "b"]);
eq("Tuesday 22:00: the sitting is over", ids(currentSitting(overnight, at("2026-12-01T22:00:00Z"))), []);
eq("Tuesday 22:00: b is still done for today, a is to do", ids(doneForNow(overnight, at("2026-12-01T22:00:00Z"))), ["b"]);
const overnightThenA = [...overnight, log("a", "2026-12-01T22:05:00Z")];
eq("after a is logged that evening: both done, nothing left to offer", ids(doneForNow(overnightThenA, at("2026-12-01T22:06:00Z"))), ["b", "a"]);
eq("Wednesday: a fresh day, nothing done", ids(doneForNow(overnightThenA, at("2026-12-02T12:00:00Z"))), []);
eq("an ordinary evening: just the sitting", ids(doneForNow(lateMonday, at("2026-11-30T23:58:00Z"))), ["a", "b"]);
eq("the morning after an ordinary evening: nothing done", ids(doneForNow(lateMonday, at("2026-12-01T05:45:00Z"))), []);
eq(
  "a row dated later today counts too: the database would only update it",
  ids(doneForNow([log("a", "2026-12-01T23:00:00Z")], at("2026-12-01T10:00:00Z"))),
  ["a"]
);
eq("a row dated tomorrow does not", ids(doneForNow([log("a", "2026-12-02T10:00:00Z")], at("2026-12-01T10:00:00Z"))), []);

/* ── The display gate (`session-gate.ts`): a subscription, or free sessions left ── */
const access = (subscribed: boolean, done: number, free?: number) => {
  const a = sessionAccessFrom(subscribed, done, free);
  return [a.canLog, a.freeLeft];
};
eq("free, nothing done: can log, 1 left", access(false, 0), [true, 1]);
eq("free, one done: blocked, 0 left", access(false, 1), [false, 0]);
eq("free, well past it: blocked", access(false, 7), [false, 0]);
eq("subscribed, nothing done: can log", access(true, 0), [true, 1]);
eq("subscribed, many done: can log", access(true, 9), [true, 0]);
eq("allowance of 2, one done: can log, 1 left", access(false, 1, 2), [true, 1]);
eq("allowance of 2, two done: blocked", access(false, 2, 2), [false, 0]);
eq("allowance of 0: blocked from the start", access(false, 0, 0), [false, 0]);
eq("known is true when computed", sessionAccessFrom(false, 0).known, true);

// Home's "LAST": the newest scored log from before the current sitting.
const scoredHistory = [
  { completedAt: "2026-11-24T18:00:00Z", resultValue: 5 },
  { completedAt: "2026-11-26T18:00:00Z", resultValue: 7 },
  { completedAt: "2026-11-27T18:00:00Z", resultValue: 9 },
];
eq("LAST, with today's sitting begun at 17:55 on the 27th", lastResultBefore(scoredHistory, at("2026-11-27T17:55:00Z")), {
  result: 7,
  completedAt: "2026-11-26T18:00:00Z",
});
eq("LAST, with no sitting now", lastResultBefore(scoredHistory, at("2026-11-28T10:00:00Z")), {
  result: 9,
  completedAt: "2026-11-27T18:00:00Z",
});
eq("LAST, nothing before the sitting", lastResultBefore(scoredHistory, at("2026-11-24T17:00:00Z")), null);
eq("LAST, no history", lastResultBefore([], at("2026-11-28T10:00:00Z")), null);

// A blocked player's Home: the last session, and which rows need their own date.
eq(
  "last session: both drills in one sitting, rows carry no date",
  lastSessionOf({
    a: { result: 6, completedAt: "2026-11-25T23:50:00Z" },
    b: { result: 7, completedAt: "2026-11-26T00:10:00Z" },
  }),
  {
    at: "2026-11-25T23:50:00Z",
    rows: {
      a: { result: 6, completedAt: "2026-11-25T23:50:00Z", inLast: true },
      b: { result: 7, completedAt: "2026-11-26T00:10:00Z", inLast: true },
    },
  }
);
eq(
  "last session: a drill last logged in an earlier sitting keeps its date",
  lastSessionOf({
    a: { result: 6, completedAt: "2026-11-25T18:00:00Z" },
    b: { result: 4, completedAt: "2026-11-20T18:00:00Z" },
  }),
  {
    at: "2026-11-25T18:00:00Z",
    rows: {
      a: { result: 6, completedAt: "2026-11-25T18:00:00Z", inLast: true },
      b: { result: 4, completedAt: "2026-11-20T18:00:00Z", inLast: false },
    },
  }
);
eq("last session: one drill only", lastSessionOf({ a: { result: 3, completedAt: "2026-11-25T18:00:00Z" } }), {
  at: "2026-11-25T18:00:00Z",
  rows: { a: { result: 3, completedAt: "2026-11-25T18:00:00Z", inLast: true } },
});
eq("last session: nothing scored", lastSessionOf({}), null);
eq(
  "last session: exactly six hours apart is one sitting",
  lastSessionOf({
    a: { result: 6, completedAt: "2026-11-25T20:00:00Z" },
    b: { result: 7, completedAt: "2026-11-26T02:00:00Z" },
  })?.rows.b.inLast,
  true
);

// What a blocked player's Home rows show.
const twoDrills = lastSessionOf({
  a: { result: 6, completedAt: "2026-11-25T18:00:00Z" },
  b: { result: 7, completedAt: "2026-11-25T18:20:00Z" },
});
eq("blocked rows, later day: dated label, bare scores", blockedHomeRows(twoDrills, ["a", "b"], []), {
  labelAt: "2026-11-25T18:00:00Z",
  rows: { a: { result: 6, at: null }, b: { result: 7, at: null } },
});
eq(
  "blocked rows, an earlier sitting's drill keeps its date under the label",
  blockedHomeRows(
    lastSessionOf({
      a: { result: 6, completedAt: "2026-11-25T18:00:00Z" },
      b: { result: 4, completedAt: "2026-11-20T18:00:00Z" },
    }),
    ["a", "b"],
    []
  ),
  { labelAt: "2026-11-25T18:00:00Z", rows: { a: { result: 6, at: null }, b: { result: 4, at: "2026-11-20T18:00:00Z" } } }
);
eq("blocked rows, session done today: nothing from before", blockedHomeRows(twoDrills, ["a", "b"], ["a", "b"]), {
  labelAt: null,
  rows: {},
});
eq("blocked rows, no history", blockedHomeRows(null, ["a", "b"], []), { labelAt: null, rows: {} });
{
  // The morning after a session that ran across midnight UTC: A at 23:50,
  // B at 00:10. Past six hours only B still reads as today's, and A's score
  // has to stay on the screen with its own date.
  const history = {
    a: [{ completedAt: "2026-11-25T23:50:00Z", resultValue: 6 }],
    b: [{ completedAt: "2026-11-26T00:10:00Z", resultValue: 7 }],
  };
  const now = at("2026-11-26T12:00:00Z");
  const done = doneForNow(
    [
      { drillId: "a", completedAt: "2026-11-25T23:50:00Z" },
      { drillId: "b", completedAt: "2026-11-26T00:10:00Z" },
    ],
    now
  );
  eq("overnight: only the second drill reads as today's", done.map((r) => r.drillId), ["b"]);
  const sittingStart = at(done[0].completedAt);
  const lastByDrill: Record<string, { result: number; completedAt: string }> = {};
  for (const id of ["a", "b"] as const) {
    const last = lastResultBefore(history[id], sittingStart);
    if (last) lastByDrill[id] = last;
  }
  eq("overnight: the first drill keeps its score and date, with no dated label", blockedHomeRows(lastSessionOf(lastByDrill), ["a", "b"], ["b"]), {
    labelAt: null,
    rows: { a: { result: 6, at: "2026-11-25T23:50:00Z" } },
  });
}

// Which session reminder goes out.
eq("reminder: subscriber, two left", sessionReminderFor(sessionAccessFrom(true, 4), 2, 40), { kind: "weekly", sessionsLeft: 2 });
eq("reminder: subscriber, signup day unknown", sessionReminderFor(sessionAccessFrom(true, 4), 2, null), { kind: "weekly", sessionsLeft: 2 });
eq("reminder: subscriber, week done", sessionReminderFor(sessionAccessFrom(true, 4), 0, 3), { kind: "none" });
for (const day of [1, 3, 7]) {
  eq(`reminder: free, session unused, day ${day}`, sessionReminderFor(sessionAccessFrom(false, 0), 2, day), { kind: "free" });
}
for (const day of [0, 2, 4, 5, 6, 8, 14, 21]) {
  eq(`reminder: free, session unused, day ${day}: nothing`, sessionReminderFor(sessionAccessFrom(false, 0), 2, day), { kind: "none" });
}
eq("reminder: free, day 3, on the re-test date: nothing", sessionReminderFor(sessionAccessFrom(false, 0), 2, 3, 0), { kind: "none" });
eq("reminder: free, day 7, after the re-test date: nothing", sessionReminderFor(sessionAccessFrom(false, 0), 2, 7, -2), { kind: "none" });
eq("reminder: free, day 3, the day before the re-test date", sessionReminderFor(sessionAccessFrom(false, 0), 2, 3, 1), { kind: "free" });
eq("reminder: free, day 3, no re-test date", sessionReminderFor(sessionAccessFrom(false, 0), 2, 3, null), { kind: "free" });
eq("reminder: subscriber on the re-test date is the cron's call, not this one", sessionReminderFor(sessionAccessFrom(true, 4), 1, 30, 0), {
  kind: "weekly",
  sessionsLeft: 1,
});
eq("reminder: free, session unused, signup day unknown: nothing", sessionReminderFor(sessionAccessFrom(false, 0), 2, null), { kind: "none" });
eq("reminder: free, session used, on a reminder day", sessionReminderFor(sessionAccessFrom(false, 1), 2, 3), { kind: "none" });
eq("reminder: lapsed subscriber", sessionReminderFor(sessionAccessFrom(false, 5), 2, 3), { kind: "none" });
eq("reminder: allowance of 2, one used, two left this week", sessionReminderFor(sessionAccessFrom(false, 1, 2), 2, 5), {
  kind: "weekly",
  sessionsLeft: 1,
});
eq("reminder: allowance of 2, none used, day 3", sessionReminderFor(sessionAccessFrom(false, 0, 2), 2, 3), { kind: "free" });
eq("days since signup: same UTC day", utcDaysBetween("2026-11-28T01:00:00Z", at("2026-11-28T23:00:00Z")), 0);
eq("days since signup: across midnight UTC", utcDaysBetween("2026-11-28T23:50:00Z", at("2026-11-29T00:10:00Z")), 1);
eq("days since signup: a week", utcDaysBetween("2026-11-21T10:00:00Z", at("2026-11-28T09:00:00Z")), 7);
eq("days since signup: unreadable", utcDaysBetween("nope", at("2026-11-28T09:00:00Z")), null);
eq("settings, free reminders, 1", freeRemindersLine(1), "Up to three reminders to start your first session.");
eq("settings, free reminders, 2", freeRemindersLine(2), "Up to three reminders to start your first 2 sessions.");

// The key a reminder is sent under: one per account per UTC day.
{
  const weekly = { kind: "weekly", sessionsLeft: 2 } as const;
  const morning = at("2026-11-28T08:00:00Z");
  const evening = at("2026-11-28T23:59:00Z");
  const nextDay = at("2026-11-29T00:01:00Z");
  eq("key: subscriber, same account and UTC day, any hour: one key", sessionReminderKey("u1", weekly, 40, morning), sessionReminderKey("u1", weekly, 40, evening));
  eq("key: subscriber, the key itself", sessionReminderKey("u1", weekly, 40, morning), "session-reminder/u1/2026-11-28");
  eq("key: subscriber, the next UTC day is a new key", sessionReminderKey("u1", weekly, 41, nextDay), "session-reminder/u1/2026-11-29");
  eq("key: subscriber, the count left does not change the key", sessionReminderKey("u1", { kind: "weekly", sessionsLeft: 1 }, 40, morning), "session-reminder/u1/2026-11-28");
  eq("key: subscriber, another account is another key", sessionReminderKey("u2", weekly, 40, morning), "session-reminder/u2/2026-11-28");
  eq("key: subscriber, signup day unknown still has a key", sessionReminderKey("u1", weekly, null, morning), "session-reminder/u1/2026-11-28");
  eq("key: free, by scheduled day", sessionReminderKey("u1", { kind: "free" }, 3, morning), "free-session-reminder/u1/day-3");
  eq("key: free, same day later: one key", sessionReminderKey("u1", { kind: "free" }, 3, evening), "free-session-reminder/u1/day-3");
  eq("key: free and weekly never share a key", sessionReminderKey("u1", { kind: "free" }, 3, morning) === sessionReminderKey("u1", weekly, 3, morning), false);
  eq("key: nothing to send, no key", sessionReminderKey("u1", { kind: "none" }, 3, morning), undefined);
}

// The recap's gate.
const gate = (subscribed: boolean, done: number, known = true, free?: number) =>
  recapGate({ subscribed, sessionsCompleted: done, known }, free);
eq("free, session just logged: the gate, with the count", gate(false, 1), { sessionsCompleted: 1 });
eq("free, nothing finished yet: no gate", gate(false, 0), null);
eq("subscriber: no gate", gate(true, 5), null);
eq("unknown answer: no gate", gate(false, 1, false), null);
eq("allowance of 2, one done: no gate", gate(false, 1, true, 2), null);
eq("allowance of 2, two done: the gate", gate(false, 2, true, 2), { sessionsCompleted: 2 });

console.log(`${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
