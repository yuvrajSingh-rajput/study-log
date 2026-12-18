import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

type TimerRingProps = {
  progress: number;
  goalMet?: boolean;
  label: string;
  children: ReactNode;
  className?: string;
};

const RADIUS = 188;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

export function TimerRing({ progress, goalMet = false, label, children, className }: TimerRingProps) {
  const safeProgress = Math.min(Math.max(progress, 0), 1);
  const dashOffset = CIRCUMFERENCE * (1 - safeProgress);

  return (
    <div
      className={cn("timer-ring relative aspect-square", className)}
      role="img"
      aria-label={label}
    >
      <svg viewBox="0 0 400 400" className="absolute inset-0 size-full -rotate-90" aria-hidden="true">
        <circle
          cx="200"
          cy="200"
          r={RADIUS}
          fill="none"
          stroke="var(--ring-track)"
          strokeWidth="2"
        />
        <circle
          cx="200"
          cy="200"
          r={RADIUS}
          fill="none"
          stroke="var(--accent)"
          strokeWidth={goalMet ? 4 : 3}
          strokeLinecap="round"
          strokeDasharray={CIRCUMFERENCE}
          strokeDashoffset={dashOffset}
          className="transition-[stroke-dashoffset,stroke-width] duration-700 ease-out"
        />
      </svg>

      <div className="absolute inset-0 flex flex-col items-center justify-center px-5 text-center">
        {children}
      </div>
    </div>
  );
}
