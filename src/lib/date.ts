import { IST_OFFSET_MS, TIME_ZONE } from "@/lib/constants";

const longDate = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE,
  weekday: "long",
  day: "numeric",
  month: "long",
});

const shortDate = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE,
  weekday: "short",
  day: "numeric",
  month: "short",
});

const timeOfDay = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  hour12: true,
});

const dayKeyFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function formatIstDate(date: Date): string {
  return longDate.format(date);
}

export function formatIstDateShort(date: Date): string {
  return shortDate.format(date);
}

export function formatIstTime(date: Date): string {
  return timeOfDay.format(date);
}

/** The Asia/Kolkata calendar date as YYYY-MM-DD. */
export function istDayKey(date: Date): string {
  const parts = dayKeyFormat.formatToParts(date);
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;

  return `${year}-${month}-${day}`;
}

const weekdayShort = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE,
  weekday: "short",
});

function dayKeyToDate(dayKey: string): Date {
  const [year, month, day] = dayKey.split("-").map(Number);
  // Noon UTC is safely inside the same Asia/Kolkata calendar day.
  return new Date(Date.UTC(year, month - 1, day, 12));
}

export function formatDayKey(dayKey: string): string {
  return shortDate.format(dayKeyToDate(dayKey));
}

export function formatDayKeyWeekday(dayKey: string): string {
  return weekdayShort.format(dayKeyToDate(dayKey)).slice(0, 2);
}

/** Shift a YYYY-MM-DD day key by whole calendar days. */
export function shiftDayKey(dayKey: string, days: number): string {
  const [year, month, day] = dayKey.split("-").map(Number);
  return istDayKey(new Date(Date.UTC(year, month - 1, day + days, 12)));
}

/** The last `count` Asia/Kolkata day keys, oldest first, ending today. */
export function getRecentDayKeys(count: number, now = new Date()): string[] {
  const keys: string[] = [];

  for (let offset = count - 1; offset >= 0; offset -= 1) {
    keys.push(shiftDayKey(istDayKey(now), -offset));
  }

  return keys;
}

/** Convert an IST date input (YYYY-MM-DD) and time input (HH:mm) to UTC milliseconds. */
export function istInputToMs(dateValue: string, timeValue: string): number | null {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateValue);
  const timeMatch = /^(\d{2}):(\d{2})$/.exec(timeValue);
  if (!dateMatch || !timeMatch) return null;

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);

  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) {
    return null;
  }

  const utc = Date.UTC(year, month - 1, day, hour, minute);
  const check = new Date(utc);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }

  return utc - IST_OFFSET_MS;
}

const istTimeParts = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** HH:mm in Asia/Kolkata, suitable for `<input type="time">`. */
export function msToIstTimeInput(ms: number): string {
  const parts = istTimeParts.formatToParts(new Date(ms));
  const hour = parts.find((part) => part.type === "hour")?.value ?? "00";
  const minute = parts.find((part) => part.type === "minute")?.value ?? "00";
  return `${hour}:${minute}`;
}

/** YYYY-MM-DD in Asia/Kolkata, suitable for `<input type="date">`. */
export function msToIstDateInput(ms: number): string {
  return istDayKey(new Date(ms));
}

export function formatDayKeyLong(dayKey: string): string {
  return longDate.format(dayKeyToDate(dayKey));
}
