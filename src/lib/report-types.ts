export type ReportStatusValue = "SENDING" | "SENT" | "FAILED";

export type ReportSubjectLine = {
  subjectId: string;
  name: string;
  color: string;
  ms: number;
  archived: boolean;
};

export type ReportDto = {
  id: string;
  /** Asia/Kolkata local date, YYYY-MM-DD. */
  reportDate: string;
  status: ReportStatusValue;
  totalMinutes: number;
  goalMinutes: number;
  goalMet: boolean;
  streak: number;
  sevenDayAvgMinutes: number;
  /** totalMinutes minus sevenDayAvgMinutes (positive = above average). */
  comparisonMinutes: number;
  suggestion: string;
  subjectBreakdown: ReportSubjectLine[];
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
  reason?: "already_sent" | "in_progress";
  error?: string | null;
  resendId?: string | null;
};
