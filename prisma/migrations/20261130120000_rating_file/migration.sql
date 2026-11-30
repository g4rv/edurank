-- Rating evidence files (owner, 2026-11-30): rating 3.20 is proved by a PDF.
-- One row per document (sha256 UNIQUE), shared by every entry that names it.

-- CreateTable
CREATE TABLE "RatingFile" (
    "id" TEXT NOT NULL,
    "objectKey" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "uploadedById" TEXT,
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RatingFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "_ActivityToRatingFile" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,

    CONSTRAINT "_ActivityToRatingFile_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateIndex
CREATE UNIQUE INDEX "RatingFile_objectKey_key" ON "RatingFile"("objectKey");

-- CreateIndex
CREATE UNIQUE INDEX "RatingFile_sha256_key" ON "RatingFile"("sha256");

-- CreateIndex
CREATE INDEX "_ActivityToRatingFile_B_index" ON "_ActivityToRatingFile"("B");

-- AddForeignKey
ALTER TABLE "RatingFile" ADD CONSTRAINT "RatingFile_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "Staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_ActivityToRatingFile" ADD CONSTRAINT "_ActivityToRatingFile_A_fkey" FOREIGN KEY ("A") REFERENCES "Activity"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_ActivityToRatingFile" ADD CONSTRAINT "_ActivityToRatingFile_B_fkey" FOREIGN KEY ("B") REFERENCES "RatingFile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

