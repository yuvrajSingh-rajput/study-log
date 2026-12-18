-- CreateEnum
CREATE TYPE "SubjectKind" AS ENUM ('STUDY', 'LEISURE', 'NEUTRAL');

-- CreateEnum
CREATE TYPE "AiCoachStatus" AS ENUM ('SUCCESS', 'FALLBACK', 'SKIPPED');

-- AlterTable
ALTER TABLE "DailyReport" ADD COLUMN     "aiAdvice" JSONB,
ADD COLUMN     "aiModel" TEXT,
ADD COLUMN     "aiStatus" "AiCoachStatus",
ADD COLUMN     "leisureMinutes" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "neutralMinutes" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Settings" ADD COLUMN     "goalsAndInterests" TEXT;

-- AlterTable
ALTER TABLE "Subject" ADD COLUMN     "kind" "SubjectKind" NOT NULL DEFAULT 'STUDY';
