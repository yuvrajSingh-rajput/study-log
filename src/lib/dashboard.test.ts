import { describe, expect, it } from "vitest";
import {
  buildHeatWeeks,
  heatLevel,
  heatMonthLabels,
  liveDeltaMs,
  liveStreak,
} from "@/lib/dashboard";
import type { DashboardDayDto } from "@/lib/dashboard-types";
import { shiftDayKey } from "@/lib/date";

const MIN = 60_000;
const HOUR = 60 * MIN;
const GOAL_MS = 300 * MIN;

function utc(iso: string): number {
  return Date.parse(iso);
}

function heatGrid(firstMonday: string): DashboardDayDto[] {
  return Array.from({ length: 53 * 7 }, (_, index) => ({
    dayKey: shiftDayKey(firstMonday, index),
    ms: 0,
  }));
}

describe("heatLevel", () => {
  it("maps time to one of five levels around the goal", () => {
    expect(heatLevel(0, GOAL_MS)).toBe(0);
    expect(heatLevel(-1000, GOAL_MS)).toBe(0);
    expect(heatLevel(GOAL_MS, 0)).toBe(0);

    expect(heatLevel(1, GOAL_MS)).toBe(1);
    expect(heatLevel(0.25 * GOAL_MS - 1, GOAL_MS)).toBe(1);
    expect(heatLevel(0.25 * GOAL_MS, GOAL_MS)).toBe(2);
    expect(heatLevel(0.5 * GOAL_MS - 1, GOAL_MS)).toBe(2);
    expect(heatLevel(0.5 * GOAL_MS, GOAL_MS)).toBe(3);
    expect(heatLevel(GOAL_MS - 1, GOAL_MS)).toBe(3);
    expect(heatLevel(GOAL_MS, GOAL_MS)).toBe(4);
    expect(heatLevel(GOAL_MS * 2, GOAL_MS)).toBe(4);
  });
});

describe("buildHeatWeeks", () => {
  it("splits the flat grid into Monday-first weeks and blanks future days", () => {
    const todayKey = "2026-12-18";
    const heatmap = heatGrid("2025-12-15").map((day) => ({
      ...day,
      ms: day.dayKey === todayKey ? 2 * HOUR : 5 * HOUR,
    }));

    const weeks = buildHeatWeeks(heatmap, todayKey);
    expect(weeks).toHaveLength(53);
    expect(weeks.every((week) => week.length === 7)).toBe(true);
    expect(weeks[0][0].dayKey).toBe("2025-12-15"); // a Monday
    expect(weeks[52][6].dayKey).toBe("2026-12-20"); // the Sunday ending today's week
    expect(weeks[52][4]).toMatchObject({ dayKey: todayKey, ms: 2 * HOUR, future: false });
    expect(weeks[52][5]).toMatchObject({ dayKey: "2026-12-19", ms: 0, future: true });
    expect(weeks[52][6]).toMatchObject({ dayKey: "2026-12-20", ms: 0, future: true });
    expect(weeks[0][0].future).toBe(false);
  });

  it("returns nothing for an empty grid", () => {
    expect(buildHeatWeeks([], "2026-12-18")).toEqual([]);
  });
});

describe("heatMonthLabels", () => {
  it("labels each month once, skips a short leading partial and keeps a short trailing one", () => {
    const todayKey = "2026-12-18";
    const weeks = buildHeatWeeks(heatGrid("2025-12-15"), todayKey);
    const labels = heatMonthLabels(weeks);

    // December 2025 only has 3 week columns at the left edge, so it is skipped
    // and January carries the year.
    expect(labels[0]).toEqual({ col: 3, label: "Jan 2026" });
    expect(labels.map((item) => item.label)).toEqual([
      "Jan 2026",
      "Feb",
      "Mar",
      "Apr",
      "May",
      "Jun",
      "Jul",
      "Aug",
      "Sep",
      "Oct",
      "Nov",
      "Dec",
    ]);
    expect(labels[labels.length - 1].col).toBe(51);
  });

  it("keeps a leading month that has at least four columns, labels the year on January, and keeps a two-column final month", () => {
    const todayKey = "2027-01-15";
    // Grid runs Monday 2026-01-12 .. Sunday 2027-01-17. January 2026 only gets
    // three columns, so February carries the year; January 2027 gets two.
    const weeks = buildHeatWeeks(heatGrid("2026-01-12"), todayKey);
    const labels = heatMonthLabels(weeks);

    expect(labels[0]).toEqual({ col: 3, label: "Feb 2026" });
    expect(labels.find((item) => item.label === "Jan 2027")).toEqual({
      col: 51,
      label: "Jan 2027",
    });
    expect(labels.every((item) => !/^Jan$/.test(item.label))).toBe(true);
  });

  it("skips a trailing partial month with a single column", () => {
    const todayKey = "2026-12-02";
    // Grid runs 2025-12-01 .. 2026-12-06; December 2026 gets one column (Dec 1-6).
    const weeks = buildHeatWeeks(heatGrid("2025-12-01"), todayKey);
    const labels = heatMonthLabels(weeks);
    expect(labels[labels.length - 1].label).toBe("Nov");
  });

  it("handles a single-week grid", () => {
    const todayKey = "2026-12-18";
    const weeks = buildHeatWeeks(heatGrid("2026-12-14").slice(0, 7), todayKey);
    expect(heatMonthLabels(weeks)).toEqual([{ col: 0, label: "Dec 2026" }]);
  });
});

describe("liveDeltaMs", () => {
  it("is zero without an active session or when the clock has not moved", () => {
    const now = utc("2026-12-18T12:00:00Z");
    expect(liveDeltaMs(null, now, now + 30_000, "2026-12-18")).toBe(0);

    const active = { needsReview: false, segments: [{ startedAt: now - HOUR, endedAt: null }] };
    expect(liveDeltaMs(active, now, now, "2026-12-18")).toBe(0);
    expect(liveDeltaMs(active, now, now - 5_000, "2026-12-18")).toBe(0);
  });

  it("adds elapsed time while a segment is open", () => {
    const now = utc("2026-12-18T12:00:00Z");
    const active = { needsReview: false, segments: [{ startedAt: now - HOUR, endedAt: null }] };
    expect(liveDeltaMs(active, now, now + 45_000, "2026-12-18")).toBe(45_000);
  });

  it("does not tick while every segment is closed", () => {
    const now = utc("2026-12-18T12:00:00Z");
    const active = {
      needsReview: false,
      segments: [
        { startedAt: now - 2 * HOUR, endedAt: now - HOUR },
        { startedAt: now - 20 * MIN, endedAt: now - 5 * MIN },
      ],
    };
    expect(liveDeltaMs(active, now, now + 45_000, "2026-12-18")).toBe(0);
  });

  it("stops ticking once an unconfirmed forgotten session hits the three-hour cap", () => {
    const start = utc("2026-12-18T06:00:00Z");
    const active = { needsReview: true, segments: [{ startedAt: start, endedAt: null }] };

    const at100 = start + 100 * MIN;
    expect(liveDeltaMs(active, at100, at100 + 5 * MIN, "2026-12-18")).toBe(5 * MIN);

    const at180 = start + 180 * MIN;
    expect(liveDeltaMs(active, at180, at180 + 10 * MIN, "2026-12-18")).toBe(0);

    const at200 = start + 200 * MIN;
    expect(liveDeltaMs(active, at200, at200 + 10 * MIN, "2026-12-18")).toBe(0);
  });

  it("ignores the remainder of a day once the session crosses IST midnight", () => {
    // 23:50 IST on 18 Dec is 18:20 UTC; 00:10 IST on 19 Dec is 18:40 UTC.
    const serverNow = utc("2026-12-18T18:20:00Z");
    const afterMidnight = utc("2026-12-18T18:40:00Z");
    const active = {
      needsReview: false,
      segments: [{ startedAt: serverNow - 30 * MIN, endedAt: null }],
    };

    expect(liveDeltaMs(active, serverNow, serverNow + 5 * MIN, "2026-12-18")).toBe(5 * MIN);
    expect(liveDeltaMs(active, serverNow, afterMidnight, "2026-12-18")).toBe(0);
    // Once the dashboard has refreshed for the new IST day, ticking resumes.
    expect(
      liveDeltaMs(active, afterMidnight, afterMidnight + 5 * MIN, "2026-12-19"),
    ).toBe(5 * MIN);
  });
});

describe("liveStreak", () => {
  it("extends the streak only once today reaches the goal", () => {
    expect(liveStreak(3, GOAL_MS - 1, GOAL_MS)).toBe(3);
    expect(liveStreak(3, GOAL_MS, GOAL_MS)).toBe(4);
    expect(liveStreak(0, GOAL_MS, GOAL_MS)).toBe(1);
    expect(liveStreak(3, GOAL_MS, 0)).toBe(3);
  });
});
