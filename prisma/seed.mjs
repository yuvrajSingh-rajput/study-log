import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

export const DEFAULT_SUBJECTS = [
  { name: "General", color: "#F5C451", kind: "STUDY", sortOrder: 0 },
  { name: "Reading", color: "#A9B8D4", kind: "STUDY", sortOrder: 1 },
  { name: "Practice", color: "#B9A9C9", kind: "STUDY", sortOrder: 2 },
  { name: "Revision", color: "#9CB8A8", kind: "STUDY", sortOrder: 3 },
  { name: "Chess", color: "#7FB3C8", kind: "LEISURE", sortOrder: 4 },
  { name: "Games", color: "#E89A7A", kind: "LEISURE", sortOrder: 5 },
];

/**
 * Idempotent seed: inserts missing default subjects and settings without
 * deleting or overwriting user edits (name, color, kind, sortOrder, archived, goal).
 */
export async function runSeed(client = prisma) {
  let createdSubjects = 0;

  for (const subject of DEFAULT_SUBJECTS) {
    const existing = await client.subject.findFirst({
      where: { name: { equals: subject.name, mode: "insensitive" } },
    });

    if (existing) {
      continue;
    }

    await client.subject.upsert({
      where: { name: subject.name },
      create: subject,
      update: {},
    });
    createdSubjects += 1;
  }

  await client.settings.upsert({
    where: { id: 1 },
    create: { id: 1, dailyGoalMinutes: 300 },
    update: {},
  });

  return { createdSubjects };
}

const isDirectRun =
  typeof process !== "undefined" &&
  Array.isArray(process.argv) &&
  process.argv[1]?.endsWith("seed.mjs");

if (isDirectRun) {
  runSeed()
    .then(({ createdSubjects }) => {
      console.log(`Seed complete (${createdSubjects} new default subject(s) added).`);
    })
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
