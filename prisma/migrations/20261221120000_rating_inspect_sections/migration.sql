-- AlterTable
ALTER TABLE "Staff" ADD COLUMN     "ratingInspectSections" INTEGER[] DEFAULT ARRAY[]::INTEGER[];
