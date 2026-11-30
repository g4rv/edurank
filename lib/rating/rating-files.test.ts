import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

vi.mock('@/lib/db', () => ({ db: { ratingFile: { findUnique: vi.fn() } } }));
vi.mock('@/lib/science/file-intake', () => ({
  verifyUploadedObject: vi.fn(),
  safeDeleteObject: vi.fn(),
}));

import { db } from '@/lib/db';
import { safeDeleteObject, verifyUploadedObject } from '@/lib/science/file-intake';
import type { EvidenceField } from './evidence-fields';
import { dropOrphanRatingFiles, prepareRatingFiles, writeRatingFiles } from './rating-files';

const findFile = db.ratingFile.findUnique as unknown as Mock;
const verify = verifyUploadedObject as unknown as Mock;
const del = safeDeleteObject as unknown as Mock;

const fields: EvidenceField[] = [
  { kind: 'text', name: 'organization', label: 'Установа' },
  { kind: 'file', name: 'proofFile', label: 'PDF' },
];
const KEY = 'rating/2026/0b5c3c6e-6a3f-4c7e-9a0b-1c2d3e4f5a6b.pdf';
const base = { fields, staffId: 'b', activityTypeId: 't2026', scope: 's', context: {} };

beforeEach(() => vi.clearAllMocks());

describe('prepareRatingFiles (3.20, owner 2026-11-30)', () => {
  it('takes a new PDF as a new file', async () => {
    verify.mockResolvedValue({
      ok: true,
      file: {
        objectKey: KEY,
        fileName: 'a.pdf',
        contentType: 'application/pdf',
        sizeBytes: 9,
        pageCount: 1,
        sha256: 'h',
      },
    });
    findFile.mockResolvedValue(null);
    const r = await prepareRatingFiles({
      ...base,
      evidence: { proofFile: { objectKey: KEY, fileName: 'a.pdf' } },
    });
    expect(r).toEqual({
      ok: true,
      ops: [
        {
          field: 'proofFile',
          kind: 'new',
          file: {
            objectKey: KEY,
            fileName: 'a.pdf',
            contentType: 'application/pdf',
            sizeBytes: 9,
            sha256: 'h',
          },
        },
      ],
    });
  });

  it('refuses an image and deletes it', async () => {
    verify.mockResolvedValue({
      ok: true,
      file: {
        objectKey: KEY,
        fileName: 'a.jpg',
        contentType: 'image/jpeg',
        sizeBytes: 9,
        pageCount: null,
        sha256: 'h',
      },
    });
    const r = await prepareRatingFiles({
      ...base,
      evidence: { proofFile: { objectKey: KEY, fileName: 'a.jpg' } },
    });
    expect(r).toEqual({ error: 'Потрібен файл PDF' });
    expect(del).toHaveBeenCalledWith('s', KEY, {});
  });

  it('folds an upload of a document already stored into that file, deleting the copy', async () => {
    verify.mockResolvedValue({
      ok: true,
      file: {
        objectKey: KEY,
        fileName: 'a.pdf',
        contentType: 'application/pdf',
        sizeBytes: 9,
        pageCount: 1,
        sha256: 'h',
      },
    });
    findFile
      .mockResolvedValueOnce({ id: 'f1' }) // by sha256
      .mockResolvedValueOnce({
        id: 'f1',
        fileName: 'договір.pdf',
        activities: [{ staffId: 'a', activityTypeId: 't2026' }],
      });
    const r = await prepareRatingFiles({
      ...base,
      evidence: { proofFile: { objectKey: KEY, fileName: 'a.pdf' } },
    });
    expect(r).toEqual({
      ok: true,
      ops: [{ field: 'proofFile', kind: 'existing', fileId: 'f1', fileName: 'договір.pdf' }],
    });
    expect(del).toHaveBeenCalledWith('s', KEY, {});
  });

  it('connects a colleague to a stored file, and refuses the same person twice', async () => {
    findFile.mockResolvedValue({
      id: 'f1',
      fileName: 'д.pdf',
      activities: [{ staffId: 'a', activityTypeId: 't2026' }],
    });
    const colleague = await prepareRatingFiles({
      ...base,
      evidence: { proofFile: { existingFileId: 'f1', fileName: 'д.pdf' } },
    });
    expect(colleague).toEqual({
      ok: true,
      ops: [{ field: 'proofFile', kind: 'existing', fileId: 'f1', fileName: 'д.pdf' }],
    });

    const self = await prepareRatingFiles({
      ...base,
      staffId: 'a',
      evidence: { proofFile: { existingFileId: 'f1', fileName: 'д.pdf' } },
    });
    expect('error' in self).toBe(true);
  });

  it('refuses a key it did not mint, without touching it', async () => {
    const r = await prepareRatingFiles({
      ...base,
      evidence: { proofFile: { objectKey: 'evidence/x/someone-else.pdf', fileName: 'a.pdf' } },
    });
    expect('error' in r).toBe(true);
    expect(verify).not.toHaveBeenCalled();
    expect(del).not.toHaveBeenCalled();
  });
});

describe('writeRatingFiles / dropOrphanRatingFiles', () => {
  it('creates new rows and returns the evidence values and ids', async () => {
    const tx = {
      ratingFile: { create: vi.fn().mockResolvedValue({ id: 'f9', fileName: 'a.pdf' }) },
    };
    const r = await writeRatingFiles(
      tx as never,
      [
        {
          field: 'proofFile',
          kind: 'new',
          file: {
            objectKey: KEY,
            fileName: 'a.pdf',
            contentType: 'application/pdf',
            sizeBytes: 9,
            sha256: 'h',
          },
        },
      ],
      'b'
    );
    expect(r).toEqual({
      values: { proofFile: { fileId: 'f9', fileName: 'a.pdf' } },
      fileIds: ['f9'],
    });
    expect(tx.ratingFile.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ uploadedById: 'b', sha256: 'h' }) })
    );
  });

  it('deletes only the files no entry holds any more, and returns their keys', async () => {
    const tx = {
      ratingFile: {
        findMany: vi.fn().mockResolvedValue([{ id: 'f1', objectKey: KEY }]),
        deleteMany: vi.fn(),
      },
    };
    expect(await dropOrphanRatingFiles(tx as never, ['f1', 'f2'])).toEqual([KEY]);
    expect(tx.ratingFile.findMany).toHaveBeenCalledWith({
      where: { id: { in: ['f1', 'f2'] }, activities: { none: {} } },
      select: { id: true, objectKey: true },
    });
    expect(tx.ratingFile.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ['f1'] } } });
  });
});
