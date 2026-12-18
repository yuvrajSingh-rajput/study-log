import { Prisma, type Session, type SessionSegment, type Subject } from "@prisma/client";
import { prisma } from "@/lib/db";
import { ApiError } from "@/lib/errors";
import {
  DEFAULT_GOAL_MINUTES,
  FORGOTTEN_SESSION_MS,
  SNOOZE_MS,
} from "@/lib/constants";
import { getRecentDayKeys, shiftDayKey } from "@/lib/date";
import { computeDayStats, computeStreak, istDayKeyFromMs } from "@/lib/stats";
import {
  hasOpenSegment,
  sessionBillableMs,
  sessionElapsedMs,
  type SegmentLike,
} from "@/lib/timer-core";
import type {
  ActiveSessionDto,
  PendingReviewDto,
  SegmentDto,
  SubjectDto,
  TimerActionResponse,
  TimerState,
} from "@/lib/timer-types";

type SessionWithSegments = Session & { segments: SessionSegment[] };

const ACTIVE_STATUSES = ["RUNNING", "PAUSED"] as const;

const sessionWithSegments = {
  segments: { orderBy: { startedAt: "asc" as const } },
};

function toMs(value: Date | null): number | null {
  return value ? value.getTime() : null;
}

export function mapSubject(subject: Subject): SubjectDto {
  return {
    id: subject.id,
    name: subject.name,
    color: subject.color,
    kind: subject.kind,
    sortOrder: subject.sortOrder,
    archived: subject.archived,
  };
}

function mapSegments(segments: SessionSegment[]): SegmentDto[] {
  return segments.map((segment) => ({
    id: segment.id,
    startedAt: segment.startedAt.getTime(),
    endedAt: toMs(segment.endedAt),
  }));
}

function mapActiveSession(session: SessionWithSegments): ActiveSessionDto {
  return {
    id: session.id,
    subjectId: session.subjectId,
    status: session.status === "PAUSED" ? "PAUSED" : "RUNNING",
    startedAt: session.startedAt.getTime(),
    needsReview: session.needsReview,
    reviewedAt: toMs(session.reviewedAt),
    snoozedUntil: toMs(session.snoozedUntil),
    segments: mapSegments(session.segments),
  };
}

function mapPendingReview(session: SessionWithSegments, nowMs: number): PendingReviewDto {
  return {
    id: session.id,
    subjectId: session.subjectId,
    startedAt: session.startedAt.getTime(),
    endedAt: session.endedAt?.getTime() ?? nowMs,
    ms: sessionElapsedMs(session.segments, nowMs),
    needsReview: session.needsReview,
  };
}

/**
 * Marks an active session as needing review once its real elapsed time passes
 * three hours. Runs before reads so a paused/forgotten session still gets
 * flagged even if the page was closed at the three-hour mark.
 */
export async function syncActiveReviewFlag(now: Date): Promise<void> {
  const active = await prismaFindActiveWithSegments();
  if (!active || active.needsReview || active.reviewedAt) return;

  const elapsed = sessionElapsedMs(active.segments, now.getTime());
  if (elapsed >= FORGOTTEN_SESSION_MS) {
    await prismaUpdateReviewFlag(active.id);
  }
}

async function prismaFindActiveWithSegments(): Promise<SessionWithSegments | null> {
  return prisma.session.findFirst({
    where: { status: { in: [...ACTIVE_STATUSES] } },
    include: sessionWithSegments,
  });
}

async function prismaUpdateReviewFlag(sessionId: string): Promise<void> {
  await prisma.session.updateMany({
    where: { id: sessionId, needsReview: false, reviewedAt: null },
    data: { needsReview: true },
  });
}

async function readGoalMinutes(): Promise<number> {
  const settings = await prisma.settings.upsert({
    where: { id: 1 },
    create: { id: 1, dailyGoalMinutes: DEFAULT_GOAL_MINUTES },
    update: {},
  });
  return settings.dailyGoalMinutes;
}

/**
 * The full timer view: subjects, active session, ledger totals, 7-day bars,
 * pending review, and streak. Computed from database timestamps.
 */
export async function buildTimerState(nowMs = Date.now()): Promise<TimerState> {
  const now = new Date(nowMs);

  await syncActiveReviewFlag(now);

  const [goalMinutes, subjects, activeSession, pendingReviewSession, statSessions] =
    await Promise.all([
      readGoalMinutes(),
      prisma.subject.findMany({
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      }),
      prisma.session.findFirst({
        where: { status: { in: [...ACTIVE_STATUSES] } },
        include: sessionWithSegments,
      }),
      prisma.session.findFirst({
        where: { status: "COMPLETED", needsReview: true, reviewedAt: null },
        orderBy: [{ endedAt: "desc" }, { createdAt: "desc" }],
        include: sessionWithSegments,
      }),
      prisma.session.findMany({
        select: {
          id: true,
          subjectId: true,
          needsReview: true,
          reviewedAt: true,
          segments: { select: { startedAt: true, endedAt: true } },
        },
      }),
    ]);

  const kindBySubjectId = new Map(subjects.map((subject) => [subject.id, subject.kind]));
  const statInput = statSessions.map((session) => ({
    id: session.id,
    subjectId: session.subjectId,
    kind: kindBySubjectId.get(session.subjectId) ?? "STUDY",
    needsReview: session.needsReview && !session.reviewedAt,
    segments: session.segments,
  }));

  const days = computeDayStats(statInput, nowMs);
  const todayKey = istDayKeyFromMs(nowMs);
  const todayStats = days.get(todayKey);
  const recentKeys = getRecentDayKeys(7, now);

  const subjectMs: Record<string, number> = {};
  if (todayStats) {
    for (const [subjectId, ms] of todayStats.subjectMs) {
      subjectMs[subjectId] = Math.round(ms);
    }
  }

  return {
    serverNow: nowMs,
    subjects: subjects.map(mapSubject),
    goalMinutes,
    activeSession: activeSession ? mapActiveSession(activeSession) : null,
    pendingReview: pendingReviewSession
      ? mapPendingReview(pendingReviewSession, nowMs)
      : null,
    today: {
      dayKey: todayKey,
      totalMs: Math.round(todayStats?.totalMs ?? 0),
      leisureMs: Math.round(todayStats?.leisureMs ?? 0),
      neutralMs: Math.round(todayStats?.neutralMs ?? 0),
      subjectMs,
    },
    days: recentKeys.map((key) => ({
      key,
      ms: Math.round(days.get(key)?.totalMs ?? 0),
      leisureMs: Math.round(days.get(key)?.leisureMs ?? 0),
    })),
    streak: computeStreak(days, todayKey, goalMinutes * 60_000, shiftDayKey),
  };
}

function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}

export async function startTimer(input: unknown): Promise<TimerActionResponse> {
  const subjectId =
    input && typeof input === "object" && "subjectId" in input
      ? (input as { subjectId?: unknown }).subjectId
      : undefined;

  if (typeof subjectId !== "string" || !subjectId) {
    throw new ApiError(400, "Choose a subject first.", "invalid_subject");
  }

  const subject = await prisma.subject.findUnique({ where: { id: subjectId } });
  if (!subject) {
    throw new ApiError(400, "That subject no longer exists.", "invalid_subject");
  }
  if (subject.archived) {
    throw new ApiError(
      400,
      "That subject is archived. Restore it in Settings before studying it.",
      "archived_subject",
    );
  }

  const now = new Date();

  try {
    await prisma.$transaction(async (tx) => {
      const active = await tx.session.findFirst({
        where: { status: { in: [...ACTIVE_STATUSES] } },
        select: { id: true },
      });
      if (active) {
        throw new ApiError(
          409,
          "A session is already active. Stop it before starting another.",
          "active_session",
        );
      }

      await tx.session.create({
        data: {
          subjectId,
          status: "RUNNING",
          source: "TIMER",
          startedAt: now,
          segments: { create: { startedAt: now } },
        },
      });
    });
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (isUniqueViolation(error)) {
      throw new ApiError(
        409,
        "A session is already active. Stop it before starting another.",
        "active_session",
      );
    }
    throw error;
  }

  return { state: await buildTimerState() };
}

export async function pauseTimer(): Promise<TimerActionResponse> {
  const now = new Date();

  await prisma.$transaction(async (tx) => {
    const active = await tx.session.findFirst({
      where: { status: { in: [...ACTIVE_STATUSES] } },
      include: sessionWithSegments,
    });
    if (!active) {
      throw new ApiError(409, "There is no active session to pause.", "no_active_session");
    }
    if (active.status === "PAUSED") return;

    await tx.sessionSegment.updateMany({
      where: { sessionId: active.id, endedAt: null },
      data: { endedAt: now },
    });
    await tx.session.update({
      where: { id: active.id },
      data: { status: "PAUSED" },
    });
  });

  return { state: await buildTimerState() };
}

export async function resumeTimer(): Promise<TimerActionResponse> {
  const now = new Date();

  await prisma.$transaction(async (tx) => {
    const active = await tx.session.findFirst({
      where: { status: { in: [...ACTIVE_STATUSES] } },
      include: sessionWithSegments,
    });
    if (!active) {
      throw new ApiError(409, "There is no paused session to resume.", "no_active_session");
    }
    if (active.status === "RUNNING") return;

    await tx.session.update({
      where: { id: active.id },
      data: { status: "RUNNING", snoozedUntil: null },
    });
    await tx.sessionSegment.create({
      data: { sessionId: active.id, startedAt: now },
    });
  });

  return { state: await buildTimerState() };
}

export async function stopTimer(): Promise<TimerActionResponse> {
  const now = new Date();
  let savedMs = 0;

  await prisma.$transaction(async (tx) => {
    const active = await tx.session.findFirst({
      where: { status: { in: [...ACTIVE_STATUSES] } },
      include: sessionWithSegments,
    });
    if (!active) {
      throw new ApiError(409, "There is no active session to stop.", "no_active_session");
    }

    const closedSegments = active.segments.map((segment) => ({
      startedAt: segment.startedAt,
      endedAt: segment.endedAt ?? now,
    }));
    savedMs = sessionElapsedMs(closedSegments, now.getTime());

    if (hasOpenSegment(active.segments)) {
      await tx.sessionSegment.updateMany({
        where: { sessionId: active.id, endedAt: null },
        data: { endedAt: now },
      });
    }

    const needsReview =
      active.needsReview ||
      (!active.reviewedAt && savedMs >= FORGOTTEN_SESSION_MS);

    await tx.session.update({
      where: { id: active.id },
      data: {
        status: "COMPLETED",
        endedAt: now,
        needsReview,
        snoozedUntil: null,
      },
    });
  });

  return { state: await buildTimerState(), savedMs: Math.round(savedMs) };
}

export async function snoozeTimer(): Promise<TimerActionResponse> {
  const now = new Date();

  const active = await prisma.session.findFirst({
    where: { status: { in: [...ACTIVE_STATUSES] } },
    select: { id: true },
  });
  if (!active) {
    throw new ApiError(409, "There is no active session to snooze.", "no_active_session");
  }

  await prisma.session.update({
    where: { id: active.id },
    data: {
      needsReview: true,
      reviewedAt: null,
      snoozedUntil: new Date(now.getTime() + SNOOZE_MS),
    },
  });

  return { state: await buildTimerState() };
}

export async function reviewTimerSession(input: unknown): Promise<TimerActionResponse> {
  const payload =
    input && typeof input === "object"
      ? (input as { sessionId?: unknown; action?: unknown })
      : {};

  const sessionId = typeof payload.sessionId === "string" ? payload.sessionId : "";
  const action = payload.action === "keep" || payload.action === "trim" ? payload.action : null;

  if (!sessionId || !action) {
    throw new ApiError(400, "Choose whether to keep or trim the session.", "invalid_review");
  }

  const now = new Date();
  let savedMs = 0;

  await prisma.$transaction(async (tx) => {
    const session = await tx.session.findUnique({
      where: { id: sessionId },
      include: sessionWithSegments,
    });
    if (!session) {
      throw new ApiError(404, "That session no longer exists.", "session_not_found");
    }

    const elapsed = sessionElapsedMs(session.segments, now.getTime());
    savedMs = elapsed;

    if (action === "keep") {
      if (!session.needsReview && session.reviewedAt) return;

      await tx.session.update({
        where: { id: session.id },
        data: {
          needsReview: false,
          reviewedAt: now,
          snoozedUntil: null,
        },
      });
      return;
    }

    // action === "trim": keep the first three hours of active segments.
    const rows = [...session.segments].sort(
      (a, b) => a.startedAt.getTime() - b.startedAt.getTime(),
    );
    let remaining = FORGOTTEN_SESSION_MS;
    let lastKeptEnd: Date | null = null;
    const deleteIds: string[] = [];

    for (const segment of rows) {
      if (remaining <= 0) {
        deleteIds.push(segment.id);
        continue;
      }

      const startMs = segment.startedAt.getTime();
      const rawEndMs = (segment.endedAt ?? now).getTime();
      const duration = Math.max(0, rawEndMs - startMs);

      if (duration <= remaining) {
        remaining -= duration;
        const keptEnd = segment.endedAt ?? now;
        if (!segment.endedAt) {
          await tx.sessionSegment.update({
            where: { id: segment.id },
            data: { endedAt: keptEnd },
          });
        }
        lastKeptEnd = keptEnd;
      } else {
        const cutEnd = new Date(startMs + remaining);
        await tx.sessionSegment.update({
          where: { id: segment.id },
          data: { endedAt: cutEnd },
        });
        lastKeptEnd = cutEnd;
        remaining = 0;
      }
    }

    if (deleteIds.length > 0) {
      await tx.sessionSegment.deleteMany({ where: { id: { in: deleteIds } } });
    }

    const trimmedEnd = lastKeptEnd ?? now;
    savedMs = Math.min(elapsed, FORGOTTEN_SESSION_MS);

    await tx.session.update({
      where: { id: session.id },
      data: {
        status: "COMPLETED",
        endedAt: trimmedEnd,
        needsReview: false,
        reviewedAt: now,
        snoozedUntil: null,
      },
    });
  });

  return {
    state: await buildTimerState(),
    savedMs: Math.round(savedMs),
    reviewedSessionId: sessionId,
  };
}

/** Used by the sessions API to expose a consistent billable duration. */
export function describeSessionDuration(
  segments: SegmentLike[],
  needsReview: boolean,
  nowMs: number,
): { activeMs: number; billableMs: number } {
  const unconfirmed = needsReview;
  return {
    activeMs: Math.round(sessionElapsedMs(segments, nowMs)),
    billableMs: Math.round(sessionBillableMs(segments, unconfirmed, nowMs)),
  };
}
