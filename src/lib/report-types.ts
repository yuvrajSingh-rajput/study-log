import type { SubjectKindValue } from "@/lib/constants";

export type ReportStatusValue = "SENDING" | "SENT" | "FAILED";
export type AiCoachStatusValue = "SUCCESS" | "FALLBACK" | "SKIPPED";

export type AiCoachDoInsteadItem = {
  action: string;
  why: string;
  minutes: number;
};

export type AiCoachTomorrowBlock = {
  block: string;
  subject: string;
  minutes: number;
};

export type AiCoachAdvice = {
  headline: string;
  gap_analysis: string;
  wasted_time_view: string;
  do_instead: AiCoachDoInsteadItem[];
  tomorrow_plan: AiCoachTomorrowBlock[];
};

export type ReportSubjectLine = {
  subjectId: string;
  name: string;
  color: string;
  kind?: SubjectKindValue;
  ms: number;
  archived: boolean;
};

export type ReportDto = {
  id: string;
  /** Asia/Kolkata local date, YYYY-MM-DD. */
  reportDate: string;
  status: ReportStatusValue;
  /** STUDY minutes (counts toward goal & streak). */
  totalMinutes: number;
  leisureMinutes: number;
  neutralMinutes: number;
  goalMinutes: number;
  goalMet: boolean;
  streak: number;
  sevenDayAvgMinutes: number;
  /** totalMinutes minus sevenDayAvgMinutes (positive = above average). */
  comparisonMinutes: number;
  suggestion: string;
  subjectBreakdown: ReportSubjectLine[];
  aiStatus: AiCoachStatusValue | null;
  aiAdvice: AiCoachAdvice | null;
  aiModel: string | null;
  needsReview: boolean;
  reviewNote: string | null;
  attemptCount: number;
  lastAttemptAt: number | null;
  sentAt: number | null;
  resendId: string | null;
  error: string | null;
  createdAt: number;
};

export type ReportsResponse = {
  serverNow: number;
  emailConfigured: boolean;
  /** Where reports are delivered, when email is fully configured. */
  recipientEmail: string | null;
  /** How old a SENDING claim must be before it can be retried. */
  retryAfterMs: number;
  reports: ReportDto[];
};

export type ReportRunOutcome = {
  status: "SENT" | "FAILED" | "SKIPPED";
  reportDate: string;
  reportId: string | null;
  reason?: "already_sent" | "in_progress" | "nothing_logged" | "outside_hours";
  error?: string | null;
  resendId?: string | null;
};
