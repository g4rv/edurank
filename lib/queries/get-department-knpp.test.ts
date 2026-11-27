import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

vi.mock('@/lib/db', () => ({ db: { staff: { findMany: vi.fn() } } }));
vi.mock('./get-kharakterystyka', () => ({ getKharakterystykaMany: vi.fn() }));

import { db } from '@/lib/db';
import { getKharakterystykaMany } from './get-kharakterystyka';
import { getDepartmentKnpp, getDepartmentsKnpp } from './get-department-knpp';

const mockStaff = db.staff.findMany as unknown as Mock;
const mockDocuments = getKharakterystykaMany as unknown as Mock;

/** `metCount` is all these tests need off a Характеристика */
function documents(byId: Record<string, number>) {
  mockDocuments.mockResolvedValue(
    new Map(Object.entries(byId).map(([id, metCount]) => [id, { metCount }]))
  );
}

function staffRows(
  rows: {
    id: string;
    departmentId: string | null;
    partTimeIn?: string[];
    experience?: number | null;
  }[]
) {
  mockStaff.mockResolvedValue(
    rows.map((r) => ({
      id: r.id,
      departmentId: r.departmentId,
      pedagogicalExperience: r.experience === undefined ? 10 : r.experience,
      partTimeDepartments: (r.partTimeIn ?? []).map((departmentId) => ({ departmentId })),
      lastName: r.id,
      firstName: 'І',
      patronymic: 'П',
    }))
  );
}

beforeEach(() => vi.clearAllMocks());

describe('getDepartmentKnpp', () => {
  it('leaves a newcomer (стаж 0) out of Кнпп and the п.38 list, never out of headcount', async () => {
    staffRows([
      { id: 'senior', departmentId: 'd1' },
      { id: 'fresh', departmentId: 'd1', experience: 0 },
      { id: 'unknown', departmentId: 'd1', experience: null },
      { id: 'guest', departmentId: 'd2', partTimeIn: ['d1'], experience: 0 },
    ]);
    documents({ senior: 5, fresh: 6, unknown: 4, guest: 7 });

    const result = await getDepartmentKnpp('d1', 2026);
    expect(result).toMatchObject({ knpp: 2, primaryHeadcount: 3, headcount: 4, newcomerCount: 1 });
    expect(result.staff.map((s) => s.id)).toEqual(['senior', 'unknown']);
    expect(result.partTimeStaff).toEqual([]);
  });

  it('counts only those meeting four of twenty', async () => {
    staffRows([
      { id: 'a', departmentId: 'd1' },
      { id: 'b', departmentId: 'd1' },
      { id: 'c', departmentId: 'd1' },
    ]);
    documents({ a: 7, b: 4, c: 3 });

    const result = await getDepartmentKnpp('d1', 2026);
    expect(result.knpp).toBe(2);
  });

  it('counts everybody in headcount, including those below the bar', async () => {
    staffRows([
      { id: 'a', departmentId: 'd1' },
      { id: 'b', departmentId: 'd1' },
      { id: 'c', departmentId: 'd1' },
    ]);
    documents({ a: 7, b: 4, c: 0 });

    const result = await getDepartmentKnpp('d1', 2026);
    // The two are different numbers on purpose: knpp is a divisor inside the
    // formula, headcount is the bound on the pool. Everyone gets a ставка.
    expect(result).toMatchObject({ knpp: 2, headcount: 3 });
  });

  it('treats exactly four as qualifying and three as not', async () => {
    staffRows([
      { id: 'four', departmentId: 'd1' },
      { id: 'three', departmentId: 'd1' },
    ]);
    documents({ four: 4, three: 3 });

    const result = await getDepartmentKnpp('d1', 2026);
    expect(result.staff.find((s) => s.id === 'four')?.qualifies).toBe(true);
    expect(result.staff.find((s) => s.id === 'three')?.qualifies).toBe(false);
  });

  it('counts somebody with no document at all as zero rather than dropping them', async () => {
    staffRows([
      { id: 'a', departmentId: 'd1' },
      { id: 'missing', departmentId: 'd1' },
    ]);
    documents({ a: 9 });

    const result = await getDepartmentKnpp('d1', 2026);
    // Silently dropping them would understate the headcount, which sets the
    // minimum pool — and they still receive a ставка.
    expect(result.headcount).toBe(2);
    expect(result.knpp).toBe(1);
    expect(result.staff.find((s) => s.id === 'missing')?.metCount).toBe(0);
  });

  it('returns an empty кафедра rather than throwing', async () => {
    staffRows([]);
    documents({});
    expect(await getDepartmentKnpp('empty', 2026)).toMatchObject({ knpp: 0, headcount: 0 });
  });
});

describe('getDepartmentsKnpp', () => {
  it('keeps each кафедра’s people apart', async () => {
    staffRows([
      { id: 'a', departmentId: 'd1' },
      { id: 'b', departmentId: 'd2' },
      { id: 'c', departmentId: 'd2' },
    ]);
    documents({ a: 5, b: 5, c: 1 });

    const result = await getDepartmentsKnpp(['d1', 'd2'], 2026);
    expect(result.find((r) => r.departmentId === 'd1')).toMatchObject({ knpp: 1, headcount: 1 });
    expect(result.find((r) => r.departmentId === 'd2')).toMatchObject({ knpp: 1, headcount: 2 });
  });

  it('returns a row for a кафедра with nobody on it', async () => {
    staffRows([{ id: 'a', departmentId: 'd1' }]);
    documents({ a: 9 });

    const result = await getDepartmentsKnpp(['d1', 'empty'], 2026);
    // A кафедра missing from the output would read as «not measured» on a
    // screen where it means «pool minimum is zero»
    expect(result).toHaveLength(2);
    expect(result.find((r) => r.departmentId === 'empty')).toMatchObject({
      knpp: 0,
      headcount: 0,
    });
  });

  it('does not query at all for an empty list', async () => {
    expect(await getDepartmentsKnpp([], 2026)).toEqual([]);
    expect(mockStaff).not.toHaveBeenCalled();
  });

  it('reads the whole set in one staff query', async () => {
    staffRows([{ id: 'a', departmentId: 'd1' }]);
    documents({ a: 4 });
    await getDepartmentsKnpp(['d1', 'd2', 'd3'], 2026);
    expect(mockStaff).toHaveBeenCalledTimes(1);
    expect(mockDocuments).toHaveBeenCalledTimes(1);
  });

  it('excludes archived staff and non-НПП from the count', async () => {
    staffRows([{ id: 'a', departmentId: 'd1' }]);
    documents({ a: 4 });
    await getDepartmentsKnpp(['d1'], 2026);

    const where = mockStaff.mock.calls[0][0].where;
    expect(where).toMatchObject({ archivedAt: null, isNpp: true });
  });
});

describe('a сумісник on somebody else’s кафедра', () => {
  it('counts in headcount, because the pool must pay them a floor too', async () => {
    staffRows([
      { id: 'a', departmentId: 'd1' },
      { id: 'b', departmentId: 'd1' },
      { id: 'guest', departmentId: 'd2', partTimeIn: ['d1'] },
    ]);
    documents({ a: 7, b: 7, guest: 9 });

    const [d1] = await getDepartmentsKnpp(['d1'], 2026);
    expect(d1).toMatchObject({ primaryHeadcount: 2, partTimeHeadcount: 1, headcount: 3 });
  });

  it('never counts in Кнпп — that is the licence figure, primary кафедра only', async () => {
    staffRows([
      { id: 'a', departmentId: 'd1' },
      { id: 'guest', departmentId: 'd2', partTimeIn: ['d1'] },
    ]);
    documents({ a: 7, guest: 20 });

    const [d1] = await getDepartmentsKnpp(['d1'], 2026);
    expect(d1.knpp).toBe(1);
  });

  it('is not in the п.38 staff list either', async () => {
    staffRows([
      { id: 'a', departmentId: 'd1' },
      { id: 'guest', departmentId: 'd2', partTimeIn: ['d1'] },
    ]);
    documents({ a: 7, guest: 20 });

    const [d1] = await getDepartmentsKnpp(['d1'], 2026);
    expect(d1.staff.map((s) => s.id)).toEqual(['a']);
  });

  it('counts on their own кафедра exactly as before', async () => {
    staffRows([{ id: 'guest', departmentId: 'd2', partTimeIn: ['d1'] }]);
    documents({ guest: 20 });

    const [d2] = await getDepartmentsKnpp(['d2'], 2026);
    expect(d2).toMatchObject({ primaryHeadcount: 1, partTimeHeadcount: 0, headcount: 1, knpp: 1 });
  });

  it('asks the database for сумісники as well as primary staff', async () => {
    staffRows([{ id: 'a', departmentId: 'd1' }]);
    documents({ a: 4 });
    await getDepartmentsKnpp(['d1'], 2026);

    expect(mockStaff.mock.calls[0][0].where.OR).toEqual([
      { departmentId: { in: ['d1'] } },
      { partTimeDepartments: { some: { departmentId: { in: ['d1'] } } } },
    ]);
  });
});
