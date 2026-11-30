-- «Не лектор» for one rating year (owner, 2026-11-30): ADMIN marks a person who
-- teaches nothing; rating 5.1 is not required of them that year.

-- CreateTable
CREATE TABLE "NonLecturer" (
    "id" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT,

    CONSTRAINT "NonLecturer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "NonLecturer_year_idx" ON "NonLecturer"("year");

-- CreateIndex
CREATE UNIQUE INDEX "NonLecturer_staffId_year_key" ON "NonLecturer"("staffId", "year");

-- AddForeignKey
ALTER TABLE "NonLecturer" ADD CONSTRAINT "NonLecturer_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NonLecturer" ADD CONSTRAINT "NonLecturer_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "Staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;
