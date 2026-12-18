import path from "node:path";
import {
  Document,
  Font,
  Page,
  StyleSheet,
  Text,
  View,
  renderToBuffer,
} from "@react-pdf/renderer";
import { LEISURE_DISPLAY_COLOR, NEUTRAL_DISPLAY_COLOR } from "@/lib/constants";
import { formatDayKeyLong } from "@/lib/date";
import { formatDuration, formatGoal } from "@/lib/format";
import {
  comparisonLabel,
  comparisonSentence,
  REPORT_TIME_LABEL,
  reportGoalCopy,
  reportProgressPercent,
} from "@/lib/report";
import type { ReportDto } from "@/lib/report-types";

export type PdfTheme = "dark" | "print";

let fontsRegistered = false;

function ensurePdfFonts() {
  if (fontsRegistered) return;
  const fontsDir = path.join(process.cwd(), "src", "lib", "pdf", "fonts");

  Font.register({
    family: "BricolageGrotesque",
    fonts: [
      { src: path.join(fontsDir, "bricolage-500.ttf"), fontWeight: 500 },
      { src: path.join(fontsDir, "bricolage-600.ttf"), fontWeight: 600 },
      { src: path.join(fontsDir, "bricolage-700.ttf"), fontWeight: 700 },
    ],
  });

  Font.register({
    family: "Inter",
    fonts: [
      { src: path.join(fontsDir, "inter-400.ttf"), fontWeight: 400 },
      { src: path.join(fontsDir, "inter-500.ttf"), fontWeight: 500 },
      { src: path.join(fontsDir, "inter-600.ttf"), fontWeight: 600 },
    ],
  });

  Font.registerHyphenationCallback((word) => [word]);
  fontsRegistered = true;
}

type Palette = {
  pageBg: string;
  panelBg: string;
  raisedBg: string;
  border: string;
  ink: string;
  muted: string;
  faint: string;
  accent: string;
  accentText: string;
  leisure: string;
  headerBg: string;
  headerInk: string;
  headerMuted: string;
};

const PALETTES: Record<PdfTheme, Palette> = {
  dark: {
    pageBg: "#0F1626",
    panelBg: "#18223A",
    raisedBg: "#121B2E",
    border: "#2A3654",
    ink: "#E8EDF7",
    muted: "#94A1B8",
    faint: "#6D7A91",
    accent: "#F5C451",
    accentText: "#F5C451",
    leisure: LEISURE_DISPLAY_COLOR,
    headerBg: "#0F1626",
    headerInk: "#E8EDF7",
    headerMuted: "#94A1B8",
  },
  print: {
    pageBg: "#FFFFFF",
    panelBg: "#F6F8FC",
    raisedBg: "#EDF1F7",
    border: "#D8E0EE",
    ink: "#16203A",
    muted: "#4F5B73",
    faint: "#6E7991",
    accent: "#F5C451",
    accentText: "#8A5A0B",
    leisure: LEISURE_DISPLAY_COLOR,
    headerBg: "#0F1626",
    headerInk: "#E8EDF7",
    headerMuted: "#A9B8D4",
  },
};

function safeHex(color: string): string {
  return /^#[0-9a-fA-F]{3,8}$/.test(color) ? color : "#94A1B8";
}

function createStyles(p: Palette) {
  return StyleSheet.create({
    page: {
      backgroundColor: p.pageBg,
      color: p.ink,
      fontFamily: "Inter",
      fontSize: 9,
      paddingBottom: 20,
    },
    headerBanner: {
      backgroundColor: p.headerBg,
      paddingHorizontal: 26,
      paddingTop: 18,
      paddingBottom: 14,
      borderBottomWidth: 2,
      borderBottomColor: p.accent,
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "flex-end",
    },
    brandRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
    },
    brandDot: {
      width: 6,
      height: 6,
      borderRadius: 3,
      backgroundColor: p.accent,
    },
    brandText: {
      fontSize: 8,
      fontWeight: 600,
      letterSpacing: 1.6,
      textTransform: "uppercase",
      color: p.headerMuted,
    },
    dateHeading: {
      marginTop: 5,
      fontFamily: "BricolageGrotesque",
      fontSize: 18,
      fontWeight: 700,
      color: p.headerInk,
    },
    goalPill: {
      borderWidth: 1,
      borderColor: p.accent,
      borderRadius: 999,
      paddingHorizontal: 9,
      paddingVertical: 3,
      fontSize: 7.5,
      fontWeight: 600,
      letterSpacing: 0.9,
      textTransform: "uppercase",
      color: p.accent,
    },
    body: {
      paddingHorizontal: 26,
      paddingTop: 14,
      gap: 10,
    },
    card: {
      backgroundColor: p.panelBg,
      borderWidth: 1,
      borderColor: p.border,
      borderRadius: 10,
      padding: 12,
    },
    heroRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "flex-end",
      gap: 12,
    },
    heroLabel: {
      fontSize: 7.5,
      fontWeight: 600,
      letterSpacing: 1.2,
      textTransform: "uppercase",
      color: p.faint,
    },
    heroValue: {
      marginTop: 3,
      fontFamily: "BricolageGrotesque",
      fontSize: 28,
      fontWeight: 700,
      color: p.ink,
    },
    leisureBox: {
      alignItems: "flex-end",
    },
    leisureValue: {
      marginTop: 3,
      fontFamily: "BricolageGrotesque",
      fontSize: 16,
      fontWeight: 600,
      color: p.leisure,
    },
    goalCopy: {
      marginTop: 5,
      fontSize: 8.5,
      color: p.muted,
    },
    track: {
      marginTop: 7,
      height: 5,
      backgroundColor: p.raisedBg,
      borderRadius: 999,
      overflow: "hidden",
      flexDirection: "row",
    },
    fillStudy: {
      height: "100%",
      backgroundColor: p.accent,
    },
    fillLeisure: {
      height: "100%",
      backgroundColor: p.leisure,
    },
    splitMetaRow: {
      marginTop: 6,
      flexDirection: "row",
      justifyContent: "space-between",
      fontSize: 7.5,
      color: p.faint,
    },
    statsStrip: {
      flexDirection: "row",
      borderWidth: 1,
      borderColor: p.border,
      borderRadius: 10,
      backgroundColor: p.panelBg,
    },
    statCell: {
      flex: 1,
      paddingVertical: 9,
      paddingHorizontal: 10,
    },
    statCellBorder: {
      borderLeftWidth: 1,
      borderLeftColor: p.border,
    },
    statValue: {
      marginTop: 3,
      fontFamily: "BricolageGrotesque",
      fontSize: 14,
      fontWeight: 600,
      color: p.ink,
    },
    sectionTitle: {
      fontSize: 7.5,
      fontWeight: 600,
      letterSpacing: 1.3,
      textTransform: "uppercase",
      color: p.faint,
      marginBottom: 7,
    },
    subjectRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      marginBottom: 5,
    },
    subjectLeft: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      flex: 1,
    },
    dot: {
      width: 6,
      height: 6,
      borderRadius: 3,
    },
    subjectName: {
      fontSize: 8.5,
      fontWeight: 500,
      color: p.ink,
    },
    tag: {
      borderWidth: 1,
      borderColor: p.border,
      borderRadius: 999,
      paddingHorizontal: 5,
      paddingVertical: 1,
      fontSize: 6.5,
      textTransform: "uppercase",
      color: p.faint,
    },
    subjectTime: {
      fontSize: 8.5,
      color: p.muted,
    },
    subjectTrack: {
      height: 3.5,
      backgroundColor: p.raisedBg,
      borderRadius: 999,
      overflow: "hidden",
      marginBottom: 6,
    },
    coachBox: {
      backgroundColor: p.panelBg,
      borderWidth: 1,
      borderColor: p.border,
      borderLeftWidth: 3,
      borderLeftColor: p.accent,
      borderRadius: 10,
      padding: 12,
    },
    coachHeadline: {
      fontFamily: "BricolageGrotesque",
      fontSize: 11.5,
      fontWeight: 600,
      color: p.ink,
      marginBottom: 5,
    },
    coachPara: {
      fontSize: 8.3,
      lineHeight: 1.4,
      color: p.muted,
      marginBottom: 5,
    },
    subHead: {
      fontSize: 7.5,
      fontWeight: 600,
      letterSpacing: 1,
      textTransform: "uppercase",
      color: p.accentText,
      marginTop: 4,
      marginBottom: 3,
    },
    bulletRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      gap: 8,
      marginBottom: 3,
    },
    bulletText: {
      flex: 1,
      fontSize: 8.2,
      lineHeight: 1.35,
      color: p.ink,
    },
    bulletMeta: {
      fontSize: 8,
      color: p.accentText,
      fontWeight: 600,
    },
    planRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      paddingVertical: 2.5,
      borderBottomWidth: 0.5,
      borderBottomColor: p.border,
    },
    footer: {
      marginTop: 2,
      paddingHorizontal: 26,
      flexDirection: "row",
      justifyContent: "space-between",
      fontSize: 7.5,
      color: p.faint,
    },
  });
}

export function ReportPdfDocument({
  report,
  theme = "dark",
}: {
  report: ReportDto;
  theme?: PdfTheme;
}) {
  const p = PALETTES[theme];
  const s = createStyles(p);

  const pct = reportProgressPercent(report.totalMinutes, report.goalMinutes);
  const totalStudyAndLeisure = report.totalMinutes + report.leisureMinutes;
  const studyShare =
    totalStudyAndLeisure > 0
      ? Math.round((report.totalMinutes / totalStudyAndLeisure) * 100)
      : 0;
  const leisureShare = totalStudyAndLeisure > 0 ? 100 - studyShare : 0;

  const subjectTotalMs = report.subjectBreakdown.reduce(
    (sum, line) => sum + Math.max(0, line.ms),
    0,
  );
  const advice = report.aiAdvice;

  return (
    <Document
      title={`Study Log · ${formatDayKeyLong(report.reportDate)}`}
      author="Study Log"
      creationDate={new Date(report.createdAt)}
    >
      <Page size="A4" style={s.page} wrap={false}>
        <View style={s.headerBanner}>
          <View>
            <View style={s.brandRow}>
              <View style={s.brandDot} />
              <Text style={s.brandText}>Study Log · Daily Report</Text>
            </View>
            <Text style={s.dateHeading}>{formatDayKeyLong(report.reportDate)}</Text>
          </View>
          <Text style={s.goalPill}>
            {report.goalMet ? "Goal met" : "Below goal"}
          </Text>
        </View>

        <View style={s.body}>
          {/* Study total vs goal + Leisure total + Study/Leisure split */}
          <View style={s.card}>
            <View style={s.heroRow}>
              <View>
                <Text style={s.heroLabel}>Study total</Text>
                <Text style={s.heroValue}>{formatGoal(report.totalMinutes)}</Text>
              </View>
              <View style={s.leisureBox}>
                <Text style={s.heroLabel}>Leisure total</Text>
                <Text style={s.leisureValue}>{formatGoal(report.leisureMinutes)}</Text>
              </View>
            </View>

            <Text style={s.goalCopy}>
              {reportGoalCopy(report.totalMinutes, report.goalMinutes)} ·{" "}
              {comparisonSentence(report.comparisonMinutes, report.sevenDayAvgMinutes)}
            </Text>

            <View style={s.track}>
              <View style={[s.fillStudy, { width: `${pct}%` }]} />
            </View>
            <View style={s.splitMetaRow}>
              <Text>0h</Text>
              <Text>{report.goalMet ? "Goal met" : `${pct}% of goal`}</Text>
              <Text>Goal {formatGoal(report.goalMinutes)}</Text>
            </View>

            <View style={[s.track, { marginTop: 8, height: 4 }]}>
              {totalStudyAndLeisure > 0 ? (
                <>
                  {studyShare > 0 && (
                    <View style={[s.fillStudy, { width: `${studyShare}%` }]} />
                  )}
                  {leisureShare > 0 && (
                    <View style={[s.fillLeisure, { width: `${leisureShare}%` }]} />
                  )}
                </>
              ) : null}
            </View>
            <View style={s.splitMetaRow}>
              <Text>Study vs Leisure split</Text>
              <Text>
                {totalStudyAndLeisure > 0
                  ? `${studyShare}% study · ${leisureShare}% leisure`
                  : "No study or leisure logged"}
              </Text>
            </View>
          </View>

          {/* Streak, 7-day average, vs average */}
          <View style={s.statsStrip}>
            <View style={s.statCell}>
              <Text style={s.heroLabel}>Streak</Text>
              <Text style={s.statValue}>
                {report.streak} {report.streak === 1 ? "day" : "days"}
              </Text>
            </View>
            <View style={[s.statCell, s.statCellBorder]}>
              <Text style={s.heroLabel}>7-day average</Text>
              <Text style={s.statValue}>{formatGoal(report.sevenDayAvgMinutes)}</Text>
            </View>
            <View style={[s.statCell, s.statCellBorder]}>
              <Text style={s.heroLabel}>vs average</Text>
              <Text
                style={[
                  s.statValue,
                  report.comparisonMinutes > 0 ? { color: p.accentText } : {},
                ]}
              >
                {comparisonLabel(report.comparisonMinutes)}
              </Text>
            </View>
          </View>

          {/* Time per subject */}
          <View style={s.card}>
            <Text style={s.sectionTitle}>Time per subject</Text>
            {report.subjectBreakdown.length === 0 ? (
              <Text style={s.coachPara}>No time was logged on this day.</Text>
            ) : (
              report.subjectBreakdown.slice(0, 8).map((line) => {
                const kind = line.kind ?? "STUDY";
                const dotColor =
                  kind === "LEISURE"
                    ? p.leisure
                    : kind === "NEUTRAL"
                      ? NEUTRAL_DISPLAY_COLOR
                      : safeHex(line.color);
                const share =
                  subjectTotalMs > 0 ? Math.round((line.ms / subjectTotalMs) * 100) : 0;

                return (
                  <View key={line.subjectId}>
                    <View style={s.subjectRow}>
                      <View style={s.subjectLeft}>
                        <View style={[s.dot, { backgroundColor: dotColor }]} />
                        <Text style={s.subjectName}>{line.name}</Text>
                        {kind !== "STUDY" && (
                          <Text style={s.tag}>
                            {kind === "LEISURE" ? "Leisure" : "Neutral"}
                          </Text>
                        )}
                        {line.archived && <Text style={s.tag}>Archived</Text>}
                      </View>
                      <Text style={s.subjectTime}>
                        {formatDuration(line.ms)} · {share}%
                      </Text>
                    </View>
                    <View style={s.subjectTrack}>
                      <View
                        style={{
                          height: "100%",
                          width: `${Math.max(2, share)}%`,
                          backgroundColor: dotColor,
                        }}
                      />
                    </View>
                  </View>
                );
              })
            )}
          </View>

          {/* Coach's notes */}
          <View style={s.coachBox}>
            <Text style={s.sectionTitle}>Coach&apos;s notes</Text>
            {advice ? (
              <>
                <Text style={s.coachHeadline}>{advice.headline}</Text>
                <Text style={s.coachPara}>{advice.gap_analysis}</Text>
                <Text style={s.coachPara}>{advice.wasted_time_view}</Text>

                {advice.do_instead.length > 0 && (
                  <>
                    <Text style={s.subHead}>Do instead</Text>
                    {advice.do_instead.slice(0, 3).map((item, idx) => (
                      <View key={idx} style={s.bulletRow}>
                        <Text style={s.bulletText}>
                          • {item.action} — {item.why}
                        </Text>
                        <Text style={s.bulletMeta}>{item.minutes}m</Text>
                      </View>
                    ))}
                  </>
                )}

                {advice.tomorrow_plan.length > 0 && (
                  <>
                    <Text style={s.subHead}>Tomorrow&apos;s plan</Text>
                    {advice.tomorrow_plan.slice(0, 5).map((block, idx) => (
                      <View key={idx} style={s.planRow}>
                        <Text style={s.bulletText}>
                          {block.block} · {block.subject}
                        </Text>
                        <Text style={s.bulletMeta}>{block.minutes}m</Text>
                      </View>
                    ))}
                  </>
                )}
              </>
            ) : (
              <>
                <Text style={s.coachHeadline}>
                  {report.aiStatus === "SKIPPED"
                    ? "Daily AI Coach notes run at 9:30 PM IST"
                    : "Not available for this date"}
                </Text>
                {(report.aiStatus === "FALLBACK" || report.aiStatus === "SKIPPED") &&
                report.suggestion ? (
                  <Text style={s.coachPara}>{report.suggestion}</Text>
                ) : null}
              </>
            )}

            {report.needsReview && report.reviewNote ? (
              <Text style={[s.coachPara, { marginTop: 4, marginBottom: 0 }]}>
                Note: {report.reviewNote}
              </Text>
            ) : null}
          </View>
        </View>

        <View style={s.footer}>
          <Text>
            Study Log · Snapshot taken at {REPORT_TIME_LABEL} (Asia/Kolkata)
          </Text>
          <Text>{report.reportDate}</Text>
        </View>
      </Page>
    </Document>
  );
}

export async function renderReportPdfBuffer(
  report: ReportDto,
  theme: PdfTheme = "dark",
): Promise<Buffer> {
  ensurePdfFonts();
  const buffer = await renderToBuffer(
    <ReportPdfDocument report={report} theme={theme} />,
  );
  return Buffer.from(buffer);
}
