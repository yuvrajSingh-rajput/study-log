import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

function parseOutArg(argv: string[]): string | null {
  const idx = argv.indexOf("--out");
  if (idx !== -1 && argv[idx + 1]) return argv[idx + 1];
  const eq = argv.find((a) => a.startsWith("--out="));
  return eq ? eq.slice("--out=".length) : null;
}

function timestampSlug(date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${date.getUTCFullYear()}${p(date.getUTCMonth() + 1)}${p(date.getUTCDate())}-${p(date.getUTCHours())}${p(date.getUTCMinutes())}${p(date.getUTCSeconds())}Z`;
}

export async function exportDatabaseSnapshot(client = prisma) {
  const [settings, subjects, sessions, dailyReports] = await Promise.all([
    client.settings.findUnique({ where: { id: 1 } }),
    client.subject.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] }),
    client.session.findMany({
      orderBy: { startedAt: "asc" },
      include: { segments: { orderBy: { startedAt: "asc" } } },
    }),
    client.dailyReport.findMany({ orderBy: { reportDate: "asc" } }),
  ]);

  return {
    version: 1 as const,
    exportedAt: new Date().toISOString(),
    schema: "studylog",
    data: {
      settings,
      subjects,
      sessions,
      dailyReports,
    },
  };
}

async function main() {
  const outArg = parseOutArg(process.argv.slice(2));
  const outPath =
    outArg ?? path.join(process.cwd(), "backups", `studylog-backup-${timestampSlug()}.json`);

  mkdirSync(path.dirname(outPath), { recursive: true });
  const snapshot = await exportDatabaseSnapshot();
  writeFileSync(outPath, JSON.stringify(snapshot, null, 2), "utf8");

  const segmentCount = snapshot.data.sessions.reduce(
    (sum, session) => sum + session.segments.length,
    0,
  );
  console.log(`Backup written to ${outPath}`);
  console.log(
    `Counts: settings=${snapshot.data.settings ? 1 : 0}, subjects=${snapshot.data.subjects.length}, sessions=${snapshot.data.sessions.length}, segments=${segmentCount}, dailyReports=${snapshot.data.dailyReports.length}`,
  );
}

const isCli =
  typeof process !== "undefined" &&
  Array.isArray(process.argv) &&
  process.argv[1]?.endsWith("backup.ts");

if (isCli) {
  main()
    .catch((error) => {
      console.error("Backup failed:", error);
      process.exitCode = 1;
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
