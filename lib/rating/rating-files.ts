import { db } from '@/lib/db';
import type { Prisma } from '@/lib/generated/prisma/client';
import type { LogContext } from '@/lib/log';
import { isRatingFileKey } from '@/lib/science/r2';
import { safeDeleteObject, verifyUploadedObject } from '@/lib/science/file-intake';
import type { EvidenceField } from './evidence-fields';
import { fileFieldsOf, ratingFileProblem, SAME_FILE_MESSAGE } from './rating-file-rules';

/**
 * Rating evidence files — 3.20's PDF (owner, 2026-11-30). The server half: turn
 * what the browser sent into rows we are willing to store. Mirrors the science
 * plan's shared conference files (`lib/science/file-intake.ts`), whose checks it
 * reuses: everything is re-derived from the STORED bytes.
 *
 * One document = one `RatingFile` row and one R2 object, whoever uploads it. A
 * second colleague's save CONNECTS to the stored row — the browser learns «reuse»
 * from `presignRatingUpload` before any bytes move, and an upload that raced past
 * that is folded into the existing row here, its own object deleted.
 */

const NOT_PDF = 'Потрібен файл PDF';
const MISSING = 'Файл не знайдено. Додайте його ще раз';

/** What one file box will write */
export type FileOp =
  | { field: string; kind: 'existing'; fileId: string; fileName: string }
  | {
      field: string;
      kind: 'new';
      file: {
        objectKey: string;
        fileName: string;
        contentType: string;
        sizeBytes: number;
        sha256: string;
      };
    };

type Incoming = {
  fileName?: string;
  objectKey?: string;
  existingFileId?: string;
  fileId?: string;
};

async function holdersOf(fileId: string) {
  const file = await db.ratingFile.findUnique({
    where: { id: fileId },
    select: {
      id: true,
      fileName: true,
      activities: { select: { staffId: true, activityTypeId: true } },
    },
  });
  return file;
}

/**
 * Check every file box of a NEW entry. Runs before the transaction (it downloads
 * the bytes); `writeRatingFiles` then writes inside it. A refusal deletes what was
 * uploaded for it.
 */
export async function prepareRatingFiles(input: {
  fields: readonly EvidenceField[];
  evidence: Record<string, unknown>;
  staffId: string;
  activityTypeId: string;
  scope: string;
  context: LogContext;
}): Promise<{ ok: true; ops: FileOp[] } | { error: string }> {
  const ops: FileOp[] = [];
  for (const f of fileFieldsOf(input.fields)) {
    const raw = input.evidence[f.name] as Incoming | undefined;
    if (!raw) continue;

    // A stored id is never taken from the browser on create: it must say which
    // stored file it means through `existingFileId`, which is checked below.
    if (raw.fileId) return { error: MISSING };

    if (raw.existingFileId) {
      const file = await holdersOf(raw.existingFileId);
      if (!file) return { error: MISSING };
      if (
        ratingFileProblem({
          staffId: input.staffId,
          activityTypeId: input.activityTypeId,
          holders: file.activities,
        })
      ) {
        return { error: SAME_FILE_MESSAGE };
      }
      ops.push({ field: f.name, kind: 'existing', fileId: file.id, fileName: file.fileName });
      continue;
    }

    const objectKey = raw.objectKey ?? '';
    // Only a key this flow minted: anything else is somebody else's object
    if (!isRatingFileKey(objectKey)) return { error: MISSING };
    const verified = await verifyUploadedObject({
      objectKey,
      fileName: raw.fileName ?? 'документ.pdf',
      scope: input.scope,
      context: input.context,
      // The science table's «already used» rule is not ours — ours is below
      allowDuplicate: true,
    });
    if ('error' in verified) return { error: verified.error };
    if (verified.file.contentType !== 'application/pdf') {
      await safeDeleteObject(input.scope, objectKey, input.context);
      return { error: NOT_PDF };
    }

    // The same document is already stored: connect to it, drop the new copy
    const same = await db.ratingFile.findUnique({
      where: { sha256: verified.file.sha256 },
      select: { id: true },
    });
    if (same) {
      await safeDeleteObject(input.scope, objectKey, input.context);
      const file = await holdersOf(same.id);
      if (!file) return { error: MISSING };
      if (
        ratingFileProblem({
          staffId: input.staffId,
          activityTypeId: input.activityTypeId,
          holders: file.activities,
        })
      ) {
        return { error: SAME_FILE_MESSAGE };
      }
      ops.push({ field: f.name, kind: 'existing', fileId: file.id, fileName: file.fileName });
      continue;
    }

    ops.push({
      field: f.name,
      kind: 'new',
      file: {
        objectKey,
        fileName: verified.file.fileName,
        contentType: verified.file.contentType,
        sizeBytes: verified.file.sizeBytes,
        sha256: verified.file.sha256,
      },
    });
  }
  return { ok: true, ops };
}

/**
 * Inside the save's transaction: create the new rows, and give back the evidence
 * values (`{ fileId, fileName }`) and the ids to connect the entry to.
 */
export async function writeRatingFiles(
  tx: Pick<Prisma.TransactionClient, 'ratingFile'>,
  ops: readonly FileOp[],
  uploaderId: string
): Promise<{ values: Record<string, { fileId: string; fileName: string }>; fileIds: string[] }> {
  const values: Record<string, { fileId: string; fileName: string }> = {};
  const fileIds: string[] = [];
  for (const op of ops) {
    if (op.kind === 'existing') {
      values[op.field] = { fileId: op.fileId, fileName: op.fileName };
      fileIds.push(op.fileId);
      continue;
    }
    const row = await tx.ratingFile.create({
      data: { ...op.file, uploadedById: uploaderId },
      select: { id: true, fileName: true },
    });
    values[op.field] = { fileId: row.id, fileName: row.fileName };
    fileIds.push(row.id);
  }
  return { values, fileIds };
}

/** The objects a refused or failed save uploaded — delete them, best effort */
export async function discardNewObjects(
  ops: readonly FileOp[],
  scope: string,
  context: LogContext
): Promise<void> {
  for (const op of ops) {
    if (op.kind === 'new') await safeDeleteObject(scope, op.file.objectKey, context);
  }
}

/**
 * After entries were deleted inside `tx`: delete the files no entry holds any
 * more, and return their object keys for the caller to delete AFTER the commit.
 * Pass the ids of the files those entries held (`activity.files`).
 */
export async function dropOrphanRatingFiles(
  tx: Pick<Prisma.TransactionClient, 'ratingFile'>,
  candidateFileIds: readonly string[]
): Promise<string[]> {
  if (candidateFileIds.length === 0) return [];
  const orphans = await tx.ratingFile.findMany({
    where: { id: { in: [...candidateFileIds] }, activities: { none: {} } },
    select: { id: true, objectKey: true },
  });
  if (orphans.length === 0) return [];
  await tx.ratingFile.deleteMany({ where: { id: { in: orphans.map((o) => o.id) } } });
  return orphans.map((o) => o.objectKey);
}

/** Delete R2 objects after a commit, best effort */
export async function deleteRatingObjects(
  keys: readonly string[],
  scope: string,
  context: LogContext
): Promise<void> {
  for (const key of keys) await safeDeleteObject(scope, key, context);
}
