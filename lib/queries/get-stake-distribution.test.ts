import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

vi.mock('@/lib/db', () => ({
  db: {
    department: { findUnique: vi.fn(), findMany: vi.fn() },
    staff: { findMany: vi.fn() },
    departmentStake: { findUnique: vi.fn() },
    stakeDistribution: { findUnique: vi.fn() },
    specialityDepartment: { findMany: vi.fn() },
  },
}));
vi.mock('./get-kharakterystyka', () => ({ getKharakterystykaMany: vi.fn() }));
vi.mock('./list-student-claims', async () => {
  const actual =
    await vi.importActual<typeof import('./list-student-claims')>('./list-student-claims');
  return { ...actual, bonusForStaff: vi.fn() };
});
vi.mock('@/lib/stake/rating-year', () => ({ ratingYearFor: vi.fn() }));

import { db } from '@/lib/db';
import { getKharakterystykaMany } from './get-kharakterystyka';
import { bonusForStaff } from './list-student-claims';
import { ratingYearFor } from '@/lib/stake/rating-year';
import { getStakeDistribution } from './get-stake-distribution';

const mockStaff = db.staff.findMany as unknown as Mock;

beforeEach(() => {
  vi.clearAllMocks();
  (ratingYearFor as unknown as Mock).mockResolvedValue(2025);
  (getKharakterystykaMany as unknown as Mock).mockResolvedValue(new Map());
  (bonusForStaff as unknown as Mock).mockResolvedValue(new Map());
  (db.department.findUnique as unknown as Mock).mockResolvedValue({
    id: 'd1',
    name: 'Кафедра ботаніки',
    faculty: { name: 'Природничий факультет' },
  });
  (db.departmentStake.findUnique as unknown as Mock).mockResolvedValue({
    kstHundredths: 300,
    bonusPoolHundredths: null,
  });
  (db.stakeDistribution.findUnique as unknown as Mock).mockResolvedValue(null);
  // Empty by default: no links yet, so `getSpecialityOwners` falls through to
  // its constant-based fallback, which needs `department.findMany` too.
  (db.specialityDepartment.findMany as unknown as Mock).mockResolvedValue([]);
  (db.department.findMany as unknown as Mock).mockResolvedValue([]);
});

/** `own` sits on d1; `guest` sits on d2 and is a сумісник here. */
function roster() {
  mockStaff.mockResolvedValue([
    {
      id: 'own',
      departmentId: 'd1',
      lastName: 'Власний',
      firstName: 'І',
      patronymic: 'П',
      adminPosition: null,
      ratingEntries: [{ totalScore: 1000 }],
      stakeLimits: [],
    },
    {
      id: 'guest',
      departmentId: 'd2',
      lastName: 'Гість',
      firstName: 'І',
      patronymic: 'П',
      adminPosition: null,
      ratingEntries: [{ totalScore: 9000 }],
      stakeLimits: [],
    },
  ]);
}

describe('getStakeDistribution with a сумісник', () => {
  it('marks the row whose primary кафедра is elsewhere', async () => {
    roster();
    const view = (await getStakeDistribution('d1', 2026))!;
    expect(view.rows.find((r) => r.staffId === 'own')!.isPartTime).toBe(false);
    expect(view.rows.find((r) => r.staffId === 'guest')!.isPartTime).toBe(true);
  });

  it('sorts them last, however high their rating', async () => {
    roster();
    const view = (await getStakeDistribution('d1', 2026))!;
    // `guest` outranks `own` 9000 to 1000 and still comes second.
    expect(view.rows.map((r) => r.staffId)).toEqual(['own', 'guest']);
  });

  it('gives them the 0,25 ceiling, not the 1,00 one', async () => {
    roster();
    const view = (await getStakeDistribution('d1', 2026))!;
    const guest = view.rows.find((r) => r.staffId === 'guest')!;
    expect(guest.maxHundredths).toBe(25);
    expect(guest.hasOwnLimits).toBe(false);
    expect(guest.formulaHundredths).toBeLessThanOrEqual(25);
  });

  it('leaves the primary row on the 1,00 ceiling', async () => {
    roster();
    const view = (await getStakeDistribution('d1', 2026))!;
    expect(view.rows.find((r) => r.staffId === 'own')!.maxHundredths).toBe(100);
  });

  it('shows their whole university rating, not a share of it', async () => {
    roster();
    const view = (await getStakeDistribution('d1', 2026))!;
    expect(view.rows.find((r) => r.staffId === 'guest')!.rating).toBe(9000);
  });

  it('counts them in headcount, so the pool minimum covers them', async () => {
    roster();
    const view = (await getStakeDistribution('d1', 2026))!;
    expect(view.headcount).toBe(2);
    expect(view.minimumKstHundredths).toBe(20);
  });

  it('keeps them out of Кнпп even when they meet every position', async () => {
    roster();
    (getKharakterystykaMany as unknown as Mock).mockResolvedValue(
      new Map([
        ['own', { metCount: 20 }],
        ['guest', { metCount: 20 }],
      ])
    );
    const view = (await getStakeDistribution('d1', 2026))!;
    expect(view.knpp).toBe(1);
  });

  it('asks the database for сумісники as well as primary staff', async () => {
    roster();
    await getStakeDistribution('d1', 2026);
    expect(mockStaff.mock.calls[0][0].where.OR).toEqual([
      { departmentId: 'd1' },
      { partTimeDepartments: { some: { departmentId: 'd1' } } },
    ]);
  });

  it('scopes the limits lookup to this кафедра', async () => {
    roster();
    await getStakeDistribution('d1', 2026);
    expect(mockStaff.mock.calls[0][0].select.stakeLimits.where).toEqual({
      year: 2026,
      departmentId: 'd1',
    });
  });
});

describe('випускова кафедра origin', () => {
  it('marks a спеціальність this кафедра graduates as own, and another as other', async () => {
    (db.department.findUnique as unknown as Mock).mockResolvedValue({
      id: 'dep-1',
      name: 'Кафедра економіки',
      faculty: { name: 'Факультет економіки' },
    });
    mockStaff.mockResolvedValue([
      {
        id: 'staff-1',
        departmentId: 'dep-1',
        lastName: 'Іваненко',
        firstName: 'І',
        patronymic: 'І',
        adminPosition: null,
        ratingEntries: [{ totalScore: 100 }],
        stakeLimits: [],
      },
    ]);
    (bonusForStaff as unknown as Mock).mockResolvedValue(
      new Map([
        [
          'staff-1',
          {
            total: 2,
            students: 2,
            bySpeciality: [
              { speciality: 'Економіка', code: null, count: 1, value: 1 },
              { speciality: 'Психологія', code: null, count: 1, value: 1 },
            ],
          },
        ],
      ])
    );
    (db.specialityDepartment.findMany as unknown as Mock).mockResolvedValue([
      { departmentId: 'dep-1', speciality: { name: 'Економіка' } },
      { departmentId: 'dep-2', speciality: { name: 'Психологія' } },
    ]);

    const view = (await getStakeDistribution('dep-1', 2026))!;
    const row = view.rows[0];

    expect(row.bonus.bySpeciality.find((e) => e.speciality === 'Економіка')?.origin).toBe('own');
    expect(row.bonus.bySpeciality.find((e) => e.speciality === 'Психологія')?.origin).toBe('other');
  });
});

describe('getStakeDistribution with a newcomer (стаж 0)', () => {
  function withNewcomer() {
    mockStaff.mockResolvedValue(
      ['senior', 'fresh'].map((id) => ({
        id,
        departmentId: 'd1',
        pedagogicalExperience: id === 'fresh' ? 0 : 10,
        lastName: id,
        firstName: 'І',
        patronymic: 'П',
        adminPosition: null,
        ratingEntries: [{ totalScore: 1000 }],
        stakeLimits: [],
      }))
    );
    (getKharakterystykaMany as unknown as Mock).mockResolvedValue(
      new Map([
        ['senior', { metCount: 20 }],
        ['fresh', { metCount: 20 }],
      ])
    );
  }

  it('leaves them out of Кнпп, like getDepartmentKnpp does', async () => {
    withNewcomer();
    expect((await getStakeDistribution('d1', 2026))!.knpp).toBe(1);
  });

  it('keeps their row, their real rating and their place in headcount', async () => {
    withNewcomer();
    const view = (await getStakeDistribution('d1', 2026))!;
    expect(view.headcount).toBe(2);
    expect(view.rows.find((r) => r.staffId === 'fresh')!.rating).toBe(1000);
  });
});
