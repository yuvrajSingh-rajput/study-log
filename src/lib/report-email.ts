import { formatDayKey, formatDayKeyLong } from "@/lib/date";
import { formatDuration, formatGoal } from "@/lib/format";
import {
  comparisonLabel,
  comparisonSentence,
  REPORT_TIME_LABEL,
  reportGoalCopy,
  reportProgressPercent,
} from "@/lib/report";
import type { ReportSubjectLine } from "@/lib/report-types";

export type ReportEmailData = {
  reportDate: string;
  totalMinutes: number;
  goalMinutes: number;
  goalMet: boolean;
  streak: number;
  sevenDayAvgMinutes: number;
  comparisonMinutes: number;
  suggestion: string;
  subjectBreakdown: ReportSubjectLine[];
  needsReview: boolean;
  reviewNote: string | null;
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
} as const;

const DISPLAY = "'Bricolage Grotesque', Georgia, 'Times New Roman', serif";
const SANS = "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";
const FALLBACK_COLOR = "#94A1B8";

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Only allow plain hex colours into style attributes. */
function safeColor(color: string): string {
  return /^#[0-9a-fA-F]{3,8}$/.test(color) ? color : FALLBACK_COLOR;
}

export function reportEmailSubject(
  report: Pick<ReportEmailData, "reportDate" | "totalMinutes" | "goalMinutes" | "goalMet">,
): string {
  const date = formatDayKey(report.reportDate);
  const goal = Math.max(1, Math.round(report.goalMinutes));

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
  const padding = args.first ? "16px 12px 16px 0" : "16px 12px";
  const rule = args.first ? "" : `border-left:1px solid ${COLOR.border};`;
  const suffix = args.suffix
    ? ` <span style="font-family:${SANS};font-size:12px;font-weight:400;letter-spacing:0;color:${COLOR.faint};">${escapeHtml(args.suffix)}</span>`
    : "";
  return `<td class="email-stat" width="33.33%" valign="top" style="${padding};${rule}border-top:1px solid ${COLOR.border};border-bottom:1px solid ${COLOR.border};">
    <div style="font-family:${SANS};font-size:10px;line-height:14px;letter-spacing:0.14em;text-transform:uppercase;color:${COLOR.faint};">${escapeHtml(args.label)}</div>
    <div style="margin-top:8px;font-family:${DISPLAY};font-size:26px;line-height:1;font-weight:600;letter-spacing:-0.02em;color:${args.valueColor ?? COLOR.ink};font-variant-numeric:tabular-nums;">${escapeHtml(args.value)}${suffix}</div>
  </td>`;
}

function subjectRowsHtml(report: ReportEmailData): string {
  const lines = report.subjectBreakdown;
  if (lines.length === 0) {
    return `<p style="margin:14px 0 0;font-family:${SANS};font-size:14px;line-height:22px;color:${COLOR.muted};">No time was logged on this day.</p>`;
  }

  const totalMs = lines.reduce((sum, line) => sum + Math.max(0, line.ms), 0);
  return lines
    .map((line) => {
      const color = safeColor(line.color);
      const share = totalMs > 0 ? Math.round((line.ms / totalMs) * 100) : 0;
      const archived = line.archived
        ? ` <span style="font-family:${SANS};font-size:9px;letter-spacing:0.12em;text-transform:uppercase;color:${COLOR.faint};">Archived</span>`
        : "";
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:16px;">
        <tr>
          <td style="font-family:${SANS};font-size:14px;line-height:20px;color:${COLOR.ink};">
            <span style="color:${color};font-size:13px;line-height:1;">●</span>&nbsp; ${escapeHtml(line.name)}${archived}
          </td>
          <td align="right" nowrap style="font-family:${SANS};font-size:13px;line-height:20px;color:${COLOR.ink};font-variant-numeric:tabular-nums;">
            ${escapeHtml(formatDuration(line.ms))}&nbsp;&nbsp;<span style="display:inline-block;width:34px;text-align:right;font-size:12px;color:${COLOR.faint};">${share}%</span>
          </td>
        </tr>
      </table>
      <div style="margin-top:7px;">${barHtml(share, color, 6)}</div>`;
    })
    .join("\n");
}

function buildHtml(report: ReportEmailData): string {
  const { reportDate, totalMinutes, goalMinutes, goalMet } = report;
  const dateLong = formatDayKeyLong(reportDate);
  const dateShort = formatDayKey(reportDate);
  const goalCopy = reportGoalCopy(totalMinutes, goalMinutes);
  const pct = reportProgressPercent(totalMinutes, goalMinutes);
  const cmp = Math.round(report.comparisonMinutes);
  const cmpColor = cmp > 0 ? COLOR.accent : cmp < 0 ? COLOR.ink : COLOR.muted;
  const preheader = `${formatGoal(totalMinutes)} studied on ${dateShort} — ${goalCopy}.`;
  const subject = reportEmailSubject(report);
  const ctaUrl = report.appUrl ? `${report.appUrl.replace(/\/+$/, "")}/reports` : null;

  const ctaRow = ctaUrl
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top:28px;">
        <tr>
          <td style="border-radius:999px;background-color:${COLOR.accent};">
            <a href="${escapeHtml(ctaUrl)}" style="display:inline-block;padding:13px 24px;font-family:${SANS};font-size:14px;font-weight:600;line-height:1;color:${COLOR.accentInk};text-decoration:none;border-radius:999px;">Open Study Log</a>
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
      .email-total { font-size: 46px !important; }
      .email-stat { padding: 14px 10px !important; }
      .email-brand-meta { display: none !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;width:100%;background-color:${COLOR.bg};color:${COLOR.ink};-webkit-text-size-adjust:100%;">
  <div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">${escapeHtml(preheader)}&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${COLOR.bg}" style="background-color:${COLOR.bg};">
    <tr>
      <td align="center" style="padding:28px 12px 36px;">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;">
          <tr>
            <td style="padding:0 6px 16px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td style="font-family:${DISPLAY};font-size:19px;line-height:24px;font-weight:600;letter-spacing:-0.02em;color:${COLOR.ink};">
                    <span style="color:${COLOR.accent};">●</span>&nbsp; Study Log
                  </td>
                  <td class="email-brand-meta" align="right" style="font-family:${SANS};font-size:10px;line-height:24px;letter-spacing:0.16em;text-transform:uppercase;color:${COLOR.faint};">
                    Daily report · ${escapeHtml(REPORT_TIME_LABEL)}
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td class="email-pad" style="background-color:${COLOR.sheet};border:1px solid ${COLOR.border};border-radius:22px;padding:32px 30px 30px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td>
                    <div style="font-family:${SANS};font-size:10px;line-height:15px;letter-spacing:0.2em;text-transform:uppercase;color:${COLOR.faint};">
                      Daily report · ${escapeHtml(dateLong)}
                    </div>
                    <p class="email-total" style="margin:16px 0 0;font-family:${DISPLAY};font-size:58px;line-height:0.95;font-weight:600;letter-spacing:-0.045em;color:${COLOR.ink};font-variant-numeric:tabular-nums;">${escapeHtml(formatGoal(totalMinutes))}</p>
                    <p style="margin:16px 0 0;font-family:${SANS};font-size:14px;line-height:21px;color:${goalMet ? COLOR.accent : COLOR.muted};">${escapeHtml(goalCopy)}</p>
                  </td>
                </tr>
                <tr>
                  <td style="padding-top:18px;">
                    ${barHtml(pct, COLOR.accent, 10)}
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:8px;">
                      <tr>
                        <td style="font-family:${SANS};font-size:10px;line-height:14px;letter-spacing:0.14em;text-transform:uppercase;color:${COLOR.faint};">0h</td>
                        <td align="center" style="font-family:${SANS};font-size:10px;line-height:14px;letter-spacing:0.14em;text-transform:uppercase;color:${goalMet ? COLOR.accent : COLOR.faint};">${goalMet ? "Goal met" : `${Math.min(99, pct)}%`}</td>
                        <td align="right" style="font-family:${SANS};font-size:10px;line-height:14px;letter-spacing:0.14em;text-transform:uppercase;color:${COLOR.faint};">Goal ${escapeHtml(formatGoal(goalMinutes))}</td>
                      </tr>
                    </table>
                  </td>
                </tr>
                <tr>
                  <td style="padding-top:26px;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                      <tr>
                        ${statCell({ label: "Streak", value: String(report.streak), suffix: report.streak === 1 ? "day" : "days", first: true })}
                        ${statCell({ label: "7-day average", value: formatGoal(report.sevenDayAvgMinutes) })}
                        ${statCell({ label: "vs average", value: comparisonLabel(report.comparisonMinutes), valueColor: cmpColor })}
                      </tr>
                    </table>
                    <p style="margin:18px 0 0;font-family:${SANS};font-size:13px;line-height:21px;color:${COLOR.muted};">${escapeHtml(comparisonSentence(report.comparisonMinutes, report.sevenDayAvgMinutes))}</p>
                  </td>
                </tr>
                <tr>
                  <td style="padding-top:28px;">
                    <div style="border-top:1px solid ${COLOR.border};padding-top:22px;font-family:${SANS};font-size:10px;line-height:15px;letter-spacing:0.2em;text-transform:uppercase;color:${COLOR.faint};">Where the time went</div>
                    ${subjectRowsHtml(report)}
                  </td>
                </tr>
                <tr>
                  <td style="padding-top:28px;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                      <tr>
                        <td style="background-color:${COLOR.raised};border-left:3px solid ${COLOR.accent};border-radius:6px;padding:15px 18px;">
                          <div style="font-family:${SANS};font-size:10px;line-height:15px;letter-spacing:0.2em;text-transform:uppercase;color:${COLOR.accent};">One note</div>
                          <div style="margin-top:6px;font-family:${SANS};font-size:14px;line-height:22px;color:${COLOR.ink};">${escapeHtml(report.suggestion)}</div>
                        </td>
                      </tr>
                    </table>
                    ${reviewRow}
                  </td>
                </tr>
                ${ctaRow ? `<tr><td>${ctaRow}</td></tr>` : ""}
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:18px 6px 0;font-family:${SANS};font-size:11px;line-height:18px;color:${COLOR.faint};">
              <p style="margin:0;">Study Log · Daily report for ${escapeHtml(dateLong)} (Asia/Kolkata).</p>
              <p style="margin:6px 0 0;">You are receiving this because the daily report is on for your Study Log. Sessions crossing midnight are split by IST day, and a timer left running without confirmation counts for at most 3 hours.</p>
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
  const lines: string[] = [];
  lines.push("STUDY LOG · DAILY REPORT");
  lines.push(`${formatDayKeyLong(report.reportDate)} · Asia/Kolkata`);
  lines.push("");
  lines.push(`${formatGoal(report.totalMinutes)} logged`);
  lines.push(reportGoalCopy(report.totalMinutes, report.goalMinutes));
  lines.push("");
  lines.push(`Streak: ${report.streak} ${report.streak === 1 ? "day" : "days"}`);
  lines.push(`7-day average: ${formatGoal(report.sevenDayAvgMinutes)}`);
  lines.push(`vs average: ${comparisonLabel(report.comparisonMinutes)}`);
  lines.push(comparisonSentence(report.comparisonMinutes, report.sevenDayAvgMinutes));
  lines.push("");
  lines.push("WHERE THE TIME WENT");

  if (report.subjectBreakdown.length === 0) {
    lines.push("No time was logged on this day.");
  } else {
    const totalMs = report.subjectBreakdown.reduce((sum, line) => sum + Math.max(0, line.ms), 0);
    for (const line of report.subjectBreakdown) {
      const share = totalMs > 0 ? Math.round((line.ms / totalMs) * 100) : 0;
      lines.push(
        `- ${line.name}${line.archived ? " (archived)" : ""}: ${formatDuration(line.ms)} (${share}%)`,
      );
    }
  }

  lines.push("");
  lines.push("ONE NOTE");
  lines.push(report.suggestion);

  if (report.needsReview && report.reviewNote) {
    lines.push("");
    lines.push(report.reviewNote);
  }

  if (report.appUrl) {
    lines.push("");
    lines.push(`Open Study Log: ${report.appUrl.replace(/\/+$/, "")}/reports`);
  }

  lines.push("");
  lines.push(`Study Log · Daily report · ${REPORT_TIME_LABEL}`);
  return lines.join("\n");
}

/** The daily report email: table-based HTML that mirrors the app, plus plain text. */
export function buildReportEmail(report: ReportEmailData): BuiltReportEmail {
  return {
    subject: reportEmailSubject(report),
    html: buildHtml(report),
    text: buildText(report),
  };
}
