import { describe, expect, it } from "vitest";
import { shiftDayKey } from "@/lib/date";
import {
  computeDayStats,
  computeStreak,
  dayLeisureMs,
  dayNeutralMs,
  dayTotalMs,
  istDayKeyFromMs,
  istDayStartMs,
  splitIntervalByIstDay,
  type StatSession,
} from "@/lib/stats";

const MIN = 60_000;
const HOUR = 60 * MIN;
const GOAL_MS = 300 * MIN; // default five hours

function utc(iso: string): number {
  return Date.parse(iso);
}

function session(
  id: string,
  subjectId: string,
  segments: { startedAt: number; endedAt: number | null }[],
  needsReview = false,
): StatSession {
  return { id, subjectId, needsReview, segments };
}

describe("IST day helpers", () => {
  it("maps UTC timestamps to the Asia/Kolkata day key", () => {
    expect(istDayKeyFromMs(utc("2026-12-18T18:29:59.999Z"))).toBe("2026-12-18");
    expect(istDayKeyFromMs(utc("2026-12-18T18:30:00.000Z"))).toBe("2026-12-19");
  });

  it("finds IST midnight in UTC", () => {
    expect(istDayStartMs("2026-12-19")).toBe(utc("2026-12-18T18:30:00.000Z"));
  });
});

describe("splitIntervalByIstDay", () => {
  it("splits a session that crosses IST midnight", () => {
    const start = utc("2026-12-18T18:00:00.000Z"); // 23:30 IST on the 18th
    const end = utc("2026-12-18T19:30:00.000Z"); // 01:00 IST on the 19th

    expect(splitIntervalByIstDay(start, end)).toEqual([
      { dayKey: "2026-12-18", ms: 30 * MIN },
      { dayKey: "2026-12-19", ms: 60 * MIN },
    ]);
  });

  it("returns nothing for an empty or reversed interval", () => {
    const start = utc("2026-12-18T10:00:00.000Z");
    expect(splitIntervalByIstDay(start, start)).toEqual([]);
    expect(splitIntervalByIstDay(start + 1000, start)).toEqual([]);
  });

  it("splits an interval longer than a day across each midnight", () => {
    const start = utc("2026-12-18T17:00:00.000Z"); // 22:30 IST on the 18th
    const end = start + 27 * HOUR; // 01:30 IST on the 20th

    expect(splitIntervalByIstDay(start, end)).toEqual([
      { dayKey: "2026-12-18", ms: 90 * MIN },
      { dayKey: "2026-12-19", ms: 24 * HOUR },
      { dayKey: "2026-12-20", ms: 90 * MIN },
    ]);
  });
});

describe("computeDayStats", () => {
  it("groups by IST day and subject, including cross-midnight sessions", () => {
    const now = utc("2026-12-20T00:00:00.000Z");
    const sessions = [
      session("a", "physics", [
        { startedAt: utc("2026-12-18T18:00:00.000Z"), endedAt: utc("2026-12-18T19:30:00.000Z") },
      ]),
      session("b", "reading", [
        { startedAt: utc("2026-12-18T12:00:00.000Z"), endedAt: utc("2026-12-18T13:00:00.000Z") },
      ]),
    ];

    const days = computeDayStats(sessions, now);
    expect(days.get("2026-12-18")?.totalMs).toBe(90 * MIN);
    expect(days.get("2026-12-18")?.subjectMs.get("physics")).toBe(30 * MIN);
    expect(days.get("2026-12-18")?.subjectMs.get("reading")).toBe(60 * MIN);
    expect(days.get("2026-12-19")?.totalMs).toBe(60 * MIN);
    expect(days.get("2026-12-19")?.subjectMs.get("physics")).toBe(60 * MIN);
  });

  it("ignores gaps between paused segments", () => {
    const now = utc("2026-12-18T14:00:00.000Z");
    const days = computeDayStats(
      [
        session("a", "practice", [
          { startedAt: utc("2026-12-18T10:00:00.000Z"), endedAt: utc("2026-12-18T10:15:00.000Z") },
          { startedAt: utc("2026-12-18T11:00:00.000Z"), endedAt: utc("2026-12-18T11:30:00.000Z") },
        ]),
      ],
      now,
    );
    expect(dayTotalMs(days, "2026-12-18")).toBe(45 * MIN);
  });

  it("includes the live tail of an open segment", () => {
    const now = utc("2026-12-18T12:20:00.000Z");
    const days = computeDayStats(
      [session("a", "physics", [{ startedAt: utc("2026-12-18T12:00:00.000Z"), endedAt: null }])],
      now,
    );
    expect(dayTotalMs(days, "2026-12-18")).toBe(20 * MIN);
  });

  it("caps an unconfirmed forgotten session at three hours across the split", () => {
    const now = utc("2026-12-19T03:00:00.000Z");
    // 21:00 IST on the 18th to 08:30 IST on the 19th = 11.5 hours elapsed.
    const sessions = [
      session(
        "a",
        "physics",
        [{ startedAt: utc("2026-12-18T15:30:00.000Z"), endedAt: null }],
        true,
      ),
    ];

    const days = computeDayStats(sessions, now);
    // First three hours of active time: 21:00–00:00 IST = 3h on the 18th only.
    expect(days.get("2026-12-18")?.totalMs).toBe(3 * HOUR);
    expect(days.get("2026-12-19")?.totalMs ?? 0).toBe(0);
  });

  it("counts the full duration once a long session is confirmed", () => {
    const now = utc("2026-12-18T21:00:00.000Z");
    const sessions = [
      session(
        "a",
        "physics",
        [{ startedAt: utc("2026-12-18T15:00:00.000Z"), endedAt: utc("2026-12-18T21:00:00.000Z") }],
        false,
      ),
    ];
    const days = computeDayStats(sessions, now);
    // 20:30 IST on the 18th to 02:30 IST on the 19th = 3.5h on the 18th, 2.5h on the 19th.
    expect(days.get("2026-12-18")?.totalMs).toBe(3.5 * HOUR);
    expect(days.get("2026-12-19")?.totalMs).toBe(2.5 * HOUR);
  });
});

describe("computeStreak", () => {
  function daysWithTotals(entries: Record<string, number>) {
    return new Map(
      Object.entries(entries).map(([key, ms]) => [
        key,
        {
          dayKey: key,
          totalMs: ms,
          leisureMs: 0,
          neutralMs: 0,
          subjectMs: new Map<string, number>(),
        },
      ]),
    );
  }

  it("counts consecutive days when today is met", () => {
    const days = daysWithTotals({
      "2026-12-16": GOAL_MS,
      "2026-12-17": GOAL_MS,
      "2026-12-18": GOAL_MS,
    });
    expect(computeStreak(days, "2026-12-18", GOAL_MS, shiftDayKey)).toBe(3);
  });

  it("stops at the first day short of the goal", () => {
    const days = daysWithTotals({
      "2026-12-16": 4 * HOUR,
      "2026-12-17": GOAL_MS,
      "2026-12-18": GOAL_MS,
    });
    expect(computeStreak(days, "2026-12-18", GOAL_MS, shiftDayKey)).toBe(2);
  });

  it("stays alive through yesterday when today is not met yet", () => {
    const days = daysWithTotals({
      "2026-12-16": GOAL_MS,
      "2026-12-17": GOAL_MS,
      "2026-12-18": 2 * HOUR,
    });
    expect(computeStreak(days, "2026-12-18", GOAL_MS, shiftDayKey)).toBe(2);
  });

  it("breaks when yesterday was missed and today is not met", () => {
    const days = daysWithTotals({
      "2026-12-16": GOAL_MS,
      "2026-12-17": GOAL_MS - MIN,
      "2026-12-18": GOAL_MS - MIN,
    });
    expect(computeStreak(days, "2026-12-18", GOAL_MS, shiftDayKey)).toBe(0);
  });

  it("crosses month boundaries", () => {
    const days = daysWithTotals({
      "2026-11-29": GOAL_MS,
      "2026-11-30": GOAL_MS,
      "2026-12-01": GOAL_MS,
    });
    expect(computeStreak(days, "2026-12-01", GOAL_MS, shiftDayKey)).toBe(3);
  });

  it("is zero for a non-positive goal", () => {
    const days = daysWithTotals({ "2026-12-18": GOAL_MS });
    expect(computeStreak(days, "2026-12-18", 0, shiftDayKey)).toBe(0);
  });
});

describe("subject kind isolation", () => {
  it("excludes LEISURE and NEUTRAL sessions from totalMs while keeping them in subjectMs and kind totals", () => {
    const now = utc("2026-12-18T18:00:00.000Z");
    const sessions: StatSession[] = [
      {
        id: "study-1",
        subjectId: "dsa",
        kind: "STUDY",
        needsReview: false,
        segments: [
          {
            startedAt: utc("2026-12-18T05:00:00.000Z"),
            endedAt: utc("2026-12-18T08:00:00.000Z"),
          },
        ],
      },
      {
        id: "leisure-1",
        subjectId: "chess",
        kind: "LEISURE",
        needsReview: false,
        segments: [
          {
            startedAt: utc("2026-12-18T09:00:00.000Z"),
            endedAt: utc("2026-12-18T12:00:00.000Z"),
          },
        ],
      },
      {
        id: "neutral-1",
        subjectId: "meal",
        kind: "NEUTRAL",
        needsReview: false,
        segments: [
          {
            startedAt: utc("2026-12-18T13:00:00.000Z"),
            endedAt: utc("2026-12-18T13:45:00.000Z"),
          },
        ],
      },
    ];

    const days = computeDayStats(sessions, now);
    expect(dayTotalMs(days, "2026-12-18")).toBe(3 * HOUR);
    expect(dayLeisureMs(days, "2026-12-18")).toBe(3 * HOUR);
    expect(dayNeutralMs(days, "2026-12-18")).toBe(45 * MIN);
    expect(days.get("2026-12-18")?.subjectMs.get("chess")).toBe(3 * HOUR);
    expect(computeStreak(days, "2026-12-18", GOAL_MS, shiftDayKey)).toBe(0);
  });
});
