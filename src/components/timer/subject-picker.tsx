"use client";

import { Check, LoaderCircle, Plus, RotateCcw, X } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { apiRequest, ApiClientError } from "@/lib/client-api";
import { cn } from "@/lib/cn";
import {
  MAX_SUBJECT_NAME,
  SUBJECT_COLORS,
  SUBJECT_KINDS,
  type SubjectKindValue,
} from "@/lib/constants";
import type { SubjectDto } from "@/lib/timer-types";

const KIND_LABELS: Record<SubjectKindValue, string> = {
  STUDY: "Study",
  LEISURE: "Leisure",
  NEUTRAL: "Neutral",
};

export type Subject = SubjectDto;

type SubjectPickerProps = {
  subjects: SubjectDto[];
  value: string;
  onChange: (id: string) => void;
  disabled?: boolean;
  onSubjectUpsert: (subject: SubjectDto) => void;
};

export function SubjectPicker({
  subjects,
  value,
  onChange,
  disabled = false,
  onSubjectUpsert,
}: SubjectPickerProps) {
  const activeSubjects = subjects.filter((subject) => !subject.archived);

  const [addOpen, setAddOpen] = useState(false);
  const [name, setName] = useState("");
  const [color, setColor] = useState<string>(SUBJECT_COLORS[0].value);
  const [kind, setKind] = useState<SubjectKindValue>("STUDY");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [archivedDuplicate, setArchivedDuplicate] = useState<SubjectDto | null>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);

  function resetForm() {
    setName("");
    setColor(SUBJECT_COLORS[0].value);
    setKind("STUDY");
    setError(null);
    setArchivedDuplicate(null);
  }

  function closeForm() {
    setAddOpen(false);
    resetForm();
    addButtonRef.current?.focus();
  }

  function openForm() {
    resetForm();
    setAddOpen(true);
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    const trimmed = name.trim();
    if (!trimmed) {
      setError("Give the subject a name.");
      nameInputRef.current?.focus();
      return;
    }

    setPending(true);
    setError(null);
    setArchivedDuplicate(null);

    try {
      const data = await apiRequest<{ subject: SubjectDto }>("/api/subjects", {
        method: "POST",
        body: JSON.stringify({ name: trimmed, color, kind }),
      });
      onSubjectUpsert(data.subject);
      setAddOpen(false);
      resetForm();
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.payload?.archivedSubject) {
          setArchivedDuplicate(err.payload.archivedSubject);
        }
        setError(err.message);
      } else {
        setError("Could not add the subject. Try again.");
      }
    } finally {
      setPending(false);
    }
  }

  async function handleRestore() {
    if (!archivedDuplicate || pending) return;

    setPending(true);
    setError(null);

    try {
      const data = await apiRequest<{ subject: SubjectDto }>(
        `/api/subjects/${archivedDuplicate.id}`,
        {
          method: "PATCH",
          body: JSON.stringify({ archived: false }),
        },
      );
      onSubjectUpsert(data.subject);
      setAddOpen(false);
      resetForm();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not restore the subject. Try again.",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <fieldset disabled={disabled} className={cn("relative min-w-0", disabled && "opacity-55")}>
      <legend className="sr-only">Subject</legend>

      <div className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2">
        {activeSubjects.map((subject) => {
          const selected = subject.id === value;

          return (
            <label
              key={subject.id}
              className={cn(
                "inline-flex cursor-pointer items-center gap-2 rounded-full border px-2.5 py-1.5 text-[11px] transition-colors duration-200 sm:px-3.5 sm:text-xs",
                "focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent",
                selected
                  ? "border-accent/45 bg-accent-soft text-ink"
                  : "border-line text-muted hover:border-line-strong hover:text-ink",
                disabled && "cursor-not-allowed",
              )}
              title={disabled ? "Stop the session to switch subject" : `Study ${subject.name}`}
            >
              <input
                type="radio"
                name="subject"
                value={subject.id}
                checked={selected}
                onChange={() => onChange(subject.id)}
                className="sr-only"
              />
              <span
                className="size-1.5 rounded-full"
                style={{ backgroundColor: subject.color }}
                aria-hidden="true"
              />
              <span>{subject.name}</span>
              {subject.kind !== "STUDY" && (
                <span className="rounded-full border border-line px-1.5 py-0.5 text-[9px] uppercase tracking-[0.12em] text-faint">
                  {subject.kind === "LEISURE" ? "Leisure" : "Break"}
                </span>
              )}
            </label>
          );
        })}

        <button
          ref={addButtonRef}
          type="button"
          onClick={openForm}
          aria-expanded={addOpen && !disabled}
          aria-haspopup="dialog"
          title={disabled ? "Stop the session to add a subject" : "Add a subject"}
          className="inline-flex items-center gap-1.5 rounded-full border border-dashed border-line-strong px-2.5 py-1.5 text-[11px] text-muted transition-colors duration-200 hover:border-accent/60 hover:text-ink disabled:cursor-not-allowed sm:px-3.5 sm:text-xs"
        >
          <Plus size={13} strokeWidth={2} aria-hidden="true" />
          <span>Add</span>
        </button>
      </div>

      {addOpen && !disabled && (
        <div
          role="dialog"
          aria-label="Add subject"
          data-subject-form="open"
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              closeForm();
            }
          }}
          className="animate-rise absolute left-1/2 top-[calc(100%+0.65rem)] z-30 w-[min(320px,calc(100vw-2rem))] -translate-x-1/2 rounded-2xl border border-line-strong bg-panel p-4 text-left shadow-[var(--shadow)]"
        >
          <form onSubmit={handleCreate} noValidate>
            <div className="flex items-center justify-between gap-3">
              <label htmlFor="new-subject-name" className="text-xs text-muted">
                New subject
              </label>
              <button
                type="button"
                onClick={closeForm}
                aria-label="Close add subject"
                className="grid size-7 place-items-center rounded-lg text-faint transition-colors hover:bg-bg-raised hover:text-ink"
              >
                <X size={14} strokeWidth={1.9} />
              </button>
            </div>

            <input
              ref={nameInputRef}
              id="new-subject-name"
              name="subject-name"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              maxLength={MAX_SUBJECT_NAME}
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (error) setError(null);
                if (archivedDuplicate) setArchivedDuplicate(null);
              }}
              placeholder="e.g. Physics"
              aria-invalid={error && !archivedDuplicate ? true : undefined}
              aria-describedby={error ? "add-subject-error" : undefined}
              className="mt-2 h-10 w-full rounded-lg border border-line bg-bg-raised px-3 text-sm text-ink outline-none transition-colors placeholder:text-faint focus:border-accent/60"
            />

            <fieldset className="mt-3">
              <legend className="text-[10px] uppercase tracking-[0.18em] text-faint">
                Colour
              </legend>
              <div className="mt-2 flex flex-wrap gap-2">
                {SUBJECT_COLORS.map((option) => {
                  const checked = option.value === color;
                  return (
                    <label key={option.value} className="relative cursor-pointer" title={option.name}>
                      <input
                        type="radio"
                        name="new-subject-color"
                        value={option.value}
                        checked={checked}
                        onChange={() => setColor(option.value)}
                        className="peer sr-only"
                      />
                      <span
                        className="grid size-7 place-items-center rounded-full border-2 border-transparent transition-transform peer-checked:border-ink peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent peer-hover:scale-105"
                        style={{ backgroundColor: option.value }}
                      >
                        {checked && (
                          <Check
                            size={13}
                            strokeWidth={2.5}
                            className="text-[#0F1626]"
                            aria-hidden="true"
                          />
                        )}
                      </span>
                      <span className="sr-only">{option.name}</span>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            <fieldset className="mt-3">
              <legend className="text-[10px] uppercase tracking-[0.18em] text-faint">
                Type
              </legend>
              <div className="mt-2 grid grid-cols-3 gap-1.5">
                {SUBJECT_KINDS.map((option) => {
                  const checked = option === kind;
                  return (
                    <label
                      key={option}
                      className={cn(
                        "cursor-pointer rounded-lg border px-2 py-1.5 text-center text-[11px] transition-colors",
                        checked
                          ? "border-accent/50 bg-accent-soft text-accent-text"
                          : "border-line text-muted hover:border-line-strong hover:text-ink",
                      )}
                    >
                      <input
                        type="radio"
                        name="new-subject-kind"
                        value={option}
                        checked={checked}
                        onChange={() => setKind(option)}
                        className="sr-only"
                      />
                      {KIND_LABELS[option]}
                    </label>
                  );
                })}
              </div>
            </fieldset>

            {error && (
              <p
                id="add-subject-error"
                role="alert"
                className="mt-3 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs leading-5 text-danger"
              >
                {error}
              </p>
            )}

            <div className="mt-4 flex items-center justify-end gap-2">
              {archivedDuplicate ? (
                <>
                  <button
                    type="button"
                    onClick={closeForm}
                    className="inline-flex h-9 items-center rounded-full px-3 text-xs text-muted transition-colors hover:text-ink"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleRestore}
                    disabled={pending}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full bg-accent px-3.5 text-xs font-medium text-accent-ink transition-[filter] hover:brightness-105 disabled:opacity-55"
                  >
                    {pending ? (
                      <LoaderCircle size={13} className="animate-spin" />
                    ) : (
                      <RotateCcw size={12} strokeWidth={2.2} />
                    )}
                    Restore “{archivedDuplicate.name}”
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={closeForm}
                    className="inline-flex h-9 items-center rounded-full px-3 text-xs text-muted transition-colors hover:text-ink"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={pending || !name.trim()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full bg-accent px-3.5 text-xs font-medium text-accent-ink transition-[filter] hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {pending && <LoaderCircle size={13} className="animate-spin" />}
                    Add subject
                  </button>
                </>
              )}
            </div>
          </form>
        </div>
      )}
    </fieldset>
  );
}
