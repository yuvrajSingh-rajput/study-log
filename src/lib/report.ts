import {
  HOURLY_END_HOUR_IST,
  HOURLY_START_HOUR_IST,
  IST_OFFSET_MS,
  REPORT_CATCHUP_HOUR_IST,
  REPORT_STALE_MS,
  type SubjectKindValue,
} from "@/lib/constants";
import {
  buildCoachPromptPayload,
  computeStudyFocusMetrics,
  type CoachPromptPayload,
} from "@/lib/coach";
import { formatGoal } from "@/lib/format";
import { shiftDayKey } from "@/lib/date";
import type { ReportStatusValue, ReportSubjectLine } from "@/lib/report-types";
import {
  billableIntervalsForSession,
  computeDayStats,
  computeStreak,
  dayLeisureMs,
  dayNeutralMs,
  dayTotalMs,
  istDayKeyFromMs,
  splitIntervalByIstDay,
  type StatSession,
} from "@/lib/stats";

/** Shown on the reports page and in the email footer. */
export const REPORT_TIME_LABEL = "9:30 PM IST";

/** The cron in vercel.json fires at 16:00 UTC, which is 21:30 in Asia/Kolkata. */
export const REPORT_CRON_EXPRESSION = "0 16 * * *";

export const REPORT_REVIEW_NOTE =
  "This day includes time from a timer that is still waiting for review. Unconfirmed time counts for at most 3 hours; open the timer to keep or trim it and settle the log.";

export const REPORT_IDEMPOTENCY_PREFIX = "study-log-report-";
export const HOURLY_IDEMPOTENCY_PREFIX = "study-log-hourly-";

export type ReportSubjectInput = {
  id: string;
  name: string;
  color: string;
  kind?: SubjectKindValue;
  archived: boolean;
};

export type ReportSnapshotInput = {
  /** The moment the report is being written; caps open/unconfirmed segments. */
  nowMs: number;
  /** Asia/Kolkata local date, YYYY-MM-DD. */
  reportDate: string;
  goalMinutes: number;
  goalsAndInterests?: string | null;
  subjects: ReportSubjectInput[];
  sessions: StatSession[];
};

export type ReportSnapshot = {
  reportDate: string;
  totalMinutes: number;
  leisureMinutes: number;
  neutralMinutes: number;
  goalMinutes: number;
  goalMet: boolean;
  streak: number;
  sevenDayAvgMinutes: number;
  comparisonMinutes: number;
  suggestion: string;
  subjectBreakdown: ReportSubjectLine[];
  needsReview: boolean;
  reviewNote: string | null;
  coachPayload: CoachPromptPayload;
};

/**
 * Which evening's report a run belongs to. The scheduled run is 21:30 IST; if
 * it is delayed past midnight (or triggered manually before 06:00 IST) it
 * still reports on the previous day.
 */
export function resolveReportDate(nowMs: number): string {
  const dayKey = istDayKeyFromMs(nowMs);
  const istHour = new Date(nowMs + IST_OFFSET_MS).getUTCHours();
  return istHour < REPORT_CATCHUP_HOUR_IST ? shiftDayKey(dayKey, -1) : dayKey;
}

/**
 * Resend's idempotency key. Scoping by `attemptCount` prevents 409 body-mismatch
 * lockouts across retries (Resend retains keys for 24 hours).
 */
export function idempotencyKeyForReport(reportDate: string, attemptCount?: number): string {
  return attemptCount === undefined
    ? `${REPORT_IDEMPOTENCY_PREFIX}${reportDate}`
    : `${REPORT_IDEMPOTENCY_PREFIX}${reportDate}-attempt-${attemptCount}`;
}

export function istHourOf(nowMs: number): number {
  return new Date(nowMs + IST_OFFSET_MS).getUTCHours();
}

export function isWithinHourlyWindow(nowMs: number): boolean {
  const hour = istHourOf(nowMs);
  return hour >= HOURLY_START_HOUR_IST && hour <= HOURLY_END_HOUR_IST;
}

export function idempotencyKeyForHourlyCheckIn(reportDate: string, istHour: number): string {
  return `${HOURLY_IDEMPOTENCY_PREFIX}${reportDate}-${String(istHour).padStart(2, "0")}`;
}

/**
 * Whether a report may be claimed for another send: failed reports always,
 * and SENDING claims that are missing a timestamp or older than `staleMs`.
 */
export function isReportRetryable(
  status: ReportStatusValue,
  lastAttemptAt: number | null,
  nowMs: number,
  staleMs = REPORT_STALE_MS,
): boolean {
  if (status === "FAILED") return true;
  if (status !== "SENDING") return false;
  if (lastAttemptAt === null) return true;
  return nowMs - lastAttemptAt >= staleMs;
}

/** 0–100 for the progress bar, rounded. */
export function reportProgressPercent(totalMinutes: number, goalMinutes: number): number {
  if (!(goalMinutes > 0) || !(totalMinutes > 0)) return 0;
  return Math.min(100, Math.round((totalMinutes / goalMinutes) * 100));
}

/** Dashboard-style goal line: "Goal reached · …" or "50% of your … goal · … to go". */
export function reportGoalCopy(totalMinutes: number, goalMinutes: number): string {
  const total = Math.max(0, Math.round(totalMinutes));
  const goal = Math.max(1, Math.round(goalMinutes));

  if (total >= goal) {
    const over = total - goal;
    return over > 0
      ? `Goal reached · ${formatGoal(over)} past your ${formatGoal(goal)} target`
      : `Goal reached · right on your ${formatGoal(goal)} target`;
  }

  // Floor so a day one minute short never reads "100% · 1m to go".
  const pct = Math.min(99, Math.floor((total / goal) * 100));
  return `${pct}% of your ${formatGoal(goal)} goal · ${formatGoal(goal - total)} to go`;
}

/** Signed difference from the 7-day average: "+24m", "-1h 10m", "0m". */
export function comparisonLabel(comparisonMinutes: number): string {
  const rounded = Math.round(comparisonMinutes);
  if (rounded === 0) return "0m";
  return `${rounded > 0 ? "+" : "-"}${formatGoal(Math.abs(rounded))}`;
}

/** Factual comparison sentence shared by the email and the reports page. */
export function comparisonSentence(
  comparisonMinutes: number,
  sevenDayAvgMinutes: number,
): string {
  const avg = formatGoal(sevenDayAvgMinutes);
  const cmp = Math.round(comparisonMinutes);
  if (cmp === 0) return `This day landed right on your 7-day average of ${avg}.`;
  return `This day landed ${formatGoal(Math.abs(cmp))} ${cmp > 0 ? "above" : "below"} your 7-day average of ${avg}.`;
}

function buildSuggestion(args: {
  totalMinutes: number;
  goalMinutes: number;
  totalMs: number;
  sevenDayAvgMinutes: number;
  comparisonMinutes: number;
  subjectBreakdown: ReportSubjectLine[];
}): string {
  const { totalMinutes, totalMs, sevenDayAvgMinutes, comparisonMinutes, subjectBreakdown } = args;
  const goal = Math.max(1, Math.round(args.goalMinutes));

  if (totalMinutes <= 0) {
    const pct = Math.min(100, Math.round((30 / goal) * 100));
    return `Nothing was logged on this day — one 30-minute session covers ${pct}% of a ${formatGoal(goal)} goal.`;
  }

  const studyLines = subjectBreakdown.filter((line) => (line.kind ?? "STUDY") === "STUDY");
  const biggest = studyLines[0];
  const share =
    biggest && totalMs > 0
      ? Math.max(0, Math.min(100, Math.round((biggest.ms / totalMs) * 100)))
      : 0;

  if (totalMinutes < goal) {
    const remaining = goal - totalMinutes;
    const base = `You finished ${formatGoal(remaining)} short of your ${formatGoal(goal)} goal; one ${formatGoal(remaining)} session would have closed it`;
    return biggest
      ? `${base}, and ${biggest.name} took ${share}% of the time you did log.`
      : `${base}.`;
  }

  const goalPart =
    totalMinutes > goal
      ? `Goal cleared by ${formatGoal(totalMinutes - goal)}`
      : "Goal met right on target";
  const cmp = Math.round(comparisonMinutes);
  const average = formatGoal(sevenDayAvgMinutes);
  const cmpPart =
    cmp === 0
      ? `right on your 7-day average of ${average}`
      : `${formatGoal(Math.abs(cmp))} ${cmp > 0 ? "above" : "below"} your 7-day average of ${average}`;
  const subjectPart = biggest
    ? `${biggest.name} led with ${share}% of the day`
    : "no subject stood out";

  return `${goalPart} — ${subjectPart}, and you finished ${cmpPart}.`;
}

/**
 * The complete, immutable snapshot stored on a report row. All grouping is by
 * Asia/Kolkata day; midnight-crossing sessions are split and unconfirmed time
 * is capped at three hours, exactly like the dashboard.
 */
export function buildReportSnapshot(input: ReportSnapshotInput): ReportSnapshot {
  const { nowMs, reportDate, goalMinutes, subjects, sessions, goalsAndInterests } = input;
  const goalMs = goalMinutes * 60_000;
  const subjectById = new Map(subjects.map((subject) => [subject.id, subject]));
  const statSessions: StatSession[] = sessions.map((session) => ({
    ...session,
    kind: session.kind ?? subjectById.get(session.subjectId)?.kind ?? "STUDY",
  }));
  const days = computeDayStats(statSessions, nowMs);

  const day = days.get(reportDate);
  const totalMs = dayTotalMs(days, reportDate);
  const leisureMs = dayLeisureMs(days, reportDate);
  const neutralMs = dayNeutralMs(days, reportDate);
  const totalMinutes = Math.floor(totalMs / 60_000);
  const leisureMinutes = Math.floor(leisureMs / 60_000);
  const neutralMinutes = Math.floor(neutralMs / 60_000);
  const goalMet = goalMs > 0 && totalMs >= goalMs;
  const streak = computeStreak(days, reportDate, goalMs, shiftDayKey);

  // Seven days ending on the report date, inclusive.
  let weekStudyMs = 0;
  let weekLeisureMs = 0;
  for (let offset = 6; offset >= 0; offset -= 1) {
    const key = shiftDayKey(reportDate, -offset);
    weekStudyMs += dayTotalMs(days, key);
    weekLeisureMs += dayLeisureMs(days, key);
  }
  const sevenDayAvgMinutes = Math.round(weekStudyMs / 7 / 60_000);
  const sevenDayLeisureAvgMinutes = Math.round(weekLeisureMs / 7 / 60_000);
  const comparisonMinutes = totalMinutes - sevenDayAvgMinutes;

  const subjectBreakdown: ReportSubjectLine[] = day
    ? [...day.subjectMs.entries()]
        .filter(([, ms]) => ms > 0)
        .map(([subjectId, ms]) => {
          const subject = subjectById.get(subjectId);
          return {
            subjectId,
            name: subject?.name ?? "Removed subject",
            color: subject?.color ?? "#94A1B8",
            kind: subject?.kind ?? "STUDY",
            ms: Math.round(ms),
            archived: subject?.archived ?? false,
          };
        })
        .sort((a, b) => b.ms - a.ms || a.name.localeCompare(b.name))
    : [];

  const needsReview = statSessions.some((session) => {
    if (!session.needsReview) return false;
    const intervals = billableIntervalsForSession(session, nowMs);
    return intervals.some((interval) =>
      splitIntervalByIstDay(interval.start, interval.end).some(
        (slice) => slice.dayKey === reportDate && slice.ms > 0,
      ),
    );
  });

  const suggestion = buildSuggestion({
    totalMinutes,
    goalMinutes,
    totalMs,
    sevenDayAvgMinutes,
    comparisonMinutes,
    subjectBreakdown,
  });

  const focusMetrics = computeStudyFocusMetrics({
    reportDate,
    nowMs,
    sessions: statSessions,
  });

  const coachPayload = buildCoachPromptPayload({
    reportDate,
    studyMinutes: totalMinutes,
    leisureMinutes,
    neutralMinutes,
    goalMinutes,
    goalMet,
    streak,
    sevenDayStudyAvgMinutes: sevenDayAvgMinutes,
    sevenDayLeisureAvgMinutes,
    longestFocusedStretchMinutes: focusMetrics.longestFocusedStretchMinutes,
    bestTimeOfDay: focusMetrics.bestTimeOfDay,
    subjectBreakdown,
    goalsAndInterests: goalsAndInterests ?? null,
  });

  return {
    reportDate,
    totalMinutes,
    leisureMinutes,
    neutralMinutes,
    goalMinutes,
    goalMet,
    streak,
    sevenDayAvgMinutes,
    comparisonMinutes,
    suggestion,
    subjectBreakdown,
    needsReview,
    reviewNote: needsReview ? REPORT_REVIEW_NOTE : null,
    coachPayload,
  };
}
