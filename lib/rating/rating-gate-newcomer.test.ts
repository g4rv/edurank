import { describe, expect, it, vi } from 'vitest';
import type { Prisma } from '@/lib/generated/prisma/client';
import { blockedStaff, gatingSectionMarks, loadFilledGate, loadRatingGate } from './rating-gate';

/** A year with one gating indicator (5.1) that nobody has filled */
function fakeTx(experience: Record<string, number | null>) {
  const ids = (where: { id: { in: string[] } | string }) =>
    typeof where.id === 'string' ? [where.id] : where.id.in;
  return {
    activityType: {
      findMany: vi.fn(async (args: { where: { gatesRating?: boolean } }) =>
        args.where.gatesRating
          ? [{ id: 't51', itemNumber: '5.1', evidenceFields: [], section: { number: 5 } }]
          : [{ gatesRating: true, section: { number: 5 } }]
      ),
    },
    assignedDiscipline: { findMany: vi.fn(async () => []) },
    nonLecturer: { findMany: vi.fn(async () => []) },
    activity: { findMany: vi.fn(async () => []) },
    staff: {
      findMany: vi.fn(async (args: { where: { id: { in: string[] } } }) =>
        ids(args.where)
          .filter((id) => experience[id] === 0)
          .map((id) => ({ id }))
      ),
    },
  } as unknown as Prisma.TransactionClient;
}

describe('the 5.1 rule and a newcomer (стаж 0)', () => {
  it('never blocks a newcomer at the close; an empty стаж is still judged', async () => {
    const tx = fakeTx({ fresh: 0, unknown: null, senior: 12 });
    const blocked = await blockedStaff(tx, ['fresh', 'unknown', 'senior'], 2026);
    expect([...blocked].sort()).toEqual(['senior', 'unknown']);
  });

  it('shows a newcomer no warning', async () => {
    expect(await loadRatingGate(fakeTx({ fresh: 0 }), 'fresh', 2026)).toEqual({ open: true });
    expect((await loadRatingGate(fakeTx({ senior: 3 }), 'senior', 2026)).open).toBe(false);
  });

  it('still answers whether 5.1 is filled — the section header reads that, not the warning', async () => {
    expect((await loadFilledGate(fakeTx({ fresh: 0 }), 'fresh', 2026)).open).toBe(false);
  });

  it('still marks Розділ 5 as not filled — the mark says what is there', async () => {
    expect(await gatingSectionMarks(fakeTx({ fresh: 0 }), 'fresh', 2026)).toEqual({ 5: false });
  });
});
