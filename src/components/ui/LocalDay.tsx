"use client";

import { useSyncExternalStore } from "react";

import { localMonthDay } from "@/lib/date-format";

const subscribe = () => () => {};

/**
 * The day something happened ("Nov 24"), in the reader's own time zone.
 *
 * For the time of something the player did: a logged drill, a re-test taken.
 * The server doesn't know the reader's zone and would have to say the UTC
 * day, which for a 7pm session in New York is tomorrow's date. So the server
 * renders nothing here and the browser fills the day in as the page wakes up.
 *
 * Not for calendar dates the app works in UTC on purpose (the re-test date,
 * the Monday a week opens): those are dates, not moments, and stay as stored.
 *
 * `prefix` (" · ") is rendered with the day, so a separator never dangles
 * while the day is still missing.
 */
export function LocalDay({ iso, prefix = "" }: { iso: string; prefix?: string }) {
  const label = useSyncExternalStore(
    subscribe,
    () => localMonthDay(iso),
    () => null
  );
  if (!label) return null;
  return (
    <>
      {prefix}
      <time dateTime={iso}>{label}</time>
    </>
  );
}
