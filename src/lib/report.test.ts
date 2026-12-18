import { describe, expect, it } from "vitest";
import {
  buildReportSnapshot,
  comparisonLabel,
  comparisonSentence,
  idempotencyKeyForHourlyCheckIn,
  idempotencyKeyForReport,
  isReportRetryable,
  istHourOf,
  isWithinHourlyWindow,
  REPORT_REVIEW_NOTE,
  reportGoalCopy,
  reportProgressPercent,
  resolveReportDate,
  type ReportSubjectInput,
} from "@/lib/report";
import type { StatSession } from "@/lib/stats";

const MIN = 60_000;
const IST_OFFSET = 330 * MIN;

function utc(iso: string): number {
  return Date.parse(iso);
}

/** UTC ms for a wall-clock time on an Asia/Kolkata day. */
function ist(dayKey: string, time = "21:30"): number {
  const [year, month, day] = dayKey.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  return Date.UTC(year, month - 1, day, hour, minute) - IST_OFFSET;
}

function timed(
  id: string,
  subjectId: string,
  dayKey: string,
  start: string,
  durationMs: number,
  needsReview = false,
): StatSession {
  const startMs = ist(dayKey, start);
  return {
    id,
    subjectId,
    needsReview,
    segments: [{ startedAt: startMs, endedAt: startMs + durationMs }],
  };
}

const SUBJECTS: ReportSubjectInput[] = [
  { id: "reading", name: "Reading", color: "#7FB3C8", archived: false },
  { id: "physics", name: "Physics", color: "#F5C451", archived: false },
  { id: "alpha", name: "Alpha", color: "#A9B8D4", archived: true },
  { id: "beta", name: "Beta", color: "#B9A9C9", archived: false },
];

describe("resolveReportDate", () => {
  it("uses the IST calendar day for a run on or after 06:00 IST", () => {
    expect(resolveReportDate(utc("2026-12-18T16:00:00.000Z"))).toBe("2026-12-18"); // 21:30 IST
    expect(resolveReportDate(utc("2026-12-18T03:00:00.000Z"))).toBe("2026-12-18"); // 08:30 IST
    expect(resolveReportDate(utc("2026-12-18T18:29:59.000Z"))).toBe("2026-12-18"); // 23:59:59 IST
    expect(resolveReportDate(utc("2026-12-19T00:30:00.000Z"))).toBe("2026-12-19"); // 06:00 IST
  });

  it("attributes a run delayed past midnight (before 06:00 IST) to the previous day", () => {
    expect(resolveReportDate(utc("2026-12-18T18:30:00.000Z"))).toBe("2026-12-18"); // 00:00 IST
    expect(resolveReportDate(utc("2026-12-19T00:29:59.000Z"))).toBe("2026-12-18"); // 05:59:59 IST
    expect(resolveReportDate(utc("2026-12-31T19:00:00.000Z"))).toBe("2026-12-31"); // 00:30 IST on Jan 1
  });
});

describe("idempotencyKeyForReport", () => {
  it("is stable per report date", () => {
    expect(idempotencyKeyForReport("2026-12-18")).toBe("study-log-report-2026-12-18");
    expect(idempotencyKeyForReport("2026-12-18")).toBe(
      idempotencyKeyForReport("2026-12-18"),
    );
    expect(idempotencyKeyForReport("2026-12-19")).not.toBe(
      idempotencyKeyForReport("2026-12-18"),
    );
    expect(idempotencyKeyForReport("2026-12-18", 1)).toBe("study-log-report-2026-12-18-attempt-1");
    expect(idempotencyKeyForReport("2026-12-18", 2)).toBe("study-log-report-2026-12-18-attempt-2");
    expect(idempotencyKeyForHourlyCheckIn("2026-12-18", 8)).toBe("study-log-hourly-2026-12-18-08");
    expect(idempotencyKeyForHourlyCheckIn("2026-12-18", 22)).toBe("study-log-hourly-2026-12-18-22");
  });
});

describe("hourly waking window", () => {
  it("matches 08:00–22:59 IST and excludes sleeping hours", () => {
    expect(istHourOf(ist("2026-12-18", "07:59"))).toBe(7);
    expect(isWithinHourlyWindow(ist("2026-12-18", "07:59"))).toBe(false);
    expect(isWithinHourlyWindow(ist("2026-12-18", "08:00"))).toBe(true);
    expect(isWithinHourlyWindow(ist("2026-12-18", "22:30"))).toBe(true);
    expect(isWithinHourlyWindow(ist("2026-12-18", "23:00"))).toBe(false);
    expect(isWithinHourlyWindow(ist("2026-12-18", "02:00"))).toBe(false);
  });
});

describe("isReportRetryable", () => {
  const now = utc("2026-12-18T16:00:00.000Z");
  const stale = 10 * MIN;

  it("allows failed reports and never sent ones", () => {
    expect(isReportRetryable("FAILED", now, now, stale)).toBe(true);
    expect(isReportRetryable("FAILED", now - 1000, now, stale)).toBe(true);
    expect(isReportRetryable("FAILED", null, now, stale)).toBe(true);
    expect(isReportRetryable("SENT", now, now, stale)).toBe(false);
    expect(isReportRetryable("SENT", null, now, stale)).toBe(false);
  });

  it("allows a SENDING claim only once it is missing a time or stale", () => {
    expect(isReportRetryable("SENDING", null, now, stale)).toBe(true);
    expect(isReportRetryable("SENDING", now - 1_000, now, stale)).toBe(false);
    expect(isReportRetryable("SENDING", now - stale + 1, now, stale)).toBe(false);
    expect(isReportRetryable("SENDING", now - stale, now, stale)).toBe(true);
    expect(isReportRetryable("SENDING", now - stale - 1, now, stale)).toBe(true);
    // A claim timestamp in the future (clock skew) is not stale.
    expect(isReportRetryable("SENDING", now + 5 * MIN, now, stale)).toBe(false);
  });

  it("honours a custom stale window", () => {
    expect(isReportRetryable("SENDING", now - 2 * MIN, now, 60_000)).toBe(true);
    expect(isReportRetryable("SENDING", now - 30_000, now, 60_000)).toBe(false);
  });
});

describe("reportGoalCopy", () => {
  it("matches the dashboard wording for met, exact and unmet goals", () => {
    expect(reportGoalCopy(310, 300)).toBe("Goal reached · 10m past your 5h 00m target");
    expect(reportGoalCopy(300, 300)).toBe("Goal reached · right on your 5h 00m target");
    expect(reportGoalCopy(65, 45)).toBe("Goal reached · 20m past your 45m target");
    expect(reportGoalCopy(150, 300)).toBe("50% of your 5h 00m goal · 2h 30m to go");
    expect(reportGoalCopy(299, 300)).toBe("99% of your 5h 00m goal · 1m to go");
    expect(reportGoalCopy(0, 300)).toBe("0% of your 5h 00m goal · 5h 00m to go");
  });
});

describe("reportProgressPercent", () => {
  it("rounds and clamps to 0–100", () => {
    expect(reportProgressPercent(0, 300)).toBe(0);
    expect(reportProgressPercent(150, 300)).toBe(50);
    expect(reportProgressPercent(299, 300)).toBe(100);
    expect(reportProgressPercent(310, 300)).toBe(100);
    expect(reportProgressPercent(100, 0)).toBe(0);
    expect(reportProgressPercent(-5, 300)).toBe(0);
  });
});

describe("comparisonLabel", () => {
  it("formats signed differences from the average", () => {
    expect(comparisonLabel(0)).toBe("0m");
    expect(comparisonLabel(-0.2)).toBe("0m");
    expect(comparisonLabel(24)).toBe("+24m");
    expect(comparisonLabel(60)).toBe("+1h 00m");
    expect(comparisonLabel(-70)).toBe("-1h 10m");
    expect(comparisonLabel(-1)).toBe("-1m");
  });
});

describe("comparisonSentence", () => {
  it("writes a factual above/below/even sentence", () => {
    expect(comparisonSentence(24, 280)).toBe(
      "This day landed 24m above your 7-day average of 4h 40m.",
    );
    expect(comparisonSentence(-70, 360)).toBe(
      "This day landed 1h 10m below your 7-day average of 6h 00m.",
    );
    expect(comparisonSentence(0, 300)).toBe(
      "This day landed right on your 7-day average of 5h 00m.",
    );
  });
});

describe("buildReportSnapshot", () => {
  it("builds totals, streak, 7-day average, split and suggestion for a goal day", () => {
    const sessions: StatSession[] = [
      timed("d12", "physics", "2026-12-12", "10:00", 300 * MIN),
      timed("d14", "physics", "2026-12-14", "10:00", 300 * MIN),
      timed("d16", "physics", "2026-12-16", "10:00", 300 * MIN),
      timed("d17", "physics", "2026-12-17", "10:00", 300 * MIN),
      timed("d18-reading", "reading", "2026-12-18", "10:00", 190 * MIN),
      timed("d18-physics", "physics", "2026-12-18", "14:00", 120 * MIN),
    ];

    const snapshot = buildReportSnapshot({
      nowMs: ist("2026-12-18"),
      reportDate: "2026-12-18",
      goalMinutes: 300,
      subjects: SUBJECTS,
      sessions,
    });

    expect(snapshot.reportDate).toBe("2026-12-18");
    expect(snapshot.totalMinutes).toBe(310);
    expect(snapshot.goalMinutes).toBe(300);
    expect(snapshot.goalMet).toBe(true);
    // Days 12–18 sum to 1510 minutes; 1510 / 7 = 215.71 → 216.
    expect(snapshot.sevenDayAvgMinutes).toBe(216);
    expect(snapshot.comparisonMinutes).toBe(310 - 216);
    // Day 18, 17 and 16 met the goal; day 15 was empty.
    expect(snapshot.streak).toBe(3);
    expect(snapshot.subjectBreakdown).toEqual([
      {
        subjectId: "reading",
        name: "Reading",
        color: "#7FB3C8",
        kind: "STUDY",
        ms: 190 * MIN,
        archived: false,
      },
      {
        subjectId: "physics",
        name: "Physics",
        color: "#F5C451",
        kind: "STUDY",
        ms: 120 * MIN,
        archived: false,
      },
    ]);
    expect(snapshot.needsReview).toBe(false);
    expect(snapshot.reviewNote).toBeNull();
    expect(snapshot.suggestion).toBe(
      "Goal cleared by 10m — Reading led with 61% of the day, and you finished 1h 34m above your 7-day average of 3h 36m.",
    );
  });

  it("keeps the streak alive through yesterday and writes the shortfall note", () => {
    const sessions: StatSession[] = [
      timed("d16", "reading", "2026-12-16", "10:00", 300 * MIN),
      timed("d17", "reading", "2026-12-17", "10:00", 300 * MIN),
      timed("d18", "reading", "2026-12-18", "09:00", 100 * MIN),
    ];

    const snapshot = buildReportSnapshot({
      nowMs: ist("2026-12-18"),
      reportDate: "2026-12-18",
      goalMinutes: 300,
      subjects: SUBJECTS,
      sessions,
    });

    expect(snapshot.totalMinutes).toBe(100);
    expect(snapshot.goalMet).toBe(false);
    // 700 minutes across 7 days → exactly 100.
    expect(snapshot.sevenDayAvgMinutes).toBe(100);
    expect(snapshot.comparisonMinutes).toBe(0);
    expect(snapshot.streak).toBe(2);
    expect(snapshot.suggestion).toBe(
      "You finished 3h 20m short of your 5h 00m goal; one 3h 20m session would have closed it, and Reading took 100% of the time you did log.",
    );
  });

  it("writes the zero-day note and exact-target copy when a goal is met on the dot", () => {
    const empty = buildReportSnapshot({
      nowMs: ist("2026-12-20"),
      reportDate: "2026-12-20",
      goalMinutes: 300,
      subjects: SUBJECTS,
      sessions: [],
    });

    expect(empty.totalMinutes).toBe(0);
    expect(empty.goalMet).toBe(false);
    expect(empty.streak).toBe(0);
    expect(empty.sevenDayAvgMinutes).toBe(0);
    expect(empty.comparisonMinutes).toBe(0);
    expect(empty.subjectBreakdown).toEqual([]);
    expect(empty.suggestion).toBe(
      "Nothing was logged on this day — one 30-minute session covers 10% of a 5h 00m goal.",
    );

    const exact = buildReportSnapshot({
      nowMs: ist("2026-12-20"),
      reportDate: "2026-12-20",
      goalMinutes: 300,
      subjects: SUBJECTS,
      sessions: [timed("exact", "reading", "2026-12-20", "10:00", 300 * MIN)],
    });

    expect(exact.totalMinutes).toBe(300);
    expect(exact.goalMet).toBe(true);
    expect(exact.streak).toBe(1);
    // 300 minutes across 7 days → 42.86 → 43; 300 − 43 = 257 → 4h 17m.
    expect(exact.sevenDayAvgMinutes).toBe(43);
    expect(exact.comparisonMinutes).toBe(257);
    expect(exact.suggestion).toBe(
      "Goal met right on target — Reading led with 100% of the day, and you finished 4h 17m above your 7-day average of 43m.",
    );
  });

  it("caps an unconfirmed long session at three hours and flags review only for days it touches", () => {
    const now = utc("2026-12-19T03:00:00.000Z"); // 08:30 IST on the 19th
    const sessions: StatSession[] = [
      // 21:00 IST on the 18th, still open and unconfirmed: first 3h land on the 18th.
      {
        id: "forgotten",
        subjectId: "physics",
        needsReview: true,
        segments: [{ startedAt: utc("2026-12-18T15:30:00.000Z"), endedAt: null }],
      },
      // Unconfirmed but on an earlier day.
      timed("yesterday", "reading", "2026-12-17", "10:00", 45 * MIN, true),
    ];

    const day18 = buildReportSnapshot({
      nowMs: now,
      reportDate: "2026-12-18",
      goalMinutes: 300,
      subjects: SUBJECTS,
      sessions,
    });

    expect(day18.totalMinutes).toBe(180);
    expect(day18.goalMet).toBe(false);
    expect(day18.streak).toBe(0);
    expect(day18.needsReview).toBe(true);
    expect(day18.reviewNote).toBe(REPORT_REVIEW_NOTE);
    // 180 minutes on day 18 + 45 on day 17 = 225 across 7 days → 32.14 → 32.
    expect(day18.sevenDayAvgMinutes).toBe(32);
    expect(day18.subjectBreakdown).toHaveLength(1);
    expect(day18.suggestion).toBe(
      "You finished 2h 00m short of your 5h 00m goal; one 2h 00m session would have closed it, and Physics took 100% of the time you did log.",
    );

    const day19 = buildReportSnapshot({
      nowMs: now,
      reportDate: "2026-12-19",
      goalMinutes: 300,
      subjects: SUBJECTS,
      sessions,
    });
    // The capped three hours all fell before IST midnight, so the 19th is untouched.
    expect(day19.totalMinutes).toBe(0);
    expect(day19.needsReview).toBe(false);
    expect(day19.reviewNote).toBeNull();
  });

  it("does not cap a confirmed long session", () => {
    const snapshot = buildReportSnapshot({
      nowMs: ist("2026-12-18"),
      reportDate: "2026-12-18",
      goalMinutes: 300,
      subjects: SUBJECTS,
      sessions: [timed("long", "reading", "2026-12-18", "09:00", 4 * 60 * MIN)],
    });

    expect(snapshot.totalMinutes).toBe(240);
    expect(snapshot.goalMet).toBe(false);
    expect(snapshot.needsReview).toBe(false);
  });

  it("splits a midnight-crossing session across both IST days", () => {
    const start = ist("2026-12-18", "23:00");
    const session: StatSession = {
      id: "late",
      subjectId: "reading",
      needsReview: false,
      segments: [{ startedAt: start, endedAt: start + 120 * MIN }],
    };

    const day18 = buildReportSnapshot({
      nowMs: ist("2026-12-19", "01:30"),
      reportDate: "2026-12-18",
      goalMinutes: 300,
      subjects: SUBJECTS,
      sessions: [session],
    });
    const day19 = buildReportSnapshot({
      nowMs: ist("2026-12-19", "01:30"),
      reportDate: "2026-12-19",
      goalMinutes: 300,
      subjects: SUBJECTS,
      sessions: [session],
    });

    expect(day18.totalMinutes).toBe(60);
    expect(day18.subjectBreakdown[0]).toMatchObject({ subjectId: "reading", ms: 60 * MIN });
    expect(day19.totalMinutes).toBe(60);
    expect(day19.subjectBreakdown[0]).toMatchObject({ subjectId: "reading", ms: 60 * MIN });
  });

  it("floors partial minutes, compares the exact goal, and rounds the 7-day average", () => {
    const seconds = 1000;
    const snapshot = buildReportSnapshot({
      nowMs: ist("2026-12-18"),
      reportDate: "2026-12-18",
      goalMinutes: 300,
      subjects: SUBJECTS,
      // 299m 45s of study: one minute short of the goal, and floored to 299.
      sessions: [timed("almost", "reading", "2026-12-18", "10:00", 299 * MIN + 45 * seconds)],
    });

    expect(snapshot.totalMinutes).toBe(299);
    expect(snapshot.goalMet).toBe(false);
    expect(snapshot.comparisonMinutes).toBe(299 - snapshot.sevenDayAvgMinutes);

    const half = buildReportSnapshot({
      nowMs: ist("2026-12-18"),
      reportDate: "2026-12-18",
      goalMinutes: 300,
      subjects: SUBJECTS,
      // 45m30s over 7 days = 6.5 minutes per day → rounds up to 7.
      sessions: [timed("half", "reading", "2026-12-18", "10:00", 45 * MIN + 30 * seconds)],
    });
    expect(half.totalMinutes).toBe(45);
    expect(half.sevenDayAvgMinutes).toBe(7);
    expect(half.comparisonMinutes).toBe(38);

    const empty = buildReportSnapshot({
      nowMs: ist("2026-12-18"),
      reportDate: "2026-12-18",
      goalMinutes: 300,
      subjects: SUBJECTS,
      sessions: [],
    });
    expect(empty.sevenDayAvgMinutes).toBe(0);
  });

  it("sorts tied subjects by name, keeps archived subjects, and falls back for removed ones", () => {
    const snapshot = buildReportSnapshot({
      nowMs: ist("2026-12-21"),
      reportDate: "2026-12-21",
      goalMinutes: 300,
      subjects: SUBJECTS,
      sessions: [
        timed("a", "beta", "2026-12-21", "09:00", 100 * MIN),
        timed("b", "alpha", "2026-12-21", "11:00", 100 * MIN),
        timed("c", "ghost", "2026-12-21", "13:00", 100 * MIN),
      ],
    });

    expect(snapshot.totalMinutes).toBe(300);
    expect(snapshot.goalMet).toBe(true);
    expect(snapshot.subjectBreakdown).toEqual([
      {
        subjectId: "alpha",
        name: "Alpha",
        color: "#A9B8D4",
        kind: "STUDY",
        ms: 100 * MIN,
        archived: true,
      },
      {
        subjectId: "beta",
        name: "Beta",
        color: "#B9A9C9",
        kind: "STUDY",
        ms: 100 * MIN,
        archived: false,
      },
      {
        subjectId: "ghost",
        name: "Removed subject",
        color: "#94A1B8",
        kind: "STUDY",
        ms: 100 * MIN,
        archived: false,
      },
    ]);
    expect(snapshot.suggestion).toMatch(/^Goal met right on target — Alpha led with 33% of the day/);
  });

  it("tracks LEISURE and NEUTRAL separately without counting them toward STUDY goal or streak", () => {
    const subjects: ReportSubjectInput[] = [
      { id: "dsa", name: "DSA", color: "#F5C451", kind: "STUDY", archived: false },
      { id: "chess", name: "Chess", color: "#A9B8D4", kind: "LEISURE", archived: false },
      { id: "lunch", name: "Lunch", color: "#9CB8A8", kind: "NEUTRAL", archived: false },
    ];
    const sessions: StatSession[] = [
      { ...timed("s1", "dsa", "2026-12-18", "09:00", 180 * MIN), kind: "STUDY" },
      { ...timed("s2", "chess", "2026-12-18", "14:00", 150 * MIN), kind: "LEISURE" },
      { ...timed("s3", "lunch", "2026-12-18", "13:00", 30 * MIN), kind: "NEUTRAL" },
    ];

    const snapshot = buildReportSnapshot({
      nowMs: ist("2026-12-18"),
      reportDate: "2026-12-18",
      goalMinutes: 300,
      subjects,
      sessions,
    });

    expect(snapshot.totalMinutes).toBe(180);
    expect(snapshot.leisureMinutes).toBe(150);
    expect(snapshot.neutralMinutes).toBe(30);
    expect(snapshot.goalMet).toBe(false);
    expect(snapshot.streak).toBe(0);
    expect(snapshot.subjectBreakdown.map((line) => [line.name, line.kind])).toEqual([
      ["DSA", "STUDY"],
      ["Chess", "LEISURE"],
      ["Lunch", "NEUTRAL"],
    ]);
  });
});
