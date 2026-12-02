-- Corrections to the works behind a Рейтинг кафедри line (owner, 2026-12-02)
CREATE TYPE "DepartmentReportWorkKind" AS ENUM ('ADDED', 'HIDDEN');

CREATE TABLE "DepartmentReportWork" (
    "id" TEXT NOT NULL,
    "departmentId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "indicatorId" TEXT NOT NULL,
    "kind" "DepartmentReportWorkKind" NOT NULL,
    "description" TEXT NOT NULL,
    "authorIds" TEXT[],
    "workKey" TEXT,
    "reason" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DepartmentReportWork_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "DepartmentReportWork_departmentId_year_idx" ON "DepartmentReportWork"("departmentId", "year");
CREATE INDEX "DepartmentReportWork_indicatorId_idx" ON "DepartmentReportWork"("indicatorId");

ALTER TABLE "DepartmentReportWork" ADD CONSTRAINT "DepartmentReportWork_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DepartmentReportWork" ADD CONSTRAINT "DepartmentReportWork_indicatorId_fkey" FOREIGN KEY ("indicatorId") REFERENCES "DepartmentIndicator"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DepartmentReportWork" ADD CONSTRAINT "DepartmentReportWork_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "Staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;
