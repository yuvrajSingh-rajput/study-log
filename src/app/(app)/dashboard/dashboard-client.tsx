"use client";

import { ArrowRight, Flame, Play } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StudyHeatmap } from "@/components/dashboard/heatmap";
import { apiRequest } from "@/lib/client-api";
import { cn } from "@/lib/cn";
import { LEISURE_DISPLAY_COLOR, NEUTRAL_DISPLAY_COLOR } from "@/lib/constants";
import { liveDeltaMs, liveStreak } from "@/lib/dashboard";
import type {
  DashboardData,
  DashboardSplitDto,
  SplitRange,
} from "@/lib/dashboard-types";
import { formatDayKeyLong, formatDayKeyWeekday } from "@/lib/date";
import { formatClock, formatDuration, formatGoal } from "@/lib/format";
import { istDayKeyFromMs } from "@/lib/stats";

const RANGES: { id: SplitRange; label: string; caption: string; empty: string }[] = [
  {
    id: "today",
    label: "Today",
    caption: "Where today's time went.",
    empty: "Nothing logged today yet.",
  },
  {
    id: "week",
    label: "7 days",
    caption: "Where the last seven days went.",
    empty: "Nothing logged in the last seven days.",
  },
  {
    id: "month",
    label: "30 days",
    caption: "Where the last thirty days went.",
    empty: "Nothing logged in the last thirty days.",
  },
];

function splitWithLive(
  rows: DashboardSplitDto[],
  deltaMs: number,
  activeSubjectId: string | null,
): DashboardSplitDto[] {
  const next = rows.map((row) => ({ ...row }));
  if (deltaMs > 0 && activeSubjectId) {
    const existing = next.find((row) => row.subjectId === activeSubjectId);
    if (existing) existing.ms += deltaMs;
    else next.push({ subjectId: activeSubjectId, ms: deltaMs });
    next.sort((a, b) => b.ms - a.ms);
  }
  return next;
}

function DashboardSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading dashboard"
      className="mx-auto max-w-4xl animate-pulse pb-8 pt-2 lg:pt-4"
    >
      <div className="h-2.5 w-20 rounded-full bg-line" />
      <div className="mt-4 h-11 w-80 max-w-full rounded-full bg-line" />
      <div className="mt-10 border-t border-line pt-8">
        <div className="h-2.5 w-36 rounded-full bg-line" />
        <div className="mt-6 flex items-end justify-between gap-8">
          <div className="h-16 w-64 rounded-2xl bg-line" />
          <div className="h-12 w-40 rounded-2xl bg-line" />
        </div>
        <div className="mt-7 h-2.5 w-full rounded-full bg-bg-raised" />
        <div className="mt-9 grid grid-cols-3 gap-6 border-y border-line py-5">
          <div className="h-8 w-24 rounded-full bg-line" />
          <div className="h-8 w-24 rounded-full bg-line" />
          <div className="h-8 w-20 rounded-full bg-line" />
        </div>
      </div>
      <div className="mt-10 border-t border-line pt-8">
        <div className="h-6 w-40 rounded-full bg-line" />
        <div className="mt-6 space-y-5">
          <div className="h-2.5 w-full rounded-full bg-line" />
          <div className="h-2.5 w-4/5 rounded-full bg-line" />
          <div className="h-2.5 w-2/3 rounded-full bg-line" />
        </div>
      </div>
      <div className="mt-10 border-t border-line pt-8">
        <div className="h-6 w-44 rounded-full bg-line" />
        <div className="mt-6 h-40 w-full rounded-2xl bg-bg-raised" />
      </div>
      <span className="sr-only">Loading your dashboard…</span>
    </div>
  );
}

export function DashboardClient() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [range, setRange] = useState<SplitRange>("week");
  const [clock, setClock] = useState(() => ({ now: Date.now(), offset: 0 }));

  const offsetRef = useRef(0);
  const requestSeqRef = useRef(0);
  const midnightRef = useRef(false);

  const applyData = useCallback((next: DashboardData) => {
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

    apiRequest<DashboardData>("/api/dashboard")
      .then((next) => {
        if (cancelled || seq !== requestSeqRef.current) return;
        applyData(next);
        setLoadError(null);
      })
      .catch((error: unknown) => {
        if (cancelled || seq !== requestSeqRef.current) return;
        setLoadError(
          error instanceof Error ? error.message : "Could not load your dashboard.",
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
        const next = await apiRequest<DashboardData>("/api/dashboard");
        if (seq !== requestSeqRef.current) return;
        applyData(next);
      } catch (error) {
        if (!silent) {
          setLoadError(
            error instanceof Error ? error.message : "Could not refresh the dashboard.",
          );
        }
      }
    },
    [applyData],
  );

  // Keep in sync with sessions logged elsewhere and revive across midnight.
  useEffect(() => {
    const poll = () => {
      if (document.visibilityState !== "visible") return;
      void refresh(true);
    };
    const onFocus = () => void refresh(true);

    const interval = window.setInterval(poll, 20_000);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [refresh]);

  const active = data?.active ?? null;
  const activeRunning = active?.status === "RUNNING";

  // Re-read the clock while a timer runs; elapsed time comes from timestamps.
  useEffect(() => {
    if (!activeRunning || !data) return;

    const tick = () => {
      const nowClient = Date.now();
      setClock({ now: nowClient, offset: offsetRef.current });
      const nowServer = nowClient + offsetRef.current;
      if (
        istDayKeyFromMs(nowServer) !== data.today.dayKey &&
        !midnightRef.current
      ) {
        midnightRef.current = true;
        void refresh(true).finally(() => {
          midnightRef.current = false;
        });
      }
    };

    const interval = window.setInterval(tick, 500);
    return () => window.clearInterval(interval);
  }, [activeRunning, data, refresh]);

  const goalMs = (data?.goalMinutes ?? 0) * 60_000;
  const serverNowLive = data ? clock.now + clock.offset : 0;
  const delta =
    data && data.active
      ? liveDeltaMs(data.active, data.serverNow, serverNowLive, data.today.dayKey)
      : 0;

  const subjectMap = useMemo(
    () => new Map((data?.subjects ?? []).map((subject) => [subject.id, subject])),
    [data],
  );

  const activeSubject = active ? subjectMap.get(active.subjectId) ?? null : null;
  const activeKind = activeSubject?.kind ?? "STUDY";
  const studyDelta = activeKind === "STUDY" ? delta : 0;
  const leisureDelta = activeKind === "LEISURE" ? delta : 0;

  const last7 = useMemo(() => {
    if (!data) return [];
    return data.last7.map((day, index) =>
      index === data.last7.length - 1
        ? {
            ...day,
            ms: day.ms + studyDelta,
            leisureMs: (day.leisureMs ?? 0) + leisureDelta,
          }
        : day,
    );
  }, [data, studyDelta, leisureDelta]);

  if (!data) {
    if (loadError) {
      return (
        <div className="animate-rise mx-auto max-w-md border-t border-line py-16">
          <p className="text-[10px] uppercase tracking-[0.24em] text-faint">
            Dashboard unavailable
          </p>
          <h1 className="mt-3 font-display text-3xl tracking-[-0.035em]">
            The numbers didn&apos;t load.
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
    return <DashboardSkeleton />;
  }

  const todayKey = data.today.dayKey;
  const todayTotal = data.today.totalMs + studyDelta;
  const todayLeisure = data.today.leisureMs + leisureDelta;
  const todayMet = goalMs > 0 && todayTotal >= goalMs;
  const remainingMs = Math.max(0, goalMs - todayTotal);
  const overMs = Math.max(0, todayTotal - goalMs);
  const todayPct =
    goalMs > 0 ? Math.min(100, Math.round((todayTotal / goalMs) * 100)) : 0;
  const streak = liveStreak(data.streakBase, todayTotal, goalMs);

  const header = (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div>
        <p className="text-[10px] uppercase tracking-[0.24em] text-faint">
          Dashboard
        </p>
        <h1 className="mt-2.5 font-display text-[clamp(2.1rem,5vw,3.4rem)] leading-[1.02] tracking-[-0.045em] text-balance">
          Your hours, in perspective.
        </h1>
      </div>
      <p className="pb-1 text-left text-xs leading-5 text-muted lg:text-right">
        {formatDayKeyLong(todayKey)}
        <br />
        <span className="text-faint">Asia/Kolkata · IST</span>
      </p>
    </header>
  );

  if (!data.hasHistory && !active) {
    return (
      <div className="animate-rise mx-auto max-w-4xl pb-8 pt-2 lg:pt-4">
        {header}
        <div className="mt-9 border-t border-line pt-10">
          <p className="text-[10px] uppercase tracking-[0.24em] text-faint">
            Nothing on the log yet
          </p>
          <p className="mt-3 max-w-lg font-display text-[clamp(1.6rem,3.4vw,2.2rem)] leading-[1.15] tracking-[-0.03em]">
            The page fills in as you study.
          </p>
          <p className="mt-3 max-w-md text-sm leading-6 text-muted">
            Start a session on the timer and this desk will track today against
            your {formatGoal(data.goalMinutes)} goal, where your subjects go,
            your last seven days and a year of evenings.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link
              href="/"
              className="inline-flex h-11 items-center gap-2 rounded-full bg-accent px-5 text-sm font-medium text-accent-ink transition-[filter] hover:brightness-105"
            >
              <Play size={15} strokeWidth={2} fill="currentColor" />
              Start a session
            </Link>
            <Link
              href="/sessions"
              className="inline-flex h-11 items-center rounded-full border border-line px-5 text-sm text-muted transition-colors hover:border-line-strong hover:text-ink"
            >
              Add a past session
            </Link>
          </div>
          <div className="mt-10 grid gap-5 border-t border-line pt-6 text-xs leading-5 text-faint sm:grid-cols-3">
            <p>
              <span className="text-muted">Today vs goal.</span> The bar fills as
              the hours land, with a live clock while the timer runs.
            </p>
            <p>
              <span className="text-muted">By subject.</span> See which subjects
              get your evenings across today, 7 days or 30 days.
            </p>
            <p>
              <span className="text-muted">A year of heat.</span> Every IST day
              as one square, brighter as you get closer to the goal.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const streakCopy =
    streak === 0
      ? `Reach ${formatGoal(data.goalMinutes)} today to start a streak.`
      : todayMet
        ? `${streak} day${streak === 1 ? "" : "s"} in a row, today included.`
        : `${streak} day${streak === 1 ? "" : "s"} alive through yesterday. Meet today's goal to extend it.`;

  const weekTotal = last7.reduce((sum, day) => sum + day.ms, 0);
  // Rounded to the nearest minute so the average doesn't read a minute low.
  const weekAverage =
    Math.round(weekTotal / Math.max(1, last7.length) / 60_000) * 60_000;
  const weekAtGoal = last7.filter((day) => goalMs > 0 && day.ms >= goalMs).length;
  const maxMs = Math.max(goalMs, ...last7.map((day) => day.ms), 1) * 1.22;
  const goalLine = Math.min(100, (goalMs / maxMs) * 100);

  const rangeMeta = RANGES.find((item) => item.id === range) ?? RANGES[1];
  const splitRows = splitWithLive(
    data.splits[range],
    delta,
    active ? active.subjectId : null,
  );
  const splitTotal = splitRows.reduce((sum, row) => sum + row.ms, 0);

  return (
    <div className="animate-rise mx-auto max-w-4xl pb-8 pt-2 lg:pt-4">
      {header}

      {/* ---------- Today vs goal ---------- */}
      <section aria-labelledby="today-heading" className="mt-8 border-t border-line pt-7">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <h2
            id="today-heading"
            className="text-[10px] uppercase tracking-[0.24em] text-faint"
          >
            Today · {formatDayKeyLong(todayKey)}
          </h2>
          {active && activeSubject && (
            <div className="flex items-center gap-2.5 text-xs">
              <span
                className={cn(
                  "inline-flex items-center gap-1.5",
                  activeRunning ? "text-accent-text" : "text-muted",
                )}
              >
                <span
                  className={cn(
                    "size-1.5 rounded-full",
                    activeRunning ? "animate-soft-pulse bg-accent" : "bg-faint",
                  )}
                  aria-hidden="true"
                />
                {activeRunning ? "Studying" : "Paused"} · {activeSubject.name}
              </span>
              <Link
                href="/"
                className="group inline-flex items-center gap-1 text-muted underline-offset-4 transition-colors hover:text-ink hover:underline"
              >
                Open timer
                <ArrowRight
                  size={12}
                  strokeWidth={1.8}
                  className="transition-transform duration-200 group-hover:translate-x-0.5"
                />
              </Link>
            </div>
          )}
        </div>

        <div className="mt-5 flex flex-wrap items-end justify-between gap-x-10 gap-y-6">
          <div className="min-w-0">
            <p className="font-display text-[clamp(3rem,10vw,5.4rem)] leading-[0.9] tracking-[-0.055em] tabular">
              {formatClock(todayTotal)}
            </p>
            <p
              className={cn(
                "mt-4 text-sm leading-5",
                todayMet ? "text-accent-text" : "text-muted",
              )}
            >
              {todayMet
                ? overMs > 0
                  ? `Goal reached · ${formatDuration(overMs)} past your ${formatGoal(data.goalMinutes)} target`
                  : "Goal reached · right on target"
                : `${todayPct}% of your ${formatGoal(data.goalMinutes)} goal · ${formatGoal(Math.ceil(remainingMs / 60_000))} to go`}
            </p>
            {todayLeisure > 0 && (
              <p className="mt-1.5 text-xs text-faint">
                Leisure · <span className="tabular">{formatDuration(todayLeisure)}</span> today (tracked separately)
              </p>
            )}
          </div>

          <div className="flex items-center gap-3">
            <Flame
              size={22}
              strokeWidth={1.7}
              className={cn("shrink-0", streak > 0 ? "text-accent-text" : "text-faint")}
              aria-hidden="true"
            />
            <div>
              <p className="flex items-baseline gap-1.5">
                <span className="font-display text-[2.4rem] leading-none tracking-[-0.03em] tabular">
                  {streak}
                </span>
                <span className="text-[10px] uppercase tracking-[0.18em] text-faint">
                  day streak
                </span>
              </p>
              <p className="mt-1.5 max-w-[250px] text-xs leading-5 text-muted">
                {streakCopy}
              </p>
            </div>
          </div>
        </div>

        <div className="mt-6">
          <div
            role="progressbar"
            aria-label="Today's progress toward the daily goal"
            aria-valuemin={0}
            aria-valuemax={data.goalMinutes}
            aria-valuenow={Math.min(
              data.goalMinutes,
              Math.round(todayTotal / 60_000),
            )}
            aria-valuetext={`${formatDuration(todayTotal)} of ${formatGoal(data.goalMinutes)}`}
            className="relative h-2.5 overflow-hidden rounded-full bg-bg-raised"
          >
            <div
              className="h-full rounded-full bg-accent transition-[width] duration-700 ease-out"
              style={{
                width: `${goalMs > 0 ? Math.min(100, (todayTotal / goalMs) * 100) : 0}%`,
              }}
            />
          </div>
          <div className="mt-2 flex items-center justify-between text-[10px] uppercase tracking-[0.16em] text-faint">
            <span>0h</span>
            <span className={cn(todayMet && "text-accent-text")}>
              {todayMet ? "Goal met" : `${todayPct}%`}
            </span>
            <span>Goal {formatGoal(data.goalMinutes)}</span>
          </div>
        </div>

        <dl className="mt-8 grid grid-cols-3 border-y border-line">
          <div className="flex flex-col justify-between gap-1.5 py-4 pr-3 sm:pr-4">
            <dt className="text-[10px] uppercase leading-4 tracking-[0.14em] text-faint sm:tracking-[0.18em]">
              Last 7 days
            </dt>
            <dd className="font-display text-[1.45rem] leading-none tracking-[-0.02em] tabular sm:text-[1.7rem]">
              {formatDuration(weekTotal)}
            </dd>
          </div>
          <div className="flex flex-col justify-between gap-1.5 border-l border-line px-3 py-4 sm:px-6">
            <dt className="text-[10px] uppercase leading-4 tracking-[0.14em] text-faint sm:tracking-[0.18em]">
              7-day average
            </dt>
            <dd className="font-display text-[1.45rem] leading-none tracking-[-0.02em] tabular sm:text-[1.7rem]">
              {formatDuration(weekAverage)}
            </dd>
          </div>
          <div className="flex flex-col justify-between gap-1.5 border-l border-line py-4 pl-3 sm:pl-6">
            <dt className="text-[10px] uppercase leading-4 tracking-[0.14em] text-faint sm:tracking-[0.18em]">
              Days at goal
            </dt>
            <dd className="font-display text-[1.45rem] leading-none tracking-[-0.02em] tabular sm:text-[1.7rem]">
              {weekAtGoal}{" "}
              <span className="font-sans text-sm font-normal tracking-normal text-faint">
                of 7
              </span>
            </dd>
          </div>
        </dl>
      </section>

      {/* ---------- Subject split ---------- */}
      <section aria-labelledby="split-heading" className="mt-12 border-t border-line pt-8">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
          <div>
            <h2
              id="split-heading"
              className="font-display text-2xl tracking-[-0.03em]"
            >
              By subject
            </h2>
            <p className="mt-1.5 text-xs leading-5 text-muted">
              {rangeMeta.caption}
            </p>
          </div>
          <div
            role="group"
            aria-label="Subject split range"
            className="inline-flex rounded-full border border-line bg-panel p-1"
          >
            {RANGES.map((item) => {
              const pressed = range === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={pressed}
                  onClick={() => setRange(item.id)}
                  className={cn(
                    "h-8 rounded-full px-3.5 text-xs transition-colors duration-200 sm:px-4",
                    pressed
                      ? "bg-accent font-medium text-accent-ink"
                      : "text-muted hover:text-ink",
                  )}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        {splitRows.length === 0 ? (
          <p className="mt-6 border-t border-line pt-5 text-sm leading-6 text-muted">
            {rangeMeta.empty} Switch the range, or start a session on the timer.
          </p>
        ) : (
          <ul className="mt-7 space-y-5">
            {splitRows.map((row) => {
              const subject = subjectMap.get(row.subjectId);
              const kind = subject?.kind ?? "STUDY";
              const color =
                kind === "LEISURE"
                  ? LEISURE_DISPLAY_COLOR
                  : kind === "NEUTRAL"
                    ? NEUTRAL_DISPLAY_COLOR
                    : (subject?.color ?? "var(--faint)");
              const share = splitTotal > 0 ? (row.ms / splitTotal) * 100 : 0;

              return (
                <li key={row.subjectId}>
                  <div className="flex items-baseline justify-between gap-4">
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span
                        className="size-2 shrink-0 rounded-full"
                        style={{ backgroundColor: color }}
                        aria-hidden="true"
                      />
                      <span
                        className={cn(
                          "truncate text-[15px]",
                          kind === "STUDY" ? "text-ink" : "text-muted",
                        )}
                      >
                        {subject?.name ?? "Removed subject"}
                      </span>
                      {kind !== "STUDY" && (
                        <span className="shrink-0 rounded-full border border-line px-1.5 py-0.5 text-[9px] uppercase tracking-[0.14em] text-faint">
                          {kind === "LEISURE" ? "Leisure" : "Neutral"}
                        </span>
                      )}
                      {subject?.archived && (
                        <span className="shrink-0 rounded-full border border-line px-1.5 py-0.5 text-[9px] uppercase tracking-[0.14em] text-faint">
                          Archived
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 text-sm text-ink tabular">
                      {formatDuration(row.ms)}
                      <span className="ml-2 inline-block w-8 text-right text-xs text-faint tabular">
                        {Math.round(share)}%
                      </span>
                    </span>
                  </div>
                  <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-bg-raised">
                    <div
                      className="h-full rounded-full transition-[width] duration-500 ease-out"
                      style={{
                        width: `${Math.min(100, share)}%`,
                        minWidth: row.ms > 0 ? 6 : 0,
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

      {/* ---------- Last 7 days ---------- */}
      <section aria-labelledby="week-bars-heading" className="mt-12 border-t border-line pt-8">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2
            id="week-bars-heading"
            className="font-display text-2xl tracking-[-0.03em]"
          >
            Last 7 days
          </h2>
          <p className="text-xs text-muted">
            Goal line · {formatGoal(data.goalMinutes)} a day
          </p>
        </div>

        <ul className="sr-only">
          {last7.map((day) => (
            <li key={day.dayKey}>
              {formatDayKeyLong(day.dayKey)}: {formatDuration(day.ms)}
              {goalMs > 0 && day.ms >= goalMs ? ", goal met" : ""}
            </li>
          ))}
        </ul>

        <div aria-hidden="true" className="mt-6">
          <div className="relative h-40 sm:h-48">
            <div
              className="absolute inset-x-0 border-t border-dashed border-line-strong"
              style={{ bottom: `${goalLine}%` }}
            />
            <div className="flex h-full items-end gap-2 sm:gap-4">
              {last7.map((day, index) => {
                const isToday = index === last7.length - 1;
                const met = goalMs > 0 && day.ms >= goalMs;
                return (
                  <div
                    key={day.dayKey}
                    className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5"
                  >
                    <span
                      className={cn(
                        "text-[10px] leading-none tabular",
                        isToday ? "text-accent-text" : "text-faint",
                      )}
                    >
                      {formatDuration(day.ms)}
                    </span>
                    <div
                      className={cn(
                        "w-full max-w-[46px] rounded-t-[3px] transition-[height] duration-500 ease-out",
                        day.ms > 0
                          ? isToday
                            ? "bg-accent"
                            : met
                              ? "bg-accent/55"
                              : "bg-line-strong"
                          : "bg-line",
                      )}
                      style={{
                        height: `${Math.max(
                          day.ms > 0 ? 4 : 2,
                          (day.ms / maxMs) * 100,
                        )}%`,
                      }}
                    />
                  </div>
                );
              })}
            </div>
          </div>
          <div className="mt-2 flex gap-2 sm:gap-4">
            {last7.map((day, index) => {
              const isToday = index === last7.length - 1;
              return (
                <div
                  key={day.dayKey}
                  className="flex min-w-0 flex-1 flex-col items-center gap-0.5"
                >
                  <span
                    className={cn(
                      "text-[10px] uppercase tracking-wide",
                      isToday ? "text-accent-text" : "text-faint",
                    )}
                  >
                    {formatDayKeyWeekday(day.dayKey)}
                  </span>
                  <span
                    className={cn(
                      "text-[10px] tabular",
                      isToday ? "text-accent-text" : "text-faint",
                    )}
                  >
                    {Number(day.dayKey.slice(8))}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-[10px] text-faint">
          <span className="flex items-center gap-1.5">
            <span className="size-2 rounded-[2px] bg-accent" aria-hidden="true" />
            Today
          </span>
          <span className="flex items-center gap-1.5">
            <span
              className="size-2 rounded-[2px] bg-accent/55"
              aria-hidden="true"
            />
            Goal met
          </span>
          <span className="flex items-center gap-1.5">
            <span
              className="size-2 rounded-[2px] bg-line-strong"
              aria-hidden="true"
            />
            Below goal
          </span>
        </div>
      </section>

      {/* ---------- Yearly heatmap ---------- */}
      <section aria-labelledby="heatmap-heading" className="mt-12 border-t border-line pt-8">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2
            id="heatmap-heading"
            className="font-display text-2xl tracking-[-0.03em]"
          >
            A year of evenings
          </h2>
          <p className="text-xs text-muted">Last 12 months</p>
        </div>
        <p className="mt-1.5 text-xs leading-5 text-muted">
          Every square is one IST day. Brighter means closer to your daily goal.
        </p>

        <StudyHeatmap
          heatmap={data.heatmap}
          todayKey={todayKey}
          todayMs={todayTotal}
          goalMinutes={data.goalMinutes}
        />
      </section>

      <p className="mt-10 border-t border-line pt-4 text-[11px] leading-5 text-faint">
        Days are grouped in Asia/Kolkata (IST) from UTC timestamps, and sessions
        crossing midnight are split across both days. A forgotten timer over
        three hours counts as three hours until you confirm or trim it on the
        timer.
      </p>
    </div>
  );
}
