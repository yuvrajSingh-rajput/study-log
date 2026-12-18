"use client";

import { Pause, Play, Square } from "lucide-react";
import { Fragment, useEffect, useRef } from "react";
import { cn } from "@/lib/cn";
import { formatClock } from "@/lib/format";

type FloatingTimerPipProps = {
  subjectName: string;
  subjectColor: string;
  status: "idle" | "running" | "paused";
  displayMs: number;
  progress: number;
  goalMet: boolean;
  busy: boolean;
  onToggle: () => void;
  onStop: () => void;
};

export function FloatingTimerPip({
  subjectName,
  subjectColor,
  status,
  displayMs,
  progress,
  goalMet,
  busy,
  onToggle,
  onStop,
}: FloatingTimerPipProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const active = status !== "idle";
  const clockParts = formatClock(displayMs).split(":");
  const pct = goalMet ? 100 : Math.min(100, Math.max(0, Math.round(progress * 100)));

  useEffect(() => {
    const win = rootRef.current?.ownerDocument.defaultView;
    if (!win) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (
        event.code !== "Space" ||
        event.repeat ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey
      ) {
        return;
      }

      const target = event.target;
      if (
        target &&
        typeof (target as Element).closest === "function" &&
        (target as Element).closest(
          "button, a, input, textarea, select, [contenteditable='true'], [role='button']",
        )
      ) {
        return;
      }

      event.preventDefault();
      onToggle();
    }

    win.addEventListener("keydown", handleKeyDown);
    return () => win.removeEventListener("keydown", handleKeyDown);
  }, [onToggle]);

  return (
    <div
      ref={rootRef}
      className="pip-widget flex h-full w-full flex-col overflow-hidden bg-bg text-ink select-none"
    >
      <div className="pip-row flex min-h-0 flex-1 items-center justify-between gap-2 p-3">
        <div className="pip-subject flex min-w-0 flex-1 items-center gap-1.5">
          <span
            className={cn(
              "size-1.5 shrink-0 rounded-full transition-colors duration-200",
              status === "paused" && "bg-[#8A94AD]",
            )}
            style={status === "paused" ? undefined : { backgroundColor: subjectColor }}
            aria-hidden="true"
          />
          <span
            className="pip-muted pip-subject-name truncate text-[11px] leading-tight"
            title={subjectName}
          >
            {subjectName}
          </span>
        </div>

        <p
          className={cn(
            "pip-time shrink-0 font-display text-[clamp(1.1rem,10.7vw,2rem)] font-semibold leading-none tracking-[-0.05em] tabular transition-opacity duration-200",
            status === "paused" ? "opacity-60" : "opacity-100",
          )}
        >
          {active ? (
            clockParts.map((part, index) => (
              <Fragment key={index}>
                {index > 0 && (
                  <span
                    className={status === "running" ? "pip-colon-blink" : undefined}
                    aria-hidden="true"
                  >
                    :
                  </span>
                )}
                <span>{part}</span>
              </Fragment>
            ))
          ) : (
            "Ready"
          )}
        </p>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={onToggle}
            disabled={busy}
            aria-label={
              status === "running"
                ? "Pause timer"
                : active
                  ? "Resume timer"
                  : "Start timer"
            }
            className="pip-btn grid place-items-center rounded-full bg-[#F5C451] text-[#0F1626] transition-[filter,transform] duration-200 hover:brightness-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent active:scale-95 disabled:opacity-50"
          >
            {status === "running" ? (
              <Pause size={14} strokeWidth={2.2} fill="currentColor" aria-hidden="true" />
            ) : (
              <Play size={14} strokeWidth={2.2} fill="currentColor" aria-hidden="true" />
            )}
          </button>

          {active && (
            <button
              type="button"
              onClick={onStop}
              disabled={busy}
              aria-label="Stop timer"
              className="pip-btn grid place-items-center rounded-full border border-line text-muted transition-colors duration-200 hover:border-danger hover:bg-danger/15 hover:text-danger focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent active:scale-95 disabled:opacity-50"
            >
              <Square size={11} strokeWidth={2} fill="currentColor" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <div
        role="progressbar"
        aria-label="Daily goal progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        className="h-[2px] w-full shrink-0 bg-line"
      >
        <div
          className={cn(
            "h-full transition-[width,background-color] duration-300",
            goalMet ? "pip-goal-glow bg-success" : "bg-[#F5C451]",
          )}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
