import { istDayKeyFromMs } from "@/lib/stats";
import { sessionBillableMs, type SegmentLike } from "@/lib/timer-core";
import type { DashboardActiveDto, DashboardDayDto } from "@/lib/dashboard-types";

export type HeatLevel = 0 | 1 | 2 | 3 | 4;

/** 0 = no time, 1 = under 25% of goal, 2 = under 50%, 3 = under 100%, 4 = goal met. */
export function heatLevel(ms: number, goalMs: number): HeatLevel {
  if (!(ms > 0) || !(goalMs > 0)) return 0;
  const ratio = ms / goalMs;
  if (ratio >= 1) return 4;
  if (ratio >= 0.5) return 3;
  if (ratio >= 0.25) return 2;
  return 1;
}

export type HeatCell = {
  dayKey: string;
  ms: number;
  future: boolean;
};

/** Group the flat Monday-first heatmap list into columns of seven days. */
export function buildHeatWeeks(
  heatmap: DashboardDayDto[],
  todayKey: string,
): HeatCell[][] {
  const weeks: HeatCell[][] = [];
  for (let index = 0; index < heatmap.length; index += 7) {
    const week = heatmap.slice(index, index + 7).map((day) => ({
      dayKey: day.dayKey,
      ms: day.dayKey > todayKey ? 0 : day.ms,
      future: day.dayKey > todayKey,
    }));
    if (week.length > 0) weeks.push(week);
  }
  return weeks;
}

const MONTHS_SHORT = [
  "Jan",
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
];

/**
 * Month labels for the heatmap header. A label sits above the first week of
 * each month; very short partial months at the two ends are skipped so labels
 * never collide.
 */
export function heatMonthLabels(
  weeks: HeatCell[][],
): { col: number; label: string }[] {
  type Run = { col: number; year: string; month: string; length: number };
  const runs: Run[] = [];

  for (let col = 0; col < weeks.length; col += 1) {
    const first = weeks[col]?.[0];
    if (!first) continue;
    const year = first.dayKey.slice(0, 4);
    const month = first.dayKey.slice(5, 7);
    const last = runs[runs.length - 1];
    if (last && last.year === year && last.month === month) {
      last.length += 1;
    } else {
      runs.push({ col, year, month, length: 1 });
    }
  }

  const visible = runs.filter((run, index) => {
    const isFirst = index === 0;
    const isLast = index === runs.length - 1;
    if (isFirst && isLast) return true;
    if (isFirst && run.length < 4) return false;
    if (isLast && run.length < 2) return false;
    return true;
  });

  return visible.map((run, index) => {
    const monthName = MONTHS_SHORT[Number(run.month) - 1] ?? run.month;
    const showYear = index === 0 || run.month === "01";
    return {
      col: run.col,
      label: showYear ? `${monthName} ${run.year}` : monthName,
    };
  });
}

/**
 * Time to add to the server snapshot so a running session keeps ticking on the
 * client. Zero unless the session is still on the same IST day as the snapshot.
 */
export function liveDeltaMs(
  active: Pick<DashboardActiveDto, "needsReview" | "segments"> | null,
  serverNow: number,
  nowMs: number,
  todayKey: string,
): number {
  if (!active) return 0;
  if (!(nowMs > serverNow)) return 0;
  if (istDayKeyFromMs(nowMs) !== todayKey) return 0;

  const segments: SegmentLike[] = active.segments;
  const base = sessionBillableMs(segments, active.needsReview, serverNow);
  const live = sessionBillableMs(segments, active.needsReview, nowMs);
  return Math.max(0, live - base);
}

/** Consecutive days at goal ending yesterday, for a live streak readout. */
export function liveStreak(
  streakBase: number,
  todayTotalMs: number,
  goalMs: number,
): number {
  return goalMs > 0 && todayTotalMs >= goalMs ? streakBase + 1 : streakBase;
}
