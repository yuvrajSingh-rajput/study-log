import type { SubjectKindValue } from "@/lib/constants";

export type SubjectDto = {
  id: string;
  name: string;
  color: string;
  kind: SubjectKindValue;
  sortOrder: number;
  archived: boolean;
  sessionCount?: number;
};

export type SegmentDto = {
  id: string;
  startedAt: number;
  endedAt: number | null;
};

export type ActiveSessionDto = {
  id: string;
  subjectId: string;
  status: "RUNNING" | "PAUSED";
  startedAt: number;
  needsReview: boolean;
  reviewedAt: number | null;
  snoozedUntil: number | null;
  segments: SegmentDto[];
};

export type PendingReviewDto = {
  id: string;
  subjectId: string;
  startedAt: number;
  endedAt: number;
  ms: number;
  needsReview: boolean;
};

export type DayTotalDto = {
  key: string;
  ms: number;
  leisureMs?: number;
};

export type TimerState = {
  serverNow: number;
  subjects: SubjectDto[];
  goalMinutes: number;
  activeSession: ActiveSessionDto | null;
  pendingReview: PendingReviewDto | null;
  today: {
    dayKey: string;
    totalMs: number;
    leisureMs: number;
    neutralMs: number;
    subjectMs: Record<string, number>;
  };
  days: DayTotalDto[];
  streak: number;
};

export type TimerActionResponse = {
  state: TimerState;
  savedMs?: number;
  reviewedSessionId?: string;
};

export type ManualSessionDto = {
  id: string;
  subjectId: string;
  subject: { id: string; name: string; color: string; kind: SubjectKindValue; archived: boolean };
  status: "RUNNING" | "PAUSED" | "COMPLETED";
  source: "TIMER" | "MANUAL";
  startedAt: number;
  endedAt: number | null;
  note: string | null;
  needsReview: boolean;
  reviewedAt: number | null;
  activeMs: number;
  billableMs: number;
  segments: SegmentDto[];
};

export type SessionsResponse = {
  serverNow: number;
  sessions: ManualSessionDto[];
};

export type ApiErrorPayload = {
  error: string;
  code?: string;
  archivedSubject?: SubjectDto;
  fields?: Record<string, string>;
};
