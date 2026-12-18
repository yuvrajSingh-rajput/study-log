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
  goalMinutes: 300,
  goalMet: true,
  streak: 4,
  sevenDayAvgMinutes: 280,
  comparisonMinutes: 30,
  suggestion:
    "Goal cleared by 10m — Reading led with 61% of the day, and you finished 30m above your 7-day average of 4h 40m.",
  subjectBreakdown: [
    { subjectId: "reading", name: "Reading", color: "#7FB3C8", ms: 190 * MIN, archived: false },
    { subjectId: "practice", name: "Practice", color: "#F5C451", ms: 120 * MIN, archived: true },
  ],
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
  it("renders the app-style dark HTML for a met goal day", () => {
    const email = buildReportEmail(BASE);

    expect(email.subject).toBe("Study Log · Fri 18 Dec — goal met (5h 10m)");
    expect(email.html.startsWith("<!DOCTYPE html>")).toBe(true);
    expect(email.html).toContain("Daily report · Friday 18 December");
    expect(email.html).toContain(">5h 10m</p>");
    expect(email.html).toContain("Goal reached · 10m past your 5h 00m target");
    expect(email.html).toContain("Goal met");
    expect(email.html).toContain("Goal 5h 00m");
    expect(email.html).toContain(">Streak<");
    expect(email.html).toContain(">4 <span");
    expect(email.html).toContain(">7-day average<");
    expect(email.html).toContain(">4h 40m</div>");
    expect(email.html).toContain(">vs average<");
    expect(email.html).toContain(">+30m</div>");
    expect(email.html).toContain(
      "This day landed 30m above your 7-day average of 4h 40m.",
    );
    expect(email.html).toContain("Reading");
    expect(email.html).toContain("3h 10m");
    expect(email.html).toContain("61%");
    expect(email.html).toContain("Practice");
    expect(email.html).toContain("2h");
    expect(email.html).toContain("39%");
    expect(email.html).toContain("Archived");
    expect(email.html).toContain("Goal cleared by 10m — Reading led with 61% of the day");
    expect(email.html).toContain('href="https://study.example/reports"');
    expect(email.html).toContain("Open Study Log");
    expect(email.html).toContain("#0f1626");
    expect(email.html).toContain("#18223a");
    expect(email.html).toContain("#f5c451");
    // Table-based layout with inline styles for email clients.
    expect(email.html).toContain('role="presentation"');
    expect(email.html).toContain('bgcolor="#0f1626"');
    // Unused template branches do not leak.
    expect(email.html).not.toContain("No time was logged on this day.");
    expect(email.html).not.toContain(REPORT_REVIEW_NOTE);
    clean(email.html);
    clean(email.text);
  });

  it("renders the plain-text alternative with the same facts", () => {
    const { text } = buildReportEmail(BASE);

    expect(text).toContain("STUDY LOG · DAILY REPORT");
    expect(text).toContain("Friday 18 December · Asia/Kolkata");
    expect(text).toContain("5h 10m logged");
    expect(text).toContain("Goal reached · 10m past your 5h 00m target");
    expect(text).toContain("Streak: 4 days");
    expect(text).toContain("7-day average: 4h 40m");
    expect(text).toContain("vs average: +30m");
    expect(text).toContain("This day landed 30m above your 7-day average of 4h 40m.");
    expect(text).toContain("WHERE THE TIME WENT");
    expect(text).toContain("- Reading: 3h 10m (61%)");
    expect(text).toContain("- Practice (archived): 2h (39%)");
    expect(text).toContain("ONE NOTE");
    expect(text).toContain(BASE.suggestion);
    expect(text).toContain("Open Study Log: https://study.example/reports");
    expect(text).not.toMatch(/<[a-z][\s\S]*>/i);
  });

  it("escapes dynamic text and rejects unsafe colours", () => {
    const email = buildReportEmail({
      ...BASE,
      suggestion: `<b>"quoted" & 'single'</b>`,
      subjectBreakdown: [
        {
          subjectId: "x",
          name: `<script>alert("x")</script>`,
          color: "red;background:url(javascript:alert(1))",
          ms: 60 * MIN,
          archived: false,
        },
      ],
      appUrl: 'https://study.example/"onmouseover="alert(1)',
    });

    expect(email.html).not.toContain("<script>alert");
    expect(email.html).not.toContain("<b>");
    expect(email.html).not.toContain("javascript:alert");
    expect(email.html).not.toContain('"onmouseover="');
    expect(email.html).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
    expect(email.html).toContain("&lt;b&gt;&quot;quoted&quot; &amp; &#39;single&#39;&lt;/b&gt;");
    expect(email.html).toContain("#94A1B8");
    expect(email.html).toContain(
      'href="https://study.example/&quot;onmouseover=&quot;alert(1)/reports"',
    );
    // Plain text carries the raw characters, which is correct there.
    expect(email.text).toContain(`<b>"quoted" & 'single'</b>`);
    expect(email.text).toContain(`<script>alert("x")</script>`);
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

  it("handles an empty day and omits the button when no app URL is known", () => {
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
    expect(email.html).toContain("No time was logged on this day.");
    expect(email.html).not.toContain("/reports");
    expect(email.html).not.toContain("Open Study Log");
    expect(email.text).toContain("No time was logged on this day.");
    expect(email.text).not.toContain("Open Study Log:");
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
        { subjectId: "reading", name: "Reading", color: "#7FB3C8", ms: 150 * MIN, archived: false },
      ],
    });

    expect(email.subject).toBe("Study Log · Fri 18 Dec — 2h 30m logged, 2h 30m short");
    expect(email.html).toContain("50% of your 5h 00m goal · 2h 30m to go");
    expect(email.html).toContain(">1 <span");
    expect(email.html).toContain(">day</span>");
    expect(email.html).toContain(">-50m</div>");
    expect(email.html).toContain("This day landed 50m below your 7-day average of 3h 20m.");
    expect(email.text).toContain("Streak: 1 day");
    expect(email.text).toContain("- Reading: 2h 30m (100%)");
    clean(email.html);
  });
});
