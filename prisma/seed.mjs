import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const subjects = [
  { name: "General", color: "#F5C451", sortOrder: 0 },
  { name: "Reading", color: "#A9B8D4", sortOrder: 1 },
  { name: "Practice", color: "#B9A9C9", sortOrder: 2 },
  { name: "Revision", color: "#9CB8A8", sortOrder: 3 },
];

async function main() {
  for (const subject of subjects) {
    const existing = await prisma.subject.findFirst({
      where: { name: { equals: subject.name, mode: "insensitive" } },
    });

    if (existing) {
      if (existing.archived) {
        await prisma.subject.update({
          where: { id: existing.id },
          data: { archived: false },
        });
      }
      continue;
    }

    await prisma.subject.create({ data: subject });
  }

  await prisma.settings.upsert({
    where: { id: 1 },
    create: { id: 1, dailyGoalMinutes: 300 },
    update: {},
  });

  console.log("Seeded Study Log subjects and default 5h daily goal.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
