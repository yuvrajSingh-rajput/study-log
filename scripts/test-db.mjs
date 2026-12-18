import { Prisma, PrismaClient } from "@prisma/client";

/**
 * Database constraint check for Study Log.
 *
 * Run with `npm run test:db` (loads .env). It only touches rows it creates in
 * the `studylog` schema and always removes them afterwards. It never reads or
 * writes tables outside that schema.
 */

const prisma = new PrismaClient();
const tag = `__dbcheck_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
const createdSessionIds = [];
let createdSubjectId = null;
let failures = 0;

function pass(message) {
  console.log(`  PASS  ${message}`);
}

function fail(message, error) {
  failures += 1;
  console.error(`  FAIL  ${message}`);
  if (error) console.error(`        ${error instanceof Error ? error.message : String(error)}`);
}

async function expectUniqueViolation(label, operation) {
  try {
    await operation();
    fail(`${label} (expected a unique constraint violation, but it succeeded)`);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      pass(label);
    } else {
      fail(label, error);
    }
  }
}

async function createSession(label, data) {
  const session = await prisma.session.create({ data });
  createdSessionIds.push(session.id);
  pass(label);
  return session;
}

async function main() {
  const indexRows = await prisma.$queryRaw`
    SELECT indexname FROM pg_indexes
    WHERE schemaname = 'studylog' AND indexname IN (
      'Subject_name_lower_unique',
      'Session_single_active',
      'SessionSegment_single_open'
    )
    ORDER BY indexname
  `;
  const indexNames = indexRows.map((row) => row.indexname);
  for (const expected of [
    "SessionSegment_single_open",
    "Session_single_active",
    "Subject_name_lower_unique",
  ]) {
    if (indexNames.includes(expected)) pass(`index ${expected} exists`);
    else fail(`index ${expected} is missing`);
  }

  const existingActive = await prisma.session.count({
    where: { status: { in: ["RUNNING", "PAUSED"] } },
  });
  if (existingActive > 0) {
    console.log(
      "  SKIP  an active session already exists. Stop it in the app and rerun `npm run test:db`.",
    );
    failures += 1;
    return;
  }

  const now = new Date();

  // Subject names are unique case-insensitively, archived or not.
  const subject = await prisma.subject.create({
    data: { name: `${tag} Physics`, color: "#F5C451", sortOrder: 9999 },
  });
  createdSubjectId = subject.id;
  pass("created a temporary subject");

  // Prisma qualifies tables with the schema from DATABASE_URL. Confirm the
  // row really landed in `studylog` and not in `public`.
  const landed = await prisma.$queryRaw`
    SELECT id FROM studylog."Subject" WHERE id = ${subject.id}
  `;
  if (landed.length === 1) {
    pass("Prisma client reads and writes the studylog schema");
  } else {
    fail("the temporary subject was not found in studylog.\"Subject\"");
  }

  await expectUniqueViolation("rejects an exact duplicate subject name", () =>
    prisma.subject.create({
      data: { name: `${tag} Physics`, color: "#A9B8D4", sortOrder: 9999 },
    }),
  );
  await expectUniqueViolation("rejects a case-insensitive duplicate subject name", () =>
    prisma.subject.create({
      data: { name: `${tag} pHYsIcS`, color: "#A9B8D4", sortOrder: 9999 },
    }),
  );

  // One active session, one open segment.
  const running = await createSession("created a temporary running session", {
    subjectId: subject.id,
    status: "RUNNING",
    source: "TIMER",
    startedAt: now,
    segments: { create: { startedAt: now } },
  });

  await expectUniqueViolation("rejects a second RUNNING session while one is active", () =>
    prisma.session.create({
      data: {
        subjectId: subject.id,
        status: "RUNNING",
        source: "TIMER",
        startedAt: now,
        segments: { create: { startedAt: now, endedAt: now } },
      },
    }),
  );

  await expectUniqueViolation("rejects a PAUSED session while a RUNNING session exists", () =>
    prisma.session.create({
      data: {
        subjectId: subject.id,
        status: "PAUSED",
        source: "TIMER",
        startedAt: now,
        segments: { create: { startedAt: now, endedAt: now } },
      },
    }),
  );

  await expectUniqueViolation("rejects a second open segment", () =>
    prisma.sessionSegment.create({
      data: { sessionId: running.id, startedAt: now },
    }),
  );

  // Complete the first session; then a paused session may exist, but still
  // not alongside a running one.
  const endedAt = new Date(now.getTime() + 60_000);
  await prisma.sessionSegment.updateMany({
    where: { sessionId: running.id, endedAt: null },
    data: { endedAt },
  });
  await prisma.session.update({
    where: { id: running.id },
    data: { status: "COMPLETED", endedAt },
  });
  pass("completed the first session");

  const paused = await createSession("allowed one PAUSED session after the first completed", {
    subjectId: subject.id,
    status: "PAUSED",
    source: "TIMER",
    startedAt: now,
    segments: { create: { startedAt: now, endedAt: new Date(now.getTime() + 30_000) } },
  });

  await expectUniqueViolation("rejects a RUNNING session while a PAUSED session exists", () =>
    prisma.session.create({
      data: {
        subjectId: subject.id,
        status: "RUNNING",
        source: "TIMER",
        startedAt: now,
        segments: { create: { startedAt: now, endedAt: now } },
      },
    }),
  );

  // Finishing the paused session frees the slot again.
  await prisma.session.update({
    where: { id: paused.id },
    data: { status: "COMPLETED", endedAt: new Date(now.getTime() + 30_000) },
  });
  const manual = await createSession("allowed a new session after all were completed", {
    subjectId: subject.id,
    status: "COMPLETED",
    source: "MANUAL",
    startedAt: now,
    endedAt: new Date(now.getTime() + 120_000),
    needsReview: false,
    reviewedAt: now,
    segments: {
      create: { startedAt: now, endedAt: new Date(now.getTime() + 120_000) },
    },
  });
  void manual;
}

main()
  .catch((error) => {
    failures += 1;
    console.error(error);
  })
  .finally(async () => {
    try {
      if (createdSessionIds.length > 0 || createdSubjectId) {
        await prisma.session.deleteMany({
          where: {
            OR: [
              ...(createdSessionIds.length > 0 ? [{ id: { in: createdSessionIds } }] : []),
              ...(createdSubjectId ? [{ subjectId: createdSubjectId }] : []),
            ],
          },
        });
      }
      if (createdSubjectId) {
        await prisma.subject.deleteMany({ where: { id: createdSubjectId } });
      }
      console.log("  cleanup: removed temporary rows");
    } catch (error) {
      failures += 1;
      console.error("  cleanup failed:", error);
    }
    await prisma.$disconnect();
    if (failures > 0) {
      console.error(`\n${failures} database check(s) failed.`);
      process.exitCode = 1;
    } else {
      console.log("\nAll database constraint checks passed.");
    }
  });
