import { describe, expect, it } from "vitest";
import { BackupPayloadSchema } from "@/lib/backup-service";
import { checkDatabaseGuard } from "../../scripts/guard-db.mjs";

describe("checkDatabaseGuard", () => {
  it("aborts when DATABASE_URL or DIRECT_URL targets the production Neon host", () => {
    const result = checkDatabaseGuard({
      DATABASE_URL: "postgresql://user:pass@ep-lucky-lake-aw15z795-pooler.us-east-1.aws.neon.tech/neondb?schema=studylog",
      DIRECT_URL: "postgresql://user:pass@ep-lucky-lake-aw15z795.us-east-1.aws.neon.tech/neondb?schema=studylog",
    });
    expect(result.ok).toBe(false);
  });

  it("aborts on custom PRODUCTION_DB_HOST or VERCEL_ENV=production", () => {
    expect(
      checkDatabaseGuard({
        DATABASE_URL: "postgresql://u:p@custom-prod.example/db",
        PRODUCTION_DB_HOST: "custom-prod.example",
      }).ok,
    ).toBe(false);

    expect(
      checkDatabaseGuard({
        DATABASE_URL: "postgresql://u:p@ep-orange-fog-awyv20ee.us-east-1.aws.neon.tech/neondb",
        VERCEL_ENV: "production",
      }).ok,
    ).toBe(false);
  });

  it("allows the dev Neon branch", () => {
    const result = checkDatabaseGuard({
      DATABASE_URL: "postgresql://u:p@ep-orange-fog-awyv20ee-pooler.us-east-1.aws.neon.tech/neondb?schema=studylog",
      DIRECT_URL: "postgresql://u:p@ep-orange-fog-awyv20ee.us-east-1.aws.neon.tech/neondb?schema=studylog",
      PRODUCTION_DB_HOST: "ep-lucky-lake-aw15z795",
    });
    expect(result.ok).toBe(true);
  });
});

describe("BackupPayloadSchema", () => {
  it("accepts a version-1 snapshot including legacy reports without leisure/AI fields", () => {
    const parsed = BackupPayloadSchema.parse({
      version: 1,
      schema: "studylog",
      data: {
        settings: { dailyGoalMinutes: 300, goalsAndInterests: "Focus on Math" },
        subjects: [
          { id: "sub1", name: "Math", color: "#F5C451" },
          { id: "sub2", name: "Chess", color: "#A9B8D4", kind: "LEISURE" },
        ],
        sessions: [
          {
            id: "sess1",
            subjectId: "sub1",
            status: "COMPLETED",
            source: "TIMER",
            startedAt: "2026-12-18T10:00:00.000Z",
            endedAt: "2026-12-18T11:00:00.000Z",
            segments: [
              {
                id: "seg1",
                startedAt: "2026-12-18T10:00:00.000Z",
                endedAt: "2026-12-18T11:00:00.000Z",
              },
            ],
          },
        ],
        dailyReports: [
          {
            id: "rep1",
            reportDate: "2026-12-17",
            status: "SENT",
            totalMinutes: 300,
            goalMinutes: 300,
            goalMet: true,
            streak: 1,
            sevenDayAvgMinutes: 250,
            comparisonMinutes: 50,
            suggestion: "Good work.",
            subjectBreakdown: [],
          },
        ],
      },
    });

    expect(parsed.data.subjects[0].kind).toBe("STUDY");
    expect(parsed.data.subjects[1].kind).toBe("LEISURE");
    expect(parsed.data.dailyReports[0].leisureMinutes).toBe(0);
  });
});
