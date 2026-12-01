-- Close one rating section, or the department rating, before the year closes (owner, 2026-12-01)
ALTER TABLE "RatingSection" ADD COLUMN "lockedAt" TIMESTAMP(3);
ALTER TABLE "RatingTemplate" ADD COLUMN "departmentRatingLockedAt" TIMESTAMP(3);
