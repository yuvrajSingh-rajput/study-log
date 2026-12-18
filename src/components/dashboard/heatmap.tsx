"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { cn } from "@/lib/cn";
import {
  buildHeatWeeks,
  heatLevel,
  heatMonthLabels,
  type HeatCell,
} from "@/lib/dashboard";
import type { DashboardDayDto } from "@/lib/dashboard-types";
import { formatDayKeyLong } from "@/lib/date";
import { formatDuration, formatPercent } from "@/lib/format";

const WEEKDAY_LABELS = ["Mon", "", "Wed", "", "Fri", "", ""];

type StudyHeatmapProps = {
  heatmap: DashboardDayDto[];
  todayKey: string;
  /** Today's live total, including a running timer. */
  todayMs: number;
  goalMinutes: number;
};

export function StudyHeatmap({
  heatmap,
  todayKey,
  todayMs,
  goalMinutes,
}: StudyHeatmapProps) {
  const goalMs = goalMinutes * 60_000;
  const weeks = useMemo(() => buildHeatWeeks(heatmap, todayKey), [heatmap, todayKey]);
  const flat = useMemo(() => weeks.flat(), [weeks]);
  const monthLabels = useMemo(() => heatMonthLabels(weeks), [weeks]);

  const todayIndex = useMemo(() => {
    const index = flat.findIndex((cell) => cell.dayKey === todayKey);
    return index >= 0 ? index : flat.length - 1;
  }, [flat, todayKey]);

  const [pickedKey, setPickedKey] = useState<string | null>(null);
  const pickedIndex = pickedKey
    ? flat.findIndex((cell) => cell.dayKey === pickedKey)
    : -1;
  const activeIndex =
    pickedIndex >= 0 && pickedIndex <= todayIndex ? pickedIndex : todayIndex;
  const selected: HeatCell =
    flat[activeIndex] ?? { dayKey: todayKey, ms: 0, future: false };

  const scrollRef = useRef<HTMLDivElement>(null);
  const cellRefs = useRef(new Map<string, HTMLButtonElement>());

  // Start scrolled to the right edge so today (the newest day) is in view.
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [flat.length, todayKey]);

  const msFor = (cell: HeatCell) => (cell.dayKey === todayKey ? todayMs : cell.ms);

  let daysStudied = 0;
  let daysAtGoal = 0;
  let bestCell: HeatCell | null = null;
  let bestMs = 0;

  for (let index = 0; index <= todayIndex; index += 1) {
    const cell = flat[index];
    if (!cell) continue;
    const ms = msFor(cell);
    if (ms > 0) daysStudied += 1;
    if (goalMs > 0 && ms >= goalMs) daysAtGoal += 1;
    if (ms > bestMs) {
      bestMs = ms;
      bestCell = cell;
    }
  }

  const elapsedDays = todayIndex + 1;
  const selectedMs = msFor(selected);
  const selectedMet = goalMs > 0 && selectedMs >= goalMs;
  const selectedPct = formatPercent(selectedMs, goalMs);
  const selectedLabel =
    selected.dayKey === todayKey
      ? `Today · ${formatDayKeyLong(selected.dayKey)}`
      : `${formatDayKeyLong(selected.dayKey)} ${selected.dayKey.slice(0, 4)}`;

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement | null;
    const dayKey = target?.dataset?.day;
    if (!dayKey) return;
    const index = flat.findIndex((cell) => cell.dayKey === dayKey);
    if (index < 0) return;

    let next = index;
    switch (event.key) {
      case "ArrowUp":
        next = index - 1;
        break;
      case "ArrowDown":
        next = index + 1;
        break;
      case "ArrowLeft":
        next = index - 7;
        break;
      case "ArrowRight":
        next = index + 7;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = todayIndex;
        break;
      default:
        return;
    }

    event.preventDefault();
    next = Math.max(0, Math.min(todayIndex, next));
    const nextKey = flat[next]?.dayKey;
    if (!nextKey) return;
    setPickedKey(nextKey);
    cellRefs.current.get(nextKey)?.focus();
  }

  if (flat.length === 0) return null;

  return (
    <div className="mt-3">
      <p className="text-xs leading-5 text-muted">
        Studied on <span className="text-ink tabular">{daysStudied}</span> of{" "}
        <span className="tabular">{elapsedDays}</span> days · goal met on{" "}
        <span className="text-ink tabular">{daysAtGoal}</span>
        {bestCell && (
          <>
            {" "}
            · best day{" "}
            <span className="text-ink tabular">{formatDuration(bestMs)}</span> on{" "}
            {formatDayKeyLong(bestCell.dayKey)}
          </>
        )}
      </p>

      <div
        className="mt-3 flex min-h-5 flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm"
        aria-live="polite"
      >
        <span className="text-ink">{selectedLabel}</span>
        <span className="text-faint" aria-hidden="true">
          ·
        </span>
        {selectedMs > 0 ? (
          <>
            <span className="tabular text-muted">{formatDuration(selectedMs)}</span>
            <span className="text-faint" aria-hidden="true">
              ·
            </span>
            {selectedMet ? (
              <span className="text-accent-text">Goal met</span>
            ) : (
              <span className="tabular text-faint">{selectedPct}% of goal</span>
            )}
          </>
        ) : (
          <span className="text-faint">No time logged</span>
        )}
      </div>

      {/* Negative margin + padding keeps the selection ring around edge cells
          from being clipped by the scroll container. */}
      <div
        ref={scrollRef}
        className="heatmap-scroll -mx-1.5 mt-1.5 overflow-x-auto px-1.5 pb-2 pt-1"
      >
        <div className="min-w-[780px]">
          <div className="flex" aria-hidden="true">
            <div className="w-8 shrink-0" />
            <div
              className="grid flex-1 gap-[3px]"
              style={{
                gridTemplateColumns: `repeat(${weeks.length}, minmax(0, 1fr))`,
              }}
            >
              {monthLabels.map((label) => (
                <span
                  key={`${label.col}-${label.label}`}
                  className="whitespace-nowrap text-[10px] leading-4 text-faint"
                  style={{
                    gridColumnStart: label.col + 1,
                    gridColumnEnd: `span ${Math.min(4, weeks.length - label.col)}`,
                  }}
                >
                  {label.label}
                </span>
              ))}
            </div>
          </div>

          <div className="mt-1.5 flex">
            <div
              aria-hidden="true"
              className="grid w-8 shrink-0 gap-[3px] pr-2 text-right text-[9px] leading-none text-faint"
              style={{ gridTemplateRows: "repeat(7, minmax(0, 1fr))" }}
            >
              {WEEKDAY_LABELS.map((label, index) => (
                <span key={index} className="self-center">
                  {label}
                </span>
              ))}
            </div>

            <div
              role="group"
              aria-label={`Daily study heatmap for the last 12 months. Studied on ${daysStudied} days, goal met on ${daysAtGoal}. Use arrow keys to move between days.`}
              className="grid flex-1 gap-[3px]"
              style={{
                gridTemplateColumns: `repeat(${weeks.length}, minmax(0, 1fr))`,
                gridTemplateRows: "repeat(7, minmax(0, 1fr))",
                gridAutoFlow: "column",
              }}
              onKeyDown={handleKeyDown}
            >
              {flat.map((cell, index) => {
                if (cell.future || index > todayIndex) {
                  return (
                    <span
                      key={cell.dayKey}
                      aria-hidden="true"
                      className="aspect-square w-full"
                    />
                  );
                }

                const ms = msFor(cell);
                const level = heatLevel(ms, goalMs);
                const isToday = cell.dayKey === todayKey;
                const isSelected = cell.dayKey === selected.dayKey;
                const dateLabel = `${formatDayKeyLong(cell.dayKey)} ${cell.dayKey.slice(0, 4)}`;
                const description =
                  ms > 0
                    ? `${formatDuration(ms)}, ${
                        goalMs > 0 && ms >= goalMs
                          ? "goal met"
                          : `${formatPercent(ms, goalMs)}% of goal`
                      }`
                    : "no study time";

                return (
                  <button
                    key={cell.dayKey}
                    type="button"
                    ref={(element) => {
                      if (element) cellRefs.current.set(cell.dayKey, element);
                      else cellRefs.current.delete(cell.dayKey);
                    }}
                    data-day={cell.dayKey}
                    tabIndex={isSelected ? 0 : -1}
                    aria-label={`${dateLabel}: ${description}`}
                    aria-current={isToday ? "date" : undefined}
                    onFocus={() => setPickedKey(cell.dayKey)}
                    onMouseEnter={() => setPickedKey(cell.dayKey)}
                    onClick={() => setPickedKey(cell.dayKey)}
                    className={cn(
                      "heat-cell aspect-square w-full rounded-[3px]",
                      isToday && "heat-cell-today",
                    )}
                    style={{
                      backgroundColor: `var(--heat-${level})`,
                      ...(isSelected
                        ? {
                            boxShadow:
                              "0 0 0 2px var(--bg), 0 0 0 3.5px var(--heat-ring)",
                          }
                        : null),
                    }}
                  />
                );
              })}
            </div>
          </div>
        </div>
      </div>

      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-[10px] leading-4 text-faint">
        <span>Each square is one IST day. Arrow keys move across the grid.</span>
        <div className="flex items-center gap-1.5" aria-hidden="true">
          <span>Less</span>
          {[0, 1, 2, 3, 4].map((level) => (
            <span
              key={level}
              className="size-[11px] rounded-[3px]"
              style={{ backgroundColor: `var(--heat-${level})` }}
            />
          ))}
          <span>More</span>
        </div>
      </div>
    </div>
  );
}
