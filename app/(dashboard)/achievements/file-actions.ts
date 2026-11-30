'use server';

import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { logError } from '@/lib/log';
import { canModerateRating } from '@/lib/rating/moderation';
import {
  mayOpenRatingFile,
  ratingFileProblem,
  SAME_FILE_MESSAGE,
} from '@/lib/rating/rating-file-rules';
import { fileProblem } from '@/lib/science/file-checks';
import { safeDeleteObject } from '@/lib/science/file-intake';
import { isRatingFileKey, presignGet, presignPut, ratingFileKeyFor } from '@/lib/science/r2';

// Rating evidence files — 3.20's PDF (owner, 2026-11-30). The browser uploads
// straight to R2 on Save (`saveWithUploads`); `createActivity` verifies the stored
// bytes and writes the row (`lib/rating/rating-files.ts`). The same document is
// stored once: when its hash is already here, «reuse» is answered before any bytes
// move, and the save connects the entry to the stored file.

const ONLY_PDF = 'Потрібен файл PDF';

/**
 * A presigned PUT for a PDF, or «reuse» when the same document is already stored.
 * `activityTypeId` says which indicator it is for — the year of the key, and the
 * «not twice by the same person» courtesy check. The save re-checks everything.
 */
export async function presignRatingUpload(input: {
  fileName: string;
  contentType: string;
  sizeBytes: number;
  sha256: string;
  activityTypeId: string;
}): Promise<
  | { ok: true; url: string; objectKey: string }
  | { ok: true; reuse: { fileId: string; fileName: string } }
  | { error: string }
> {
  const session = await auth();
  const staffId = session?.user.staffId;
  if (!session || !staffId) return { error: 'Недостатньо прав' };

  if (input.contentType !== 'application/pdf') return { error: ONLY_PDF };
  const sizeFault = fileProblem({ declaredType: input.contentType, sizeBytes: input.sizeBytes });
  if (sizeFault) return { error: sizeFault };

  const type = await db.activityType.findUnique({
    where: { id: input.activityTypeId },
    select: { id: true, template: { select: { year: true, status: true } } },
  });
  if (!type || type.template.status !== 'OPEN') return { error: 'Рейтинговий рік закрито' };

  if (/^[0-9a-f]{64}$/.test(input.sha256)) {
    const existing = await db.ratingFile.findUnique({
      where: { sha256: input.sha256 },
      select: {
        id: true,
        fileName: true,
        activities: { select: { staffId: true, activityTypeId: true } },
      },
    });
    if (existing) {
      if (ratingFileProblem({ staffId, activityTypeId: type.id, holders: existing.activities })) {
        return { error: SAME_FILE_MESSAGE };
      }
      return { ok: true, reuse: { fileId: existing.id, fileName: existing.fileName } };
    }
  }

  const objectKey = ratingFileKeyFor({ year: type.template.year });
  try {
    const url = await presignPut(objectKey, input.contentType);
    return { ok: true, url, objectKey };
  } catch (e) {
    logError('achievements.presignRatingUpload', e, { userId: session.user.id });
    return { error: 'Не вдалося підготувати завантаження файлу' };
  }
}

/** Throw away an uploaded object no row points at. Fire-and-forget. */
export async function discardRatingUpload(objectKey: string): Promise<{ ok: true }> {
  const session = await auth();
  if (!session || !isRatingFileKey(objectKey)) return { ok: true };
  const referenced = await db.ratingFile.findUnique({ where: { objectKey }, select: { id: true } });
  if (!referenced) {
    await safeDeleteObject('achievements.discardRatingUpload', objectKey, {
      userId: session.user.id,
    });
  }
  return { ok: true };
}

/**
 * A 5-minute link to open the PDF — for a person whose entry holds it, ADMIN and a
 * moderating division (ННВ) only (owner, 2026-11-30).
 */
export async function ratingFileUrl(fileId: string): Promise<{ url: string } | { error: string }> {
  const session = await auth();
  if (!session) return { error: 'Недостатньо прав' };
  const file = await db.ratingFile.findUnique({
    where: { id: fileId },
    select: { objectKey: true, activities: { select: { staffId: true } } },
  });
  if (!file) return { error: 'Файл не знайдено' };
  const allowed = mayOpenRatingFile(
    {
      staffId: session.user.staffId ?? null,
      isAdmin: session.user.role === 'ADMIN',
      moderates: await canModerateRating(session.user),
    },
    file.activities.map((a) => a.staffId)
  );
  if (!allowed) return { error: 'Недостатньо прав' };
  try {
    return { url: await presignGet(file.objectKey) };
  } catch (e) {
    logError('achievements.ratingFileUrl', e, { userId: session.user.id, entityId: fileId });
    return { error: 'Не вдалося відкрити файл' };
  }
}
