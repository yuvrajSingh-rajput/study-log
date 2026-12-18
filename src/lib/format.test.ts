import { describe, expect, it } from "vitest";
import { formatClock, formatDuration, formatGoal, formatPercent } from "@/lib/format";

describe("formatClock", () => {
  it("renders a zero clock", () => {
    expect(formatClock(0)).toBe("0:00:00");
  });

  it("renders minutes and seconds with tabular-friendly padding", () => {
    expect(formatClock(65_000)).toBe("0:01:05");
    expect(formatClock(3_661_000)).toBe("1:01:01");
  });

  it("never renders a negative clock", () => {
    expect(formatClock(-5_000)).toBe("0:00:00");
  });
});

describe("formatDuration", () => {
  it("handles empty and sub-minute durations", () => {
    expect(formatDuration(0)).toBe("0m");
    expect(formatDuration(30_000)).toBe("<1m");
  });

  it("drops empty units", () => {
    expect(formatDuration(60_000)).toBe("1m");
    expect(formatDuration(2 * 60 * 60 * 1000)).toBe("2h");
    expect(formatDuration(90 * 60 * 1000)).toBe("1h 30m");
  });
});

describe("formatGoal", () => {
  it("keeps two-digit minutes when hours are present", () => {
    expect(formatGoal(180)).toBe("3h 00m");
    expect(formatGoal(185)).toBe("3h 05m");
    expect(formatGoal(45)).toBe("45m");
  });
});

describe("formatPercent", () => {
  it("clamps and rounds", () => {
    expect(formatPercent(90, 180)).toBe(50);
    expect(formatPercent(200, 180)).toBe(100);
    expect(formatPercent(0, 0)).toBe(0);
  });
});
