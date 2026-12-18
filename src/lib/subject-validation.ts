import {
  MAX_SUBJECT_NAME,
  SUBJECT_COLOR_VALUES,
  SUBJECT_KINDS,
  isSubjectColor,
  isSubjectKind,
  type SubjectKindValue,
} from "@/lib/constants";

export function normalizeSubjectName(input: unknown): {
  name?: string;
  error?: string;
} {
  if (typeof input !== "string") return { error: "Give the subject a name." };

  const name = input.trim().replace(/\s+/g, " ");
  if (!name) return { error: "Give the subject a name." };
  if (name.length > MAX_SUBJECT_NAME) {
    return { error: `Keep names to ${MAX_SUBJECT_NAME} characters or fewer.` };
  }
  if (/[\u0000-\u001f\u007f]/.test(name)) {
    return { error: "That name has characters we can't save." };
  }

  return { name };
}

export function normalizeSubjectColor(input: unknown, fallback?: string): string | null {
  if (input === undefined && fallback) return fallback;
  if (!isSubjectColor(input)) return null;
  return input.toUpperCase();
}

export function normalizeSubjectKind(
  input: unknown,
  fallback?: SubjectKindValue,
): SubjectKindValue | null {
  if (input === undefined && fallback) return fallback;
  if (!isSubjectKind(input)) return null;
  return input;
}

export { SUBJECT_COLOR_VALUES, SUBJECT_KINDS };
