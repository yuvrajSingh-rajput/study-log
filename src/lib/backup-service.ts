import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { ApiError } from "@/lib/errors";

const IsoDateSchema = z.union([z.string().datetime(), z.date()]).transform((v) =>
  v instanceof Date ? v : new Date(v),
);

const NullableIsoDateSchema = z
  .union([IsoDateSchema, z.null()])
  .optional()
  .transform((v) => v ?? null);

const BackupSettingsSchema = z
  .object({
    dailyGoalMinutes: z.number().int().min(30).max(960),
    goalsAndInterests: z.string().max(500).nullable().optional(),
  })
  .nullable()
  .optional();

const BackupSubjectSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(40),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  kind: z.enum(["STUDY", "LEISURE", "NEUTRAL"]).optional().default("STUDY"),
  sortOrder: z.number().int().optional().default(0),
  archived: z.boolean().optional().default(false),
  createdAt: IsoDateSchema.optional(),
});

const BackupSegmentSchema = z.object({
  id: z.string().min(1),
  startedAt: IsoDateSchema,
  endedAt: NullableIsoDateSchema,
});

const BackupSessionSchema = z.object({
  id: z.string().min(1),
  subjectId: z.string().min(1),
  status: z.enum(["RUNNING", "PAUSED", "COMPLETED"]),
  source: z.enum(["TIMER", "MANUAL"]),
  startedAt: IsoDateSchema,
  endedAt: NullableIsoDateSchema,
  note: z.string().max(280).nullable().optional(),
  needsReview: z.boolean().optional().default(false),
  reviewedAt: NullableIsoDateSchema,
  snoozedUntil: NullableIsoDateSchema,
  createdAt: IsoDateSchema.optional(),
  segments: z.array(BackupSegmentSchema).default([]),
});

const BackupReportSchema = z.object({
  id: z.string().min(1),
  reportDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  status: z.enum(["SENDING", "SENT", "FAILED"]),
  totalMinutes: z.number().int().min(0),
  leisureMinutes: z.number().int().min(0).optional().default(0),
  neutralMinutes: z.number().int().min(0).optional().default(0),
  goalMinutes: z.number().int().min(1),
  goalMet: z.boolean(),
  streak: z.number().int().min(0),
  sevenDayAvgMinutes: z.number().int().min(0),
  comparisonMinutes: z.number().int(),
  suggestion: z.string(),
  subjectBreakdown: z.unknown(),
  aiStatus: z.enum(["SUCCESS", "FALLBACK", "SKIPPED"]).nullable().optional(),
  aiAdvice: z.unknown().nullable().optional(),
  aiModel: z.string().nullable().optional(),
  needsReview: z.boolean().optional().default(false),
  reviewNote: z.string().nullable().optional(),
  attemptCount: z.number().int().min(0).optional().default(0),
  lastAttemptAt: NullableIsoDateSchema,
  sentAt: NullableIsoDateSchema,
  resendId: z.string().nullable().optional(),
  error: z.string().nullable().optional(),
  createdAt: IsoDateSchema.optional(),
});

export const BackupPayloadSchema = z.object({
  version: z.literal(1),
  exportedAt: z.string().optional(),
  schema: z.literal("studylog").optional(),
  data: z.object({
    settings: BackupSettingsSchema,
    subjects: z.array(BackupSubjectSchema).default([]),
    sessions: z.array(BackupSessionSchema).default([]),
    dailyReports: z.array(BackupReportSchema).default([]),
  }),
});

export type BackupImportSummary = {
  ok: true;
  counts: {
    subjectsAdded: number;
    subjectsSkipped: number;
    sessionsAdded: number;
    sessionsSkipped: number;
    reportsAdded: number;
    reportsSkipped: number;
  };
};

export async function exportAllData() {
  const [settings, subjects, sessions, dailyReports] = await Promise.all([
    prisma.settings.findUnique({ where: { id: 1 } }),
    prisma.subject.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] }),
    prisma.session.findMany({
      orderBy: { startedAt: "asc" },
      include: { segments: { orderBy: { startedAt: "asc" } } },
    }),
    prisma.dailyReport.findMany({ orderBy: { reportDate: "asc" } }),
  ]);

  return {
    version: 1 as const,
    exportedAt: new Date().toISOString(),
    schema: "studylog" as const,
    data: {
      settings,
      subjects,
      sessions,
      dailyReports,
    },
  };
}

export async function importBackupData(raw: unknown): Promise<BackupImportSummary> {
  const parsed = BackupPayloadSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ApiError(400, "That file doesn't look like a valid Study Log backup.", "invalid_backup");
  }

  const { settings, subjects, sessions, dailyReports } = parsed.data.data;

  return prisma.$transaction(async (tx) => {
    const counts = {
      subjectsAdded: 0,
      subjectsSkipped: 0,
      sessionsAdded: 0,
      sessionsSkipped: 0,
      reportsAdded: 0,
      reportsSkipped: 0,
    };

    if (settings) {
      const existingSettings = await tx.settings.findUnique({ where: { id: 1 } });
      if (!existingSettings) {
        await tx.settings.create({
          data: {
            id: 1,
            dailyGoalMinutes: settings.dailyGoalMinutes,
            goalsAndInterests: settings.goalsAndInterests ?? null,
          },
        });
      } else if (!existingSettings.goalsAndInterests && settings.goalsAndInterests) {
        await tx.settings.update({
          where: { id: 1 },
          data: { goalsAndInterests: settings.goalsAndInterests },
        });
      }
    }

    const existingSubjects = await tx.subject.findMany();
    const byId = new Map(existingSubjects.map((s) => [s.id, s]));
    const byLowerName = new Map(existingSubjects.map((s) => [s.name.toLowerCase(), s]));
    const subjectIdMap = new Map<string, string>();

    for (const s of subjects) {
      const existing = byId.get(s.id) ?? byLowerName.get(s.name.toLowerCase());
      if (existing) {
        subjectIdMap.set(s.id, existing.id);
        counts.subjectsSkipped += 1;
        continue;
      }

      const created = await tx.subject.create({
        data: {
          id: s.id,
          name: s.name,
          color: s.color.toUpperCase(),
          kind: s.kind,
          sortOrder: s.sortOrder,
          archived: s.archived,
          ...(s.createdAt ? { createdAt: s.createdAt } : {}),
        },
      });
      byId.set(created.id, created);
      byLowerName.set(created.name.toLowerCase(), created);
      subjectIdMap.set(s.id, created.id);
      counts.subjectsAdded += 1;
    }

    const existingSessions = await tx.session.findMany({
      select: { id: true, status: true },
    });
    const existingSessionIds = new Set(existingSessions.map((s) => s.id));
    let hasActiveSession = existingSessions.some((s) => s.status !== "COMPLETED");

    for (const session of sessions) {
      const targetSubjectId = subjectIdMap.get(session.subjectId) ?? session.subjectId;
      if (
        existingSessionIds.has(session.id) ||
        !byId.has(targetSubjectId) ||
        (session.status !== "COMPLETED" && hasActiveSession)
      ) {
        counts.sessionsSkipped += 1;
        continue;
      }

      await tx.session.create({
        data: {
          id: session.id,
          subjectId: targetSubjectId,
          status: session.status,
          source: session.source,
          startedAt: session.startedAt,
          endedAt: session.endedAt,
          note: session.note ?? null,
          needsReview: session.needsReview,
          reviewedAt: session.reviewedAt,
          snoozedUntil: session.snoozedUntil,
          ...(session.createdAt ? { createdAt: session.createdAt } : {}),
          segments: {
            create: session.segments.map((seg) => ({
              id: seg.id,
              startedAt: seg.startedAt,
              endedAt: seg.endedAt,
            })),
          },
        },
      });
      existingSessionIds.add(session.id);
      if (session.status !== "COMPLETED") hasActiveSession = true;
      counts.sessionsAdded += 1;
    }

    const existingReports = await tx.dailyReport.findMany({
      select: { id: true, reportDate: true },
    });
    const existingReportIds = new Set(existingReports.map((r) => r.id));
    const existingReportDates = new Set(existingReports.map((r) => r.reportDate));

    for (const report of dailyReports) {
      if (existingReportIds.has(report.id) || existingReportDates.has(report.reportDate)) {
        counts.reportsSkipped += 1;
        continue;
      }

      await tx.dailyReport.create({
        data: {
          id: report.id,
          reportDate: report.reportDate,
          status: report.status,
          totalMinutes: report.totalMinutes,
          leisureMinutes: report.leisureMinutes,
          neutralMinutes: report.neutralMinutes,
          goalMinutes: report.goalMinutes,
          goalMet: report.goalMet,
          streak: report.streak,
          sevenDayAvgMinutes: report.sevenDayAvgMinutes,
          comparisonMinutes: report.comparisonMinutes,
          suggestion: report.suggestion,
          subjectBreakdown: (report.subjectBreakdown ?? []) as Prisma.InputJsonValue,
          aiStatus: report.aiStatus ?? null,
          aiAdvice:
            report.aiAdvice !== undefined && report.aiAdvice !== null
              ? (report.aiAdvice as Prisma.InputJsonValue)
              : Prisma.JsonNull,
          aiModel: report.aiModel ?? null,
          needsReview: report.needsReview,
          reviewNote: report.reviewNote ?? null,
          attemptCount: report.attemptCount,
          lastAttemptAt: report.lastAttemptAt,
          sentAt: report.sentAt,
          resendId: report.resendId ?? null,
          error: report.error ?? null,
          ...(report.createdAt ? { createdAt: report.createdAt } : {}),
        },
      });
      existingReportIds.add(report.id);
      existingReportDates.add(report.reportDate);
      counts.reportsAdded += 1;
    }

    return { ok: true, counts };
  });
}
