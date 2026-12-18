"use client";

import {
  Check,
  ChevronDown,
  Download,
  ExternalLink,
  LoaderCircle,
  Printer,
  Send,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { apiRequest, ApiClientError } from "@/lib/client-api";
import { cn } from "@/lib/cn";
import { LEISURE_DISPLAY_COLOR, NEUTRAL_DISPLAY_COLOR } from "@/lib/constants";
import { formatDayKey, formatDayKeyLong, formatIstTime } from "@/lib/date";
import { formatDuration, formatGoal } from "@/lib/format";
import {
  comparisonLabel,
  comparisonSentence,
  isReportRetryable,
  REPORT_TIME_LABEL,
  reportGoalCopy,
  reportProgressPercent,
} from "@/lib/report";
import type { ReportDto, ReportsResponse } from "@/lib/report-types";
import { istDayKeyFromMs } from "@/lib/stats";

type Notice = { tone: "ok" | "error"; text: string };

function formatIstMoment(ms: number): string {
  return formatIstTime(new Date(ms)).toUpperCase();
}

function formatIstDayOf(ms: number): string {
  return formatDayKey(istDayKeyFromMs(ms));
}

function attemptsCopy(attemptCount: number): string {
  const count = Math.max(1, attemptCount);
  return count === 1 ? "1 attempt so far." : `${count} attempts so far.`;
}

function shareOf(ms: number, totalMs: number): number {
  if (!(totalMs > 0)) return 0;
  return Math.max(0, Math.min(100, Math.round((ms / totalMs) * 100)));
}

function ReportsSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading reports"
      className="mx-auto max-w-4xl animate-pulse pb-8 pt-2 lg:pt-4"
    >
      <div className="h-2.5 w-16 rounded-full bg-line" />
      <div className="mt-4 h-11 w-72 max-w-full rounded-full bg-line" />
      <div className="mt-5 h-3 w-full max-w-xl rounded-full bg-line" />
      <div className="mt-10 border-t border-line">
        {[0, 1, 2].map((row) => (
          <div
            key={row}
            className="flex items-center gap-4 border-b border-line py-5 sm:gap-5"
          >
            <div className="h-11 w-11 shrink-0 rounded-xl bg-line sm:w-14" />
            <div className="min-w-0 flex-1 space-y-2.5">
              <div className="h-5 w-40 rounded-full bg-line" />
              <div className="h-3 w-56 max-w-full rounded-full bg-bg-raised" />
            </div>
            <div className="size-4 shrink-0 rounded-full bg-bg-raised" />
          </div>
        ))}
      </div>
      <span className="sr-only">Loading your reports…</span>
    </div>
  );
}

function statusChipFor(
  report: ReportDto,
  retryable: boolean,
): { label: string; tone: "accent" | "danger" } | null {
  if (report.status === "SENT") return null;
  if (report.status === "FAILED") return { label: "Not sent", tone: "danger" };
  return retryable
    ? { label: "Stalled", tone: "danger" }
    : { label: "Sending", tone: "accent" };
}

export function ReportsClient() {
  const [data, setData] = useState<ReportsResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [clock, setClock] = useState(() => ({ now: Date.now(), offset: 0 }));
  const [openId, setOpenId] = useState<string | null>(null);
  const [hasToggled, setHasToggled] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);

  const offsetRef = useRef(0);
  const requestSeqRef = useRef(0);
  const busyRef = useRef(false);

  const applyData = useCallback((next: ReportsResponse) => {
    const nowClient = Date.now();
    const nextOffset = next.serverNow - nowClient;
    offsetRef.current = nextOffset;
    setClock({ now: nowClient, offset: nextOffset });
    setData(next);
  }, []);

  // Initial load (and Retry).
  useEffect(() => {
    let cancelled = false;
    const seq = ++requestSeqRef.current;

    apiRequest<ReportsResponse>("/api/reports")
      .then((next) => {
        if (cancelled || seq !== requestSeqRef.current) return;
        applyData(next);
        setLoadError(null);
      })
      .catch((error: unknown) => {
        if (cancelled || seq !== requestSeqRef.current) return;
        setLoadError(
          error instanceof Error ? error.message : "Could not load your reports.",
        );
      });

    return () => {
      cancelled = true;
    };
  }, [applyData, reloadKey]);

  const refresh = useCallback(
    async (silent: boolean) => {
      const seq = ++requestSeqRef.current;
      try {
        const next = await apiRequest<ReportsResponse>("/api/reports");
        if (seq !== requestSeqRef.current) return;
        applyData(next);
      } catch (error) {
        if (!silent) {
          setLoadError(
            error instanceof Error ? error.message : "Could not refresh your reports.",
          );
        }
      }
    },
    [applyData],
  );

  const anySending =
    data?.reports.some((report) => report.status === "SENDING") ?? false;

  // Pick up reports written by the cron while this page is open.
  useEffect(() => {
    const poll = () => {
      if (document.visibilityState !== "visible" || busyRef.current) return;
      void refresh(true);
    };
    const onFocus = () => {
      if (busyRef.current) return;
      void refresh(true);
    };

    const interval = window.setInterval(poll, anySending ? 15_000 : 30_000);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [refresh, anySending]);

  // While a send is in flight, keep the clock fresh so the 10-minute Resend
  // window opens on time without a reload.
  useEffect(() => {
    if (!anySending) return;

    const tick = () => {
      setClock({ now: Date.now(), offset: offsetRef.current });
    };
    const interval = window.setInterval(tick, 1_000);
    return () => window.clearInterval(interval);
  }, [anySending]);

  // Let resend feedback fade; the live region is always mounted.
  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(null), 10_000);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  const handleResend = useCallback(
    async (report: ReportDto) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusyId(report.id);
      setNotice(null);

      try {
        const result = await apiRequest<{ report: ReportDto }>(
          `/api/reports/${encodeURIComponent(report.id)}/resend`,
          { method: "POST" },
        );
        // Invalidate any poll that started before this response.
        requestSeqRef.current += 1;
        setData((current) =>
          current
            ? {
                ...current,
                reports: current.reports.map((row) =>
                  row.id === result.report.id ? result.report : row,
                ),
              }
            : current,
        );

        if (result.report.status === "SENT") {
          setNotice({
            tone: "ok",
            text: `The report for ${formatDayKeyLong(result.report.reportDate)} is on its way to your inbox.`,
          });
        } else {
          setNotice({
            tone: "error",
            text: `The report for ${formatDayKeyLong(result.report.reportDate)} still didn't send: ${result.report.error ?? "unknown error"}`,
          });
        }
      } catch (error) {
        if (error instanceof ApiClientError && (error.status === 409 || error.status === 404)) {
          await refresh(true);
          setNotice({
            tone: "error",
            text:
              error.status === 404
                ? "That report no longer exists."
                : error.message,
          });
        } else {
          setNotice({
            tone: "error",
            text: error instanceof Error ? error.message : "Could not resend the report.",
          });
        }
      } finally {
        busyRef.current = false;
        setBusyId(null);
      }
    },
    [refresh],
  );

  if (!data) {
    if (loadError) {
      return (
        <div className="animate-rise mx-auto max-w-md border-t border-line py-16">
          <p className="text-[10px] uppercase tracking-[0.24em] text-faint">
            Reports unavailable
          </p>
          <h1 className="mt-3 font-display text-3xl tracking-[-0.035em]">
            The archive didn&apos;t load.
          </h1>
          <p role="alert" className="mt-3 text-sm leading-6 text-muted">
            {loadError}
          </p>
          <button
            type="button"
            onClick={() => {
              setLoadError(null);
              setReloadKey((key) => key + 1);
            }}
            className="mt-6 inline-flex h-11 items-center rounded-full bg-accent px-5 text-sm font-medium text-accent-ink transition-[filter] hover:brightness-105"
          >
            Try again
          </button>
        </div>
      );
    }
    return <ReportsSkeleton />;
  }

  const reports = data.reports;
  const serverNow = clock.now + clock.offset;
  const recipient = data.recipientEmail;

  const header = (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div>
        <p className="text-[10px] uppercase tracking-[0.24em] text-faint">Reports</p>
        <h1 className="mt-2.5 font-display text-[clamp(2.1rem,5vw,3.4rem)] leading-[1.02] tracking-[-0.045em] text-balance">
          Every evening, in writing.
        </h1>
      </div>
      <p className="max-w-full pb-1 text-left text-xs leading-5 text-muted lg:text-right">
        Daily email at {REPORT_TIME_LABEL}
        <br />
        <span className="break-all text-faint">
          {recipient ? `To ${recipient}` : "Asia/Kolkata · IST"}
        </span>
      </p>
    </header>
  );

  const intro = (
    <p className="mt-5 max-w-2xl text-sm leading-6 text-muted">
      One report for each IST day, written at {REPORT_TIME_LABEL}: your total,
      where the time went, goal and streak, how it compares with your seven-day
      average and one factual note. Every past evening stays here.
    </p>
  );

  const emailSetupNotice = !data.emailConfigured ? (
    <div className="mt-6 rounded-2xl border border-line bg-panel px-4 py-3.5 sm:px-5">
      <p className="text-[10px] uppercase tracking-[0.2em] text-faint">
        Email isn&apos;t connected yet
      </p>
      <p className="mt-1.5 text-sm leading-6 text-muted">
        Add{" "}
        <code className="rounded bg-bg-raised px-1.5 py-0.5 font-mono text-xs text-ink">
          RESEND_API_KEY
        </code>{" "}
        and{" "}
        <code className="rounded bg-bg-raised px-1.5 py-0.5 font-mono text-xs text-ink">
          REPORT_TO_EMAIL
        </code>{" "}
        to the environment and the 9:30 PM report will be delivered each
        evening. Reports written without them stay here and can be resent from
        this page once email is set up.
      </p>
    </div>
  ) : null;

  const liveNotice = (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        notice
          ? "mt-6 rounded-2xl border bg-panel px-4 py-3 text-sm leading-6 text-ink sm:px-5"
          : "sr-only",
        notice?.tone === "ok" ? "border-success/35" : "border-danger/35",
      )}
    >
      {notice?.text ?? ""}
    </div>
  );

  if (reports.length === 0) {
    return (
      <div className="animate-rise mx-auto max-w-4xl pb-8 pt-2 lg:pt-4">
        {header}
        {intro}
        {emailSetupNotice}
        <div className="mt-9 border-t border-line pt-10">
          <p className="text-[10px] uppercase tracking-[0.24em] text-faint">
            Nothing on the shelf yet
          </p>
          <p className="mt-3 max-w-xl font-display text-[clamp(1.6rem,3.4vw,2.2rem)] leading-[1.15] tracking-[-0.03em]">
            Tonight&apos;s report is written at {REPORT_TIME_LABEL}.
          </p>
          <p className="mt-3 max-w-lg text-sm leading-6 text-muted">
            After the evening run you&apos;ll find it here: the day&apos;s
            total, where the time went, goal status and streak, a seven-day
            comparison and one factual note to take into tomorrow. The same
            report lands in your inbox.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link
              href="/"
              className="inline-flex h-11 items-center rounded-full bg-accent px-5 text-sm font-medium text-accent-ink transition-[filter] hover:brightness-105"
            >
              Go to the timer
            </Link>
            <Link
              href="/dashboard"
              className="inline-flex h-11 items-center rounded-full border border-line px-5 text-sm text-muted transition-colors hover:border-line-strong hover:text-ink"
            >
              See your dashboard
            </Link>
          </div>
          <p className="mt-8 max-w-xl border-t border-line pt-4 text-[11px] leading-5 text-faint">
            Each report is a snapshot of the day taken at {REPORT_TIME_LABEL}{" "}
            and kept here afterwards, even after your sessions or goal change.
          </p>
        </div>
      </div>
    );
  }

  const effectiveOpenId = hasToggled ? openId : (reports[0]?.id ?? null);

  return (
    <div className="animate-rise mx-auto max-w-4xl pb-8 pt-2 lg:pt-4">
      {header}
      {intro}
      {emailSetupNotice}
      {liveNotice}

      <ol className="mt-9 border-t border-line" aria-label="Daily reports">
        {reports.map((report) => {
          const open = effectiveOpenId === report.id;
          const retryable = isReportRetryable(
            report.status,
            report.lastAttemptAt,
            serverNow,
            data.retryAfterMs,
          );
          const busy = busyId === report.id;
          const chip = statusChipFor(report, retryable);
          const triggerId = `report-trigger-${report.id}`;
          const panelId = `report-panel-${report.id}`;
          const dateParts = formatDayKey(report.reportDate).split(" ");
          const dayNumber = dateParts[1] ?? report.reportDate.slice(8);
          const monthShort = dateParts[2] ?? "";
          const weekday = dateParts[0] ?? "";
          const pct = reportProgressPercent(report.totalMinutes, report.goalMinutes);
          const goalPctLabel = report.goalMet ? "Goal met" : `${Math.min(99, pct)}%`;
          const subjectTotalMs = report.subjectBreakdown.reduce(
            (sum, line) => sum + Math.max(0, line.ms),
            0,
          );
          const comparison = Math.round(report.comparisonMinutes);
          const sentAt = report.sentAt ?? report.lastAttemptAt ?? report.createdAt;

          return (
            <li key={report.id} className="border-b border-line">
              <div className="flex items-center gap-2 py-5 sm:gap-3">
                <button
                  type="button"
                  id={triggerId}
                  aria-expanded={open}
                  aria-controls={panelId}
                  onClick={() => {
                    setHasToggled(true);
                    setOpenId(open ? null : report.id);
                  }}
                  className="group flex min-w-0 flex-1 items-center gap-3 rounded-lg text-left sm:gap-5"
                >
                  <span className="flex w-14 shrink-0 flex-col items-start">
                    <span className="font-display text-[1.9rem] leading-none tracking-[-0.03em] tabular sm:text-[2.2rem]">
                      {dayNumber}
                    </span>
                    <span className="mt-1.5 whitespace-nowrap text-[10px] uppercase leading-none tracking-[0.14em] text-faint">
                      {monthShort} · {weekday}
                    </span>
                  </span>

                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
                      <span className="font-display text-xl leading-none tracking-[-0.025em] tabular sm:text-2xl">
                        {formatGoal(report.totalMinutes)}
                      </span>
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
                      {chip && (
                        <span
                          className={cn(
                            "inline-flex h-5 items-center gap-1.5 rounded-full border px-2 text-[9px] uppercase tracking-[0.14em]",
                            chip.tone === "danger"
                              ? "border-danger/40 text-danger"
                              : "border-accent/40 text-accent-text",
                          )}
                        >
                          {chip.tone === "accent" && (
                            <span
                              className="size-1 animate-soft-pulse rounded-full bg-accent"
                              aria-hidden="true"
                            />
                          )}
                          {chip.label}
                        </span>
                      )}
                    </span>
                    <span className="mt-1.5 block text-xs leading-5 text-muted">
                      {formatDayKeyLong(report.reportDate)} ·{" "}
                      {report.streak > 0
                        ? `${report.streak}-day streak`
                        : "No streak"}{" "}
                      · {comparisonLabel(report.comparisonMinutes)} vs 7-day avg
                      {report.leisureMinutes > 0
                        ? ` · ${formatGoal(report.leisureMinutes)} leisure`
                        : ""}
                    </span>
                  </span>

                  <ChevronDown
                    size={18}
                    strokeWidth={1.8}
                    aria-hidden="true"
                    className={cn(
                      "shrink-0 text-faint transition-transform duration-200 group-hover:text-muted",
                      open && "rotate-180",
                    )}
                  />
                </button>

                {retryable && (
                  <button
                    type="button"
                    onClick={() => void handleResend(report)}
                    disabled={busy}
                    aria-label={`Resend report for ${formatDayKeyLong(report.reportDate)}`}
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-line px-3 text-xs text-muted transition-colors hover:border-line-strong hover:text-ink disabled:cursor-wait disabled:opacity-60"
                  >
                    {busy ? (
                      <LoaderCircle size={13} className="animate-spin" aria-hidden="true" />
                    ) : (
                      <Send size={13} strokeWidth={1.8} aria-hidden="true" />
                    )}
                    <span>{busy ? "Sending…" : "Resend"}</span>
                  </button>
                )}
              </div>

              <div
                id={panelId}
                role="region"
                aria-labelledby={triggerId}
                hidden={!open}
                className="space-y-6 pb-8 sm:pl-[4.75rem]"
              >
                {/* Goal & actions */}
                <div>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p
                      className={cn(
                        "text-sm leading-6",
                        report.goalMet ? "text-accent-text" : "text-muted",
                      )}
                    >
                      {reportGoalCopy(report.totalMinutes, report.goalMinutes)}
                    </p>
                    {report.leisureMinutes > 0 && (
                      <span className="text-xs text-muted tabular">
                        Leisure · {formatGoal(report.leisureMinutes)}
                      </span>
                    )}
                  </div>
                  <div
                    className="mt-3 h-2 overflow-hidden rounded-full bg-bg-raised"
                    aria-hidden="true"
                  >
                    <div
                      className="h-full rounded-full bg-accent"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div
                    className="mt-1.5 flex items-center justify-between text-[10px] uppercase tracking-[0.14em] text-faint"
                    aria-hidden="true"
                  >
                    <span>0h</span>
                    <span className={cn(report.goalMet && "text-accent-text")}>
                      {goalPctLabel}
                    </span>
                    <span>Goal {formatGoal(report.goalMinutes)}</span>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    <Link
                      href={`/reports/${encodeURIComponent(report.reportDate)}`}
                      className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line px-3 text-xs text-ink transition-colors hover:border-line-strong"
                    >
                      <ExternalLink size={12} aria-hidden="true" />
                      <span>Open report</span>
                    </Link>
                    <a
                      href={`/api/reports/${encodeURIComponent(report.reportDate)}/pdf`}
                      className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line px-3 text-xs text-muted transition-colors hover:border-line-strong hover:text-ink"
                    >
                      <Download size={12} aria-hidden="true" />
                      <span>Download PDF</span>
                    </a>
                    <a
                      href={`/api/reports/${encodeURIComponent(report.reportDate)}/pdf?theme=print`}
                      className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line px-3 text-xs text-muted transition-colors hover:border-line-strong hover:text-ink"
                    >
                      <Printer size={12} aria-hidden="true" />
                      <span>Print PDF</span>
                    </a>
                  </div>
                </div>

                {/* Stats */}
                <div>
                  <dl className="grid grid-cols-3 border-y border-line">
                    <div className="flex flex-col justify-between gap-1.5 py-3.5 pr-2 sm:pr-4">
                      <dt className="text-[10px] uppercase leading-4 tracking-[0.14em] text-faint sm:tracking-[0.18em]">
                        Streak
                      </dt>
                      <dd className="font-display text-[1.35rem] leading-none tracking-[-0.02em] tabular sm:text-[1.6rem]">
                        {report.streak}{" "}
                        <span className="font-sans text-xs font-normal tracking-normal text-faint">
                          {report.streak === 1 ? "day" : "days"}
                        </span>
                      </dd>
                    </div>
                    <div className="flex flex-col justify-between gap-1.5 border-l border-line px-2 py-3.5 sm:px-4">
                      <dt className="text-[10px] uppercase leading-4 tracking-[0.14em] text-faint sm:tracking-[0.18em]">
                        7-day average
                      </dt>
                      <dd className="font-display text-[1.35rem] leading-none tracking-[-0.02em] tabular sm:text-[1.6rem]">
                        {formatGoal(report.sevenDayAvgMinutes)}
                      </dd>
                    </div>
                    <div className="flex flex-col justify-between gap-1.5 border-l border-line py-3.5 pl-2 sm:pl-4">
                      <dt className="text-[10px] uppercase leading-4 tracking-[0.14em] text-faint sm:tracking-[0.18em]">
                        vs average
                      </dt>
                      <dd
                        className={cn(
                          "font-display text-[1.35rem] leading-none tracking-[-0.02em] tabular sm:text-[1.6rem]",
                          comparison > 0
                            ? "text-accent-text"
                            : comparison < 0
                              ? "text-ink"
                              : "text-muted",
                        )}
                      >
                        {comparisonLabel(report.comparisonMinutes)}
                      </dd>
                    </div>
                  </dl>
                  <p className="mt-3 text-xs leading-5 text-muted">
                    {comparisonSentence(
                      report.comparisonMinutes,
                      report.sevenDayAvgMinutes,
                    )}
                  </p>
                </div>

                {/* Subjects */}
                <div>
                  <h3 className="text-[10px] uppercase tracking-[0.2em] text-faint">
                    Where the time went
                  </h3>
                  {report.subjectBreakdown.length === 0 ? (
                    <p className="mt-3 text-sm leading-6 text-muted">
                      No time was logged on this day.
                    </p>
                  ) : (
                    <ul className="mt-4 space-y-4">
                      {report.subjectBreakdown.map((line) => {
                        const kind = line.kind ?? "STUDY";
                        const barColor =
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
                                  style={{ backgroundColor: barColor }}
                                  aria-hidden="true"
                                />
                                <span
                                  className={cn(
                                    "truncate text-sm",
                                    kind === "STUDY" ? "text-ink" : "text-muted",
                                  )}
                                >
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
                                  backgroundColor: barColor,
                                }}
                              />
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                {/* Coach's notes & fallback */}
                <div className="space-y-3">
                  {report.aiAdvice ? (
                    <div className="border-l-2 border-accent bg-bg-raised/60 py-3.5 pl-4 pr-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[10px] uppercase tracking-[0.2em] text-accent-text">
                          Coach&apos;s notes
                        </p>
                        <Link
                          href={`/reports/${encodeURIComponent(report.reportDate)}`}
                          className="text-[11px] text-muted underline-offset-4 hover:text-ink hover:underline"
                        >
                          Full coaching plan
                        </Link>
                      </div>
                      <p className="mt-1.5 font-display text-base leading-snug text-ink">
                        {report.aiAdvice.headline}
                      </p>
                      <p className="mt-1.5 text-sm leading-6 text-muted">
                        {report.aiAdvice.gap_analysis}
                      </p>
                      <p className="mt-1.5 text-sm leading-6 text-muted">
                        {report.aiAdvice.wasted_time_view}
                      </p>
                      {report.aiAdvice.do_instead.length > 0 && (
                        <ul className="mt-3 space-y-1.5 border-t border-line pt-2.5">
                          {report.aiAdvice.do_instead.map((item, idx) => (
                            <li
                              key={idx}
                              className="flex items-baseline justify-between gap-3 text-xs leading-5 text-ink"
                            >
                              <span>
                                <strong className="font-medium">{item.action}</strong>{" "}
                                <span className="text-muted">— {item.why}</span>
                              </span>
                              <span className="shrink-0 text-accent-text tabular">
                                {item.minutes}m
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ) : (
                    <>
                      <div className="border-l-2 border-accent bg-bg-raised/60 py-3 pl-4 pr-4">
                        <p className="text-[10px] uppercase tracking-[0.2em] text-accent-text">
                          One note
                        </p>
                        <p className="mt-1.5 text-sm leading-6 text-ink">
                          {report.suggestion}
                        </p>
                      </div>
                      <div className="border-l-2 border-line bg-bg-raised/40 py-2.5 pl-4 pr-4">
                        <p className="text-[10px] uppercase tracking-[0.2em] text-faint">
                          Coach&apos;s notes
                        </p>
                        <p className="mt-1 text-xs leading-5 text-muted">
                          {report.aiStatus === "FALLBACK"
                            ? "AI coach was unavailable for this run; showing rule-based note above."
                            : "Not available for this date."}
                        </p>
                      </div>
                    </>
                  )}
                  {report.needsReview && report.reviewNote && (
                    <p className="text-xs leading-5 text-muted">
                      {report.reviewNote}
                    </p>
                  )}
                </div>

                {/* Delivery */}
                <div className="border-t border-line pt-4">
                  {report.status === "SENT" ? (
                    <p className="flex items-start gap-2 text-xs leading-5 text-muted">
                      <Check
                        size={14}
                        strokeWidth={2}
                        className="mt-0.5 shrink-0 text-success"
                        aria-hidden="true"
                      />
                      <span>
                        Delivered {formatIstDayOf(sentAt)} at {formatIstMoment(sentAt)} IST
                        <span className="text-faint">
                          {" "}
                          · {attemptsCopy(report.attemptCount)}
                        </span>
                      </span>
                    </p>
                  ) : report.status === "FAILED" ? (
                    <div
                      role="alert"
                      className="rounded-xl border border-danger/30 bg-bg-raised px-4 py-3.5"
                    >
                      <p className="text-[10px] uppercase tracking-[0.2em] text-danger">
                        Not delivered
                      </p>
                      <p className="mt-1.5 break-words text-xs leading-5 text-muted">
                        {report.error ?? "The last attempt didn't go through."}
                      </p>
                      <p className="mt-2 text-[11px] leading-5 text-faint">
                        {attemptsCopy(report.attemptCount)}{" "}
                        {report.lastAttemptAt !== null
                          ? `Last tried ${formatIstMoment(report.lastAttemptAt)} IST on ${formatIstDayOf(report.lastAttemptAt)}. `
                          : ""}
                        Resend sends this same report again, not a new one.
                      </p>
                    </div>
                  ) : retryable ? (
                    <p className="text-xs leading-5 text-muted">
                      <span
                        className="mr-1.5 inline-block size-1.5 rounded-full bg-danger align-middle"
                        aria-hidden="true"
                      />
                      {report.lastAttemptAt !== null
                        ? `The last attempt started at ${formatIstMoment(report.lastAttemptAt)} IST on ${formatIstDayOf(report.lastAttemptAt)} and hasn't finished. `
                        : "A send was started but never recorded a time. "}
                      Resend will try again with the same report.{" "}
                      <span className="text-faint">
                        {attemptsCopy(report.attemptCount)}
                      </span>
                    </p>
                  ) : (
                    <p role="status" className="text-xs leading-5 text-muted">
                      <span
                        className="mr-1.5 inline-block size-1.5 animate-soft-pulse rounded-full bg-accent align-middle"
                        aria-hidden="true"
                      />
                      {report.lastAttemptAt !== null
                        ? `Sending now — started at ${formatIstMoment(report.lastAttemptAt)} IST. `
                        : "Sending now. "}
                      This page updates on its own. If it hasn&apos;t finished in
                      10 minutes, Resend becomes available.{" "}
                      <span className="text-faint">
                        {attemptsCopy(report.attemptCount)}
                      </span>
                    </p>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ol>

      <p className="mt-6 border-t border-line pt-4 text-[11px] leading-5 text-faint">
        Days run in Asia/Kolkata (IST), and a session crossing midnight is split
        across both days. Each report is a snapshot taken at {REPORT_TIME_LABEL}
        : a timer left running without confirmation counts for at most 3 hours,
        and a resend sends that same snapshot again.
      </p>
    </div>
  );
}
