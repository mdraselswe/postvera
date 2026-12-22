import type { PostingSlotRecord } from "./types";

/** Convert a workspace-local date/time to UTC using Intl timezone rules. */
export function zonedTimeToUtc(date: string, time: string, timeZone: string): Date {
  const [year = 1970, month = 1, day = 1] = date.split("-").map(Number);
  const [hour = 0, minute = 0] = time.split(":").map(Number);
  let utc = Date.UTC(year, month - 1, day, hour, minute);
  for (let i = 0; i < 3; i += 1) {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(utc));
    const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
    const asUtc = Date.UTC(
      get("year"),
      get("month") - 1,
      get("day"),
      get("hour"),
      get("minute"),
      get("second"),
    );
    const desired = Date.UTC(year, month - 1, day, hour, minute);
    const diff = desired - asUtc;
    if (diff === 0) break;
    utc += diff;
  }
  return new Date(utc);
}

export function formatInTimezone(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso));
}

export function generateSlotDates(input: {
  slots: PostingSlotRecord[];
  timezone: string;
  days: 7 | 30;
  from?: Date;
  count: number;
}): Date[] {
  const from = input.from ?? new Date();
  const dates: Date[] = [];
  for (let offset = 0; offset < input.days && dates.length < input.count; offset += 1) {
    const day = new Date(from);
    day.setUTCDate(day.getUTCDate() + offset);
    const localWeekday = new Intl.DateTimeFormat("en-US", {
      timeZone: input.timezone,
      weekday: "short",
    }).format(day);
    const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(localWeekday);
    const localDate = new Intl.DateTimeFormat("en-CA", {
      timeZone: input.timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(day);
    for (const slot of input.slots.filter((item) => item.weekday === weekday)) {
      const date = zonedTimeToUtc(localDate, slot.localTime, input.timezone);
      if (date > from) dates.push(date);
      if (dates.length >= input.count) break;
    }
  }
  return dates.sort((a, b) => a.getTime() - b.getTime());
}

export function isMissed(scheduledAtUtc: string, now = new Date(), graceMinutes = 15): boolean {
  return new Date(scheduledAtUtc).getTime() + graceMinutes * 60_000 < now.getTime();
}

export function duplicateWarning(input: {
  existing: { socialConnectionId: string | null; scheduledAtUtc: string; mediaIds: string[] }[];
  socialConnectionId: string | null;
  scheduledAtUtc: string;
  mediaIds: string[];
}): boolean {
  const time = new Date(input.scheduledAtUtc).getTime();
  return input.existing.some(
    (item) =>
      item.socialConnectionId === input.socialConnectionId &&
      Math.abs(new Date(item.scheduledAtUtc).getTime() - time) < 30 * 60_000 &&
      item.mediaIds.some((mediaId) => input.mediaIds.includes(mediaId)),
  );
}
