import { ArrowUpRight, Flame } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/cn";
import {
  LEISURE_DISPLAY_COLOR,
  NEUTRAL_DISPLAY_COLOR,
  type SubjectKindValue,
} from "@/lib/constants";
import { formatDuration, formatGoal } from "@/lib/format";

export type SubjectTotal = {
  id: string;
  name: string;
  color: string;
  kind?: SubjectKindValue;
  ms: number;
};

export type DayTotal = {
  key: string;
  label: string;
  ms: number;
  isToday: boolean;
};

type TodayLedgerProps = {
  goalMinutes: number;
  totalMs: number;
  leisureMs?: number;
  subjects: SubjectTotal[];
  days: DayTotal[];
  streak: number;
};

export function TodayLedger({
  goalMinutes,
  totalMs,
  leisureMs = 0,
  subjects,
  days,
  streak,
}: TodayLedgerProps) {
  const goalMs = goalMinutes * 60_000;
  const goalMet = totalMs >= goalMs;
  const remaining = Math.max(0, goalMs - totalMs);
  const remainingLabel = `${formatGoal(Math.ceil(remaining / 60_000))} to goal`;
  const over = Math.max(0, totalMs - goalMs);
  const activeSubjects = subjects.filter((subject) => subject.ms > 0);

  const maxMs = Math.max(goalMs, ...days.map((day) => day.ms), 1) * 1.08;
  const goalLine = (goalMs / maxMs) * 100;
  const hasDays = days.length > 0;

  return (
    <aside
      aria-label="Today's ledger"
      className="rounded-[26px] border border-line bg-panel p-5 sm:p-6 lg:sticky lg:top-10 lg:self-start"
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-[10px] uppercase tracking-[0.24em] text-faint">Today</p>
          <p className="mt-1.5 font-display text-[34px] leading-none tracking-[-0.03em] tabular">
            {formatDuration(totalMs)}
          </p>
          <p className={cn("mt-2 text-xs", goalMet ? "text-accent-text" : "text-muted")}>
            {goalMet
              ? over > 0
                ? `Goal met · ${formatDuration(over)} past target`
                : "Goal met · right on target"
              : remainingLabel}
          </p>
          {leisureMs > 0 && (
            <p className="mt-1 text-[11px] text-faint">
              Leisure · <span className="tabular">{formatDuration(leisureMs)}</span>
            </p>
          )}
        </div>

        <Link
          href="/settings"
          className="group inline-flex shrink-0 items-center gap-1 rounded-full border border-line px-2.5 py-1 text-[10px] text-muted transition-colors hover:border-line-strong hover:text-ink"
        >
          Goal {formatGoal(goalMinutes)}
          <ArrowUpRight
            size={11}
            strokeWidth={1.8}
            className="transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
          />
        </Link>
      </div>

      <section className="mt-6 border-t border-line pt-5" aria-labelledby="subject-split-heading">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="subject-split-heading" className="text-sm text-ink">
            By subject
          </h2>
          <span className="text-[10px] uppercase tracking-[0.18em] text-faint">Today</span>
        </div>

        {activeSubjects.length === 0 ? (
          <p className="mt-4 text-sm leading-6 text-muted">
            No time on the desk yet. Start a session and the split will appear here.
          </p>
        ) : (
          <ul className="mt-4 space-y-3.5">
            {activeSubjects.map((subject) => {
              const allSubjectTotal = activeSubjects.reduce((sum, s) => sum + s.ms, 0);
              const share = allSubjectTotal > 0 ? (subject.ms / allSubjectTotal) * 100 : 0;
              const kind = subject.kind ?? "STUDY";
              const barColor =
                kind === "LEISURE"
                  ? LEISURE_DISPLAY_COLOR
                  : kind === "NEUTRAL"
                    ? NEUTRAL_DISPLAY_COLOR
                    : subject.color;

              return (
                <li key={subject.id}>
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className="size-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: barColor }}
                        aria-hidden="true"
                      />
                      <span
                        className={cn(
                          "truncate",
                          kind === "STUDY" ? "text-ink" : "text-muted",
                        )}
                      >
                        {subject.name}
                      </span>
                      {kind !== "STUDY" && (
                        <span className="shrink-0 rounded-full border border-line px-1.5 py-0.5 text-[9px] uppercase tracking-[0.12em] text-faint">
                          {kind === "LEISURE" ? "Leisure" : "Neutral"}
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 text-xs text-muted tabular">
                      {formatDuration(subject.ms)}
                    </span>
                  </div>
                  <div className="mt-2 h-1 overflow-hidden rounded-full bg-bg-raised">
                    <div
                      className="h-full rounded-full transition-[width] duration-500 ease-out"
                      style={{ width: `${share}%`, backgroundColor: barColor }}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="mt-6 border-t border-line pt-5" aria-labelledby="week-heading">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="week-heading" className="text-sm text-ink">
            Last 7 days
          </h2>
          <span className="text-[10px] uppercase tracking-[0.18em] text-faint">Goal line</span>
        </div>

        <ul className="sr-only">
          {days.map((day) => (
            <li key={day.key}>
              {day.label}: {formatDuration(day.ms)}
            </li>
          ))}
        </ul>

        <div className="mt-4" aria-hidden="true">
          <div className="relative h-24">
            <div
              className="absolute inset-x-0 border-t border-dashed border-line-strong"
              style={{ bottom: `${goalLine}%` }}
            />
            <div className="flex h-full items-end gap-1.5">
              {hasDays ? (
                days.map((day) => (
                  <div key={day.key} className="flex h-full flex-1 flex-col justify-end">
                    <div
                      className={cn(
                        "w-full rounded-t-[2px] transition-[height] duration-500 ease-out",
                        day.ms > 0
                          ? day.isToday
                            ? "bg-accent"
                            : "bg-line-strong"
                          : "bg-line",
                      )}
                      style={{
                        height: `${Math.max(day.ms > 0 ? 4 : 2, (day.ms / maxMs) * 100)}%`,
                      }}
                    />
                  </div>
                ))
              ) : (
                <div className="flex h-full w-full items-end gap-1.5">
                  {Array.from({ length: 7 }, (_, index) => (
                    <div key={index} className="h-0.5 flex-1 rounded-t-[2px] bg-line" />
                  ))}
                </div>
              )}
            </div>
          </div>
          <div className="mt-2 flex gap-1.5">
            {hasDays
              ? days.map((day) => (
                  <span
                    key={day.key}
                    className={cn(
                      "flex-1 text-center text-[9px] uppercase tracking-wide",
                      day.isToday ? "text-accent-text" : "text-faint",
                    )}
                  >
                    {day.label}
                  </span>
                ))
              : Array.from({ length: 7 }, (_, index) => (
                  <span key={index} className="h-2 flex-1" />
                ))}
          </div>
        </div>
      </section>

      <section className="mt-6 flex items-start gap-3 border-t border-line pt-5" aria-labelledby="streak-heading">
        <Flame
          size={17}
          strokeWidth={1.8}
          className={cn("mt-0.5 shrink-0", streak > 0 ? "text-accent-text" : "text-faint")}
        />
        <div>
          <h2 id="streak-heading" className="text-sm text-ink">
            {streak > 0 ? `${streak} day streak` : "No streak yet"}
          </h2>
          <p className="mt-1 text-xs leading-5 text-muted">
            {streak === 0
              ? `Reach ${formatGoal(goalMinutes)} today to start it.`
              : goalMet
                ? "You met the goal today. Keep the chain intact."
                : `${streak} day${streak === 1 ? "" : "s"} alive through yesterday. Meet today's goal to extend it.`}
          </p>
        </div>
      </section>

      <div className="mt-6 flex items-center gap-2 border-t border-line pt-4 text-[10px] uppercase tracking-[0.16em] text-faint">
        <span className="size-1.5 rounded-full bg-accent" />
        Daily report · 21:30 IST
      </div>
    </aside>
  );
}
