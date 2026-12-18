import type { SubjectKindValue } from "@/lib/constants";

export type DashboardSubjectDto = {
  id: string;
  name: string;
  color: string;
  kind: SubjectKindValue;
  archived: boolean;
  sortOrder: number;
};

export type DashboardDayDto = {
  dayKey: string;
  ms: number;
  leisureMs?: number;
};

export type DashboardSplitDto = {
  subjectId: string;
  ms: number;
};

export type DashboardActiveDto = {
  id: string;
  subjectId: string;
  status: "RUNNING" | "PAUSED";
  /** Effective flag: needs review and not yet confirmed. */
  needsReview: boolean;
  segments: { startedAt: number; endedAt: number | null }[];
};

export type SplitRange = "today" | "week" | "month";

export type DashboardData = {
  serverNow: number;
  goalMinutes: number;
  today: {
    dayKey: string;
    totalMs: number;
    leisureMs: number;
    neutralMs: number;
  };
  /** Consecutive days meeting the goal, ending yesterday. */
  streakBase: number;
  subjects: DashboardSubjectDto[];
  /** Subject totals per range, already sorted by time descending. */
  splits: Record<SplitRange, DashboardSplitDto[]>;
  /** Last 7 IST days, oldest first, ending today. */
  last7: DashboardDayDto[];
  /**
   * Rolling heatmap grid: 53 Monday-to-Sunday weeks ending with the current
   * week, oldest first. Days after today are present with ms = 0.
   */
  heatmap: DashboardDayDto[];
  active: DashboardActiveDto | null;
  hasHistory: boolean;
};
