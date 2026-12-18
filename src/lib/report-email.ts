import { formatDayKey, formatDayKeyLong } from "@/lib/date";
import { formatGoal } from "@/lib/format";
import {
  comparisonLabel,
  comparisonSentence,
  REPORT_TIME_LABEL,
  reportGoalCopy,
  reportProgressPercent,
} from "@/lib/report";
import type { AiCoachAdvice, ReportSubjectLine } from "@/lib/report-types";

export type ReportEmailData = {
  reportDate: string;
  totalMinutes: number;
  leisureMinutes?: number;
  goalMinutes: number;
  goalMet: boolean;
  streak: number;
  sevenDayAvgMinutes: number;
  comparisonMinutes: number;
  suggestion: string;
  subjectBreakdown: ReportSubjectLine[];
  aiAdvice?: AiCoachAdvice | null;
  needsReview: boolean;
  reviewNote: string | null;
  /** Present on hourly check-ins (e.g. "02:00 PM IST"); omitted on nightly reports. */
  hourlyLabel?: string | null;
  attachmentFilename?: string;
  appUrl: string | null;
};

export type BuiltReportEmail = {
  subject: string;
  html: string;
  text: string;
};

const COLOR = {
  bg: "#0f1626",
  sheet: "#18223a",
  raised: "#121b2e",
  border: "#2a3654",
  ink: "#e8edf7",
  muted: "#94a1b8",
  faint: "#6d7a91",
  accent: "#f5c451",
  accentInk: "#1b1607",
  leisure: "#7e8aa2",
} as const;

const DISPLAY = "'Bricolage Grotesque', Georgia, 'Times New Roman', serif";
const SANS = "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function reportEmailSubject(
  report: Pick<
    ReportEmailData,
    "reportDate" | "totalMinutes" | "goalMinutes" | "goalMet" | "hourlyLabel"
  >,
): string {
  const date = formatDayKey(report.reportDate);
  const goal = Math.max(1, Math.round(report.goalMinutes));

  if (report.hourlyLabel) {
    if (report.goalMet) {
      return `Study Log · ${date} (${report.hourlyLabel}) — goal met (${formatGoal(report.totalMinutes)})`;
    }
    if (report.totalMinutes > 0) {
      return `Study Log · ${date} (${report.hourlyLabel}) — ${formatGoal(report.totalMinutes)} logged today`;
    }
    return `Study Log · ${date} (${report.hourlyLabel}) — update`;
  }

  if (report.goalMet) {
    return `Study Log · ${date} — goal met (${formatGoal(report.totalMinutes)})`;
  }
  if (report.totalMinutes > 0) {
    return `Study Log · ${date} — ${formatGoal(report.totalMinutes)} logged, ${formatGoal(goal - report.totalMinutes)} short`;
  }
  return `Study Log · ${date} — nothing logged (${formatGoal(goal)} goal)`;
}

function barHtml(pct: number, fill: string, height: number): string {
  const cell = (width: number, color: string) =>
    `<td width="${width}%" height="${height}" style="width:${width}%;height:${height}px;background-color:${color};border-radius:999px;font-size:0;line-height:0;">&nbsp;</td>`;
  const clamped = Math.max(0, Math.min(100, Math.round(pct)));
  const cells =
    clamped <= 0
      ? cell(100, COLOR.raised)
      : clamped >= 100
        ? cell(100, fill)
        : `${cell(clamped, fill)}${cell(100 - clamped, COLOR.raised)}`;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;"><tr>${cells}</tr></table>`;
}

function statCell(args: {
  label: string;
  value: string;
  suffix?: string;
  valueColor?: string;
  first?: boolean;
}): string {
  const padding = args.first ? "14px 12px 14px 0" : "14px 12px";
  const rule = args.first ? "" : `border-left:1px solid ${COLOR.border};`;
  const suffix = args.suffix
    ? ` <span style="font-family:${SANS};font-size:12px;font-weight:400;letter-spacing:0;color:${COLOR.faint};">${escapeHtml(args.suffix)}</span>`
    : "";
  return `<td class="email-stat" width="33.33%" valign="top" style="${padding};${rule}border-top:1px solid ${COLOR.border};border-bottom:1px solid ${COLOR.border};">
    <div style="font-family:${SANS};font-size:10px;line-height:14px;letter-spacing:0.14em;text-transform:uppercase;color:${COLOR.faint};">${escapeHtml(args.label)}</div>
    <div style="margin-top:7px;font-family:${DISPLAY};font-size:24px;line-height:1;font-weight:600;letter-spacing:-0.02em;color:${args.valueColor ?? COLOR.ink};font-variant-numeric:tabular-nums;">${escapeHtml(args.value)}${suffix}</div>
  </td>`;
}

function buildHtml(report: ReportEmailData): string {
  const { reportDate, totalMinutes, goalMinutes, goalMet } = report;
  const leisureMinutes = report.leisureMinutes ?? 0;
  const dateLong = formatDayKeyLong(reportDate);
  const dateShort = formatDayKey(reportDate);
  const goalCopy = reportGoalCopy(totalMinutes, goalMinutes);
  const pct = reportProgressPercent(totalMinutes, goalMinutes);
  const cmp = Math.round(report.comparisonMinutes);
  const cmpColor = cmp > 0 ? COLOR.accent : cmp < 0 ? COLOR.ink : COLOR.muted;
  const preheader = `${formatGoal(totalMinutes)} studied on ${dateShort} — ${goalCopy}. Full PDF report attached.`;
  const subject = reportEmailSubject(report);
  const isHourly = Boolean(report.hourlyLabel);
  const attachmentName =
    report.attachmentFilename ?? `study-log-report-${reportDate}.pdf`;
  const ctaUrl = report.appUrl
    ? `${report.appUrl.replace(/\/+$/, "")}${isHourly ? "/dashboard" : `/reports/${encodeURIComponent(reportDate)}`}`
    : null;
  const ctaLabel = isHourly ? "Open live dashboard" : "View report & PDF";
  const topMeta = isHourly
    ? `Hourly check-in · ${report.hourlyLabel}`
    : `Daily report · ${REPORT_TIME_LABEL}`;
  const cardEyebrow = isHourly
    ? `So far today · ${dateLong} · ${report.hourlyLabel}`
    : `Summary · ${dateLong}`;

  const noteTitle = report.aiAdvice ? "Coach's note" : "One note";
  const noteText = report.aiAdvice ? report.aiAdvice.headline : report.suggestion;
  const noteSubtext = report.aiAdvice ? report.aiAdvice.gap_analysis : null;

  const ctaRow = ctaUrl
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top:24px;">
        <tr>
          <td style="border-radius:999px;background-color:${COLOR.accent};">
            <a href="${escapeHtml(ctaUrl)}" style="display:inline-block;padding:12px 22px;font-family:${SANS};font-size:13px;font-weight:600;line-height:1;color:${COLOR.accentInk};text-decoration:none;border-radius:999px;">${escapeHtml(ctaLabel)}</a>
          </td>
        </tr>
      </table>`
    : "";

  const reviewRow =
    report.needsReview && report.reviewNote
      ? `<p style="margin:12px 0 0;font-family:${SANS};font-size:12px;line-height:19px;color:${COLOR.muted};">${escapeHtml(report.reviewNote)}</p>`
      : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="dark">
  <meta name="supported-color-schemes" content="dark">
  <title>${escapeHtml(subject)}</title>
  <style>
    @media (max-width: 480px) {
      .email-pad { padding: 22px 18px !important; }
      .email-total { font-size: 44px !important; }
      .email-stat { padding: 12px 8px !important; }
      .email-brand-meta { display: none !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;width:100%;background-color:${COLOR.bg};color:${COLOR.ink};-webkit-text-size-adjust:100%;">
  <div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">${escapeHtml(preheader)}&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${COLOR.bg}" style="background-color:${COLOR.bg};">
    <tr>
      <td align="center" style="padding:26px 12px 34px;">
        <table role="presentation" width="580" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:580px;">
          <tr>
            <td style="padding:0 6px 14px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td style="font-family:${DISPLAY};font-size:18px;line-height:24px;font-weight:600;letter-spacing:-0.02em;color:${COLOR.ink};">
                    <span style="color:${COLOR.accent};">●</span>&nbsp; Study Log
                  </td>
                  <td class="email-brand-meta" align="right" style="font-family:${SANS};font-size:10px;line-height:24px;letter-spacing:0.16em;text-transform:uppercase;color:${COLOR.faint};">
                    ${escapeHtml(topMeta)}
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td class="email-pad" style="background-color:${COLOR.sheet};border:1px solid ${COLOR.border};border-radius:20px;padding:28px 26px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td>
                    <div style="font-family:${SANS};font-size:10px;line-height:15px;letter-spacing:0.2em;text-transform:uppercase;color:${COLOR.faint};">
                      ${escapeHtml(cardEyebrow)}
                    </div>
                    <p class="email-total" style="margin:14px 0 0;font-family:${DISPLAY};font-size:52px;line-height:0.95;font-weight:600;letter-spacing:-0.045em;color:${COLOR.ink};font-variant-numeric:tabular-nums;">${escapeHtml(formatGoal(totalMinutes))}</p>
                    <p style="margin:14px 0 0;font-family:${SANS};font-size:14px;line-height:20px;color:${goalMet ? COLOR.accent : COLOR.muted};">${escapeHtml(goalCopy)}</p>
                    ${
                      leisureMinutes > 0
                        ? `<p style="margin:6px 0 0;font-family:${SANS};font-size:12px;line-height:18px;color:${COLOR.leisure};">Leisure logged separately: ${escapeHtml(formatGoal(leisureMinutes))}</p>`
                        : ""
                    }
                  </td>
                </tr>
                <tr>
                  <td style="padding-top:16px;">
                    ${barHtml(pct, COLOR.accent, 8)}
                  </td>
                </tr>
                <tr>
                  <td style="padding-top:22px;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                      <tr>
                        ${statCell({ label: "Streak", value: String(report.streak), suffix: report.streak === 1 ? "day" : "days", first: true })}
                        ${statCell({ label: "7-day average", value: formatGoal(report.sevenDayAvgMinutes) })}
                        ${statCell({ label: "vs average", value: comparisonLabel(report.comparisonMinutes), valueColor: cmpColor })}
                      </tr>
                    </table>
                    <p style="margin:14px 0 0;font-family:${SANS};font-size:13px;line-height:20px;color:${COLOR.muted};">${escapeHtml(comparisonSentence(report.comparisonMinutes, report.sevenDayAvgMinutes))}</p>
                  </td>
                </tr>
                <tr>
                  <td style="padding-top:22px;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                      <tr>
                        <td style="background-color:${COLOR.raised};border-left:3px solid ${COLOR.accent};border-radius:6px;padding:14px 16px;">
                          <div style="font-family:${SANS};font-size:10px;line-height:15px;letter-spacing:0.2em;text-transform:uppercase;color:${COLOR.accent};">${escapeHtml(noteTitle)}</div>
                          <div style="margin-top:6px;font-family:${SANS};font-size:14px;line-height:21px;font-weight:500;color:${COLOR.ink};">${escapeHtml(noteText)}</div>
                          ${noteSubtext ? `<div style="margin-top:6px;font-family:${SANS};font-size:13px;line-height:19px;color:${COLOR.muted};">${escapeHtml(noteSubtext)}</div>` : ""}
                        </td>
                      </tr>
                    </table>
                    ${reviewRow}
                  </td>
                </tr>
                <tr>
                  <td style="padding-top:18px;">
                    <p style="margin:0;font-family:${SANS};font-size:12px;line-height:19px;color:${COLOR.muted};">
                      Your full one-page A4 report (subject split, study/leisure ratio, and ${isHourly ? "live notes" : "tomorrow&apos;s plan"}) is attached as <strong style="color:${COLOR.ink};font-weight:500;">${escapeHtml(attachmentName)}</strong>.
                    </p>
                    ${ctaRow}
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:16px 6px 0;font-family:${SANS};font-size:11px;line-height:18px;color:${COLOR.faint};">
              <p style="margin:0;">Study Log · Daily report for ${escapeHtml(dateLong)} (Asia/Kolkata).</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function buildText(report: ReportEmailData): string {
  const leisureMinutes = report.leisureMinutes ?? 0;
  const lines: string[] = [];
  const isHourly = Boolean(report.hourlyLabel);
  const attachmentName =
    report.attachmentFilename ?? `study-log-report-${report.reportDate}.pdf`;
  lines.push(isHourly ? `STUDY LOG · HOURLY CHECK-IN (${report.hourlyLabel})` : "STUDY LOG · DAILY SUMMARY");
  lines.push(`${formatDayKeyLong(report.reportDate)} · Asia/Kolkata`);
  lines.push("");
  lines.push(`Study: ${formatGoal(report.totalMinutes)}`);
  lines.push(reportGoalCopy(report.totalMinutes, report.goalMinutes));
  if (leisureMinutes > 0) {
    lines.push(`Leisure (tracked separately): ${formatGoal(leisureMinutes)}`);
  }
  lines.push("");
  lines.push(`Streak: ${report.streak} ${report.streak === 1 ? "day" : "days"}`);
  lines.push(`7-day average: ${formatGoal(report.sevenDayAvgMinutes)}`);
  lines.push(`vs average: ${comparisonLabel(report.comparisonMinutes)}`);
  lines.push(comparisonSentence(report.comparisonMinutes, report.sevenDayAvgMinutes));
  lines.push("");
  lines.push(report.aiAdvice ? "COACH'S NOTE" : "ONE NOTE");
  lines.push(report.aiAdvice ? report.aiAdvice.headline : report.suggestion);
  if (report.aiAdvice?.gap_analysis) {
    lines.push(report.aiAdvice.gap_analysis);
  }

  if (report.needsReview && report.reviewNote) {
    lines.push("");
    lines.push(report.reviewNote);
  }

  lines.push("");
  lines.push(`Attached: ${attachmentName}`);

  if (report.appUrl) {
    lines.push(
      isHourly
        ? `Open dashboard: ${report.appUrl.replace(/\/+$/, "")}/dashboard`
        : `Open report: ${report.appUrl.replace(/\/+$/, "")}/reports/${report.reportDate}`,
    );
  }

  lines.push("");
  lines.push(
    isHourly
      ? `Study Log · Hourly check-in · ${report.hourlyLabel}`
      : `Study Log · Daily report · ${REPORT_TIME_LABEL}`,
  );
  return lines.join("\n");
}

/** Short summary email paired with the 1-page A4 PDF attachment. */
export function buildReportEmail(report: ReportEmailData): BuiltReportEmail {
  return {
    subject: reportEmailSubject(report),
    html: buildHtml(report),
    text: buildText(report),
  };
}
