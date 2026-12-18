"use client";

import {
  Archive,
  ArrowDown,
  ArrowUp,
  Check,
  Download,
  LoaderCircle,
  LogOut,
  RotateCcw,
  Sparkles,
  Target,
  Upload,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { InstallAppSection } from "@/components/pwa/pwa-support";
import { apiRequest } from "@/lib/client-api";
import { cn } from "@/lib/cn";
import {
  DEFAULT_GOAL_MINUTES,
  MAX_GOAL_MINUTES,
  MAX_GOALS_INTERESTS_LENGTH,
  MAX_SUBJECT_NAME,
  MIN_GOAL_MINUTES,
  SUBJECT_COLORS,
  SUBJECT_KINDS,
  type SubjectKindValue,
} from "@/lib/constants";
import { formatGoal } from "@/lib/format";
import type { SubjectDto } from "@/lib/timer-types";

type SubjectWithCount = SubjectDto & { sessionCount?: number };

type MutationResult = {
  error?: string;
  subject?: SubjectWithCount;
};

const KIND_LABELS: Record<SubjectKindValue, string> = {
  STUDY: "Study",
  LEISURE: "Leisure",
  NEUTRAL: "Neutral",
};

function sortSubjects(list: SubjectWithCount[]): SubjectWithCount[] {
  return [...list].sort(
    (a, b) =>
      Number(a.archived) - Number(b.archived) ||
      a.sortOrder - b.sortOrder ||
      a.name.localeCompare(b.name),
  );
}

function minutesToHoursInput(minutes: number): string {
  const hours = minutes / 60;
  return Number.isInteger(hours) ? String(hours) : String(Math.round(hours * 100) / 100);
}

function colorName(value: string): string {
  return (
    SUBJECT_COLORS.find((color) => color.value === value.toUpperCase())?.name ?? "Colour"
  );
}

function SettingsSkeleton() {
  return (
    <div className="mx-auto max-w-3xl animate-pulse py-6 lg:py-10">
      <div className="border-t border-line pt-6">
        <div className="h-2.5 w-16 rounded-full bg-line" />
        <div className="mt-4 h-10 w-72 max-w-full rounded-full bg-line" />
        <div className="mt-4 h-3 w-full max-w-md rounded-full bg-line" />
      </div>
      <div className="mt-10 border-t border-line pt-6">
        <div className="h-4 w-28 rounded-full bg-line" />
        <div className="mt-5 h-11 w-52 rounded-full bg-line" />
      </div>
      <div className="mt-10 border-t border-line pt-6">
        <div className="h-4 w-24 rounded-full bg-line" />
        <div className="mt-5 space-y-3">
          <div className="h-14 rounded-xl bg-line" />
          <div className="h-14 rounded-xl bg-line" />
          <div className="h-14 rounded-xl bg-line" />
        </div>
      </div>
    </div>
  );
}

type SubjectRowProps = {
  subject: SubjectWithCount;
  archived?: boolean;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  reorderBusy?: boolean;
  onRename: (id: string, name: string) => Promise<MutationResult>;
  onRecolor: (id: string, color: string) => Promise<MutationResult>;
  onChangeKind: (id: string, kind: SubjectKindValue) => Promise<MutationResult>;
  onSetArchived: (id: string, archived: boolean) => Promise<MutationResult>;
  onMove: (id: string, direction: -1 | 1) => void;
};

function SubjectRow({
  subject,
  archived = false,
  canMoveUp = false,
  canMoveDown = false,
  reorderBusy = false,
  onRename,
  onRecolor,
  onChangeKind,
  onSetArchived,
  onMove,
}: SubjectRowProps) {
  const [name, setName] = useState(subject.name);
  const [renaming, setRenaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [recoloring, setRecoloring] = useState<string | null>(null);
  const [changingKind, setChangingKind] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [archiving, setArchiving] = useState(false);

  const skipBlurRef = useRef(false);
  const renamingRef = useRef(false);
  const paletteButtonRef = useRef<HTMLButtonElement>(null);
  const confirmButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (confirmArchive) confirmButtonRef.current?.focus();
  }, [confirmArchive]);

  const trimmed = name.trim().replace(/\s+/g, " ");
  const dirty = trimmed !== subject.name;
  const count = subject.sessionCount ?? 0;

  async function commitRename() {
    if (renamingRef.current) return;
    if (!trimmed) {
      setName(subject.name);
      setError(null);
      return;
    }
    if (!dirty) {
      setName(subject.name);
      return;
    }

    renamingRef.current = true;
    setRenaming(true);
    setError(null);
    const result = await onRename(subject.id, trimmed);
    renamingRef.current = false;
    setRenaming(false);

    if (result.error) {
      setError(result.error);
      return;
    }
    setName(result.subject?.name ?? trimmed);
  }

  async function pickColor(value: string) {
    if (recoloring) return;
    if (value === subject.color.toUpperCase()) {
      setPaletteOpen(false);
      paletteButtonRef.current?.focus();
      return;
    }

    setRecoloring(value);
    setError(null);
    const result = await onRecolor(subject.id, value);
    setRecoloring(null);
    if (result.error) {
      setError(result.error);
      return;
    }
    setPaletteOpen(false);
    paletteButtonRef.current?.focus();
  }

  async function archiveNow() {
    if (archiving) return;
    setArchiving(true);
    setError(null);
    const result = await onSetArchived(subject.id, true);
    setArchiving(false);
    setConfirmArchive(false);
    if (result.error) setError(result.error);
  }

  async function restore() {
    if (archiving) return;
    setArchiving(true);
    setError(null);
    const result = await onSetArchived(subject.id, false);
    setArchiving(false);
    if (result.error) setError(result.error);
  }

  async function pickKind(nextKind: SubjectKindValue) {
    if (changingKind || nextKind === subject.kind) return;
    setChangingKind(true);
    setError(null);
    const result = await onChangeKind(subject.id, nextKind);
    setChangingKind(false);
    if (result.error) setError(result.error);
  }

  if (archived) {
    return (
      <li className="py-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span
            className="size-2 shrink-0 rounded-full opacity-70"
            style={{ backgroundColor: subject.color }}
            aria-hidden="true"
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <p className="truncate text-sm text-muted">{subject.name}</p>
              {subject.kind !== "STUDY" && (
                <span className="shrink-0 rounded-full border border-line px-1.5 py-0.5 text-[9px] uppercase tracking-[0.12em] text-faint">
                  {KIND_LABELS[subject.kind]}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-[10px] text-faint">
              {count} session{count === 1 ? "" : "s"} kept in history
            </p>
          </div>
          <button
            type="button"
            onClick={() => void restore()}
            disabled={archiving}
            aria-label={`Restore ${subject.name}`}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-line px-3 text-[11px] text-muted transition-colors hover:border-line-strong hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
          >
            {archiving ? (
              <LoaderCircle size={12} className="animate-spin" />
            ) : (
              <RotateCcw size={12} strokeWidth={1.9} />
            )}
            Restore
          </button>
        </div>
        {error && (
          <p role="alert" className="mt-2 text-xs leading-5 text-danger">
            {error}
          </p>
        )}
      </li>
    );
  }

  return (
    <li
      className="py-2.5"
      onKeyDown={(event) => {
        if (event.key === "Escape" && paletteOpen && !recoloring) {
          event.stopPropagation();
          setPaletteOpen(false);
          paletteButtonRef.current?.focus();
        }
      }}
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
        <button
          ref={paletteButtonRef}
          type="button"
          onClick={() => setPaletteOpen((open) => !open)}
          aria-expanded={paletteOpen}
          aria-label={`Change colour for ${subject.name} (currently ${colorName(subject.color)})`}
          title="Change colour"
          className="grid size-9 shrink-0 place-items-center rounded-full transition-colors hover:bg-bg-raised"
        >
          <span
            className={cn(
              "size-4 rounded-full transition-shadow",
              paletteOpen && "ring-2 ring-ink/50 ring-offset-2 ring-offset-panel",
            )}
            style={{ backgroundColor: subject.color }}
            aria-hidden="true"
          />
        </button>

        <div className="min-w-0 flex-1 basis-36">
          <input
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              if (error) setError(null);
            }}
            onBlur={() => {
              if (skipBlurRef.current) {
                skipBlurRef.current = false;
                return;
              }
              void commitRename();
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void commitRename();
              } else if (event.key === "Escape") {
                if (renamingRef.current) return;
                skipBlurRef.current = true;
                setName(subject.name);
                setError(null);
                event.currentTarget.blur();
              }
            }}
            maxLength={MAX_SUBJECT_NAME}
            spellCheck={false}
            autoComplete="off"
            aria-label={`Rename ${subject.name}`}
            disabled={renaming}
            className="h-8 w-full rounded-lg border border-transparent bg-transparent px-2 text-sm text-ink outline-none transition-colors hover:border-line focus:border-accent/60 focus:bg-bg-raised disabled:opacity-60"
          />
          <p className="px-2 text-[10px] leading-4 text-faint">
            {count} session{count === 1 ? "" : "s"}
          </p>
        </div>

        <div className="flex flex-wrap shrink-0 items-center gap-1">
          <div
            role="group"
            aria-label={`Type for ${subject.name}`}
            className="mr-1 inline-flex rounded-full border border-line bg-bg-raised p-0.5"
          >
            {SUBJECT_KINDS.map((kind) => {
              const active = subject.kind === kind;
              return (
                <button
                  key={kind}
                  type="button"
                  onClick={() => void pickKind(kind)}
                  disabled={changingKind || reorderBusy || renaming}
                  aria-pressed={active}
                  className={cn(
                    "rounded-full px-2 py-1 text-[10px] transition-colors disabled:opacity-50",
                    active
                      ? "bg-accent-soft font-medium text-accent-text"
                      : "text-faint hover:text-muted",
                  )}
                >
                  {KIND_LABELS[kind]}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => onMove(subject.id, -1)}
            disabled={!canMoveUp || reorderBusy || renaming}
            aria-label={`Move ${subject.name} up`}
            title="Move up"
            className="grid size-8 place-items-center rounded-full border border-line text-muted transition-colors hover:border-line-strong hover:text-ink disabled:cursor-not-allowed disabled:opacity-35"
          >
            <ArrowUp size={14} strokeWidth={1.8} />
          </button>
          <button
            type="button"
            onClick={() => onMove(subject.id, 1)}
            disabled={!canMoveDown || reorderBusy || renaming}
            aria-label={`Move ${subject.name} down`}
            title="Move down"
            className="grid size-8 place-items-center rounded-full border border-line text-muted transition-colors hover:border-line-strong hover:text-ink disabled:cursor-not-allowed disabled:opacity-35"
          >
            <ArrowDown size={14} strokeWidth={1.8} />
          </button>
          <button
            type="button"
            onClick={() => {
              setError(null);
              setPaletteOpen(false);
              setConfirmArchive(true);
            }}
            disabled={archiving || reorderBusy || renaming}
            aria-label={`Archive ${subject.name}`}
            title="Archive (keeps its history)"
            className="ml-0.5 inline-flex h-8 items-center gap-1.5 rounded-full border border-line px-2.5 text-[11px] text-muted transition-colors hover:border-line-strong hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Archive size={12} strokeWidth={1.8} />
            Archive
          </button>
        </div>
      </div>

      {paletteOpen && (
        <div
          role="group"
          aria-label={`Colour for ${subject.name}`}
          className="animate-fade-in mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-line bg-bg-raised px-3 py-2.5"
        >
          <span className="mr-1 text-[10px] uppercase tracking-[0.18em] text-faint">
            Colour
          </span>
          {SUBJECT_COLORS.map((option) => {
            const current = option.value === subject.color.toUpperCase();
            const saving = recoloring === option.value;
            return (
              <button
                key={option.value}
                type="button"
                onClick={() => void pickColor(option.value)}
                disabled={Boolean(recoloring)}
                aria-label={`${option.name}${current ? " (current)" : ""}`}
                aria-pressed={current}
                title={option.name}
                className={cn(
                  "grid size-7 place-items-center rounded-full border-2 transition-transform hover:scale-105 disabled:cursor-not-allowed",
                  current ? "border-ink" : "border-transparent",
                )}
                style={{ backgroundColor: option.value }}
              >
                {saving ? (
                  <LoaderCircle size={13} className="animate-spin text-[#0F1626]" />
                ) : current ? (
                  <Check size={13} strokeWidth={2.5} className="text-[#0F1626]" aria-hidden="true" />
                ) : null}
              </button>
            );
          })}
        </div>
      )}

      {confirmArchive && (
        <div
          role="group"
          aria-label={`Confirm archiving ${subject.name}`}
          onKeyDown={(event) => {
            if (event.key === "Escape" && !archiving) {
              event.stopPropagation();
              setConfirmArchive(false);
            }
          }}
          className="animate-fade-in mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-line bg-bg-raised px-3 py-2 text-xs text-muted"
        >
          <span className="min-w-0 flex-1 basis-44 leading-5">
            Archive “{subject.name}”? Past sessions stay in your history.
          </span>
          <button
            type="button"
            onClick={() => setConfirmArchive(false)}
            disabled={archiving}
            className="inline-flex h-8 items-center rounded-full px-3 text-xs text-muted transition-colors hover:text-ink disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            ref={confirmButtonRef}
            type="button"
            onClick={() => void archiveNow()}
            disabled={archiving}
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-accent px-3.5 text-xs font-medium text-accent-ink transition-[filter] hover:brightness-105 disabled:opacity-55"
          >
            {archiving && <LoaderCircle size={12} className="animate-spin" />}
            {archiving ? "Archiving…" : "Archive"}
          </button>
        </div>
      )}

      {error && (
        <p role="alert" className="mt-2 px-2 text-xs leading-5 text-danger">
          {error}
        </p>
      )}
    </li>
  );
}

export function SettingsClient() {
  const [subjects, setSubjects] = useState<SubjectWithCount[] | null>(null);
  const [goalMinutes, setGoalMinutes] = useState<number | null>(null);
  const [goalInput, setGoalInput] = useState("");
  const [goalsAndInterests, setGoalsAndInterests] = useState("");
  const [savedGoalsAndInterests, setSavedGoalsAndInterests] = useState("");
  const [savingInterests, setSavingInterests] = useState(false);
  const [interestsError, setInterestsError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  // Bumped on local edits so an in-flight (re)load from when this page became
  // visible again can't overwrite a newer change with older server data.
  const goalEditVersionRef = useRef(0);
  const interestsEditVersionRef = useRef(0);
  const subjectsEditVersionRef = useRef(0);
  const importInputRef = useRef<HTMLInputElement>(null);

  const [reorderBusy, setReorderBusy] = useState(false);
  const [reorderError, setReorderError] = useState<string | null>(null);

  const [savingGoal, setSavingGoal] = useState(false);
  const [goalError, setGoalError] = useState<string | null>(null);

  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);

  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimerRef = useRef<number | null>(null);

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
    const goalVersionAtStart = goalEditVersionRef.current;
    const interestsVersionAtStart = interestsEditVersionRef.current;
    const subjectsVersionAtStart = subjectsEditVersionRef.current;

    Promise.all([
      apiRequest<{ subjects: SubjectWithCount[] }>("/api/subjects"),
      apiRequest<{ dailyGoalMinutes: number; goalsAndInterests?: string }>("/api/settings"),
    ])
      .then(([subjectData, settingsData]) => {
        if (cancelled) return;
        if (subjectsEditVersionRef.current === subjectsVersionAtStart) {
          setSubjects(sortSubjects(subjectData.subjects));
        }
        if (goalEditVersionRef.current === goalVersionAtStart) {
          setGoalMinutes(settingsData.dailyGoalMinutes);
          setGoalInput(minutesToHoursInput(settingsData.dailyGoalMinutes));
        }
        if (interestsEditVersionRef.current === interestsVersionAtStart) {
          const text = settingsData.goalsAndInterests ?? "";
          setGoalsAndInterests(text);
          setSavedGoalsAndInterests(text);
        }
        setLoadError(null);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setLoadError(
          error instanceof Error ? error.message : "Could not load your settings.",
        );
      });

    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const activeSubjects = useMemo(
    () => (subjects ?? []).filter((subject) => !subject.archived),
    [subjects],
  );
  const archivedSubjects = useMemo(
    () => (subjects ?? []).filter((subject) => subject.archived),
    [subjects],
  );

  const patchSubject = useCallback(
    async (id: string, body: Record<string, unknown>): Promise<MutationResult> => {
      try {
        const data = await apiRequest<{ subject: SubjectWithCount }>(
          `/api/subjects/${id}`,
          { method: "PATCH", body: JSON.stringify(body) },
        );
        subjectsEditVersionRef.current += 1;
        setSubjects((previous) =>
          previous
            ? sortSubjects(
                previous.map((subject) =>
                  subject.id === id
                    ? {
                        ...subject,
                        ...data.subject,
                        sessionCount:
                          data.subject.sessionCount ?? subject.sessionCount,
                      }
                    : subject,
                ),
              )
            : previous,
        );
        return { subject: data.subject };
      } catch (error) {
        return {
          error: error instanceof Error ? error.message : "Could not save the subject.",
        };
      }
    },
    [],
  );

  const handleRename = useCallback(
    async (id: string, name: string): Promise<MutationResult> => {
      const result = await patchSubject(id, { name });
      if (!result.error) showNotice(`Renamed to “${result.subject?.name ?? name}”.`);
      return result;
    },
    [patchSubject, showNotice],
  );

  const handleRecolor = useCallback(
    async (id: string, color: string): Promise<MutationResult> => {
      const result = await patchSubject(id, { color });
      if (!result.error) showNotice(`Colour set to ${colorName(color)}.`);
      return result;
    },
    [patchSubject, showNotice],
  );

  const handleChangeKind = useCallback(
    async (id: string, kind: SubjectKindValue): Promise<MutationResult> => {
      const result = await patchSubject(id, { kind });
      if (!result.error && result.subject) {
        showNotice(`“${result.subject.name}” marked as ${KIND_LABELS[kind]}.`);
      }
      return result;
    },
    [patchSubject, showNotice],
  );

  const handleSetArchived = useCallback(
    async (id: string, archived: boolean): Promise<MutationResult> => {
      const result = await patchSubject(id, { archived });
      if (!result.error && result.subject) {
        showNotice(
          archived
            ? `Archived “${result.subject.name}”. Its history is kept.`
            : `Restored “${result.subject.name}” to the timer.`,
        );
      }
      return result;
    },
    [patchSubject, showNotice],
  );

  const handleMove = useCallback(
    async (id: string, direction: -1 | 1) => {
      if (!subjects || reorderBusy) return;

      const active = subjects
        .filter((subject) => !subject.archived)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
      const index = active.findIndex((subject) => subject.id === id);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= active.length) return;

      const reordered = [...active];
      [reordered[index], reordered[target]] = [reordered[target], reordered[index]];
      const archived = subjects.filter((subject) => subject.archived);
      const previous = subjects;
      const optimistic = sortSubjects([
        ...reordered.map((subject, order) => ({ ...subject, sortOrder: order })),
        ...archived,
      ]);

      subjectsEditVersionRef.current += 1;
      setSubjects(optimistic);
      setReorderBusy(true);
      setReorderError(null);

      try {
        const data = await apiRequest<{ subjects: SubjectWithCount[] }>(
          "/api/subjects/reorder",
          {
            method: "POST",
            body: JSON.stringify({ ids: reordered.map((subject) => subject.id) }),
          },
        );
        subjectsEditVersionRef.current += 1;
        const counts = new Map(
          optimistic.map((subject) => [subject.id, subject.sessionCount]),
        );
        setSubjects(
          sortSubjects(
            data.subjects.map((subject) => ({
              ...subject,
              sessionCount: subject.sessionCount ?? counts.get(subject.id),
            })),
          ),
        );
      } catch (error) {
        subjectsEditVersionRef.current += 1;
        setSubjects(previous);
        setReorderError(
          error instanceof Error ? error.message : "Could not save the new order.",
        );
      } finally {
        setReorderBusy(false);
      }
    },
    [subjects, reorderBusy],
  );

  const parsedHours = goalInput.trim() === "" ? Number.NaN : Number(goalInput);
  const parsedMinutes = Number.isFinite(parsedHours) ? Math.round(parsedHours * 60) : Number.NaN;
  const goalValid =
    Number.isFinite(parsedMinutes) &&
    parsedMinutes >= MIN_GOAL_MINUTES &&
    parsedMinutes <= MAX_GOAL_MINUTES;
  const goalDirty = goalValid && goalMinutes !== null && parsedMinutes !== goalMinutes;

  async function saveGoal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingGoal) return;

    if (!goalValid) {
      setGoalError(
        `Choose between ${formatGoal(MIN_GOAL_MINUTES)} and ${formatGoal(MAX_GOAL_MINUTES)} a day.`,
      );
      return;
    }

    goalEditVersionRef.current += 1;
    setSavingGoal(true);
    setGoalError(null);
    try {
      const data = await apiRequest<{ dailyGoalMinutes: number }>("/api/settings", {
        method: "PATCH",
        body: JSON.stringify({ dailyGoalMinutes: parsedMinutes }),
      });
      // Also invalidate any refetch that started while this save was in flight
      // (it may have read the old goal and would otherwise overwrite the input).
      goalEditVersionRef.current += 1;
      setGoalMinutes(data.dailyGoalMinutes);
      setGoalInput(minutesToHoursInput(data.dailyGoalMinutes));
      showNotice(`Daily goal set to ${formatGoal(data.dailyGoalMinutes)}.`);
    } catch (error) {
      setGoalError(
        error instanceof Error ? error.message : "Could not save the goal. Try again.",
      );
    } finally {
      setSavingGoal(false);
    }
  }

  async function saveInterests(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingInterests) return;

    const trimmed = goalsAndInterests.trim();
    if (trimmed.length > MAX_GOALS_INTERESTS_LENGTH) {
      setInterestsError(
        `Keep goals and interests to ${MAX_GOALS_INTERESTS_LENGTH} characters or fewer.`,
      );
      return;
    }

    interestsEditVersionRef.current += 1;
    setSavingInterests(true);
    setInterestsError(null);
    try {
      const data = await apiRequest<{ goalsAndInterests: string }>("/api/settings", {
        method: "PATCH",
        body: JSON.stringify({ goalsAndInterests: trimmed }),
      });
      interestsEditVersionRef.current += 1;
      const saved = data.goalsAndInterests ?? "";
      setGoalsAndInterests(saved);
      setSavedGoalsAndInterests(saved);
      showNotice("Saved goals and interests for your evening coach.");
    } catch (error) {
      setInterestsError(
        error instanceof Error ? error.message : "Could not save goals and interests.",
      );
    } finally {
      setSavingInterests(false);
    }
  }

  async function handleImportFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || importing) return;

    setImporting(true);
    setImportError(null);
    setImportResult(null);

    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      const res = await apiRequest<{
        ok: true;
        counts: {
          subjectsAdded: number;
          subjectsSkipped: number;
          sessionsAdded: number;
          sessionsSkipped: number;
          reportsAdded: number;
          reportsSkipped: number;
        };
      }>("/api/import", {
        method: "POST",
        body: JSON.stringify(parsed),
      });
      const c = res.counts;
      setImportResult(
        `Added ${c.subjectsAdded} subject(s), ${c.sessionsAdded} session(s), ${c.reportsAdded} report(s). Skipped ${c.subjectsSkipped + c.sessionsSkipped + c.reportsSkipped} already present.`,
      );
      setReloadKey((k) => k + 1);
      showNotice("Backup imported without overwriting existing data.");
    } catch (error) {
      setImportError(
        error instanceof Error ? error.message : "Could not import that backup file.",
      );
    } finally {
      setImporting(false);
    }
  }

  async function signOut() {
    if (signingOut) return;
    setSigningOut(true);
    setSignOutError(null);
    try {
      await apiRequest<{ ok: true }>("/api/auth/logout", { method: "POST" });
      window.location.replace("/login");
    } catch (error) {
      setSignOutError(
        error instanceof Error ? error.message : "Could not sign out. Try again.",
      );
      setSigningOut(false);
    }
  }

  if (!subjects || goalMinutes === null) {
    if (loadError) {
      return (
        <div className="animate-rise mx-auto max-w-2xl border-t border-line py-14">
          <p className="text-[10px] uppercase tracking-[0.24em] text-faint">Settings</p>
          <h1 className="mt-3 font-display text-3xl tracking-[-0.035em]">
            Couldn&apos;t open settings.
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
    return <SettingsSkeleton />;
  }

  return (
    <>
      <div className="animate-rise mx-auto max-w-3xl pb-6 pt-2 lg:pt-6">
        <header className="border-t border-line pt-6">
          <p className="text-[10px] uppercase tracking-[0.24em] text-faint">Settings</p>
          <h1 className="mt-3 font-display text-[clamp(2.2rem,6vw,4rem)] leading-[1.02] tracking-[-0.045em] text-balance">
            Your desk, your rules.
          </h1>
          <p className="mt-5 max-w-lg text-sm leading-6 text-muted">
            Set the daily target, then shape the subjects to match what you actually
            study. Archived subjects keep every hour already logged.
          </p>
        </header>

        <section className="mt-10 border-t border-line pt-6" aria-labelledby="goal-heading">
          <div className="flex items-center gap-2.5">
            <Target size={16} strokeWidth={1.8} className="text-accent-text" aria-hidden="true" />
            <h2 id="goal-heading" className="text-sm text-ink">
              Daily goal
            </h2>
          </div>
          <p className="mt-2 max-w-lg text-xs leading-5 text-muted">
            A day counts toward your streak when your study total reaches this target.
            The default is {formatGoal(DEFAULT_GOAL_MINUTES)} a day.
          </p>

          <form onSubmit={saveGoal} noValidate className="mt-5 max-w-md">
            <label htmlFor="goal-hours" className="text-xs text-muted">
              Hours per day
            </label>
            <div className="mt-2 flex flex-wrap items-center gap-2.5">
              <div className="relative">
                <input
                  id="goal-hours"
                  name="goalHours"
                  type="number"
                  inputMode="decimal"
                  min={MIN_GOAL_MINUTES / 60}
                  max={MAX_GOAL_MINUTES / 60}
                  step={0.25}
                  value={goalInput}
                  onChange={(event) => {
                    goalEditVersionRef.current += 1;
                    setGoalInput(event.target.value);
                    if (goalError) setGoalError(null);
                  }}
                  disabled={savingGoal}
                  aria-invalid={goalError ? true : undefined}
                  aria-describedby="goal-help"
                  className="h-11 w-32 rounded-xl border border-line bg-panel px-3.5 pr-14 text-sm text-ink tabular outline-none transition-colors focus:border-accent/60 disabled:opacity-60"
                />
                <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-xs text-faint">
                  hours
                </span>
              </div>

              <button
                type="submit"
                disabled={!goalDirty || savingGoal}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-accent px-5 text-sm font-medium text-accent-ink transition-[filter] hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-45"
              >
                {savingGoal && <LoaderCircle size={14} className="animate-spin" />}
                {savingGoal ? "Saving…" : "Save goal"}
              </button>
            </div>

            <div id="goal-help" className="mt-2.5 min-h-5 text-xs leading-5">
              {goalError ? (
                <p role="alert" className="text-danger">
                  {goalError}
                </p>
              ) : goalValid ? (
                <p className="text-faint">
                  That&apos;s{" "}
                  <span className="text-muted">{formatGoal(parsedMinutes)}</span> of study
                  a day.
                </p>
              ) : (
                <p className="text-faint">
                  Enter between {MIN_GOAL_MINUTES / 60} and {MAX_GOAL_MINUTES / 60} hours
                  (in quarters of an hour or finer).
                </p>
              )}
            </div>
          </form>
        </section>

        <section
          className="mt-10 border-t border-line pt-6"
          aria-labelledby="interests-heading"
        >
          <div className="flex items-center gap-2.5">
            <Sparkles size={16} strokeWidth={1.8} className="text-accent-text" aria-hidden="true" />
            <h2 id="interests-heading" className="text-sm text-ink">
              My goals and interests
            </h2>
          </div>
          <p className="mt-2 max-w-lg text-xs leading-5 text-muted">
            Used only as input for your evening AI coach notes—never shown publicly or
            sent with personal account details.
          </p>

          <form onSubmit={saveInterests} noValidate className="mt-4 max-w-xl">
            <label htmlFor="goals-interests" className="sr-only">
              My goals and interests
            </label>
            <textarea
              id="goals-interests"
              rows={3}
              maxLength={MAX_GOALS_INTERESTS_LENGTH}
              value={goalsAndInterests}
              onChange={(event) => {
                interestsEditVersionRef.current += 1;
                setGoalsAndInterests(event.target.value);
                if (interestsError) setInterestsError(null);
              }}
              placeholder="e.g. Preparing for UPSC/DSA, love chess tactics and building small games; keep study blocks focused."
              disabled={savingInterests}
              className="w-full rounded-xl border border-line bg-panel px-3.5 py-2.5 text-sm leading-6 text-ink outline-none transition-colors placeholder:text-faint focus:border-accent/60 disabled:opacity-60"
            />
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-3">
              <span className="text-[11px] text-faint tabular">
                {goalsAndInterests.trim().length} / {MAX_GOALS_INTERESTS_LENGTH}
              </span>
              <button
                type="submit"
                disabled={
                  savingInterests ||
                  goalsAndInterests.trim() === savedGoalsAndInterests.trim()
                }
                className="inline-flex h-10 items-center justify-center gap-2 rounded-full bg-accent px-5 text-xs font-medium text-accent-ink transition-[filter] hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-45"
              >
                {savingInterests && <LoaderCircle size={13} className="animate-spin" />}
                {savingInterests ? "Saving…" : "Save notes"}
              </button>
            </div>
            {interestsError && (
              <p role="alert" className="mt-2 text-xs leading-5 text-danger">
                {interestsError}
              </p>
            )}
          </form>
        </section>

        <section
          className="mt-10 border-t border-line pt-6"
          aria-labelledby="subjects-heading"
        >
          <div className="flex items-baseline justify-between gap-4">
            <h2 id="subjects-heading" className="text-sm text-ink">
              Subjects
            </h2>
            <span className="text-[10px] uppercase tracking-[0.18em] text-faint">
              {activeSubjects.length} active
            </span>
          </div>
          <p className="mt-2 max-w-xl text-xs leading-5 text-muted">
            Rename, recolour, or reorder the chips on your timer. Use the arrow buttons
            to move a subject; changes save straight away. Add new subjects from the
            timer&apos;s + Add chip.
          </p>

          {reorderError && (
            <p
              role="alert"
              className="mt-3 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs leading-5 text-danger"
            >
              {reorderError}
            </p>
          )}

          <ul className="mt-4 divide-y divide-line rounded-2xl border border-line bg-panel px-3 sm:px-4">
            {activeSubjects.map((subject, index) => (
              <SubjectRow
                key={subject.id}
                subject={subject}
                canMoveUp={index > 0}
                canMoveDown={index < activeSubjects.length - 1}
                reorderBusy={reorderBusy}
                onRename={handleRename}
                onRecolor={handleRecolor}
                onChangeKind={handleChangeKind}
                onSetArchived={handleSetArchived}
                onMove={(id, direction) => void handleMove(id, direction)}
              />
            ))}
          </ul>

          <div className="mt-8" aria-labelledby="archived-heading">
            <div className="flex items-baseline justify-between gap-4">
              <h3 id="archived-heading" className="text-sm text-ink">
                Archived
              </h3>
              <span className="text-[10px] uppercase tracking-[0.18em] text-faint">
                {archivedSubjects.length} kept
              </span>
            </div>
            <p className="mt-2 max-w-xl text-xs leading-5 text-muted">
              Archived subjects disappear from the timer but stay attached to every
              session already logged.
            </p>

            {archivedSubjects.length === 0 ? (
              <p className="mt-4 rounded-2xl border border-dashed border-line px-4 py-5 text-xs text-faint">
                Nothing archived. When you archive a subject it waits here, ready to
                restore.
              </p>
            ) : (
              <ul className="mt-4 divide-y divide-line rounded-2xl border border-line bg-panel px-3 sm:px-4">
                {archivedSubjects.map((subject) => (
                  <SubjectRow
                    key={subject.id}
                    subject={subject}
                    archived
                    onRename={handleRename}
                    onRecolor={handleRecolor}
                    onChangeKind={handleChangeKind}
                    onSetArchived={handleSetArchived}
                    onMove={(id, direction) => void handleMove(id, direction)}
                  />
                ))}
              </ul>
            )}
          </div>
        </section>

        <InstallAppSection />

        <section className="mt-10 border-t border-line pt-6" aria-labelledby="backup-heading">
          <div className="flex items-baseline justify-between gap-4">
            <h2 id="backup-heading" className="text-sm text-ink">
              Data &amp; backups
            </h2>
            <span className="text-[10px] uppercase tracking-[0.18em] text-faint">
              JSON
            </span>
          </div>
          <p className="mt-2 max-w-lg text-xs leading-5 text-muted">
            Export every subject, session, goal, and daily report as JSON, or import a
            backup to merge missing rows without overwriting anything you already edited.
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-2.5">
            <a
              href="/api/export"
              download
              className="inline-flex h-10 items-center gap-2 rounded-full border border-line px-4 text-xs text-ink transition-colors hover:border-line-strong"
            >
              <Download size={14} strokeWidth={1.8} aria-hidden="true" />
              Export all data
            </a>
            <button
              type="button"
              onClick={() => importInputRef.current?.click()}
              disabled={importing}
              className="inline-flex h-10 items-center gap-2 rounded-full border border-line px-4 text-xs text-muted transition-colors hover:border-line-strong hover:text-ink disabled:opacity-55"
            >
              {importing ? (
                <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />
              ) : (
                <Upload size={14} strokeWidth={1.8} aria-hidden="true" />
              )}
              {importing ? "Importing…" : "Import backup"}
            </button>
            <input
              ref={importInputRef}
              type="file"
              accept="application/json,.json"
              onChange={(event) => void handleImportFile(event)}
              className="sr-only"
              aria-label="Import Study Log JSON backup"
            />
          </div>
          {importResult && (
            <p role="status" className="mt-3 text-xs leading-5 text-success">
              {importResult}
            </p>
          )}
          {importError && (
            <p role="alert" className="mt-3 text-xs leading-5 text-danger">
              {importError}
            </p>
          )}
        </section>

        <section className="mt-10 border-t border-line pt-6" aria-labelledby="account-heading">
          <div className="flex items-baseline justify-between gap-4">
            <h2 id="account-heading" className="text-sm text-ink">
              This desk
            </h2>
            <span className="text-[10px] uppercase tracking-[0.18em] text-faint">
              Single user
            </span>
          </div>
          <p className="mt-2 max-w-lg text-xs leading-5 text-muted">
            One password protects your timer, sessions and reports. Signing out closes
            this browser until you enter the password again.
          </p>
          {signOutError && (
            <p role="alert" className="mt-3 text-xs leading-5 text-danger">
              {signOutError}
            </p>
          )}
          <button
            type="button"
            onClick={() => void signOut()}
            disabled={signingOut}
            className="mt-4 inline-flex h-10 items-center gap-2 rounded-full border border-line px-4 text-xs text-muted transition-colors hover:border-line-strong hover:text-ink disabled:cursor-not-allowed disabled:opacity-55"
          >
            {signingOut ? (
              <LoaderCircle size={14} className="animate-spin" />
            ) : (
              <LogOut size={14} strokeWidth={1.8} />
            )}
            {signingOut ? "Signing out…" : "Sign out"}
          </button>
        </section>
      </div>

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
