"use client";

import {
  ArrowUpRight,
  Check,
  ChevronDown,
  ListChecks,
  LoaderCircle,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent,
} from "react";
import { apiRequest, ApiClientError } from "@/lib/client-api";
import { cn } from "@/lib/cn";
import { MAX_NOTE_LENGTH } from "@/lib/constants";
import {
  formatDayKey,
  formatDayKeyLong,
  formatIstTime,
  istInputToMs,
  msToIstDateInput,
  msToIstTimeInput,
} from "@/lib/date";
import { formatDuration } from "@/lib/format";
import { istDayKeyFromMs } from "@/lib/stats";
import { sessionBillableMs } from "@/lib/timer-core";
import type {
  ManualSessionDto,
  SessionsResponse,
  SubjectDto,
} from "@/lib/timer-types";

type SubjectWithCount = SubjectDto & { sessionCount?: number };

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const FIVE_MIN_MS = 5 * 60 * 1000;

function sortSessions(list: ManualSessionDto[]): ManualSessionDto[] {
  return [...list].sort((a, b) => {
    const aEnd = a.endedAt ?? a.startedAt;
    const bEnd = b.endedAt ?? b.startedAt;
    return bEnd - aEnd || b.startedAt - a.startedAt;
  });
}

function billableMsAt(session: ManualSessionDto, nowMs: number): number {
  const unconfirmed = session.needsReview && !session.reviewedAt;
  return sessionBillableMs(session.segments, unconfirmed, nowMs);
}

function formatTimeLabel(ms: number): string {
  return formatIstTime(new Date(ms)).toUpperCase();
}

function sessionRangeLabel(
  session: ManualSessionDto,
  nowMs: number,
): { text: string; crossDay: string | null } {
  const startMs = session.startedAt;
  const active = session.status !== "COMPLETED";
  const endMs = session.endedAt ?? nowMs;
  const startKey = istDayKeyFromMs(startMs);
  const endKey = istDayKeyFromMs(endMs);
  const startLabel = formatTimeLabel(startMs);

  if (active) {
    return {
      text: `${startLabel} – now`,
      crossDay: endKey !== startKey ? `now is ${formatDayKey(endKey)}` : null,
    };
  }

  return {
    text: `${startLabel} – ${formatTimeLabel(endMs)}`,
    crossDay: endKey !== startKey ? `ends ${formatDayKey(endKey)}` : null,
  };
}

function SessionsSkeleton() {
  return (
    <div className="mx-auto max-w-3xl animate-pulse pb-6 pt-2 lg:pt-6">
      <div className="border-t border-line pt-6">
        <div className="h-2.5 w-16 rounded-full bg-line" />
        <div className="mt-4 h-10 w-64 max-w-full rounded-full bg-line" />
        <div className="mt-4 h-3 w-full max-w-md rounded-full bg-line" />
      </div>
      <div className="mt-10 space-y-8">
        {[0, 1].map((group) => (
          <div key={group}>
            <div className="flex items-baseline justify-between border-b border-line pb-2">
              <div className="h-4 w-44 rounded-full bg-line" />
              <div className="h-3 w-14 rounded-full bg-line" />
            </div>
            <div className="space-y-4 pt-4">
              <div className="h-12 rounded-xl bg-line" />
              <div className="h-12 rounded-xl bg-line" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function useDialogLifecycle(onClose: () => void, pending: boolean) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pendingRef = useRef(pending);

  useEffect(() => {
    pendingRef.current = pending;
  }, [pending]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    if (!dialog.open) dialog.showModal();

    return () => {
      document.body.style.overflow = previousOverflow;
      if (dialog.open) dialog.close();
    };
  }, []);

  const requestClose = useCallback(() => {
    if (pendingRef.current) return;
    onClose();
  }, [onClose]);

  function handleBackdropClick(event: MouseEvent<HTMLDialogElement>) {
    if (event.target === dialogRef.current) requestClose();
  }

  return { dialogRef, requestClose, handleBackdropClick };
}

type SessionFormDialogProps = {
  mode: "add" | "edit";
  session: ManualSessionDto | null;
  subjects: SubjectWithCount[];
  nowMs: number;
  onClose: () => void;
  onSaved: (session: ManualSessionDto, mode: "add" | "edit") => void;
};

function SessionFormDialog({
  mode,
  session,
  subjects,
  nowMs,
  onClose,
  onSaved,
}: SessionFormDialogProps) {
  const activeSubjects = useMemo(
    () =>
      subjects
        .filter((subject) => !subject.archived)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)),
    [subjects],
  );

  const selectableSubjects = useMemo(() => {
    if (mode === "edit" && session) {
      const current = subjects.find((subject) => subject.id === session.subjectId);
      if (current?.archived) return [...activeSubjects, current];
    }
    return activeSubjects;
  }, [activeSubjects, mode, session, subjects]);

  const initial = useMemo(() => {
    if (mode === "edit" && session) {
      const startMs = session.startedAt;
      const endMs = session.endedAt ?? session.startedAt + HOUR_MS;
      return {
        subjectId: session.subjectId,
        date: msToIstDateInput(startMs),
        startTime: msToIstTimeInput(startMs),
        endTime: msToIstTimeInput(endMs),
        note: session.note ?? "",
      };
    }

    const endMs = Math.floor(nowMs / FIVE_MIN_MS) * FIVE_MIN_MS;
    const startMs = endMs - HOUR_MS;
    return {
      subjectId: activeSubjects[0]?.id ?? "",
      date: msToIstDateInput(startMs),
      startTime: msToIstTimeInput(startMs),
      endTime: msToIstTimeInput(endMs),
      note: "",
    };
  }, [mode, session, nowMs, activeSubjects]);

  const [subjectId, setSubjectId] = useState(initial.subjectId);
  const [date, setDate] = useState(initial.date);
  const [startTime, setStartTime] = useState(initial.startTime);
  const [endTime, setEndTime] = useState(initial.endTime);
  const [note, setNote] = useState(initial.note);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const { dialogRef, requestClose, handleBackdropClick } = useDialogLifecycle(
    onClose,
    pending,
  );

  const startedMs = istInputToMs(date, startTime);
  const rawEndedMs = istInputToMs(date, endTime);
  const overnight = Boolean(startTime && endTime && endTime < startTime);
  const endedMs =
    rawEndedMs === null ? null : overnight ? rawEndedMs + DAY_MS : rawEndedMs;

  let clientTimeError: string | null = null;
  if (startedMs === null || endedMs === null || !date || !startTime || !endTime) {
    clientTimeError = "Enter a date and a start and end time.";
  } else if (endedMs <= startedMs) {
    clientTimeError = "The end time must be after the start time.";
  } else if (endedMs > nowMs + 60_000) {
    clientTimeError = "That ends in the future. Pick an earlier end time.";
  }

  const timeError = fieldErrors.time ?? clientTimeError;
  const noteTooLong = note.trim().length > MAX_NOTE_LENGTH;
  const hasSubjects = selectableSubjects.length > 0;

  let preview: { duration: string; range: string; crossDay: string | null } | null = null;
  if (!clientTimeError && startedMs !== null && endedMs !== null) {
    const startKey = istDayKeyFromMs(startedMs);
    const endKey = istDayKeyFromMs(endedMs);
    preview = {
      duration: formatDuration(endedMs - startedMs),
      range: `${formatTimeLabel(startedMs)} – ${formatTimeLabel(endedMs)}`,
      crossDay:
        endKey !== startKey ? `Ends the next day, ${formatDayKey(endKey)}.` : null,
    };
  }

  function clearFieldError(field: string) {
    setFieldErrors((previous) => {
      if (!(field in previous)) return previous;
      const next = { ...previous };
      delete next[field];
      return next;
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    setError(null);
    if (!subjectId) {
      setFieldErrors((previous) => ({ ...previous, subjectId: "Choose a subject." }));
      return;
    }
    if (clientTimeError || startedMs === null || endedMs === null) {
      return;
    }
    if (noteTooLong) {
      setFieldErrors((previous) => ({
        ...previous,
        note: `Keep notes to ${MAX_NOTE_LENGTH} characters.`,
      }));
      return;
    }

    const payload = {
      subjectId,
      startedAt: startedMs,
      endedAt: endedMs,
      note: note.trim() || null,
    };

    setPending(true);
    try {
      const data =
        mode === "add"
          ? await apiRequest<{ session: ManualSessionDto }>("/api/sessions", {
              method: "POST",
              body: JSON.stringify(payload),
            })
          : await apiRequest<{ session: ManualSessionDto }>(
              `/api/sessions/${session?.id ?? ""}`,
              {
                method: "PATCH",
                body: JSON.stringify(payload),
              },
            );
      onSaved(data.session, mode);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(err.message);
        if (err.payload?.fields) setFieldErrors(err.payload.fields);
      } else {
        setError("Could not save the entry. Try again.");
      }
      setPending(false);
    }
  }

  const title = mode === "add" ? "Add a past session." : "Fix this session.";
  const inputClass =
    "h-11 w-full rounded-xl border border-line bg-bg-raised px-3 text-sm text-ink outline-none transition-colors focus:border-accent/60 disabled:opacity-60 aria-[invalid=true]:border-danger/60";

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="session-dialog-title"
      onCancel={(event) => {
        event.preventDefault();
        requestClose();
      }}
      onClick={handleBackdropClick}
      className="w-[min(480px,calc(100vw-2rem))] rounded-[24px] p-0"
    >
      <form
        onSubmit={handleSubmit}
        noValidate
        className="flex max-h-[min(90dvh,52rem)] flex-col"
      >
        <header className="flex items-start justify-between gap-4 border-b border-line px-5 py-4 sm:px-6">
          <div>
            <p className="text-[10px] uppercase tracking-[0.24em] text-faint">
              {mode === "add" ? "Manual entry" : "Edit entry"}
            </p>
            <h2
              id="session-dialog-title"
              className="mt-1 font-display text-[26px] leading-tight tracking-[-0.035em]"
            >
              {title}
            </h2>
          </div>
          <button
            type="button"
            onClick={requestClose}
            disabled={pending}
            aria-label="Close"
            className="grid size-9 shrink-0 place-items-center rounded-full border border-line text-muted transition-colors hover:border-line-strong hover:text-ink disabled:opacity-50"
          >
            <X size={15} strokeWidth={1.9} />
          </button>
        </header>

        <div className="min-h-0 space-y-4 overflow-y-auto px-5 py-5 sm:px-6">
          {error && (
            <p
              role="alert"
              className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs leading-5 text-danger"
            >
              {error}
            </p>
          )}

          <div>
            <label htmlFor="session-subject" className="block text-xs text-muted">
              Subject
            </label>
            <div className="relative mt-1.5">
              <select
                id="session-subject"
                name="subjectId"
                value={subjectId}
                onChange={(event) => {
                  setSubjectId(event.target.value);
                  clearFieldError("subjectId");
                }}
                disabled={pending || !hasSubjects}
                aria-invalid={fieldErrors.subjectId ? true : undefined}
                aria-describedby={
                  fieldErrors.subjectId ? "session-subject-error" : undefined
                }
                className={cn(inputClass, "appearance-none pr-9")}
              >
                {!hasSubjects && <option value="">No active subjects</option>}
                {selectableSubjects.map((subject) => (
                  <option key={subject.id} value={subject.id}>
                    {subject.name}
                    {subject.archived ? " (archived)" : ""}
                  </option>
                ))}
              </select>
              <ChevronDown
                size={15}
                strokeWidth={1.8}
                className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-faint"
                aria-hidden="true"
              />
            </div>
            {fieldErrors.subjectId && (
              <p
                id="session-subject-error"
                role="alert"
                className="mt-1.5 text-xs text-danger"
              >
                {fieldErrors.subjectId}
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-[1.1fr_1fr_1fr]">
            <div className="col-span-2 sm:col-span-1">
              <label htmlFor="session-date" className="block text-xs text-muted">
                Date (IST)
              </label>
              <input
                id="session-date"
                name="date"
                type="date"
                value={date}
                onChange={(event) => {
                  setDate(event.target.value);
                  clearFieldError("time");
                }}
                disabled={pending}
                aria-invalid={timeError ? true : undefined}
                className={cn(inputClass, "mt-1.5")}
              />
            </div>
            <div>
              <label htmlFor="session-start" className="block text-xs text-muted">
                Start
              </label>
              <input
                id="session-start"
                name="startTime"
                type="time"
                value={startTime}
                onChange={(event) => {
                  setStartTime(event.target.value);
                  clearFieldError("time");
                }}
                disabled={pending}
                aria-invalid={timeError ? true : undefined}
                className={cn(inputClass, "mt-1.5 tabular")}
              />
            </div>
            <div>
              <label htmlFor="session-end" className="block text-xs text-muted">
                End
              </label>
              <input
                id="session-end"
                name="endTime"
                type="time"
                value={endTime}
                onChange={(event) => {
                  setEndTime(event.target.value);
                  clearFieldError("time");
                }}
                disabled={pending}
                aria-invalid={timeError ? true : undefined}
                className={cn(inputClass, "mt-1.5 tabular")}
              />
            </div>
          </div>

          <div aria-live="polite" className="text-xs">
            {timeError ? (
              <p role="alert" className="text-danger">
                {timeError}
              </p>
            ) : preview ? (
              <div className="rounded-xl border border-line bg-bg-raised px-3.5 py-2.5">
                <p className="text-ink">
                  <span className="tabular">{preview.duration}</span>
                  <span className="text-muted"> · {preview.range} IST</span>
                </p>
                {preview.crossDay && (
                  <p className="mt-0.5 text-[11px] text-faint">{preview.crossDay}</p>
                )}
              </div>
            ) : null}
            <p className="mt-1.5 text-[11px] leading-5 text-faint">
              If the end time is earlier than the start time, it counts as the next day.
            </p>
          </div>

          <div>
            <div className="flex items-baseline justify-between gap-3">
              <label htmlFor="session-note" className="text-xs text-muted">
                Note <span className="text-faint">(optional)</span>
              </label>
              <span
                className={cn(
                  "text-[10px] tabular",
                  note.length > MAX_NOTE_LENGTH ? "text-danger" : "text-faint",
                )}
              >
                {note.length}/{MAX_NOTE_LENGTH}
              </span>
            </div>
            <textarea
              id="session-note"
              name="note"
              rows={3}
              maxLength={MAX_NOTE_LENGTH}
              value={note}
              onChange={(event) => {
                setNote(event.target.value);
                clearFieldError("note");
              }}
              disabled={pending}
              placeholder="What did you work through?"
              aria-invalid={fieldErrors.note ? true : undefined}
              aria-describedby={fieldErrors.note ? "session-note-error" : undefined}
              className="mt-1.5 w-full resize-none rounded-xl border border-line bg-bg-raised px-3 py-2.5 text-sm leading-6 text-ink outline-none transition-colors placeholder:text-faint focus:border-accent/60 disabled:opacity-60"
            />
            {fieldErrors.note && (
              <p id="session-note-error" role="alert" className="mt-1.5 text-xs text-danger">
                {fieldErrors.note}
              </p>
            )}
          </div>
        </div>

        <footer className="flex items-center justify-end gap-2 border-t border-line px-5 py-4 sm:px-6">
          <button
            type="button"
            onClick={requestClose}
            disabled={pending}
            className="inline-flex h-10 items-center rounded-full px-4 text-xs text-muted transition-colors hover:text-ink disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={pending || !hasSubjects || Boolean(clientTimeError)}
            className="inline-flex h-10 items-center gap-2 rounded-full bg-accent px-5 text-xs font-medium text-accent-ink transition-[filter] hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {pending && <LoaderCircle size={13} className="animate-spin" />}
            {pending
              ? "Saving…"
              : mode === "add"
                ? "Add session"
                : "Save changes"}
          </button>
        </footer>
      </form>
    </dialog>
  );
}

type DeleteSessionDialogProps = {
  session: ManualSessionDto;
  nowMs: number;
  onClose: () => void;
  onDeleted: (id: string) => void;
};

function DeleteSessionDialog({
  session,
  nowMs,
  onClose,
  onDeleted,
}: DeleteSessionDialogProps) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { dialogRef, requestClose, handleBackdropClick } = useDialogLifecycle(
    onClose,
    pending,
  );

  const dayKey = istDayKeyFromMs(session.startedAt);
  const duration = billableMsAt(session, nowMs);

  async function confirmDelete() {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      await apiRequest<{ ok: true }>(`/api/sessions/${session.id}`, {
        method: "DELETE",
      });
      onDeleted(session.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete the entry. Try again.");
      setPending(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="delete-dialog-title"
      aria-describedby="delete-dialog-description"
      onCancel={(event) => {
        event.preventDefault();
        requestClose();
      }}
      onClick={handleBackdropClick}
      className="w-[min(420px,calc(100vw-2rem))] rounded-[24px] p-0"
    >
      <div className="px-5 py-5 sm:px-6">
        <p className="text-[10px] uppercase tracking-[0.24em] text-faint">Delete entry</p>
        <h2
          id="delete-dialog-title"
          className="mt-1.5 font-display text-[26px] leading-tight tracking-[-0.035em]"
        >
          Remove this session?
        </h2>
        <p
          id="delete-dialog-description"
          className="mt-3 text-sm leading-6 text-muted"
        >
          <span className="text-ink">
            {formatDuration(duration)} of {session.subject.name}
          </span>{" "}
          on {formatDayKeyLong(dayKey)} will be removed from your history. This
          can&apos;t be undone.
        </p>

        {error && (
          <p
            role="alert"
            className="mt-4 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs leading-5 text-danger"
          >
            {error}
          </p>
        )}

        <div className="mt-6 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={requestClose}
            disabled={pending}
            className="inline-flex h-10 items-center rounded-full px-4 text-xs text-muted transition-colors hover:text-ink disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void confirmDelete()}
            disabled={pending}
            className="inline-flex h-10 items-center gap-2 rounded-full border border-danger/40 bg-danger/15 px-5 text-xs font-medium text-danger transition-colors hover:bg-danger/25 disabled:cursor-not-allowed disabled:opacity-55"
          >
            {pending && <LoaderCircle size={13} className="animate-spin" />}
            {pending ? "Deleting…" : "Delete session"}
          </button>
        </div>
      </div>
    </dialog>
  );
}

export function SessionsClient() {
  const [sessions, setSessions] = useState<ManualSessionDto[] | null>(null);
  const [subjects, setSubjects] = useState<SubjectWithCount[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [offset, setOffset] = useState(0);
  const [clientNow, setClientNow] = useState(() => Date.now());
  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimerRef = useRef<number | null>(null);

  const [formState, setFormState] = useState<
    { mode: "add" } | { mode: "edit"; session: ManualSessionDto } | null
  >(null);
  const [deleteTarget, setDeleteTarget] = useState<ManualSessionDto | null>(null);

  const showNotice = useCallback((message: string) => {
    setNotice(message);
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => {
      setNotice(null);
      noticeTimerRef.current = null;
    }, 3500);
  }, []);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    Promise.all([
      apiRequest<SessionsResponse>("/api/sessions?limit=250"),
      apiRequest<{ subjects: SubjectWithCount[] }>("/api/subjects"),
    ])
      .then(([sessionData, subjectData]) => {
        if (cancelled) return;
        const now = Date.now();
        setSessions(sortSessions(sessionData.sessions));
        setSubjects(subjectData.subjects);
        setOffset(sessionData.serverNow - now);
        setClientNow(now);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setLoadError(
          error instanceof Error ? error.message : "Could not load your sessions.",
        );
      });

    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const hasActiveSession = Boolean(
    sessions?.some((session) => session.status !== "COMPLETED"),
  );

  useEffect(() => {
    if (!hasActiveSession) return;
    const interval = window.setInterval(() => setClientNow(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, [hasActiveSession]);

  const nowMs = clientNow + offset;

  const groups = useMemo(() => {
    if (!sessions) return [];
    const map = new Map<string, ManualSessionDto[]>();
    for (const session of sessions) {
      const key = istDayKeyFromMs(session.startedAt);
      const existing = map.get(key);
      if (existing) existing.push(session);
      else map.set(key, [session]);
    }
    return [...map.entries()]
      .sort((a, b) => (a[0] < b[0] ? 1 : -1))
      .map(([dayKey, items]) => ({
        dayKey,
        items,
        totalMs: items.reduce((sum, item) => sum + billableMsAt(item, nowMs), 0),
      }));
  }, [sessions, nowMs]);

  const todayKey = istDayKeyFromMs(nowMs);

  const handleSaved = useCallback(
    (saved: ManualSessionDto, mode: "add" | "edit") => {
      setSessions((previous) => {
        if (!previous) return [saved];
        const exists = previous.some((session) => session.id === saved.id);
        const next = exists
          ? previous.map((session) => (session.id === saved.id ? saved : session))
          : [...previous, saved];
        return sortSessions(next);
      });
      setFormState(null);
      showNotice(
        mode === "add"
          ? `Entry added · ${formatDuration(billableMsAt(saved, Date.now() + offset))}`
          : "Entry updated.",
      );
    },
    [offset, showNotice],
  );

  const handleDeleted = useCallback(
    (id: string) => {
      setSessions((previous) =>
        previous ? previous.filter((session) => session.id !== id) : previous,
      );
      setDeleteTarget(null);
      showNotice("Entry deleted.");
    },
    [showNotice],
  );

  if (!sessions) {
    if (loadError) {
      return (
        <div className="animate-rise mx-auto max-w-2xl border-t border-line py-14">
          <p className="text-[10px] uppercase tracking-[0.24em] text-faint">Sessions</p>
          <h1 className="mt-3 font-display text-3xl tracking-[-0.035em]">
            The log didn&apos;t open.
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
    return <SessionsSkeleton />;
  }

  return (
    <>
      <div className="animate-rise mx-auto max-w-3xl pb-6 pt-2 lg:pt-6">
        <header className="border-t border-line pt-6">
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
            <div>
              <p className="text-[10px] uppercase tracking-[0.24em] text-faint">
                Sessions
              </p>
              <h1 className="mt-3 font-display text-[clamp(2.2rem,6vw,4rem)] leading-[1.02] tracking-[-0.045em] text-balance">
                The study log.
              </h1>
            </div>
            <button
              type="button"
              onClick={() => setFormState({ mode: "add" })}
              className="inline-flex h-11 shrink-0 items-center gap-2 rounded-full bg-accent px-5 text-sm font-medium text-accent-ink transition-[filter] hover:brightness-105"
            >
              <Plus size={15} strokeWidth={2.2} aria-hidden="true" />
              Add entry
            </button>
          </div>
          <p className="mt-4 max-w-xl text-sm leading-6 text-muted">
            Every timer session and manual entry, grouped by the IST day it
            starts. Fix a manual entry, or remove anything that doesn&apos;t belong.
          </p>
        </header>

        {sessions.length === 0 ? (
          <div className="mt-10 rounded-2xl border border-dashed border-line px-5 py-12 text-center">
            <div className="mx-auto grid size-11 place-items-center rounded-full border border-line text-faint">
              <ListChecks size={18} strokeWidth={1.7} aria-hidden="true" />
            </div>
            <h2 className="mt-4 font-display text-2xl tracking-[-0.03em]">
              Nothing on the log yet.
            </h2>
            <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-muted">
              Start the timer for tonight&apos;s first block, or add a past session
              by hand if you studied away from the desk.
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              <Link
                href="/"
                className="inline-flex h-11 items-center rounded-full bg-accent px-5 text-sm font-medium text-accent-ink transition-[filter] hover:brightness-105"
              >
                Start the timer
              </Link>
              <button
                type="button"
                onClick={() => setFormState({ mode: "add" })}
                className="inline-flex h-11 items-center gap-2 rounded-full border border-line px-5 text-sm text-muted transition-colors hover:border-line-strong hover:text-ink"
              >
                <Plus size={14} strokeWidth={2} aria-hidden="true" />
                Add past session
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-10 space-y-10">
            {groups.map((group) => (
              <section key={group.dayKey} aria-labelledby={`day-${group.dayKey}`}>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-line pb-2">
                  <h2
                    id={`day-${group.dayKey}`}
                    className="flex flex-wrap items-center gap-2 text-sm text-ink"
                  >
                    <span>{formatDayKeyLong(group.dayKey)}</span>
                    {group.dayKey === todayKey && (
                      <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[10px] font-medium uppercase tracking-[0.14em] text-accent-text">
                        Today
                      </span>
                    )}
                  </h2>
                  <span className="text-xs text-muted tabular">
                    {formatDuration(group.totalMs)}
                  </span>
                </div>

                <ul className="divide-y divide-line">
                  {group.items.map((session) => {
                    const active = session.status !== "COMPLETED";
                    const needsReview = session.needsReview && !session.reviewedAt;
                    const reviewed =
                      !needsReview &&
                      session.status === "COMPLETED" &&
                      session.source === "TIMER" &&
                      session.reviewedAt !== null;
                    const editable =
                      session.status === "COMPLETED" && session.source === "MANUAL";
                    const deletable = session.status === "COMPLETED";
                    const range = sessionRangeLabel(session, nowMs);
                    const durationMs = billableMsAt(session, nowMs);
                    const startLabel = formatTimeLabel(session.startedAt);

                    return (
                      <li key={session.id} className="py-4">
                        <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
                          <div className="w-[8.25rem] shrink-0 text-xs leading-5 tabular">
                            <p className="text-ink">{range.text}</p>
                            <p className="text-[11px] text-faint">
                              {formatDuration(durationMs)}
                              {range.crossDay ? ` · ${range.crossDay}` : ""}
                            </p>
                          </div>

                          <div className="min-w-0 flex-1 basis-48">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                              <span
                                className="size-2 shrink-0 rounded-full"
                                style={{ backgroundColor: session.subject.color }}
                                aria-hidden="true"
                              />
                              <span className="text-sm text-ink">
                                {session.subject.name}
                              </span>
                              {session.subject.archived && (
                                <span className="text-[10px] text-faint">archived</span>
                              )}
                              {active && (
                                <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-2 py-0.5 text-[10px] uppercase tracking-[0.12em] text-accent-text">
                                  <span
                                    className={cn(
                                      "size-1 rounded-full bg-accent",
                                      session.status === "RUNNING" && "animate-soft-pulse",
                                    )}
                                    aria-hidden="true"
                                  />
                                  {session.status === "RUNNING" ? "Studying" : "Paused"}
                                </span>
                              )}
                              {needsReview && (
                                <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[10px] uppercase tracking-[0.12em] text-accent-text">
                                  Needs review
                                </span>
                              )}
                              {reviewed && (
                                <span className="rounded-full border border-line px-2 py-0.5 text-[10px] uppercase tracking-[0.12em] text-faint">
                                  Reviewed
                                </span>
                              )}
                            </div>

                            {session.note && (
                              <p className="mt-1.5 whitespace-pre-line break-words text-xs leading-5 text-muted">
                                {session.note}
                              </p>
                            )}

                            {needsReview && (
                              <Link
                                href="/"
                                className="mt-1.5 inline-flex items-center gap-1 text-[11px] text-accent-text transition-opacity hover:opacity-80"
                              >
                                {active
                                  ? "Review in timer"
                                  : "Keep or trim in timer"}
                                <ArrowUpRight size={11} strokeWidth={1.9} aria-hidden="true" />
                              </Link>
                            )}
                          </div>

                          <div className="flex shrink-0 items-center gap-1.5">
                            {active && (
                              <Link
                                href="/"
                                className="inline-flex h-9 items-center rounded-full border border-line px-3 text-[11px] text-muted transition-colors hover:border-line-strong hover:text-ink"
                              >
                                Open timer
                              </Link>
                            )}
                            {editable && (
                              <button
                                type="button"
                                onClick={() =>
                                  setFormState({ mode: "edit", session })
                                }
                                aria-label={`Edit ${session.subject.name} session at ${startLabel}`}
                                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line px-3 text-[11px] text-muted transition-colors hover:border-line-strong hover:text-ink"
                              >
                                <Pencil size={12} strokeWidth={1.8} aria-hidden="true" />
                                <span className="hidden sm:inline">Edit</span>
                              </button>
                            )}
                            {deletable && (
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(session)}
                                aria-label={`Delete ${session.subject.name} session at ${startLabel}`}
                                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line px-3 text-[11px] text-muted transition-colors hover:border-danger/40 hover:text-danger"
                              >
                                <Trash2 size={12} strokeWidth={1.8} aria-hidden="true" />
                                <span className="hidden sm:inline">Delete</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}

            <p className="border-t border-line pt-4 text-[11px] leading-5 text-faint">
              Showing the latest {sessions.length} session
              {sessions.length === 1 ? "" : "s"}. A timer session that crosses IST
              midnight is split across days in stats and reports, but listed here
              under the day it started. Timer sessions keep their recorded times;
              delete one and add a manual entry to correct it.
            </p>
          </div>
        )}
      </div>

      {formState && (
        <SessionFormDialog
          key={
            formState.mode === "edit" ? `edit-${formState.session.id}` : "add"
          }
          mode={formState.mode}
          session={formState.mode === "edit" ? formState.session : null}
          subjects={subjects}
          nowMs={nowMs}
          onClose={() => setFormState(null)}
          onSaved={handleSaved}
        />
      )}

      {deleteTarget && (
        <DeleteSessionDialog
          key={deleteTarget.id}
          session={deleteTarget}
          nowMs={nowMs}
          onClose={() => setDeleteTarget(null)}
          onDeleted={handleDeleted}
        />
      )}

      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-24 z-50 flex justify-center px-4 lg:bottom-8"
      >
        {notice && (
          <p className="animate-rise inline-flex items-center gap-2 rounded-full border border-accent/40 bg-panel px-4 py-2 text-xs text-ink shadow-[var(--shadow)]">
            <Check size={13} strokeWidth={2.2} className="text-accent-text" aria-hidden="true" />
            {notice}
          </p>
        )}
      </div>
    </>
  );
}
