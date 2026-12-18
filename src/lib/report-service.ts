import { Prisma, type DailyReport } from "@prisma/client";
import { DEFAULT_GOAL_MINUTES, REPORT_LIST_LIMIT, REPORT_STALE_MS } from "@/lib/constants";
import { prisma } from "@/lib/db";
import { readEmailConfig, sendEmail } from "@/lib/email";
import { ApiError } from "@/lib/errors";
import {
  buildReportSnapshot,
  idempotencyKeyForReport,
  resolveReportDate,
  type ReportSnapshot,
} from "@/lib/report";
import { buildReportEmail } from "@/lib/report-email";
import type {
  ReportDto,
  ReportRunOutcome,
  ReportsResponse,
  ReportStatusValue,
  ReportSubjectLine,
} from "@/lib/report-types";
import { syncActiveReviewFlag } from "@/lib/timer-service";

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Tolerates older or hand-edited rows: anything malformed is dropped. */
export function normalizeSubjectBreakdown(value: unknown): ReportSubjectLine[] {
  if (!Array.isArray(value)) return [];

  const lines: ReportSubjectLine[] = [];
  for (const item of value) {
    if (!isRecord(item)) continue;
    const { subjectId, name, color, ms, archived } = item;
    if (typeof subjectId !== "string" || typeof name !== "string" || typeof color !== "string") {
      continue;
    }
    if (typeof ms !== "number" || !Number.isFinite(ms)) continue;
    lines.push({
      subjectId,
      name,
      color,
      ms: Math.max(0, Math.round(ms)),
      archived: archived === true,
    });
  }
  return lines;
}

export function mapReportDto(row: DailyReport): ReportDto {
  return {
    id: row.id,
    reportDate: row.reportDate,
    status: row.status as ReportStatusValue,
    totalMinutes: row.totalMinutes,
    goalMinutes: row.goalMinutes,
    goalMet: row.goalMet,
    streak: row.streak,
    sevenDayAvgMinutes: row.sevenDayAvgMinutes,
    comparisonMinutes: row.comparisonMinutes,
    suggestion: row.suggestion,
    subjectBreakdown: normalizeSubjectBreakdown(row.subjectBreakdown),
    needsReview: row.needsReview,
    reviewNote: row.reviewNote,
    attemptCount: row.attemptCount,
    lastAttemptAt: row.lastAttemptAt ? row.lastAttemptAt.getTime() : null,
    sentAt: row.sentAt ? row.sentAt.getTime() : null,
    resendId: row.resendId,
    error: row.error,
    createdAt: row.createdAt.getTime(),
  };
}

async function buildSnapshotForDate(
  reportDate: string,
  nowMs: number,
): Promise<ReportSnapshot> {
  const [settings, subjects, sessions] = await Promise.all([
    prisma.settings.upsert({
      where: { id: 1 },
      create: { id: 1, dailyGoalMinutes: DEFAULT_GOAL_MINUTES },
      update: {},
    }),
    prisma.subject.findMany({
      select: { id: true, name: true, color: true, archived: true },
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

  return buildReportSnapshot({
    nowMs,
    reportDate,
    goalMinutes: settings.dailyGoalMinutes,
    subjects,
    sessions: sessions.map((session) => ({
      id: session.id,
      subjectId: session.subjectId,
      needsReview: session.needsReview && !session.reviewedAt,
      segments: session.segments,
    })),
  });
}

/**
 * Atomically moves a row into SENDING if it may be attempted: FAILED rows
 * always, and SENDING rows whose claim is older than the stale window (or has
 * no timestamp at all). Returns null when another worker owns it or it is SENT.
 */
async function claimReport(id: string, now: Date): Promise<DailyReport | null> {
  const staleBefore = new Date(now.getTime() - REPORT_STALE_MS);
  const result = await prisma.dailyReport.updateMany({
    where: {
      id,
      OR: [
        { status: "FAILED" },
        {
          status: "SENDING",
          OR: [{ lastAttemptAt: null }, { lastAttemptAt: { lte: staleBefore } }],
        },
      ],
    },
    data: {
      status: "SENDING",
      lastAttemptAt: now,
      attemptCount: { increment: 1 },
      error: null,
    },
  });

  if (result.count === 0) return null;
  return prisma.dailyReport.findUnique({ where: { id } });
}

function outcomeForRow(row: DailyReport): ReportRunOutcome {
  if (row.status === "SENT") {
    return {
      status: "SENT",
      reportDate: row.reportDate,
      reportId: row.id,
      resendId: row.resendId,
    };
  }
  if (row.status === "FAILED") {
    return {
      status: "FAILED",
      reportDate: row.reportDate,
      reportId: row.id,
      error: row.error,
    };
  }
  return {
    status: "SKIPPED",
    reportDate: row.reportDate,
    reportId: row.id,
    reason: "in_progress",
  };
}

function skippedOutcome(row: DailyReport): ReportRunOutcome {
  if (row.status === "SENT") {
    return {
      status: "SKIPPED",
      reportDate: row.reportDate,
      reportId: row.id,
      reason: "already_sent",
      resendId: row.resendId,
    };
  }
  return outcomeForRow(row);
}

async function failClaimedReport(
  id: string,
  reportDate: string,
  message: string,
): Promise<ReportRunOutcome> {
  const error = (message.trim() || "The email could not be sent.").slice(0, 500);
  const marked = await prisma.dailyReport.updateMany({
    where: { id, status: "SENDING" },
    data: { status: "FAILED", error },
  });

  if (marked.count === 0) {
    const current = await prisma.dailyReport.findUnique({ where: { id } });
    if (current) return outcomeForRow(current);
  }

  return { status: "FAILED", reportDate, reportId: id, error };
}

/** Sends the stored snapshot for a row this worker has already claimed. */
async function deliverClaimedReport(row: DailyReport): Promise<ReportRunOutcome> {
  const configResult = readEmailConfig();
  if (!configResult.ok) {
    return failClaimedReport(row.id, row.reportDate, configResult.error);
  }

  const config = configResult.config;
  let email: ReturnType<typeof buildReportEmail>;
  try {
    email = buildReportEmail({ ...mapReportDto(row), appUrl: config.appUrl });
  } catch (error) {
    return failClaimedReport(
      row.id,
      row.reportDate,
      error instanceof Error ? error.message : "Could not build the report email.",
    );
  }

  try {
    const { id: resendId } = await sendEmail({
      config,
      subject: email.subject,
      html: email.html,
      text: email.text,
      idempotencyKey: idempotencyKeyForReport(row.reportDate),
    });

    const marked = await prisma.dailyReport.updateMany({
      where: { id: row.id, status: "SENDING" },
      data: { status: "SENT", sentAt: new Date(), resendId, error: null },
    });

    if (marked.count === 0) {
      const current = await prisma.dailyReport.findUnique({ where: { id: row.id } });
      if (current) return outcomeForRow(current);
    }

    return { status: "SENT", reportDate: row.reportDate, reportId: row.id, resendId };
  } catch (error) {
    const message =
      error instanceof Error && error.message
        ? error.message
        : "The email could not be sent.";
    return failClaimedReport(row.id, row.reportDate, message);
  }
}

/**
 * Nightly job: write (or reuse) the snapshot for the evening's report date,
 * claim it atomically and deliver it through Resend. A second run on the same
 * day is a no-op unless the first attempt failed or stalled past 10 minutes.
 */
export async function runDailyReport(nowMs = Date.now()): Promise<ReportRunOutcome> {
  const reportDate = resolveReportDate(nowMs);
  const now = new Date(nowMs);

  let row = await prisma.dailyReport.findUnique({ where: { reportDate } });
  let claimed = false;

  if (!row) {
    await syncActiveReviewFlag(now);
    const snapshot = await buildSnapshotForDate(reportDate, nowMs);

    try {
      row = await prisma.dailyReport.create({
        data: {
          reportDate: snapshot.reportDate,
          status: "SENDING",
          totalMinutes: snapshot.totalMinutes,
          goalMinutes: snapshot.goalMinutes,
          goalMet: snapshot.goalMet,
          streak: snapshot.streak,
          sevenDayAvgMinutes: snapshot.sevenDayAvgMinutes,
          comparisonMinutes: snapshot.comparisonMinutes,
          suggestion: snapshot.suggestion,
          subjectBreakdown: snapshot.subjectBreakdown as unknown as Prisma.InputJsonValue,
          needsReview: snapshot.needsReview,
          reviewNote: snapshot.reviewNote,
          attemptCount: 1,
          lastAttemptAt: now,
          error: null,
        },
      });
      claimed = true;
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      // Another worker created the row first; try to claim the row it wrote.
      row = await prisma.dailyReport.findUnique({ where: { reportDate } });
    }
  }

  if (!row) {
    throw new ApiError(
      503,
      "The report could not be started. Try again.",
      "report_claim_failed",
    );
  }

  if (!claimed) {
    const claimedRow = await claimReport(row.id, now);
    if (!claimedRow) {
      const current = (await prisma.dailyReport.findUnique({ where: { reportDate } })) ?? row;
      return skippedOutcome(current);
    }
    row = claimedRow;
  }

  return deliverClaimedReport(row);
}

/**
 * Reports-page "Resend": claims a failed or stalled report and sends the same
 * stored snapshot again with the same idempotency key. Returns the row as it
 * stands after the attempt, even when delivery failed (the error shows inline).
 */
export async function resendReportById(
  id: string,
  nowMs = Date.now(),
): Promise<{ report: ReportDto }> {
  const existing = await prisma.dailyReport.findUnique({ where: { id } });
  if (!existing) {
    throw new ApiError(404, "That report doesn't exist.", "report_not_found");
  }

  const claimed = await claimReport(id, new Date(nowMs));

  if (!claimed) {
    const current = (await prisma.dailyReport.findUnique({ where: { id } })) ?? existing;
    if (current.status === "SENT") {
      throw new ApiError(409, "This report has already been sent.", "report_not_retryable", {
        report: mapReportDto(current),
      });
    }
    throw new ApiError(
      409,
      "This report is still being sent. If it hasn't finished in 10 minutes, try again.",
      "report_not_retryable",
      { report: mapReportDto(current) },
    );
  }

  await deliverClaimedReport(claimed);

  const finalRow = await prisma.dailyReport.findUnique({ where: { id } });
  if (!finalRow) {
    throw new ApiError(404, "That report doesn't exist.", "report_not_found");
  }
  return { report: mapReportDto(finalRow) };
}

export async function listReports(nowMs = Date.now()): Promise<ReportsResponse> {
  const rows = await prisma.dailyReport.findMany({
    orderBy: { reportDate: "desc" },
    take: REPORT_LIST_LIMIT,
  });
  const config = readEmailConfig();

  return {
    serverNow: nowMs,
    emailConfigured: config.ok,
    recipientEmail: config.ok ? config.config.to : null,
    retryAfterMs: REPORT_STALE_MS,
    reports: rows.map(mapReportDto),
  };
}
