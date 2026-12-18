import { Prisma, type Subject } from "@prisma/client";
import { prisma } from "@/lib/db";
import { SUBJECT_COLORS } from "@/lib/constants";
import { ApiError } from "@/lib/errors";
import { normalizeSubjectColor, normalizeSubjectKind, normalizeSubjectName } from "@/lib/subject-validation";
import { mapSubject } from "@/lib/timer-service";
import type { SubjectDto } from "@/lib/timer-types";

type SubjectWithCount = Subject & { _count?: { sessions: number } };

function mapWithCount(subject: SubjectWithCount): SubjectDto {
  return {
    ...mapSubject(subject),
    ...(subject._count ? { sessionCount: subject._count.sessions } : {}),
  };
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

async function findDuplicateByName(name: string, excludeId?: string): Promise<Subject | null> {
  return prisma.subject.findFirst({
    where: {
      name: { equals: name, mode: "insensitive" },
      ...(excludeId ? { NOT: { id: excludeId } } : {}),
    },
  });
}

function duplicateError(duplicate: Subject): ApiError {
  return new ApiError(
    409,
    duplicate.archived
      ? `"${duplicate.name}" is archived. Restore it instead of creating a duplicate.`
      : `You already have a subject named "${duplicate.name}".`,
    duplicate.archived ? "duplicate_archived" : "duplicate_name",
    { archivedSubject: mapSubject(duplicate) },
  );
}

export async function listSubjects(includeCounts = false): Promise<SubjectDto[]> {
  const subjects = await prisma.subject.findMany({
    orderBy: [{ archived: "asc" }, { sortOrder: "asc" }, { createdAt: "asc" }],
    ...(includeCounts ? { include: { _count: { select: { sessions: true } } } } : {}),
  });
  return subjects.map(mapWithCount);
}

export async function createSubject(input: unknown): Promise<SubjectDto> {
  const payload = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const { name, error } = normalizeSubjectName(payload.name);
  if (!name || error) {
    throw new ApiError(400, error ?? "Give the subject a name.", "invalid_name", {
      fields: { name: error ?? "Give the subject a name." },
    });
  }

  const color = normalizeSubjectColor(
    payload.color === undefined ? SUBJECT_COLORS[0].value : payload.color,
  );
  if (!color) {
    throw new ApiError(400, "Pick a colour from the palette.", "invalid_color", {
      fields: { color: "Pick a colour from the palette." },
    });
  }

  const kind = normalizeSubjectKind(payload.kind === undefined ? "STUDY" : payload.kind);
  if (!kind) {
    throw new ApiError(400, "Choose Study, Leisure, or Neutral.", "invalid_kind", {
      fields: { kind: "Choose Study, Leisure, or Neutral." },
    });
  }

  const duplicate = await findDuplicateByName(name);
  if (duplicate) throw duplicateError(duplicate);

  const last = await prisma.subject.aggregate({ _max: { sortOrder: true } });

  try {
    const created = await prisma.subject.create({
      data: {
        name,
        color,
        kind,
        sortOrder: (last._max.sortOrder ?? -1) + 1,
      },
    });
    return mapSubject(created);
  } catch (error) {
    if (isUniqueViolation(error)) {
      const raced = await findDuplicateByName(name);
      if (raced) throw duplicateError(raced);
    }
    throw error;
  }
}

export async function updateSubject(id: string, input: unknown): Promise<SubjectDto> {
  const payload = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const existing = await prisma.subject.findUnique({ where: { id } });
  if (!existing) throw new ApiError(404, "That subject no longer exists.", "subject_not_found");

  let nextName = existing.name;
  if (payload.name !== undefined) {
    const { name, error } = normalizeSubjectName(payload.name);
    if (!name || error) {
      throw new ApiError(400, error ?? "Give the subject a name.", "invalid_name", {
        fields: { name: error ?? "Give the subject a name." },
      });
    }
    nextName = name;
  }

  let nextColor = existing.color;
  if (payload.color !== undefined) {
    const color = normalizeSubjectColor(payload.color);
    if (!color) {
      throw new ApiError(400, "Pick a colour from the palette.", "invalid_color", {
        fields: { color: "Pick a colour from the palette." },
      });
    }
    nextColor = color;
  }

  let nextArchived = existing.archived;
  if (payload.archived !== undefined) {
    if (typeof payload.archived !== "boolean") {
      throw new ApiError(400, "Archived must be true or false.", "invalid_archived");
    }
    nextArchived = payload.archived;
  }

  let nextKind = existing.kind;
  if (payload.kind !== undefined) {
    const parsedKind = normalizeSubjectKind(payload.kind);
    if (!parsedKind) {
      throw new ApiError(400, "Choose Study, Leisure, or Neutral.", "invalid_kind", {
        fields: { kind: "Choose Study, Leisure, or Neutral." },
      });
    }
    nextKind = parsedKind;
  }

  if (nextName.toLowerCase() !== existing.name.toLowerCase() || payload.name !== undefined) {
    const duplicate = await findDuplicateByName(nextName, id);
    if (duplicate) throw duplicateError(duplicate);
  }

  if (!existing.archived && nextArchived) {
    const activeOnSubject = await prisma.session.findFirst({
      where: {
        subjectId: id,
        status: { in: ["RUNNING", "PAUSED"] },
      },
      select: { id: true },
    });
    if (activeOnSubject) {
      throw new ApiError(
        409,
        "Stop the active session before archiving this subject.",
        "subject_in_use",
      );
    }

    const otherActive = await prisma.subject.count({
      where: { archived: false, NOT: { id } },
    });
    if (otherActive === 0) {
      throw new ApiError(
        409,
        "Keep at least one active subject on the timer.",
        "last_active_subject",
      );
    }
  }

  let restoredSortOrder: number | undefined;
  if (existing.archived && !nextArchived) {
    const last = await prisma.subject.aggregate({ _max: { sortOrder: true } });
    restoredSortOrder = (last._max.sortOrder ?? -1) + 1;
  }

  try {
    const updated = await prisma.subject.update({
      where: { id },
      data: {
        name: nextName,
        color: nextColor,
        kind: nextKind,
        archived: nextArchived,
        ...(restoredSortOrder !== undefined ? { sortOrder: restoredSortOrder } : {}),
      },
      include: { _count: { select: { sessions: true } } },
    });
    return mapWithCount(updated);
  } catch (error) {
    if (isUniqueViolation(error)) {
      const raced = await findDuplicateByName(nextName, id);
      if (raced) throw duplicateError(raced);
    }
    throw error;
  }
}

export async function reorderSubjects(input: unknown): Promise<SubjectDto[]> {
  const ids =
    input && typeof input === "object" && Array.isArray((input as { ids?: unknown }).ids)
      ? (input as { ids: unknown[] }).ids
      : null;

  if (!ids || ids.some((id) => typeof id !== "string")) {
    throw new ApiError(400, "Send the active subject ids in their new order.", "invalid_order");
  }

  const active = await prisma.subject.findMany({
    where: { archived: false },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    select: { id: true },
  });

  const activeIds = active.map((subject) => subject.id);
  const requested = ids as string[];
  const sameSet =
    requested.length === activeIds.length &&
    new Set(requested).size === requested.length &&
    requested.every((id) => activeIds.includes(id));

  if (!sameSet) {
    throw new ApiError(
      400,
      "The order must include every active subject exactly once.",
      "invalid_order",
    );
  }

  await prisma.$transaction(
    requested.map((id, index) =>
      prisma.subject.update({ where: { id }, data: { sortOrder: index } }),
    ),
  );

  return listSubjects(true);
}
