"use client";

import { Pause, Play, Square } from "lucide-react";
import { cn } from "@/lib/cn";
import { formatClock } from "@/lib/format";

type FloatingTimerPipProps = {
  subjectName: string;
  subjectColor: string;
  status: "idle" | "running" | "paused";
  displayMs: number;
  caption: string;
  busy: boolean;
  onToggle: () => void;
  onStop: () => void;
};

export function FloatingTimerPip({
  subjectName,
  subjectColor,
  status,
  displayMs,
  caption,
  busy,
  onToggle,
  onStop,
}: FloatingTimerPipProps) {
  const active = status !== "idle";

  return (
    <div className="flex h-full w-full flex-col justify-between bg-bg px-3.5 py-3 text-ink">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className="size-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: subjectColor }}
            aria-hidden="true"
          />
          <span className="truncate text-[11px] font-medium text-muted">
            {subjectName}
          </span>
        </div>
        <span className="flex shrink-0 items-center gap-1.5 text-[9px] uppercase tracking-[0.18em] text-faint">
          {status === "running" && (
            <span className="size-1.5 rounded-full bg-accent" aria-hidden="true" />
          )}
          {status === "running" ? "Studying" : status === "paused" ? "Paused" : "Ready"}
        </span>
      </div>

      <div className="flex items-end justify-between gap-2">
        <div className="min-w-0">
          <p className="font-display text-[31px] leading-none tracking-[-0.045em] tabular">
            {formatClock(displayMs)}
          </p>
          <p className="mt-1 truncate text-[9px] leading-3 text-faint">{caption}</p>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 pb-0.5">
          <button
            type="button"
            onClick={onToggle}
            disabled={busy}
            aria-label={status === "running" ? "Pause timer" : active ? "Resume timer" : "Start timer"}
            title={status === "running" ? "Pause" : active ? "Resume" : "Start"}
            className={cn(
              "grid size-9 place-items-center rounded-full bg-accent text-accent-ink transition-[filter,transform] duration-200 hover:brightness-105 active:scale-95 disabled:opacity-50",
            )}
          >
            {status === "running" ? (
              <Pause size={14} strokeWidth={2.2} fill="currentColor" />
            ) : (
              <Play size={14} strokeWidth={2.2} fill="currentColor" />
            )}
          </button>

          {active && (
            <button
              type="button"
              onClick={onStop}
              disabled={busy}
              aria-label="Stop timer"
              title="Stop"
              className="grid size-9 place-items-center rounded-full border border-line text-muted transition-colors duration-200 hover:border-line-strong hover:text-ink disabled:opacity-50"
            >
              <Square size={11} strokeWidth={2} fill="currentColor" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
