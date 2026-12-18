import { DEFAULT_GOAL_MINUTES } from "@/lib/constants";
import type {
  DashboardData,
  DashboardDayDto,
  DashboardSplitDto,
  DashboardSubjectDto,
  SplitRange,
} from "@/lib/dashboard-types";
import { prisma } from "@/lib/db";
import { shiftDayKey } from "@/lib/date";
import {
  computeDayStats,
  istDayKeyFromMs,
  type DayStat,
  type StatSession,
} from "@/lib/stats";
import { syncActiveReviewFlag } from "@/lib/timer-service";

const HEATMAP_WEEKS = 53;

function recentDayKeys(todayKey: string, count: number): string[] {
  const keys: string[] = [];
  for (let offset = count - 1; offset >= 0; offset -= 1) {
    keys.push(shiftDayKey(todayKey, -offset));
  }
  return keys;
}

/** Days between Monday (0) and the given IST day key (0 = Monday ... 6 = Sunday). */
function mondayOffset(dayKey: string): number {
  const [year, month, day] = dayKey.split("-").map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, day, 12)).getUTCDay();
  return (weekday + 6) % 7;
}

function aggregateSubjectMs(
  days: Map<string, DayStat>,
  keys: string[],
): DashboardSplitDto[] {
  const totals = new Map<string, number>();

  for (const key of keys) {
    const day = days.get(key);
    if (!day) continue;
    for (const [subjectId, ms] of day.subjectMs) {
      totals.set(subjectId, (totals.get(subjectId) ?? 0) + ms);
    }
  }

  return [...totals.entries()]
    .filter(([, ms]) => ms > 0)
    .map(([subjectId, ms]) => ({ subjectId, ms: Math.round(ms) }))
    .sort((a, b) => b.ms - a.ms);
}

/**
 * Everything the dashboard needs: today against the goal, subject splits for
 * today / 7 days / 30 days, the last seven days, a 53-week heatmap grid and
 * the streak base. Days are Asia/Kolkata days computed from UTC timestamps.
 */
export async function buildDashboardState(nowMs = Date.now()): Promise<DashboardData> {
  const now = new Date(nowMs);
  await syncActiveReviewFlag(now);

  const [settings, subjects, sessions] = await Promise.all([
    prisma.settings.upsert({
      where: { id: 1 },
      create: { id: 1, dailyGoalMinutes: DEFAULT_GOAL_MINUTES },
      update: {},
    }),
    prisma.subject.findMany({
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    }),
    prisma.session.findMany({
      select: {
        id: true,
        subjectId: true,
        status: true,
        needsReview: true,
        reviewedAt: true,
        segments: { select: { startedAt: true, endedAt: true } },
      },
    }),
  ]);

  const goalMinutes = settings.dailyGoalMinutes;
  const goalMs = goalMinutes * 60 * 1000;
  const todayKey = istDayKeyFromMs(nowMs);

  const kindBySubjectId = new Map(subjects.map((subject) => [subject.id, subject.kind]));
  const statInput: StatSession[] = sessions.map((session) => ({
    id: session.id,
    subjectId: session.subjectId,
    kind: kindBySubjectId.get(session.subjectId) ?? "STUDY",
    needsReview: session.needsReview && !session.reviewedAt,
    segments: session.segments,
  }));
  const days = computeDayStats(statInput, nowMs);

  const last7Keys = recentDayKeys(todayKey, 7);
  const monthKeys = recentDayKeys(todayKey, 30);

  const splits: Record<SplitRange, DashboardSplitDto[]> = {
    today: aggregateSubjectMs(days, [todayKey]),
    week: aggregateSubjectMs(days, last7Keys),
    month: aggregateSubjectMs(days, monthKeys),
  };

  const last7: DashboardDayDto[] = last7Keys.map((key) => ({
    dayKey: key,
    ms: Math.round(days.get(key)?.totalMs ?? 0),
    leisureMs: Math.round(days.get(key)?.leisureMs ?? 0),
  }));

  const thisMonday = shiftDayKey(todayKey, -mondayOffset(todayKey));
  const firstMonday = shiftDayKey(thisMonday, -(HEATMAP_WEEKS - 1) * 7);
  const heatmap: DashboardDayDto[] = [];
  for (let index = 0; index < HEATMAP_WEEKS * 7; index += 1) {
    const key = shiftDayKey(firstMonday, index);
    heatmap.push({
      dayKey: key,
      ms: key > todayKey ? 0 : Math.round(days.get(key)?.totalMs ?? 0),
    });
  }

  let streakBase = 0;
  let cursor = shiftDayKey(todayKey, -1);
  while ((days.get(cursor)?.totalMs ?? 0) >= goalMs && goalMs > 0) {
    streakBase += 1;
    cursor = shiftDayKey(cursor, -1);
  }

  const activeRow =
    sessions.find(
      (session) =>
        session.status === "RUNNING" || session.status === "PAUSED",
    ) ?? null;

  const hasHistory =
    activeRow !== null ||
    [...days.values()].some(
      (day) => day.totalMs > 0 || day.leisureMs > 0 || day.neutralMs > 0,
    );

  const subjectList: DashboardSubjectDto[] = subjects.map((subject) => ({
    id: subject.id,
    name: subject.name,
    color: subject.color,
    kind: subject.kind,
    archived: subject.archived,
    sortOrder: subject.sortOrder,
  }));

  return {
    serverNow: nowMs,
    goalMinutes,
    today: {
      dayKey: todayKey,
      totalMs: Math.round(days.get(todayKey)?.totalMs ?? 0),
      leisureMs: Math.round(days.get(todayKey)?.leisureMs ?? 0),
      neutralMs: Math.round(days.get(todayKey)?.neutralMs ?? 0),
    },
    streakBase,
    subjects: subjectList,
    splits,
    last7,
    heatmap,
    active: activeRow
      ? {
          id: activeRow.id,
          subjectId: activeRow.subjectId,
          status: activeRow.status === "PAUSED" ? "PAUSED" : "RUNNING",
          needsReview: activeRow.needsReview && !activeRow.reviewedAt,
          segments: activeRow.segments.map((segment) => ({
            startedAt: segment.startedAt.getTime(),
            endedAt: segment.endedAt ? segment.endedAt.getTime() : null,
          })),
        }
      : null,
    hasHistory,
  };
}
