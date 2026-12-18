import { prisma } from "@/lib/db";
import { MAX_NOTE_LENGTH } from "@/lib/constants";
import { ApiError } from "@/lib/errors";
import { describeSessionDuration } from "@/lib/timer-service";
import type { ManualSessionDto, SessionsResponse } from "@/lib/timer-types";

const sessionInclude = {
  subject: { select: { id: true, name: true, color: true, kind: true, archived: true } },
  segments: { orderBy: { startedAt: "asc" as const } },
};

function parseTimestamp(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

type ManualPayload = {
  subjectId: string;
  startedAt: Date;
  endedAt: Date;
  note: string | null;
};

async function parseManualPayload(input: unknown, existingSubjectId?: string): Promise<ManualPayload> {
  const payload = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const subjectId = typeof payload.subjectId === "string" ? payload.subjectId : "";
  const startedMs = parseTimestamp(payload.startedAt);
  const endedMs = parseTimestamp(payload.endedAt);

  if (!subjectId) {
    throw new ApiError(400, "Choose a subject.", "invalid_subject", {
      fields: { subjectId: "Choose a subject." },
    });
  }
  if (startedMs === null || endedMs === null) {
    throw new ApiError(400, "Enter a valid start and end time.", "invalid_time", {
      fields: { time: "Enter a valid start and end time." },
    });
  }
  if (endedMs <= startedMs) {
    throw new ApiError(400, "The end time must be after the start time.", "invalid_range", {
      fields: { time: "The end time must be after the start time." },
    });
  }
  if (endedMs > Date.now() + 60_000) {
    throw new ApiError(400, "A session can't end in the future.", "future_session", {
      fields: { time: "A session can't end in the future." },
    });
  }

  let note: string | null = null;
  if (payload.note !== undefined && payload.note !== null) {
    if (typeof payload.note !== "string") {
      throw new ApiError(400, "Note must be text.", "invalid_note");
    }
    const trimmed = payload.note.trim();
    if (trimmed.length > MAX_NOTE_LENGTH) {
      throw new ApiError(400, `Keep notes to ${MAX_NOTE_LENGTH} characters.`, "invalid_note", {
        fields: { note: `Keep notes to ${MAX_NOTE_LENGTH} characters.` },
      });
    }
    note = trimmed || null;
  }

  const subject = await prisma.subject.findUnique({ where: { id: subjectId } });
  if (!subject) {
    throw new ApiError(400, "That subject no longer exists.", "invalid_subject", {
      fields: { subjectId: "That subject no longer exists." },
    });
  }
  if (subject.archived && subjectId !== existingSubjectId) {
    throw new ApiError(
      400,
      "That subject is archived. Restore it in Settings or choose an active subject.",
      "archived_subject",
      { fields: { subjectId: "That subject is archived." } },
    );
  }

  return {
    subjectId,
    startedAt: new Date(startedMs),
    endedAt: new Date(endedMs),
    note,
  };
}

function mapSession(
  session: {
    id: string;
    subjectId: string;
    status: "RUNNING" | "PAUSED" | "COMPLETED";
    source: "TIMER" | "MANUAL";
    startedAt: Date;
    endedAt: Date | null;
    note: string | null;
    needsReview: boolean;
    reviewedAt: Date | null;
    subject: { id: string; name: string; color: string; kind: "STUDY" | "LEISURE" | "NEUTRAL"; archived: boolean };
    segments: { id: string; startedAt: Date; endedAt: Date | null }[];
  },
  nowMs: number,
): ManualSessionDto {
  const unconfirmed = session.needsReview && !session.reviewedAt;
  const { activeMs, billableMs } = describeSessionDuration(
    session.segments,
    unconfirmed,
    nowMs,
  );

  return {
    id: session.id,
    subjectId: session.subjectId,
    subject: session.subject,
    status: session.status,
    source: session.source,
    startedAt: session.startedAt.getTime(),
    endedAt: session.endedAt ? session.endedAt.getTime() : null,
    note: session.note,
    needsReview: session.needsReview,
    reviewedAt: session.reviewedAt ? session.reviewedAt.getTime() : null,
    activeMs,
    billableMs,
    segments: session.segments.map((segment) => ({
      id: segment.id,
      startedAt: segment.startedAt.getTime(),
      endedAt: segment.endedAt ? segment.endedAt.getTime() : null,
    })),
  };
}

export async function listSessions(limit = 250): Promise<SessionsResponse> {
  const nowMs = Date.now();
  const sessions = await prisma.session.findMany({
    orderBy: [{ endedAt: "desc" }, { startedAt: "desc" }],
    take: Math.min(Math.max(limit, 1), 500),
    include: sessionInclude,
  });

  return {
    serverNow: nowMs,
    sessions: sessions.map((session) => mapSession(session, nowMs)),
  };
}

export async function createManualSession(input: unknown): Promise<ManualSessionDto> {
  const data = await parseManualPayload(input);
  const session = await prisma.session.create({
    data: {
      subjectId: data.subjectId,
      status: "COMPLETED",
      source: "MANUAL",
      startedAt: data.startedAt,
      endedAt: data.endedAt,
      note: data.note,
      needsReview: false,
      reviewedAt: new Date(),
      segments: {
        create: { startedAt: data.startedAt, endedAt: data.endedAt },
      },
    },
    include: sessionInclude,
  });

  return mapSession(session, Date.now());
}

export async function updateManualSession(
  id: string,
  input: unknown,
): Promise<ManualSessionDto> {
  const existing = await prisma.session.findUnique({
    where: { id },
    select: { id: true, status: true, source: true, subjectId: true },
  });
  if (!existing) throw new ApiError(404, "That session no longer exists.", "session_not_found");
  if (existing.status !== "COMPLETED") {
    throw new ApiError(
      409,
      "Stop the active timer session before editing it.",
      "session_active",
    );
  }
  if (existing.source !== "MANUAL") {
    throw new ApiError(
      409,
      "Timer sessions keep their recorded times. You can delete it or add a manual entry instead.",
      "timer_session_readonly",
    );
  }

  const data = await parseManualPayload(input, existing.subjectId);
  const session = await prisma.session.update({
    where: { id },
    data: {
      subjectId: data.subjectId,
      startedAt: data.startedAt,
      endedAt: data.endedAt,
      note: data.note,
      needsReview: false,
      reviewedAt: new Date(),
      snoozedUntil: null,
      segments: {
        deleteMany: {},
        create: { startedAt: data.startedAt, endedAt: data.endedAt },
      },
    },
    include: sessionInclude,
  });

  return mapSession(session, Date.now());
}

export async function deleteSession(id: string): Promise<void> {
  const existing = await prisma.session.findUnique({
    where: { id },
    select: { id: true, status: true },
  });
  if (!existing) throw new ApiError(404, "That session no longer exists.", "session_not_found");
  if (existing.status !== "COMPLETED") {
    throw new ApiError(
      409,
      "Stop the active timer session before deleting it.",
      "session_active",
    );
  }
  await prisma.session.delete({ where: { id } });
}
