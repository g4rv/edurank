import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

vi.mock('@/lib/db', () => ({
  db: {
    departmentIndicator: { findMany: vi.fn() },
    staff: { findMany: vi.fn() },
    activity: { findMany: vi.fn() },
    departmentReportWork: { findMany: vi.fn() },
  },
}));

import { db } from '@/lib/db';
import { EVIDENCE_FIELDS } from '@/lib/rating/evidence-fields';
import { DERIVATIONS_2026 } from '@/lib/department-rating/catalogue-2026';
import { getDepartmentDerived } from './get-department-derived';

const mockIndicators = db.departmentIndicator.findMany as unknown as Mock;
const mockStaff = db.staff.findMany as unknown as Mock;
const mockActivities = db.activity.findMany as unknown as Mock;
const mockCorrections = db.departmentReportWork.findMany as unknown as Mock;

const person = (id: string) => ({ id, lastName: id, firstName: 'І', patronymic: 'П' });

const article = (staffId: string, option: string, doi: string, bibliography = `Стаття ${doi}`) => ({
  staffId,
  evidence: { option, doi, bibliography, link: '' },
  activityType: { code: 'publication_cat_a', evidenceFields: EVIDENCE_FIELDS.publication_cat_a },
});

/** The derived entries for one call, then the «внесли дані» people */
function given({ activities = [] as ReturnType<typeof article>[], entered = [] as string[] } = {}) {
  mockActivities.mockImplementation(async ({ distinct }: { distinct?: string[] }) =>
    distinct ? entered.map((staffId) => ({ staffId })) : activities
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mockIndicators.mockResolvedValue([
    { id: 'line-7.1', derivation: DERIVATIONS_2026['7.1'] },
    { id: 'line-7.2', derivation: DERIVATIONS_2026['7.2'] },
    { id: 'line-3', derivation: null },
  ]);
  mockStaff.mockResolvedValue([person('a'), person('b'), person('c')]);
  mockCorrections.mockResolvedValue([]);
});

describe('getDepartmentDerived', () => {
  it('counts a co-authored article once, on the line its quartile names', async () => {
    given({
      activities: [
        article('a', 'q1', '10.1000/one'),
        article('b', 'q1', '10.1000/ONE'),
        article('c', 'q3_4', '10.1000/two'),
      ],
      entered: ['a', 'b'],
    });

    const result = await getDepartmentDerived('dept', 2026);
    expect(result.lines['line-7.1']).toMatchObject({
      coverage: 'FULL',
      count: 1,
      authorCount: 2,
      needsCheck: 0,
    });
    expect(result.lines['line-7.1'].works[0].authors.map((x) => x.staffId)).toEqual(['a', 'b']);
    expect(result.lines['line-7.2']).toMatchObject({ coverage: 'FULL', count: 1 });
    expect(result).toMatchObject({ staffCount: 3, enteredCount: 2 });
  });

  it('has no entry for a line typed by hand', async () => {
    given();
    const result = await getDepartmentDerived('dept', 2026);
    expect(result.lines['line-3']).toBeUndefined();
    expect(result.lines['line-7.1']).toMatchObject({ count: 0, works: [] });
  });

  it('reads only people on the roster, in the rating', async () => {
    given();
    await getDepartmentDerived('dept', 2026);
    expect(mockStaff.mock.calls[0][0].where).toMatchObject({
      archivedAt: null,
      isSystem: false,
      isNpp: true,
      isExternalPartTimer: false,
    });
  });

  it('reads only APPROVED entries of the year, of active indicators', async () => {
    given();
    await getDepartmentDerived('dept', 2026);
    const derivedCall = mockActivities.mock.calls.find(([arg]) => !arg.distinct)![0];
    expect(derivedCall.where).toMatchObject({
      year: 2026,
      status: 'APPROVED',
      staffId: { in: ['a', 'b', 'c'] },
      activityType: { isActive: true, template: { year: 2026 } },
    });
  });

  it('counts «внесли дані» from self-entered indicators only, never 5.1', async () => {
    given();
    await getDepartmentDerived('dept', 2026);
    const enteredCall = mockActivities.mock.calls.find(([arg]) => arg.distinct)![0];
    expect(enteredCall.where.activityType).toEqual({
      isActive: true,
      inputSource: 'NPP_SUBMISSION',
      gatesRating: false,
    });
  });

  it('takes the primary staff, plus a сумісник who is the декан of the факультет', async () => {
    given();
    await getDepartmentDerived('dept', 2026);
    const where = mockStaff.mock.calls[0][0].where;
    expect(where.OR).toEqual([
      { departmentId: 'dept' },
      {
        AND: [
          {
            OR: [
              { departmentId: 'dept' },
              { partTimeDepartments: { some: { departmentId: 'dept' } } },
            ],
          },
        ],
        deanOfFaculty: { departments: { some: { id: 'dept' } } },
      },
    ]);
  });

  describe('corrections (owner, 2026-12-02)', () => {
    const one = article('a', 'q1', '10.1000/one');
    const two = article('b', 'q1', '10.1000/two');

    it('leaves out a work the head took out, and lists it as hidden', async () => {
      given({ activities: [one, two] });
      mockCorrections.mockResolvedValue([
        {
          id: 'h1',
          indicatorId: 'line-7.1',
          kind: 'HIDDEN',
          workKey: 'doi:10.1000/one',
          description: 'Стаття 10.1000/one',
          reason: 'дублікат',
          authorIds: [],
          otherAuthors: [],
        },
      ]);
      const line = (await getDepartmentDerived('dept', 2026)).lines['line-7.1'];
      expect(line.count).toBe(1);
      expect(line.works[0].title).toBe('Стаття 10.1000/two');
      expect(line.hidden).toEqual([{ id: 'h1', title: 'Стаття 10.1000/one', reason: 'дублікат' }]);
    });

    it('keeps a hidden work hidden when a co-author enters it again', async () => {
      given({ activities: [one, article('c', 'q1', '10.1000/ONE')] });
      mockCorrections.mockResolvedValue([
        {
          id: 'h1',
          indicatorId: 'line-7.1',
          kind: 'HIDDEN',
          workKey: 'doi:10.1000/one',
          description: 'x',
          reason: 'r',
          authorIds: [],
          otherAuthors: [],
        },
      ]);
      expect((await getDepartmentDerived('dept', 2026)).lines['line-7.1'].count).toBe(0);
    });

    it('counts a hand-added work, credited to its authors', async () => {
      given({ activities: [one] });
      mockCorrections.mockResolvedValue([
        {
          id: 'a1',
          indicatorId: 'line-7.1',
          kind: 'ADDED',
          workKey: null,
          description: 'Іваненко (2026). Назва. Журнал, 1(1), 1-2.',
          reason: null,
          authorIds: ['b'],
          otherAuthors: [],
        },
      ]);
      mockStaff.mockResolvedValue([person('a'), person('b')]);
      const line = (await getDepartmentDerived('dept', 2026)).lines['line-7.1'];
      expect(line.count).toBe(2);
      const added = line.works.find((w) => w.correctionId === 'a1')!;
      expect(added.authors).toEqual([{ staffId: 'b', name: 'b І П' }]);
      expect(line.authorCount).toBe(2);
    });

    it('shows a typed former colleague by name, and counts nobody for them', async () => {
      given({ activities: [one] });
      mockCorrections.mockResolvedValue([
        {
          id: 'a1',
          indicatorId: 'line-7.1',
          kind: 'ADDED',
          workKey: null,
          description: 'Петренко (2026). Назва. Журнал, 1(1), 1-2.',
          reason: null,
          authorIds: [],
          otherAuthors: ['Петренко Петро Петрович'],
        },
      ]);
      const line = (await getDepartmentDerived('dept', 2026)).lines['line-7.1'];
      expect(line.count).toBe(2);
      expect(line.works.find((w) => w.correctionId === 'a1')!.authors).toEqual([
        { staffId: 'name:Петренко Петро Петрович', name: 'Петренко Петро Петрович' },
      ]);
      expect(line.authorCount).toBe(1);
    });

    it('applies a correction only to its own line', async () => {
      given({ activities: [one] });
      mockCorrections.mockResolvedValue([
        {
          id: 'a1',
          indicatorId: 'line-7.2',
          kind: 'ADDED',
          workKey: null,
          description: 'Робота на іншому рядку',
          reason: null,
          authorIds: ['a'],
          otherAuthors: [],
        },
      ]);
      const lines = (await getDepartmentDerived('dept', 2026)).lines;
      expect(lines['line-7.1'].count).toBe(1);
      expect(lines['line-7.2'].count).toBe(1);
    });
  });

  it('asks for no entries on a кафедра with nobody on it', async () => {
    mockStaff.mockResolvedValue([]);
    given();
    const result = await getDepartmentDerived('dept', 2026);
    expect(mockActivities).not.toHaveBeenCalled();
    expect(result).toMatchObject({ staffCount: 0, enteredCount: 0 });
    expect(result.lines['line-7.1'].count).toBe(0);
  });
});
