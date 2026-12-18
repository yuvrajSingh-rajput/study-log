import { FORGOTTEN_SESSION_MS } from "@/lib/constants";

export type TimeLike = number | Date;
export type SegmentLike = {
  startedAt: TimeLike;
  endedAt: TimeLike | null;
};

export type Interval = {
  start: number;
  end: number;
};

export function toMs(value: TimeLike | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const ms = value instanceof Date ? value.getTime() : value;
  return Number.isFinite(ms) ? ms : null;
}

/** Segments clipped to valid ranges, sorted, with an open segment ending at `nowMs`. */
export function normalizeSegments(segments: SegmentLike[], nowMs: number): Interval[] {
  const intervals: Interval[] = [];

  for (const segment of segments) {
    const start = toMs(segment.startedAt);
    const end = toMs(segment.endedAt);
    if (start === null) continue;
    const rawEnd = end === null ? nowMs : end;
    const safeEnd = Math.min(rawEnd, nowMs);
    if (safeEnd > start) intervals.push({ start, end: safeEnd });
  }

  return intervals.sort((a, b) => a.start - b.start);
}

/** Keep the first `capMs` of active time, cutting the segment that crosses the cap. */
export function capIntervals(intervals: Interval[], capMs: number): Interval[] {
  const capped: Interval[] = [];
  let remaining = Math.max(0, capMs);

  for (const interval of intervals) {
    if (remaining <= 0) break;
    const duration = interval.end - interval.start;
    if (duration <= remaining) {
      capped.push(interval);
      remaining -= duration;
    } else {
      capped.push({ start: interval.start, end: interval.start + remaining });
      remaining = 0;
    }
  }

  return capped;
}

export function intervalsDuration(intervals: Interval[]): number {
  return intervals.reduce((sum, interval) => sum + Math.max(0, interval.end - interval.start), 0);
}

/** Real elapsed active time, including any open segment, without any cap. */
export function sessionElapsedMs(segments: SegmentLike[], nowMs: number): number {
  return intervalsDuration(normalizeSegments(segments, nowMs));
}

/**
 * Time that counts toward stats. Unconfirmed (`needsReview`) sessions are
 * capped at three hours until kept or trimmed.
 */
export function billableIntervals(
  segments: SegmentLike[],
  needsReview: boolean,
  nowMs: number,
  capMs = FORGOTTEN_SESSION_MS,
): Interval[] {
  const normalized = normalizeSegments(segments, nowMs);
  return needsReview ? capIntervals(normalized, capMs) : normalized;
}

export function sessionBillableMs(
  segments: SegmentLike[],
  needsReview: boolean,
  nowMs: number,
  capMs = FORGOTTEN_SESSION_MS,
): number {
  return intervalsDuration(billableIntervals(segments, needsReview, nowMs, capMs));
}

export function hasOpenSegment(segments: SegmentLike[]): boolean {
  return segments.some((segment) => segment.endedAt === null);
}
