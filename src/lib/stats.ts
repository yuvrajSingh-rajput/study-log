import { FORGOTTEN_SESSION_MS, IST_OFFSET_MS } from "@/lib/constants";
import {
  billableIntervals,
  type Interval,
  type SegmentLike,
} from "@/lib/timer-core";

export type StatSession = {
  id: string;
  subjectId: string;
  needsReview: boolean;
  segments: SegmentLike[];
};

export type DayStat = {
  dayKey: string;
  totalMs: number;
  subjectMs: Map<string, number>;
};

const DAY_MS = 24 * 60 * 60 * 1000;
const IST_DAY_START_OFFSET_MS = IST_OFFSET_MS;

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

/** The Asia/Kolkata day key for a UTC millisecond timestamp. */
export function istDayKeyFromMs(ms: number): string {
  const shifted = new Date(ms + IST_DAY_START_OFFSET_MS);
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(
    shifted.getUTCDate(),
  )}`;
}

/** UTC milliseconds of the start of an Asia/Kolkata day. */
export function istDayStartMs(dayKey: string): number {
  const [year, month, day] = dayKey.split("-").map(Number);
  return Date.UTC(year, month - 1, day) - IST_DAY_START_OFFSET_MS;
}

export type DaySlice = {
  dayKey: string;
  ms: number;
};

/** Split an interval at Asia/Kolkata midnights. Intervals are [start, end). */
export function splitIntervalByIstDay(startMs: number, endMs: number): DaySlice[] {
  if (!(endMs > startMs)) return [];

  const slices: DaySlice[] = [];
  let cursor = startMs;

  while (cursor < endMs) {
    const dayKey = istDayKeyFromMs(cursor);
    const nextMidnight = istDayStartMs(dayKey) + DAY_MS;
    const sliceEnd = Math.min(endMs, nextMidnight);
    slices.push({ dayKey, ms: sliceEnd - cursor });
    cursor = sliceEnd;
  }

  return slices;
}

/** Billable intervals for a session, clipped/capped if it still needs review. */
export function billableIntervalsForSession(
  session: StatSession,
  nowMs: number,
  capMs = FORGOTTEN_SESSION_MS,
): Interval[] {
  return billableIntervals(session.segments, session.needsReview, nowMs, capMs);
}

/**
 * Aggregate study time into Asia/Kolkata days and subjects. Sessions crossing
 * midnight are split; unconfirmed long sessions contribute at most 3 hours.
 */
export function computeDayStats(
  sessions: StatSession[],
  nowMs: number,
  capMs = FORGOTTEN_SESSION_MS,
): Map<string, DayStat> {
  const days = new Map<string, DayStat>();

  for (const session of sessions) {
    const intervals = billableIntervalsForSession(session, nowMs, capMs);

    for (const interval of intervals) {
      for (const slice of splitIntervalByIstDay(interval.start, interval.end)) {
        let day = days.get(slice.dayKey);
        if (!day) {
          day = { dayKey: slice.dayKey, totalMs: 0, subjectMs: new Map() };
          days.set(slice.dayKey, day);
        }

        day.totalMs += slice.ms;
        day.subjectMs.set(
          session.subjectId,
          (day.subjectMs.get(session.subjectId) ?? 0) + slice.ms,
        );
      }
    }
  }

  return days;
}

export function dayTotalMs(days: Map<string, DayStat>, dayKey: string): number {
  return days.get(dayKey)?.totalMs ?? 0;
}

/**
 * Consecutive days meeting the goal. If today is not met yet, the streak is
 * counted through yesterday so it stays alive until the day ends.
 */
export function computeStreak(
  days: Map<string, DayStat>,
  todayKey: string,
  goalMs: number,
  shiftDayKey: (dayKey: string, days: number) => string,
): number {
  if (goalMs <= 0) return 0;

  let cursor = dayTotalMs(days, todayKey) >= goalMs ? todayKey : shiftDayKey(todayKey, -1);
  let streak = 0;

  while (dayTotalMs(days, cursor) >= goalMs) {
    streak += 1;
    cursor = shiftDayKey(cursor, -1);
  }

  return streak;
}
