"use client";

import {
  AlertCircle,
  Check,
  LoaderCircle,
  Pause,
  PictureInPicture2,
  Play,
  Scissors,
  Square,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FloatingTimerPip } from "@/components/timer/floating-timer-pip";
import { MobilePipButton } from "@/components/timer/mobile-pip";
import { SubjectPicker } from "@/components/timer/subject-picker";
import { TimerRing } from "@/components/timer/timer-ring";
import { TodayLedger, type DayTotal, type SubjectTotal } from "@/components/timer/today-ledger";
import { useDocumentPip } from "@/components/timer/use-document-pip";
import { apiRequest, ApiClientError } from "@/lib/client-api";
import { cn } from "@/lib/cn";
import { FORGOTTEN_SESSION_MS } from "@/lib/constants";
import { formatDayKeyLong, formatDayKeyWeekday } from "@/lib/date";
import {
  formatClock,
  formatDuration,
  formatGoal,
  formatPercent,
} from "@/lib/format";
import { istDayKeyFromMs } from "@/lib/stats";
import { sessionBillableMs, sessionElapsedMs } from "@/lib/timer-core";
import type {
  SubjectDto,
  TimerActionResponse,
  TimerState,
} from "@/lib/timer-types";

type TimerAction = "start" | "pause" | "resume" | "stop" | "snooze" | "review";

const BASE_TITLE = "Timer · Study Log";

function TimerSkeleton() {
  return (
    <div className="grid animate-pulse gap-10 lg:grid-cols-[minmax(0,1fr)_370px] lg:gap-12">
      <div className="flex min-h-[600px] flex-col lg:min-h-[calc(100dvh-5rem)] lg:pr-10">
        <div className="flex items-start justify-between">
          <div>
            <div className="h-2.5 w-16 rounded-full bg-line" />
            <div className="mt-3 h-4 w-44 rounded-full bg-line" />
          </div>
          <div className="h-2.5 w-24 rounded-full bg-line" />
        </div>

        <div className="timer-stage flex flex-1 flex-col items-center justify-center">
          <div className="h-7 w-56 rounded-full bg-line" />
          <div className="timer-ring aspect-square rounded-full border border-line" />
          <div className="h-4 w-40 rounded-full bg-line" />
          <div className="h-12 w-44 rounded-full bg-line" />
        </div>
      </div>

      <div className="rounded-[26px] border border-line bg-panel p-5 sm:p-6">
        <div className="h-2.5 w-14 rounded-full bg-line" />
        <div className="mt-4 h-9 w-32 rounded-full bg-line" />
        <div className="mt-3 h-3 w-40 rounded-full bg-line" />
        <div className="mt-8 space-y-4 border-t border-line pt-6">
          <div className="h-3 w-24 rounded-full bg-line" />
          <div className="h-8 rounded-full bg-line" />
          <div className="h-8 rounded-full bg-line" />
          <div className="h-8 rounded-full bg-line" />
        </div>
        <div className="mt-8 border-t border-line pt-6">
          <div className="h-24 rounded-lg bg-line" />
        </div>
      </div>
    </div>
  );
}

export function TimerStudio() {
  const [state, setState] = useState<TimerState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState<TimerAction | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<{ ms: number } | null>(null);
  const [clientNow, setClientNow] = useState(() => Date.now());
  const [offset, setOffset] = useState(0);

  const offsetRef = useRef(0);
  const pendingRef = useRef(false);
  const requestSeqRef = useRef(0);
  const flagRequestRef = useRef(false);
  const midnightRequestRef = useRef(false);
  const lastActiveSubjectRef = useRef<string | null>(null);

  const { supported: pipSupported, pipWindow, openPip } = useDocumentPip();

  const applyState = useCallback((next: TimerState) => {
    const nowClient = Date.now();
    const nextOffset = next.serverNow - nowClient;
    offsetRef.current = nextOffset;
    setOffset(nextOffset);
    setClientNow(nowClient);

    // Keep the subject of the session that just ended selected, so pressing
    // Start again continues the same subject instead of jumping to the first chip.
    if (next.activeSession) {
      lastActiveSubjectRef.current = next.activeSession.subjectId;
    } else {
      const finishedSubjectId = lastActiveSubjectRef.current;
      lastActiveSubjectRef.current = null;
      if (finishedSubjectId) {
        setSelectedId((current) => {
          const stillActive = next.subjects.some(
            (subject) => subject.id === finishedSubjectId && !subject.archived,
          );
          return stillActive ? finishedSubjectId : current;
        });
      }
    }

    setState(next);
  }, []);

  // Initial load (and Retry).
  useEffect(() => {
    let cancelled = false;
    const seq = ++requestSeqRef.current;

    apiRequest<TimerState>("/api/timer/state")
      .then((data) => {
        if (cancelled || seq !== requestSeqRef.current) return;
        applyState(data);
        setLoadError(null);
      })
      .catch((error: unknown) => {
        if (cancelled || seq !== requestSeqRef.current) return;
        setLoadError(
          error instanceof Error ? error.message : "Could not load your timer.",
        );
      });

    return () => {
      cancelled = true;
    };
  }, [applyState, reloadKey]);

  const refreshState = useCallback(
    async (silent = false) => {
      if (pendingRef.current) return;
      const seq = ++requestSeqRef.current;

      try {
        const data = await apiRequest<TimerState>("/api/timer/state");
        if (seq !== requestSeqRef.current) return;
        applyState(data);
      } catch (error) {
        if (!silent) {
          setActionError(
            error instanceof Error ? error.message : "Could not refresh the timer.",
          );
        }
      }
    },
    [applyState],
  );

  const performAction = useCallback(
    async (
      action: TimerAction,
      body?: Record<string, unknown>,
    ): Promise<TimerActionResponse | null> => {
      if (pendingRef.current) return null;
      pendingRef.current = true;
      requestSeqRef.current += 1;
      setBusy(action);
      setActionError(null);
      let shouldSync = false;

      try {
        const result = await apiRequest<TimerActionResponse>(`/api/timer/${action}`, {
          method: "POST",
          body: JSON.stringify(body ?? {}),
        });
        applyState(result.state);
        if (typeof result.savedMs === "number") {
          setSavedNotice({ ms: result.savedMs });
        }
        return result;
      } catch (error) {
        setActionError(
          error instanceof Error ? error.message : "Something went wrong. Try again.",
        );
        if (error instanceof ApiClientError && error.status === 409) {
          shouldSync = true;
        }
        return null;
      } finally {
        pendingRef.current = false;
        setBusy(null);
        if (shouldSync) void refreshState(true);
      }
    },
    [applyState, refreshState],
  );

  // Derived timer values. All hooks below run before any early return.
  const subjects = state?.subjects ?? [];
  const goalMinutes = state?.goalMinutes ?? 0;
  const goalMs = goalMinutes * 60_000;
  const active = state?.activeSession ?? null;
  const pendingReview = state?.pendingReview ?? null;
  const nowMs = clientNow + offset;
  const elapsedMs = active ? sessionElapsedMs(active.segments, nowMs) : 0;
  const running = active?.status === "RUNNING";
  const unconfirmedLive = active
    ? active.needsReview || (!active.reviewedAt && elapsedMs >= FORGOTTEN_SESSION_MS)
    : false;
  const liveBillable = active
    ? sessionBillableMs(active.segments, unconfirmedLive, nowMs)
    : 0;
  const snapshotBillable =
    active && state
      ? sessionBillableMs(
          active.segments,
          active.needsReview && !active.reviewedAt,
          state.serverNow,
        )
      : 0;
  const liveDelta = Math.max(0, liveBillable - snapshotBillable);
  const activeSubjects = subjects.filter((subject) => !subject.archived);
  const fallbackSubjectId = activeSubjects[0]?.id ?? subjects[0]?.id ?? null;
  const pickerValue = active
    ? active.subjectId
    : selectedId && activeSubjects.some((subject) => subject.id === selectedId)
      ? selectedId
      : (fallbackSubjectId ?? "");
  const selectedSubject =
    subjects.find((subject) => subject.id === pickerValue) ??
    activeSubjects[0] ??
    subjects[0] ??
    null;
  const activeSubject = active
    ? (subjects.find((subject) => subject.id === active.subjectId) ?? selectedSubject)
    : selectedSubject;

  const activeKind = activeSubject?.kind ?? "STUDY";
  const studyLiveDelta = activeKind === "STUDY" ? liveDelta : 0;
  const leisureLiveDelta = activeKind === "LEISURE" ? liveDelta : 0;

  const todayTotal = (state?.today.totalMs ?? 0) + studyLiveDelta;
  const todayLeisure = (state?.today.leisureMs ?? 0) + leisureLiveDelta;
  const goalMet = Boolean(state) && todayTotal >= goalMs;
  const serverGoalMet = Boolean(state) && state!.today.totalMs >= goalMs;
  const streak = state
    ? goalMet && !serverGoalMet
      ? state.streak + 1
      : state.streak
    : 0;
  const remainingMs = Math.max(0, goalMs - todayTotal);
  const remainingLabel = `${formatGoal(Math.ceil(remainingMs / 60_000))} to goal`;
  const overMs = Math.max(0, todayTotal - goalMs);
  const percent = formatPercent(todayTotal, goalMs);

  const subjectTotals: SubjectTotal[] = subjects.map((subject) => ({
    id: subject.id,
    name: subject.name,
    color: subject.color,
    kind: subject.kind,
    ms:
      (state?.today.subjectMs[subject.id] ?? 0) +
      (active?.subjectId === subject.id ? liveDelta : 0),
  }));

  const days: DayTotal[] = state
    ? state.days.map((day) => ({
        key: day.key,
        label: formatDayKeyWeekday(day.key),
        ms:
          day.ms +
          (day.key === state.today.dayKey && state.days[state.days.length - 1]?.key === day.key
            ? studyLiveDelta
            : 0),
        isToday: day.key === state.today.dayKey,
      }))
    : [];

  const showForgotten =
    Boolean(active) &&
    !active?.reviewedAt &&
    elapsedMs >= FORGOTTEN_SESSION_MS &&
    (!active?.snoozedUntil || active.snoozedUntil <= nowMs);
  const showReview = Boolean(pendingReview) && !active;
  const toggleBusy = busy === "start" || busy === "pause" || busy === "resume";

  const toggle = useCallback(() => {
    if (pendingRef.current) return;

    if (!active) {
      if (!pickerValue) return;
      // Open the floating window inside the same user gesture as Start.
      if (pipSupported) void openPip();
      void performAction("start", { subjectId: pickerValue });
    } else if (active.status === "RUNNING") {
      void performAction("pause");
    } else {
      void performAction("resume");
    }
  }, [active, openPip, performAction, pickerValue, pipSupported]);

  const stop = useCallback(() => {
    if (pendingRef.current) return;
    void performAction("stop");
  }, [performAction]);

  const snooze = useCallback(() => {
    if (pendingRef.current) return;
    void performAction("snooze");
  }, [performAction]);

  const trimActive = useCallback(() => {
    if (pendingRef.current || !active) return;
    void performAction("review", { sessionId: active.id, action: "trim" });
  }, [active, performAction]);

  const reviewPending = useCallback(
    (action: "keep" | "trim") => {
      if (pendingRef.current || !pendingReview) return;
      void performAction("review", { sessionId: pendingReview.id, action });
    },
    [pendingReview, performAction],
  );

  const handleSubjectUpsert = useCallback((subject: SubjectDto) => {
    // Ignore any refresh that started before this local change.
    requestSeqRef.current += 1;
    setState((previous) => {
      if (!previous) return previous;
      const exists = previous.subjects.some((item) => item.id === subject.id);
      const nextSubjects = exists
        ? previous.subjects.map((item) =>
            item.id === subject.id ? { ...item, ...subject } : item,
          )
        : [...previous.subjects, subject];

      nextSubjects.sort(
        (a, b) =>
          Number(a.archived) - Number(b.archived) ||
          a.sortOrder - b.sortOrder ||
          a.name.localeCompare(b.name),
      );
      return { ...previous, subjects: nextSubjects };
    });
    setSelectedId(subject.id);
  }, []);

  // One-second clock tick while running. Elapsed is always computed from
  // server timestamps; this only asks React to re-read the clock.
  useEffect(() => {
    if (!active || active.status !== "RUNNING") return;

    const tick = () => {
      const currentClient = Date.now();
      setClientNow(currentClient);
      const currentNow = currentClient + offsetRef.current;

      if (
        !active.needsReview &&
        !active.reviewedAt &&
        sessionElapsedMs(active.segments, currentNow) >= FORGOTTEN_SESSION_MS &&
        !flagRequestRef.current
      ) {
        flagRequestRef.current = true;
        void refreshState(true).finally(() => {
          flagRequestRef.current = false;
        });
      }

      if (
        state &&
        istDayKeyFromMs(currentNow) !== state.today.dayKey &&
        !midnightRequestRef.current
      ) {
        midnightRequestRef.current = true;
        void refreshState(true).finally(() => {
          midnightRequestRef.current = false;
        });
      }
    };

    const interval = window.setInterval(tick, 500);
    return () => window.clearInterval(interval);
  }, [active, state, refreshState]);

  // Refresh from the server when the tab regains focus and every 25 seconds,
  // so another device (or the server's 3-hour flag) stays in sync.
  useEffect(() => {
    const poll = () => {
      if (document.visibilityState !== "visible") return;
      void refreshState(true);
    };
    const onFocus = () => void refreshState(true);

    const interval = window.setInterval(poll, 25_000);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [refreshState]);

  useEffect(() => {
    if (!savedNotice) return;
    const timeout = window.setTimeout(() => setSavedNotice(null), 6000);
    return () => window.clearTimeout(timeout);
  }, [savedNotice]);

  // When Document PiP is unsupported, show elapsed time in the tab title.
  const activeSubjectName = activeSubject?.name ?? "";
  useEffect(() => {
    if (pipSupported) return;

    if (!active) {
      document.title = BASE_TITLE;
      return;
    }

    document.title = `${formatClock(elapsedMs)} · ${activeSubjectName || "Study"} · ${
      running ? "Studying" : "Paused"
    }`;

    return () => {
      document.title = BASE_TITLE;
    };
  }, [pipSupported, active, elapsedMs, activeSubjectName, running]);

  // Space toggles start/pause/resume unless the user is typing or interacting
  // with a control or the add-subject popover.
  useEffect(() => {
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
        target instanceof HTMLElement &&
        target.closest(
          "input, textarea, select, button, a, [contenteditable='true'], [role='button'], [role='radio'], [role='switch']",
        )
      ) {
        return;
      }

      if (document.querySelector("dialog[open], [data-subject-form='open']")) return;
      if (!state) return;

      event.preventDefault();
      toggle();
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [state, toggle]);

  if (!state) {
    if (loadError) {
      return (
        <div className="animate-rise mx-auto max-w-md border-t border-line py-16">
          <p className="text-[10px] uppercase tracking-[0.24em] text-faint">
            Timer unavailable
          </p>
          <h1 className="mt-3 font-display text-3xl tracking-[-0.035em]">
            The desk didn&apos;t answer.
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

    return <TimerSkeleton />;
  }

  const statusEyebrow = active
    ? running
      ? `${activeKind === "LEISURE" ? "Leisure" : activeKind === "NEUTRAL" ? "Break" : "Studying"} · ${activeSubject?.name ?? "Session"}`
      : `Paused · ${activeSubject?.name ?? "Session"}`
    : goalMet
      ? "Goal reached"
      : "Today";

  return (
    <>
      <div className="animate-rise grid gap-10 lg:grid-cols-[minmax(0,1fr)_370px] lg:gap-12">
        <section
          aria-labelledby="timer-heading"
          className="flex min-h-[600px] flex-col lg:min-h-[calc(100dvh-5rem)] lg:pr-10"
        >
          <h1 id="timer-heading" className="sr-only">
            Study timer
          </h1>

          <header className="flex items-start justify-between gap-4">
            <div>
              <p className="text-[10px] uppercase tracking-[0.24em] text-faint">Tonight</p>
              <p className="mt-1.5 text-sm text-muted">
                {state ? formatDayKeyLong(state.today.dayKey) : ""}
              </p>
            </div>
            <div className="hidden items-center gap-2 pt-1 text-[10px] uppercase tracking-[0.18em] text-faint sm:flex">
              <span className="size-1.5 rounded-full bg-accent" />
              Report 21:30 IST
            </div>
          </header>

          <div className="timer-stage flex flex-1 flex-col items-center justify-center">
            <div className="flex flex-col items-center gap-2 sm:gap-2.5">
              <span className="text-[10px] uppercase tracking-[0.24em] text-faint">
                Subject
              </span>
              <SubjectPicker
                key={active ? `locked-${active.id}` : "idle"}
                subjects={subjects}
                value={pickerValue}
                onChange={setSelectedId}
                disabled={Boolean(active)}
                onSubjectUpsert={handleSubjectUpsert}
              />
            </div>

            <TimerRing
              progress={goalMs > 0 ? todayTotal / goalMs : 0}
              goalMet={goalMet}
              label={`Today: ${formatDuration(todayTotal)} of ${formatGoal(
                goalMinutes,
              )}. ${percent}% of the daily goal.`}
            >
              <p className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.24em] text-faint">
                {running && (
                  <span className="size-1.5 rounded-full bg-accent" aria-hidden="true" />
                )}
                {statusEyebrow}
              </p>

              <p className="mt-2.5 font-display text-[clamp(1.9rem,20cqi,4.9rem)] leading-none tracking-[-0.055em] tabular sm:mt-3">
                {formatClock(active ? elapsedMs : todayTotal)}
              </p>

              <p className="mt-2.5 max-w-[220px] text-[11px] leading-4 text-muted sm:mt-3">
                {active
                  ? `${formatDuration(todayTotal)} today · ${remainingLabel}`
                  : `${formatDuration(todayTotal)} of ${formatGoal(goalMinutes)} today`}
              </p>
            </TimerRing>

            <p
              key={goalMet ? "met" : "open"}
              className={cn(
                "animate-rise text-sm",
                goalMet ? "text-accent-text" : "text-muted",
              )}
            >
              {goalMet
                ? overMs > 0
                  ? `Goal reached · ${formatDuration(overMs)} past target`
                  : "Goal reached · right on target"
                : remainingLabel}
            </p>

            <div className="flex flex-col items-center gap-3">
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={toggle}
                  disabled={busy !== null || (!active && !pickerValue)}
                  aria-keyshortcuts="Space"
                  className={cn(
                    "inline-flex h-12 min-w-[164px] items-center justify-center gap-2.5 rounded-full px-7 text-sm font-medium transition-[background-color,transform,color,opacity] duration-200 active:scale-[0.985]",
                    "bg-accent text-accent-ink hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-55",
                  )}
                >
                  {toggleBusy ? (
                    <LoaderCircle size={16} strokeWidth={2} className="animate-spin" />
                  ) : running ? (
                    <Pause size={16} strokeWidth={2} fill="currentColor" />
                  ) : (
                    <Play size={16} strokeWidth={2} fill="currentColor" />
                  )}
                  {running ? "Pause" : active ? "Resume" : "Start"}
                </button>

                {active && (
                  <button
                    type="button"
                    onClick={stop}
                    disabled={busy !== null}
                    className="inline-flex h-12 items-center justify-center gap-2 rounded-full border border-line px-5 text-sm text-muted transition-colors duration-200 hover:border-line-strong hover:text-ink disabled:cursor-not-allowed disabled:opacity-55"
                  >
                    <Square size={13} strokeWidth={2} fill="currentColor" />
                    Stop
                  </button>
                )}

                {pipSupported && (
                  <button
                    type="button"
                    onClick={() => void openPip()}
                    aria-pressed={Boolean(pipWindow)}
                    title={
                      pipWindow
                        ? "Floating timer is open"
                        : "Pop out a small always-on-top timer"
                    }
                    className={cn(
                      "inline-flex h-12 items-center justify-center gap-2 rounded-full border px-5 text-sm transition-colors duration-200",
                      pipWindow
                        ? "border-accent/45 bg-accent-soft text-accent-text"
                        : "border-line text-muted hover:border-line-strong hover:text-ink",
                    )}
                  >
                    <PictureInPicture2 size={15} strokeWidth={1.8} />
                    Pop out
                  </button>
                )}

                <MobilePipButton
                  enabled={Boolean(active) && !pipSupported}
                  subjectName={activeSubject?.name ?? "Study"}
                  subjectColor={activeSubject?.color ?? "#F5C451"}
                  status={running ? "running" : "paused"}
                  elapsedMs={elapsedMs}
                />
              </div>

              <p className="flex items-center gap-2 text-[11px] text-faint">
                <kbd className="rounded border border-line bg-panel px-1.5 py-0.5 font-sans text-[10px] text-muted">
                  Space
                </kbd>
                {active ? (running ? "pause" : "resume") : "start"} · one session at a time
              </p>
            </div>

            <div
              aria-live="polite"
              className="flex min-h-5 items-center justify-center text-center text-xs"
            >
              {actionError ? (
                <span
                  role="alert"
                  className="inline-flex items-center gap-1.5 text-danger"
                >
                  <AlertCircle size={13} strokeWidth={2} />
                  {actionError}
                </span>
              ) : savedNotice && !active && !showReview ? (
                <span className="inline-flex items-center gap-1.5 text-success">
                  <Check size={13} strokeWidth={2} />
                  Saved · {formatDuration(savedNotice.ms)}
                </span>
              ) : null}
            </div>

            {showForgotten && active && (
              <div
                role="status"
                className="w-full max-w-[460px] animate-rise rounded-2xl border border-accent/40 bg-accent-soft p-4 text-left"
              >
                <div className="flex gap-3">
                  <AlertCircle
                    size={17}
                    strokeWidth={1.8}
                    className="mt-0.5 shrink-0 text-accent-text"
                  />
                  <div className="min-w-0">
                    <p className="text-sm text-ink">
                      This session has been open for {formatDuration(elapsedMs)}.
                    </p>
                    <p className="mt-1 text-xs leading-5 text-muted">
                      If you left the desk, trim it to a 3-hour block. Until you
                      confirm, only 3 hours count toward stats. Otherwise confirm
                      you are still studying.
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={snooze}
                        disabled={busy !== null}
                        className="inline-flex items-center gap-1.5 rounded-full bg-accent px-3 py-1.5 text-xs font-medium text-accent-ink transition-[filter] hover:brightness-105 disabled:opacity-55"
                      >
                        <Check size={12} strokeWidth={2.2} />
                        Still studying
                      </button>
                      <button
                        type="button"
                        onClick={trimActive}
                        disabled={busy !== null}
                        className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-xs text-ink transition-colors hover:border-line-strong disabled:opacity-55"
                      >
                        <Scissors size={12} strokeWidth={1.8} />
                        Trim to 3h
                      </button>
                      <button
                        type="button"
                        onClick={stop}
                        disabled={busy !== null}
                        className="inline-flex items-center rounded-full px-2 py-1.5 text-xs text-muted transition-colors hover:text-ink disabled:opacity-55"
                      >
                        Stop &amp; review
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {showReview && pendingReview && (
              <div
                role="status"
                className="w-full max-w-[460px] animate-rise rounded-2xl border border-accent/40 bg-accent-soft p-4 text-left"
              >
                <div className="flex gap-3">
                  <AlertCircle
                    size={17}
                    strokeWidth={1.8}
                    className="mt-0.5 shrink-0 text-accent-text"
                  />
                  <div className="min-w-0">
                    <p className="text-[10px] uppercase tracking-[0.18em] text-faint">
                      Needs review
                    </p>
                    <p className="mt-1 text-sm text-ink">
                      Long session saved · {formatDuration(pendingReview.ms)}
                    </p>
                    <p className="mt-1 text-xs leading-5 text-muted">
                      It ran past three hours. Keep the full time, or trim it to a
                      3-hour block. Until you choose, only 3 hours count.
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => reviewPending("keep")}
                        disabled={busy !== null}
                        className="inline-flex items-center gap-1.5 rounded-full bg-accent px-3 py-1.5 text-xs font-medium text-accent-ink transition-[filter] hover:brightness-105 disabled:opacity-55"
                      >
                        <Check size={12} strokeWidth={2.2} />
                        Keep {formatDuration(pendingReview.ms)}
                      </button>
                      <button
                        type="button"
                        onClick={() => reviewPending("trim")}
                        disabled={busy !== null}
                        className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-xs text-ink transition-colors hover:border-line-strong disabled:opacity-55"
                      >
                        <Scissors size={12} strokeWidth={1.8} />
                        Trim to 3h
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          <footer className="hidden items-center justify-between gap-4 border-t border-line pt-4 text-[11px] text-faint sm:flex">
            <span>
              Space to {active ? (running ? "pause" : "resume") : "start"}
            </span>
            <span>Days in IST · saved in UTC</span>
          </footer>
        </section>

        <TodayLedger
          goalMinutes={goalMinutes}
          totalMs={todayTotal}
          leisureMs={todayLeisure}
          subjects={subjectTotals}
          days={days}
          streak={streak}
        />
      </div>

      {pipSupported &&
        pipWindow &&
        createPortal(
          <FloatingTimerPip
            subjectName={selectedSubject?.name ?? "Study"}
            subjectColor={selectedSubject?.color ?? "#F5C451"}
            status={active ? (running ? "running" : "paused") : "idle"}
            displayMs={active ? elapsedMs : 0}
            progress={goalMs > 0 ? todayTotal / goalMs : 0}
            goalMet={goalMet}
            busy={busy !== null}
            onToggle={toggle}
            onStop={stop}
          />,
          pipWindow.document.body,
        )}
    </>
  );
}
