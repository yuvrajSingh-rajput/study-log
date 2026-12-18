export function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

/** A clock face for the timer: 0:00:00, 1:04:09, 12:00:00. */
export function formatClock(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

/** Human duration: 2h 14m, 14m, <1m. */
export function formatDuration(ms: number): string {
  if (ms < 60_000) return ms <= 0 ? "0m" : "<1m";

  const totalMinutes = Math.floor(ms / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  if (hours > 0 && minutes > 0) return `${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h`;
  return `${minutes}m`;
}

/** Goal-style duration: 3h 00m, 45m. */
export function formatGoal(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  const hours = Math.floor(safe / 60);
  const remainder = safe % 60;

  if (hours > 0) return `${hours}h ${String(remainder).padStart(2, "0")}m`;
  return `${remainder}m`;
}

export function formatPercent(value: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round(clamp((value / total) * 100, 0, 100));
}
