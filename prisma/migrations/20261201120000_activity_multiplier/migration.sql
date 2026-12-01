-- ADMIN multiplies one rating entry (owner, 2026-12-01); score already includes it
ALTER TABLE "Activity" ADD COLUMN "multiplier" INTEGER NOT NULL DEFAULT 1;
