import { describe, expect, it } from "vitest";
import {
  billableIntervals,
  capIntervals,
  hasOpenSegment,
  intervalsDuration,
  normalizeSegments,
  sessionBillableMs,
  sessionElapsedMs,
} from "@/lib/timer-core";

const T0 = Date.parse("2026-12-18T10:00:00.000Z");
const MIN = 60_000;
const HOUR = 60 * MIN;

describe("normalizeSegments", () => {
  it("clips an open segment to now and drops empty ranges", () => {
    const intervals = normalizeSegments(
      [
        { startedAt: T0 + 20 * MIN, endedAt: T0 + 25 * MIN },
        { startedAt: T0, endedAt: null },
        { startedAt: T0 + 5 * MIN, endedAt: T0 + 5 * MIN },
      ],
      T0 + 30 * MIN,
    );

    expect(intervals).toEqual([
      { start: T0, end: T0 + 30 * MIN },
      { start: T0 + 20 * MIN, end: T0 + 25 * MIN },
    ]);
  });

  it("ignores open segments that start in the future", () => {
    expect(normalizeSegments([{ startedAt: T0 + 50 * MIN, endedAt: null }], T0 + 30 * MIN)).toEqual(
      [],
    );
  });

  it("accepts Date instances", () => {
    const intervals = normalizeSegments(
      [{ startedAt: new Date(T0), endedAt: new Date(T0 + 10 * MIN) }],
      T0 + HOUR,
    );
    expect(intervalsDuration(intervals)).toBe(10 * MIN);
  });
});

describe("sessionElapsedMs", () => {
  it("sums paused segments but not the gap between them", () => {
    const segments = [
      { startedAt: T0, endedAt: T0 + 20 * MIN },
      { startedAt: T0 + 50 * MIN, endedAt: null },
    ];
    // 20m first block + 10m from resume at :50 to now at :60.
    expect(sessionElapsedMs(segments, T0 + 60 * MIN)).toBe(30 * MIN);
  });

  it("is zero without segments", () => {
    expect(sessionElapsedMs([], T0)).toBe(0);
  });
});

describe("billableIntervals", () => {
  const longSegments = [
    { startedAt: T0, endedAt: T0 + 2 * HOUR },
    { startedAt: T0 + 2.5 * HOUR, endedAt: null },
  ];

  it("keeps the full time when the session is confirmed", () => {
    expect(sessionBillableMs(longSegments, false, T0 + 4 * HOUR)).toBe(3.5 * HOUR);
  });

  it("caps an unconfirmed long session at three active hours, not wall-clock time", () => {
    // Active: 2h + 1.5h = 3.5h across a 4h window; cap keeps 3h.
    const billable = billableIntervals(longSegments, true, T0 + 4 * HOUR);
    expect(billable).toEqual([
      { start: T0, end: T0 + 2 * HOUR },
      { start: T0 + 2.5 * HOUR, end: T0 + 3.5 * HOUR },
    ]);
    expect(sessionBillableMs(longSegments, true, T0 + 4 * HOUR)).toBe(3 * HOUR);
  });

  it("does not cap a session that is under the limit", () => {
    const segments = [{ startedAt: T0, endedAt: null }];
    expect(sessionBillableMs(segments, true, T0 + 45 * MIN)).toBe(45 * MIN);
  });
});

describe("capIntervals", () => {
  it("cuts through the segment that crosses the cap", () => {
    const capped = capIntervals(
      [
        { start: 0, end: 60 },
        { start: 100, end: 260 },
        { start: 300, end: 400 },
      ],
      180,
    );
    expect(capped).toEqual([
      { start: 0, end: 60 },
      { start: 100, end: 220 },
    ]);
  });

  it("handles a zero cap", () => {
    expect(capIntervals([{ start: 0, end: 10 }], 0)).toEqual([]);
  });
});

describe("hasOpenSegment", () => {
  it("detects a segment without an end", () => {
    expect(hasOpenSegment([{ startedAt: T0, endedAt: T0 + MIN }])).toBe(false);
    expect(
      hasOpenSegment([
        { startedAt: T0, endedAt: T0 + MIN },
        { startedAt: T0 + 2 * MIN, endedAt: null },
      ]),
    ).toBe(true);
  });
});
