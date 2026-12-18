import { describe, expect, it } from "vitest";
import { REPORT_REVIEW_NOTE } from "@/lib/report";
import {
  buildReportEmail,
  escapeHtml,
  reportEmailSubject,
  type ReportEmailData,
} from "@/lib/report-email";

const MIN = 60_000;

const BASE: ReportEmailData = {
  reportDate: "2026-12-18",
  totalMinutes: 310,
  leisureMinutes: 0,
  goalMinutes: 300,
  goalMet: true,
  streak: 4,
  sevenDayAvgMinutes: 280,
  comparisonMinutes: 30,
  suggestion:
    "Goal cleared by 10m — Reading led with 61% of the day, and you finished 30m above your 7-day average of 4h 40m.",
  subjectBreakdown: [
    { subjectId: "reading", name: "Reading", color: "#7FB3C8", kind: "STUDY", ms: 190 * MIN, archived: false },
    { subjectId: "practice", name: "Practice", color: "#F5C451", kind: "STUDY", ms: 120 * MIN, archived: true },
  ],
  aiAdvice: null,
  needsReview: false,
  reviewNote: null,
  appUrl: "https://study.example",
};

function clean(markup: string): void {
  expect(markup).not.toContain("undefined");
  expect(markup).not.toContain("NaN");
  expect(markup).not.toContain("[object Object]");
}

describe("escapeHtml", () => {
  it("escapes the five markup characters", () => {
    expect(escapeHtml(`<a href="x" title='y'>&</a>`)).toBe(
      "&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;",
    );
  });
});

describe("reportEmailSubject", () => {
  it("summarises goal met, shortfall and empty days", () => {
    expect(reportEmailSubject(BASE)).toBe("Study Log · Fri 18 Dec — goal met (5h 10m)");
    expect(
      reportEmailSubject({ ...BASE, totalMinutes: 150, goalMet: false }),
    ).toBe("Study Log · Fri 18 Dec — 2h 30m logged, 2h 30m short");
    expect(
      reportEmailSubject({ ...BASE, totalMinutes: 0, goalMet: false }),
    ).toBe("Study Log · Fri 18 Dec — nothing logged (5h 00m goal)");
  });
});

describe("buildReportEmail", () => {
  it("renders a concise dark summary HTML pointing to the PDF attachment and report page", () => {
    const email = buildReportEmail({ ...BASE, leisureMinutes: 45 });

    expect(email.subject).toBe("Study Log · Fri 18 Dec — goal met (5h 10m)");
    expect(email.html.startsWith("<!DOCTYPE html>")).toBe(true);
    expect(email.html).toContain("Summary · Friday 18 December");
    expect(email.html).toContain(">5h 10m</p>");
    expect(email.html).toContain("Goal reached · 10m past your 5h 00m target");
    expect(email.html).toContain("Leisure logged separately: 45m");
    expect(email.html).toContain(">Streak<");
    expect(email.html).toContain(">4 <span");
    expect(email.html).toContain(">7-day average<");
    expect(email.html).toContain(">4h 40m</div>");
    expect(email.html).toContain(">vs average<");
    expect(email.html).toContain(">+30m</div>");
    expect(email.html).toContain(
      "This day landed 30m above your 7-day average of 4h 40m.",
    );
    expect(email.html).toContain("Goal cleared by 10m — Reading led with 61% of the day");
    expect(email.html).toContain("study-log-report-2026-12-18.pdf");
    expect(email.html).toContain('href="https://study.example/reports/2026-12-18"');
    expect(email.html).toContain("View report &amp; PDF");
    expect(email.html).toContain("#0f1626");
    expect(email.html).toContain("#18223a");
    expect(email.html).toContain("#f5c451");
    expect(email.html).toContain('role="presentation"');
    expect(email.html).toContain('bgcolor="#0f1626"');
    expect(email.html).not.toContain(REPORT_REVIEW_NOTE);
    clean(email.html);
    clean(email.text);
  });

  it("uses AI Coach headline and gap analysis when available", () => {
    const email = buildReportEmail({
      ...BASE,
      aiAdvice: {
        headline: "Protect the morning block and trim late evening chess.",
        gap_analysis: "You fell 1h short after 55m of leisure shifted into study hours.",
        wasted_time_view: "Thirty minutes of chess is fair rest.",
        do_instead: [{ action: "Start DSA earlier", why: "Peak morning energy", minutes: 45 }],
        tomorrow_plan: [{ block: "08:00–08:45", subject: "DSA", minutes: 45 }],
      },
    });

    expect(email.html).toContain("Coach&#39;s note");
    expect(email.html).toContain("Protect the morning block and trim late evening chess.");
    expect(email.text).toContain("COACH'S NOTE");
    expect(email.text).toContain("Protect the morning block and trim late evening chess.");
    expect(email.text).toContain("Attached: study-log-report-2026-12-18.pdf");
  });

  it("renders the plain-text alternative with the same facts", () => {
    const { text } = buildReportEmail(BASE);

    expect(text).toContain("STUDY LOG · DAILY SUMMARY");
    expect(text).toContain("Friday 18 December · Asia/Kolkata");
    expect(text).toContain("Study: 5h 10m");
    expect(text).toContain("Goal reached · 10m past your 5h 00m target");
    expect(text).toContain("Streak: 4 days");
    expect(text).toContain("7-day average: 4h 40m");
    expect(text).toContain("vs average: +30m");
    expect(text).toContain("This day landed 30m above your 7-day average of 4h 40m.");
    expect(text).toContain("ONE NOTE");
    expect(text).toContain(BASE.suggestion);
    expect(text).toContain("Attached: study-log-report-2026-12-18.pdf");
    expect(text).toContain("Open report: https://study.example/reports/2026-12-18");
    expect(text).not.toMatch(/<[a-z][\s\S]*>/i);
  });

  it("escapes dynamic text cleanly", () => {
    const email = buildReportEmail({
      ...BASE,
      suggestion: `<b>"quoted" & 'single'</b>`,
      appUrl: 'https://study.example/"onmouseover="alert(1)',
    });

    expect(email.html).not.toContain("<b>");
    expect(email.html).not.toContain('"onmouseover="');
    expect(email.html).toContain("&lt;b&gt;&quot;quoted&quot; &amp; &#39;single&#39;&lt;/b&gt;");
    expect(email.html).toContain(
      'href="https://study.example/&quot;onmouseover=&quot;alert(1)/reports/2026-12-18"',
    );
    expect(email.text).toContain(`<b>"quoted" & 'single'</b>`);
  });

  it("includes the review note only when the day needs review", () => {
    const flagged = buildReportEmail({
      ...BASE,
      needsReview: true,
      reviewNote: REPORT_REVIEW_NOTE,
    });
    expect(flagged.html).toContain(REPORT_REVIEW_NOTE);
    expect(flagged.text).toContain(REPORT_REVIEW_NOTE);

    const unflagged = buildReportEmail(BASE);
    expect(unflagged.html).not.toContain(REPORT_REVIEW_NOTE);
    expect(unflagged.text).not.toContain(REPORT_REVIEW_NOTE);
  });

  it("handles an empty day and omits the CTA when no app URL is known", () => {
    const email = buildReportEmail({
      ...BASE,
      totalMinutes: 0,
      goalMet: false,
      streak: 0,
      sevenDayAvgMinutes: 0,
      comparisonMinutes: 0,
      suggestion:
        "Nothing was logged on this day — one 30-minute session covers 10% of a 5h 00m goal.",
      subjectBreakdown: [],
      appUrl: null,
    });

    expect(email.subject).toBe("Study Log · Fri 18 Dec — nothing logged (5h 00m goal)");
    expect(email.html).toContain("0% of your 5h 00m goal · 5h 00m to go");
    expect(email.html).not.toContain("/reports/");
    expect(email.html).not.toContain("View report &amp; PDF");
    expect(email.text).not.toContain("Open report:");
    expect(email.html).toContain(">0 <span");
    expect(email.html).toContain(">days</span>");
    clean(email.html);
    clean(email.text);
  });

  it("renders a shortfall day with a single day streak", () => {
    const email = buildReportEmail({
      ...BASE,
      totalMinutes: 150,
      goalMet: false,
      streak: 1,
      sevenDayAvgMinutes: 200,
      comparisonMinutes: -50,
      suggestion:
        "You finished 2h 30m short of your 5h 00m goal; one 2h 30m session would have closed it, and Reading took 100% of the time you did log.",
      subjectBreakdown: [
        { subjectId: "reading", name: "Reading", color: "#7FB3C8", kind: "STUDY", ms: 150 * MIN, archived: false },
      ],
    });

    expect(email.subject).toBe("Study Log · Fri 18 Dec — 2h 30m logged, 2h 30m short");
    expect(email.html).toContain("50% of your 5h 00m goal · 2h 30m to go");
    expect(email.html).toContain(">1 <span");
    expect(email.html).toContain(">day</span>");
    expect(email.html).toContain(">-50m</div>");
    expect(email.html).toContain("This day landed 50m below your 7-day average of 3h 20m.");
    expect(email.text).toContain("Streak: 1 day");
    clean(email.html);
  });

  it("formats hourly check-ins with live dashboard link and hourly attachment filename", () => {
    const hourly = buildReportEmail({
      ...BASE,
      totalMinutes: 120,
      goalMet: false,
      hourlyLabel: "02:00 PM IST",
      attachmentFilename: "study-log-hourly-2026-12-18-14.pdf",
    });

    expect(hourly.subject).toBe("Study Log · Fri 18 Dec (02:00 PM IST) — 2h 00m logged today");
    expect(hourly.html).toContain("Hourly check-in · 02:00 PM IST");
    expect(hourly.html).toContain("So far today · Friday 18 December · 02:00 PM IST");
    expect(hourly.html).toContain("study-log-hourly-2026-12-18-14.pdf");
    expect(hourly.html).toContain('href="https://study.example/dashboard"');
    expect(hourly.html).toContain("Open live dashboard");
    expect(hourly.text).toContain("STUDY LOG · HOURLY CHECK-IN (02:00 PM IST)");
    expect(hourly.text).toContain("Attached: study-log-hourly-2026-12-18-14.pdf");
    expect(hourly.text).toContain("Open dashboard: https://study.example/dashboard");
    clean(hourly.html);
    clean(hourly.text);
  });
});
