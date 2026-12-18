"use client";

import { ArrowLeft, Download, Printer } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { apiRequest } from "@/lib/client-api";
import { cn } from "@/lib/cn";
import { LEISURE_DISPLAY_COLOR, NEUTRAL_DISPLAY_COLOR } from "@/lib/constants";
import { formatDayKeyLong } from "@/lib/date";
import { formatDuration, formatGoal } from "@/lib/format";
import {
  comparisonLabel,
  comparisonSentence,
  reportGoalCopy,
  reportProgressPercent,
} from "@/lib/report";
import type { ReportDto } from "@/lib/report-types";

function shareOf(ms: number, totalMs: number): number {
  if (!(totalMs > 0)) return 0;
  return Math.max(0, Math.min(100, Math.round((ms / totalMs) * 100)));
}

export function ReportDetailClient({ reportDate }: { reportDate: string }) {
  const [report, setReport] = useState<ReportDto | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiRequest<{ report: ReportDto }>(`/api/reports/${encodeURIComponent(reportDate)}`)
      .then((res) => {
        if (!cancelled) {
          setReport(res.report);
          setError(null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Could not load that report.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [reportDate]);

  if (!report) {
    if (error) {
      return (
        <div className="animate-rise mx-auto max-w-3xl pb-8 pt-2 lg:pt-4">
          <Link
            href="/reports"
            className="inline-flex items-center gap-1.5 text-xs text-muted hover:text-ink"
          >
            <ArrowLeft size={14} aria-hidden="true" />
            All reports
          </Link>
          <div className="mt-8 border-t border-line pt-8">
            <p className="text-[10px] uppercase tracking-[0.24em] text-faint">Report</p>
            <h1 className="mt-3 font-display text-3xl tracking-[-0.035em]">
              Not found for {reportDate}
            </h1>
            <p role="alert" className="mt-3 text-sm leading-6 text-muted">
              {error}
            </p>
          </div>
        </div>
      );
    }

    return (
      <div className="mx-auto max-w-3xl animate-pulse pb-8 pt-2 lg:pt-4">
        <div className="h-3 w-24 rounded-full bg-line" />
        <div className="mt-6 h-10 w-64 rounded-full bg-line" />
        <div className="mt-8 h-40 rounded-2xl bg-panel" />
      </div>
    );
  }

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
    <div className="animate-rise mx-auto max-w-3xl space-y-8 pb-10 pt-2 lg:pt-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <Link
          href="/reports"
          className="inline-flex items-center gap-1.5 text-xs text-muted transition-colors hover:text-ink"
        >
          <ArrowLeft size={14} aria-hidden="true" />
          All reports
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={`/api/reports/${encodeURIComponent(report.reportDate)}/pdf`}
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-accent px-4 text-xs font-medium text-accent-ink transition-[filter] hover:brightness-105"
          >
            <Download size={13} aria-hidden="true" />
            Download PDF
          </a>
          <a
            href={`/api/reports/${encodeURIComponent(report.reportDate)}/pdf?theme=print`}
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line px-3.5 text-xs text-muted transition-colors hover:border-line-strong hover:text-ink"
          >
            <Printer size={13} aria-hidden="true" />
            Print-friendly PDF
          </a>
        </div>
      </div>

      <header className="border-t border-line pt-6">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <p className="text-[10px] uppercase tracking-[0.24em] text-faint">
            Daily report · {report.reportDate}
          </p>
          <span
            className={cn(
              "inline-flex h-5 items-center rounded-full border px-2 text-[9px] uppercase tracking-[0.14em]",
              report.goalMet
                ? "border-accent/40 bg-accent-soft text-accent-text"
                : "border-line text-faint",
            )}
          >
            {report.goalMet ? "Goal met" : "Below goal"}
          </span>
        </div>
        <h1 className="mt-2 font-display text-[clamp(2rem,4.5vw,3rem)] leading-[1.05] tracking-[-0.04em]">
          {formatDayKeyLong(report.reportDate)}
        </h1>
      </header>

      <section className="rounded-2xl border border-line bg-panel p-5 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <p className="text-[10px] uppercase tracking-[0.2em] text-faint">Study total</p>
            <p className="mt-1.5 font-display text-4xl leading-none tracking-[-0.03em] tabular">
              {formatGoal(report.totalMinutes)}
            </p>
          </div>
          <div className="text-left sm:text-right">
            <p className="text-[10px] uppercase tracking-[0.2em] text-faint">Leisure total</p>
            <p className="mt-1.5 font-display text-2xl leading-none tracking-[-0.02em] text-muted tabular">
              {formatGoal(report.leisureMinutes)}
            </p>
          </div>
        </div>

        <p className={cn("mt-4 text-sm leading-6", report.goalMet ? "text-accent-text" : "text-muted")}>
          {reportGoalCopy(report.totalMinutes, report.goalMinutes)}
        </p>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-bg-raised" aria-hidden="true">
          <div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
        </div>

        <div className="mt-4">
          <div className="flex h-1.5 overflow-hidden rounded-full bg-bg-raised" aria-hidden="true">
            {studyShare > 0 && (
              <div className="h-full bg-accent" style={{ width: `${studyShare}%` }} />
            )}
            {leisureShare > 0 && (
              <div
                className="h-full"
                style={{ width: `${leisureShare}%`, backgroundColor: LEISURE_DISPLAY_COLOR }}
              />
            )}
          </div>
          <p className="mt-1.5 text-[11px] text-faint">
            {totalStudyAndLeisure > 0
              ? `Study ${studyShare}% · Leisure ${leisureShare}%`
              : "No study or leisure time logged"}
          </p>
        </div>
      </section>

      <dl className="grid grid-cols-3 border-y border-line">
        <div className="py-4 pr-3">
          <dt className="text-[10px] uppercase tracking-[0.16em] text-faint">Streak</dt>
          <dd className="mt-2 font-display text-2xl leading-none tabular">
            {report.streak} <span className="font-sans text-xs text-faint">days</span>
          </dd>
        </div>
        <div className="border-l border-line px-3 py-4 sm:px-5">
          <dt className="text-[10px] uppercase tracking-[0.16em] text-faint">7-day average</dt>
          <dd className="mt-2 font-display text-2xl leading-none tabular">
            {formatGoal(report.sevenDayAvgMinutes)}
          </dd>
        </div>
        <div className="border-l border-line py-4 pl-3 sm:pl-5">
          <dt className="text-[10px] uppercase tracking-[0.16em] text-faint">vs average</dt>
          <dd className="mt-2 font-display text-2xl leading-none tabular">
            {comparisonLabel(report.comparisonMinutes)}
          </dd>
        </div>
      </dl>
      <p className="-mt-4 text-xs leading-5 text-muted">
        {comparisonSentence(report.comparisonMinutes, report.sevenDayAvgMinutes)}
      </p>

      <section>
        <h2 className="text-[10px] uppercase tracking-[0.2em] text-faint">
          Where the time went
        </h2>
        {report.subjectBreakdown.length === 0 ? (
          <p className="mt-3 text-sm leading-6 text-muted">No time was logged on this day.</p>
        ) : (
          <ul className="mt-4 space-y-4">
            {report.subjectBreakdown.map((line) => {
              const kind = line.kind ?? "STUDY";
              const color =
                kind === "LEISURE"
                  ? LEISURE_DISPLAY_COLOR
                  : kind === "NEUTRAL"
                    ? NEUTRAL_DISPLAY_COLOR
                    : line.color;
              const share = shareOf(line.ms, subjectTotalMs);
              return (
                <li key={line.subjectId}>
                  <div className="flex items-baseline justify-between gap-4">
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span
                        className="size-2 shrink-0 rounded-full"
                        style={{ backgroundColor: color }}
                        aria-hidden="true"
                      />
                      <span className={cn("truncate text-sm", kind === "STUDY" ? "text-ink" : "text-muted")}>
                        {line.name}
                      </span>
                      {kind !== "STUDY" && (
                        <span className="shrink-0 rounded-full border border-line px-1.5 py-0.5 text-[9px] uppercase tracking-[0.14em] text-faint">
                          {kind === "LEISURE" ? "Leisure" : "Neutral"}
                        </span>
                      )}
                      {line.archived && (
                        <span className="shrink-0 rounded-full border border-line px-1.5 py-0.5 text-[9px] uppercase tracking-[0.14em] text-faint">
                          Archived
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 text-xs text-ink tabular">
                      {formatDuration(line.ms)}
                      <span className="ml-2 inline-block w-8 text-right text-[11px] text-faint tabular">
                        {share}%
                      </span>
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-bg-raised">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${share}%`,
                        minWidth: line.ms > 0 ? 6 : 0,
                        backgroundColor: color,
                      }}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="border-l-2 border-accent bg-panel py-4 pl-5 pr-5">
        <p className="text-[10px] uppercase tracking-[0.2em] text-accent-text">
          Coach&apos;s notes
        </p>
        {advice ? (
          <div className="mt-2 space-y-4">
            <p className="font-display text-lg leading-snug text-ink">{advice.headline}</p>
            <p className="text-sm leading-6 text-muted">{advice.gap_analysis}</p>
            <p className="text-sm leading-6 text-muted">{advice.wasted_time_view}</p>

            {advice.do_instead.length > 0 && (
              <div>
                <h3 className="text-[10px] uppercase tracking-[0.18em] text-faint">
                  Do instead
                </h3>
                <ul className="mt-2 space-y-2">
                  {advice.do_instead.map((item, idx) => (
                    <li
                      key={idx}
                      className="flex items-baseline justify-between gap-4 text-xs leading-5 text-ink"
                    >
                      <span>
                        <strong className="font-medium">{item.action}</strong> —{" "}
                        <span className="text-muted">{item.why}</span>
                      </span>
                      <span className="shrink-0 text-accent-text tabular">{item.minutes}m</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {advice.tomorrow_plan.length > 0 && (
              <div>
                <h3 className="text-[10px] uppercase tracking-[0.18em] text-faint">
                  Tomorrow&apos;s plan
                </h3>
                <ul className="mt-2 divide-y divide-line border-t border-line">
                  {advice.tomorrow_plan.map((block, idx) => (
                    <li
                      key={idx}
                      className="flex items-baseline justify-between gap-4 py-2 text-xs text-ink"
                    >
                      <span>
                        {block.block} · <span className="text-muted">{block.subject}</span>
                      </span>
                      <span className="shrink-0 text-accent-text tabular">{block.minutes}m</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        ) : (
          <div className="mt-2 space-y-2">
            <p className="text-sm font-medium text-ink">Not available for this date</p>
            {report.aiStatus === "FALLBACK" && report.suggestion ? (
              <p className="text-sm leading-6 text-muted">{report.suggestion}</p>
            ) : null}
          </div>
        )}
      </section>
    </div>
  );
}
