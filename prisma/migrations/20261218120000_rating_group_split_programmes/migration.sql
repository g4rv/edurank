-- CreateEnum
CREATE TYPE "ProgrammeLevel" AS ENUM ('BACHELOR', 'MASTER', 'PHD');

-- AlterTable
ALTER TABLE "ActivityType" ADD COLUMN     "splitsAmongGroup" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Activity" ADD COLUMN     "groupId" TEXT;

-- CreateTable
CREATE TABLE "EducationalProgramme" (
    "id" TEXT NOT NULL,
    "level" "ProgrammeLevel" NOT NULL,
    "name" TEXT NOT NULL,
    "specialityCode" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EducationalProgramme_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EducationalProgramme_level_name_key" ON "EducationalProgramme"("level", "name");

-- CreateIndex
CREATE INDEX "Activity_groupId_idx" ON "Activity"("groupId");

