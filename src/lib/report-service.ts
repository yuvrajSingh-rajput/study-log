import { Prisma, type DailyReport } from "@prisma/client";
import { AiCoachAdviceSchema, generateCoachAdvice } from "@/lib/coach";
import {
  DEFAULT_GOAL_MINUTES,
  isSubjectKind,
  REPORT_LIST_LIMIT,
  REPORT_STALE_MS,
} from "@/lib/constants";
import { prisma } from "@/lib/db";
import { readEmailConfig, sendEmail } from "@/lib/email";
import { ApiError } from "@/lib/errors";
import {
  buildReportSnapshot,
  idempotencyKeyForHourlyCheckIn,
  idempotencyKeyForReport,
  istHourOf,
  isWithinHourlyWindow,
  resolveReportDate,
  type ReportSnapshot,
} from "@/lib/report";
import { formatIstTime } from "@/lib/date";
import { istDayKeyFromMs } from "@/lib/stats";
import { buildReportEmail } from "@/lib/report-email";
import { renderReportPdfBuffer } from "@/lib/report-pdf";
import type {
  AiCoachAdvice,
  AiCoachStatusValue,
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
    const { subjectId, name, color, ms, archived, kind } = item;
    if (typeof subjectId !== "string" || typeof name !== "string" || typeof color !== "string") {
      continue;
    }
    if (typeof ms !== "number" || !Number.isFinite(ms)) continue;
    lines.push({
      subjectId,
      name,
      color,
      kind: isSubjectKind(kind) ? kind : "STUDY",
      ms: Math.max(0, Math.round(ms)),
      archived: archived === true,
    });
  }
  return lines;
}

export function normalizeAiAdvice(value: unknown): AiCoachAdvice | null {
  if (!value) return null;
  const parsed = AiCoachAdviceSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function mapReportDto(row: DailyReport): ReportDto {
  return {
    id: row.id,
    reportDate: row.reportDate,
    status: row.status as ReportStatusValue,
    totalMinutes: row.totalMinutes,
    leisureMinutes: row.leisureMinutes,
    neutralMinutes: row.neutralMinutes,
    goalMinutes: row.goalMinutes,
    goalMet: row.goalMet,
    streak: row.streak,
    sevenDayAvgMinutes: row.sevenDayAvgMinutes,
    comparisonMinutes: row.comparisonMinutes,
    suggestion: row.suggestion,
    subjectBreakdown: normalizeSubjectBreakdown(row.subjectBreakdown),
    aiStatus: (row.aiStatus as AiCoachStatusValue | null) ?? null,
    aiAdvice: normalizeAiAdvice(row.aiAdvice),
    aiModel: row.aiModel ?? null,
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
      select: { id: true, name: true, color: true, kind: true, archived: true },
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

  return buildReportSnapshot({
    nowMs,
    reportDate,
    goalMinutes: settings.dailyGoalMinutes,
    goalsAndInterests: settings.goalsAndInterests,
    subjects,
    sessions: sessions.map((session) => ({
      id: session.id,
      subjectId: session.subjectId,
      kind: kindBySubjectId.get(session.subjectId) ?? "STUDY",
      needsReview: session.needsReview && !session.reviewedAt,
      segments: session.segments,
    })),
  });
}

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

/** Sends the stored snapshot and freshly rendered PDF for a row this worker claimed. */
async function deliverClaimedReport(row: DailyReport): Promise<ReportRunOutcome> {
  const configResult = readEmailConfig();
  if (!configResult.ok) {
    return failClaimedReport(row.id, row.reportDate, configResult.error);
  }

  const config = configResult.config;
  const dto = mapReportDto(row);
  let email: ReturnType<typeof buildReportEmail>;
  let pdfBuffer: Buffer;
  try {
    email = buildReportEmail({ ...dto, appUrl: config.appUrl });
    pdfBuffer = await renderReportPdfBuffer(dto, "dark");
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
      attachments: [
        {
          filename: `study-log-report-${row.reportDate}.pdf`,
          content: pdfBuffer.toString("base64"),
          contentType: "application/pdf",
        },
      ],
      idempotencyKey: idempotencyKeyForReport(row.reportDate, row.attemptCount),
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
 * Nightly job: write (or reuse) the snapshot and cached AI coach advice for
 * the evening's report date, claim it atomically, render the PDF from the
 * stored snapshot, and deliver it through Resend.
 */
export async function runDailyReport(nowMs = Date.now()): Promise<ReportRunOutcome> {
  const reportDate = resolveReportDate(nowMs);
  const now = new Date(nowMs);

  let row = await prisma.dailyReport.findUnique({ where: { reportDate } });
  let claimed = false;

  if (!row) {
    await syncActiveReviewFlag(now);
    const snapshot = await buildSnapshotForDate(reportDate, nowMs);
    const coachResult = await generateCoachAdvice(snapshot.coachPayload);

    try {
      row = await prisma.dailyReport.create({
        data: {
          reportDate: snapshot.reportDate,
          status: "SENDING",
          totalMinutes: snapshot.totalMinutes,
          leisureMinutes: snapshot.leisureMinutes,
          neutralMinutes: snapshot.neutralMinutes,
          goalMinutes: snapshot.goalMinutes,
          goalMet: snapshot.goalMet,
          streak: snapshot.streak,
          sevenDayAvgMinutes: snapshot.sevenDayAvgMinutes,
          comparisonMinutes: snapshot.comparisonMinutes,
          suggestion: snapshot.suggestion,
          subjectBreakdown: snapshot.subjectBreakdown as unknown as Prisma.InputJsonValue,
          aiStatus: coachResult.aiStatus,
          aiAdvice:
            coachResult.aiAdvice !== null
              ? (coachResult.aiAdvice as unknown as Prisma.InputJsonValue)
              : Prisma.JsonNull,
          aiModel: coachResult.aiModel,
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
 * stored snapshot again with the same idempotency key (never re-calling Gemini).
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

export async function getReportByDate(reportDate: string): Promise<ReportDto | null> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(reportDate)) return null;
  const row = await prisma.dailyReport.findUnique({ where: { reportDate } });
  return row ? mapReportDto(row) : null;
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

/**
 * Hourly live progress check-in (waking hours, 8 AM – 10 PM IST): skips if
 * nothing is logged today, never calls Gemini, and never overwrites or creates
 * the nightly `DailyReport` row. Sends a live summary + 1-page A4 PDF.
 */
export async function runHourlyCheckIn(
  nowMs = Date.now(),
  options: { ignoreWindow?: boolean } = {},
): Promise<ReportRunOutcome> {
  const reportDate = istDayKeyFromMs(nowMs);
  const istHour = istHourOf(nowMs);

  if (!options.ignoreWindow && !isWithinHourlyWindow(nowMs)) {
    return { status: "SKIPPED", reportDate, reportId: null, reason: "outside_hours" };
  }

  const now = new Date(nowMs);
  await syncActiveReviewFlag(now);
  const snapshot = await buildSnapshotForDate(reportDate, nowMs);

  if (
    snapshot.totalMinutes === 0 &&
    snapshot.leisureMinutes === 0 &&
    snapshot.neutralMinutes === 0
  ) {
    return { status: "SKIPPED", reportDate, reportId: null, reason: "nothing_logged" };
  }

  const configResult = readEmailConfig();
  if (!configResult.ok) {
    return { status: "FAILED", reportDate, reportId: null, error: configResult.error };
  }

  // Reuse cached nightly AI notes read-only if today's report was already created.
  const savedReport = await prisma.dailyReport.findUnique({ where: { reportDate } });
  const savedAdvice = savedReport ? normalizeAiAdvice(savedReport.aiAdvice) : null;

  const dto: ReportDto = {
    id: `hourly-${reportDate}-${String(istHour).padStart(2, "0")}`,
    reportDate,
    status: "SENDING",
    totalMinutes: snapshot.totalMinutes,
    leisureMinutes: snapshot.leisureMinutes,
    neutralMinutes: snapshot.neutralMinutes,
    goalMinutes: snapshot.goalMinutes,
    goalMet: snapshot.goalMet,
    streak: snapshot.streak,
    sevenDayAvgMinutes: snapshot.sevenDayAvgMinutes,
    comparisonMinutes: snapshot.comparisonMinutes,
    suggestion: snapshot.suggestion,
    subjectBreakdown: snapshot.subjectBreakdown,
    aiStatus: savedAdvice ? (savedReport?.aiStatus as AiCoachStatusValue) : "SKIPPED",
    aiAdvice: savedAdvice,
    aiModel: savedAdvice ? (savedReport?.aiModel ?? null) : null,
    needsReview: snapshot.needsReview,
    reviewNote: snapshot.reviewNote,
    attemptCount: 1,
    lastAttemptAt: nowMs,
    sentAt: null,
    resendId: null,
    error: null,
    createdAt: nowMs,
  };

  const hourSlug = String(istHour).padStart(2, "0");
  const attachmentFilename = `study-log-hourly-${reportDate}-${hourSlug}.pdf`;
  const hourlyLabel = `${formatIstTime(now).toUpperCase()} IST`;

  try {
    const email = buildReportEmail({
      ...dto,
      hourlyLabel,
      attachmentFilename,
      appUrl: configResult.config.appUrl,
    });
    const pdfBuffer = await renderReportPdfBuffer(dto, "dark");

    const { id: resendId } = await sendEmail({
      config: configResult.config,
      subject: email.subject,
      html: email.html,
      text: email.text,
      attachments: [
        {
          filename: attachmentFilename,
          content: pdfBuffer,
          contentType: "application/pdf",
        },
      ],
      idempotencyKey: idempotencyKeyForHourlyCheckIn(reportDate, istHour),
    });

    return { status: "SENT", reportDate, reportId: null, resendId };
  } catch (error) {
    const message =
      error instanceof Error && error.message
        ? error.message
        : "The hourly email could not be sent.";
    return { status: "FAILED", reportDate, reportId: null, error: message };
  }
}
