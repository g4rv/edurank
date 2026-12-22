import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: vi.fn(() => {
    throw new Error('redirected');
  }),
}));
vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
// The freeze is a switch read from the database (lib/freeze): off here, its
// rules have their own tests (lib/freeze/rules.test.ts).
vi.mock('@/lib/freeze/state', () => ({
  freezeFor: vi
    .fn()
    .mockResolvedValue({ kharakterystyka: false, linkedRating: false, profile: false }),
  loadFreezeSettings: vi.fn(),
  isFreezeExempt: vi.fn().mockResolvedValue(false),
  FREEZE_SETTINGS_ID: 'default',
}));
vi.mock('@/lib/queries/list-educational-programmes', () => ({
  listActiveProgrammes: vi.fn().mockResolvedValue([
    { level: 'MASTER', name: 'Психологія' },
    { level: 'BACHELOR', name: 'Психологія' },
  ]),
}));
vi.mock('@/lib/db', () => ({
  db: {
    staff: { findUnique: vi.fn(), findMany: vi.fn() },
    activityType: { findUnique: vi.fn() },
    activity: { findUnique: vi.fn(), findMany: vi.fn().mockResolvedValue([]) },
    $transaction: vi.fn(),
  },
}));

import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { catalogueType } from '@/lib/rating/db-specs';
import {
  upsertDivisionActivity,
  clearDivisionActivity,
  batchUpsertDivisionActivity,
  saveGroupActivity,
} from './actions';

const mockAuth = auth as unknown as Mock;
const mockStaffFind = db.staff.findUnique as unknown as Mock;
const mockStaffFindMany = db.staff.findMany as unknown as Mock;
const mockTypeFind = db.activityType.findUnique as unknown as Mock;
const mockActivityFind = db.activity.findUnique as unknown as Mock;
const mockTransaction = db.$transaction as unknown as Mock;

const adminSession = { user: { id: 'admin-1', role: 'ADMIN', staffId: null } };
const kadryEditor = { user: { id: 'editor-1', role: 'EDITOR', staffId: 'staff-kadry' } };

// KADRY-managed «Науково-педагогічний стаж» in the OPEN 2026 template.
// Form and scoring rule ride on the row, as the seed writes them.
const experienceSpecs = catalogueType('pedagogical_experience').specs;
const divisionType = {
  id: 'type-1',
  code: 'pedagogical_experience',
  label: 'Науково-педагогічний стаж',
  coefficient: 1,
  inputSource: 'DIVISION_MANAGED',
  isActive: true,
  verifyingDivisionId: 'div-kadry',
  evidenceFields: experienceSpecs.evidenceFields,
  scoring: experienceSpecs.scoring,
  template: { year: 2026, isActive: true, status: 'OPEN' },
};

const npp = { isNpp: true, lastName: 'Франко', firstName: 'Іван', patronymic: 'Якович' };

function mockTx(
  live: { id: string; score: number; evidence: unknown; multiplier?: number }[] = []
) {
  const tx = {
    activity: {
      findFirst: vi.fn().mockResolvedValue(live[0] ?? null),
      // Two different reads share findMany now: the per-cell one looking for an
      // evidence match, and the rollup that rebuilds a RatingEntry. Telling them
      // apart by `select` rather than by `where` — the rollup joins activityType
      // and both can be scoped to a single staffId.
      findMany: vi.fn().mockImplementation(async (args?: { select?: Record<string, unknown> }) => {
        return args?.select?.activityType ? [] : live;
      }),
      create: vi.fn().mockResolvedValue({ id: 'activity-new' }),
      update: vi.fn().mockResolvedValue({}),
      delete: vi.fn().mockResolvedValue({}),
    },
    auditLog: { create: vi.fn().mockResolvedValue({}) },
    // No gating indicator in the year — the rating is open (rating-gate.ts)
    activityType: { findMany: vi.fn().mockResolvedValue([]) },
    ratingEntry: { upsert: vi.fn().mockResolvedValue({}) },
  };
  mockTransaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => fn(tx));
  return tx;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue(adminSession);
  mockTypeFind.mockResolvedValue(divisionType);
  mockStaffFind.mockResolvedValue(npp);
});

describe('upsertDivisionActivity', () => {
  it('rejects USER', async () => {
    mockAuth.mockResolvedValue({ user: { id: 'u1', role: 'USER', staffId: 'staff-1' } });
    expect(await upsertDivisionActivity('staff-1', 'type-1', { value: 20 })).toEqual({
      error: 'Недостатньо прав',
    });
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it('rejects an editor of a different division', async () => {
    mockAuth.mockResolvedValue(kadryEditor);
    // getEditorDivisionId resolves the editor's own division
    mockStaffFind.mockResolvedValue({ divisionId: 'div-nnv' });
    expect(await upsertDivisionActivity('staff-1', 'type-1', { value: 20 })).toEqual({
      error: 'Недостатньо прав',
    });
  });

  it('rejects an NPP self-submission code', async () => {
    mockTypeFind.mockResolvedValue({
      ...divisionType,
      inputSource: 'NPP_SUBMISSION',
      verifyingDivisionId: null,
    });
    expect(await upsertDivisionActivity('staff-1', 'type-1', { value: 20 })).toEqual({
      error: 'Цей показник не вноситься відділом',
    });
  });

  it('rejects a profile-derived code', async () => {
    mockTypeFind.mockResolvedValue({
      ...divisionType,
      inputSource: 'PROFILE_DERIVED',
      verifyingDivisionId: null,
    });
    expect(await upsertDivisionActivity('staff-1', 'type-1', { value: 20 })).toEqual({
      error: 'Цей показник не вноситься відділом',
    });
  });

  it('rejects when the year is closed', async () => {
    mockTypeFind.mockResolvedValue({
      ...divisionType,
      template: { ...divisionType.template, status: 'CLOSED' },
    });
    expect(await upsertDivisionActivity('staff-1', 'type-1', { value: 20 })).toEqual({
      error: 'Рейтинговий рік закрито',
    });
  });

  it('rejects a non-НПП staff member', async () => {
    mockStaffFind.mockResolvedValue({ ...npp, isNpp: false });
    expect(await upsertDivisionActivity('staff-1', 'type-1', { value: 20 })).toEqual({
      error: 'Рейтинг ведеться лише для НПП',
    });
  });

  it('creates an APPROVED DIVISION row when none exists, audits, recomputes', async () => {
    const tx = mockTx();
    expect(await upsertDivisionActivity('staff-1', 'type-1', { value: 20 })).toEqual({
      success: true,
      score: 20,
    });
    expect(tx.activity.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        staffId: 'staff-1',
        year: 2026,
        score: 20,
        status: 'APPROVED',
        submittedByRole: 'DIVISION',
        approvedByUserId: 'admin-1',
      }),
    });
    expect(tx.auditLog.create).toHaveBeenCalled();
    expect(tx.ratingEntry.upsert).toHaveBeenCalled();
  });

  // One person genuinely holds two of the same indicator — two editorial boards,
  // two НДР — so a save that names no row adds another rather than replacing.
  it('adds another row when no activityId is given, even though one exists', async () => {
    const tx = mockTx([{ id: 'activity-old', score: 15, evidence: { value: 15 } }]);
    expect(await upsertDivisionActivity('staff-1', 'type-1', { value: 20 })).toEqual({
      success: true,
      score: 20,
    });
    expect(tx.activity.create).toHaveBeenCalled();
    expect(tx.activity.update).not.toHaveBeenCalled();
  });

  it('updates exactly the row named by activityId', async () => {
    const tx = mockTx([
      { id: 'activity-old', score: 15, evidence: { value: 15 } },
      { id: 'activity-other', score: 5, evidence: { value: 5 } },
    ]);
    expect(
      await upsertDivisionActivity('staff-1', 'type-1', { value: 20 }, 'activity-old')
    ).toEqual({ success: true, score: 20 });
    expect(tx.activity.update).toHaveBeenCalledWith({
      where: { id: 'activity-old' },
      data: expect.objectContaining({ score: 20 }),
    });
    expect(tx.activity.create).not.toHaveBeenCalled();
  });

  // ADMIN's multiplier stays with the entry when the division corrects it
  // (owner, 2026-12-01)
  it('keeps the multiplier of the row it corrects', async () => {
    const tx = mockTx([{ id: 'activity-old', score: 45, evidence: { value: 15 }, multiplier: 3 }]);
    expect(
      await upsertDivisionActivity('staff-1', 'type-1', { value: 20 }, 'activity-old')
    ).toEqual({ success: true, score: 60 });
    expect(tx.activity.update).toHaveBeenCalledWith({
      where: { id: 'activity-old' },
      data: expect.objectContaining({ score: 60 }),
    });
  });

  // The guard that replaced the unique index: a double-click or a resubmitted
  // form must not quietly count the same work twice.
  it('refuses a row whose evidence repeats one already stored', async () => {
    const tx = mockTx([{ id: 'activity-old', score: 20, evidence: { value: 20 } }]);
    expect(await upsertDivisionActivity('staff-1', 'type-1', { value: 20 })).toEqual({
      error: 'Такий самий запис уже додано',
    });
    expect(tx.activity.create).not.toHaveBeenCalled();
    expect(tx.activity.update).not.toHaveBeenCalled();
  });

  it('reports a row that was deleted while the form was open', async () => {
    mockTx([{ id: 'activity-old', score: 15, evidence: { value: 15 } }]);
    expect(await upsertDivisionActivity('staff-1', 'type-1', { value: 20 }, 'gone-id')).toEqual({
      error: 'Запис уже видалено. Оновіть сторінку',
    });
  });

  it('rejects invalid evidence', async () => {
    expect(await upsertDivisionActivity('staff-1', 'type-1', { value: -3 })).toEqual({
      error: 'Невірні дані форми',
    });
    expect(mockTransaction).not.toHaveBeenCalled();
  });
});

describe('clearDivisionActivity', () => {
  const divisionActivity = {
    id: 'activity-1',
    staffId: 'staff-1',
    year: 2026,
    score: 20,
    status: 'APPROVED',
    submittedByRole: 'DIVISION',
    activityType: {
      label: 'Науково-педагогічний стаж',
      verifyingDivisionId: 'div-kadry',
      template: { status: 'OPEN' },
    },
  };

  beforeEach(() => {
    mockActivityFind.mockResolvedValue(divisionActivity);
  });

  it('rejects an NPP self-report row', async () => {
    mockActivityFind.mockResolvedValue({ ...divisionActivity, submittedByRole: 'NPP' });
    expect(await clearDivisionActivity('activity-1')).toEqual({
      error: 'Цей запис не вноситься відділом',
    });
  });

  it('rejects an editor of a different division', async () => {
    mockAuth.mockResolvedValue(kadryEditor);
    mockStaffFind.mockResolvedValue({ divisionId: 'div-nnv' });
    expect(await clearDivisionActivity('activity-1')).toEqual({ error: 'Недостатньо прав' });
  });

  it('deletes, audits and recomputes for the owning division editor', async () => {
    mockAuth.mockResolvedValue(kadryEditor);
    mockStaffFind.mockResolvedValue({ divisionId: 'div-kadry' });
    const tx = mockTx();
    expect(await clearDivisionActivity('activity-1')).toEqual({ success: true });
    expect(tx.activity.delete).toHaveBeenCalledWith({ where: { id: 'activity-1' } });
    expect(tx.auditLog.create).toHaveBeenCalled();
    expect(tx.ratingEntry.upsert).toHaveBeenCalled();
  });
});

describe('batchUpsertDivisionActivity', () => {
  // ННВ-managed НДР theme: role select (керівник 300 / виконавець 200) + title
  const ndrSpecs = catalogueType('ndr_execution').specs;
  const ndrType = {
    ...divisionType,
    id: 'type-ndr',
    code: 'ndr_execution',
    label: 'Виконання НДР',
    verifyingDivisionId: 'div-nnv',
    evidenceFields: ndrSpecs.evidenceFields,
    scoring: ndrSpecs.scoring,
  };

  const franko = { id: 'staff-1', ...npp };
  const shevchenko = {
    id: 'staff-2',
    isNpp: true,
    lastName: 'Шевченко',
    firstName: 'Тарас',
    patronymic: 'Григорович',
  };

  const rows = [
    { staffId: 'staff-1', evidence: { option: 'leader', title: 'Тема НДР' } },
    { staffId: 'staff-2', evidence: { option: 'executor', title: 'Тема НДР' } },
  ];

  beforeEach(() => {
    mockTypeFind.mockResolvedValue(ndrType);
    mockStaffFindMany.mockResolvedValue([franko, shevchenko]);
  });

  it('rejects an editor of a different division', async () => {
    mockAuth.mockResolvedValue(kadryEditor);
    mockStaffFind.mockResolvedValue({ divisionId: 'div-kadry' });
    expect(await batchUpsertDivisionActivity('type-ndr', rows)).toEqual({
      error: 'Недостатньо прав',
    });
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it('rejects an empty staff list and duplicated staff', async () => {
    expect(await batchUpsertDivisionActivity('type-ndr', [])).toEqual({
      error: 'Додайте хоча б одного НПП',
    });
    expect(
      await batchUpsertDivisionActivity('type-ndr', [rows[0], { ...rows[1], staffId: 'staff-1' }])
    ).toEqual({ error: 'Один НПП вказано декілька разів' });
  });

  it('rejects the whole batch when one person is not НПП, naming them', async () => {
    mockStaffFindMany.mockResolvedValue([franko, { ...shevchenko, isNpp: false }]);
    expect(await batchUpsertDivisionActivity('type-ndr', rows)).toEqual({
      error: 'Шевченко Тарас Григорович — не НПП',
    });
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it('rejects when any row has invalid evidence', async () => {
    expect(
      await batchUpsertDivisionActivity('type-ndr', [
        rows[0],
        { staffId: 'staff-2', evidence: { option: 'executor', title: '' } },
      ])
    ).toEqual({ error: 'Невірні дані форми' });
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it('creates one row per person with role-based scores and one rollup pass', async () => {
    const tx = mockTx();
    expect(await batchUpsertDivisionActivity('type-ndr', rows)).toEqual({
      success: true,
      saved: 2,
    });
    expect(tx.activity.create).toHaveBeenCalledTimes(2);
    expect(tx.activity.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ staffId: 'staff-1', score: 300, status: 'APPROVED' }),
    });
    expect(tx.activity.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ staffId: 'staff-2', score: 200 }),
    });
    expect(tx.auditLog.create).toHaveBeenCalledTimes(2);
    // Everyone in the batch still gets their entry rewritten…
    expect(tx.ratingEntry.upsert).toHaveBeenCalledTimes(2);
    // …but off ONE read of the batch's activities, not one per person
    const rollupReads = tx.activity.findMany.mock.calls.filter(
      (c) => typeof (c[0] as { where?: { staffId?: unknown } })?.where?.staffId === 'object'
    );
    expect(rollupReads).toHaveLength(1);
    expect(tx.activity.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ staffId: { in: ['staff-1', 'staff-2'] } }),
      })
    );
  });

  // Re-running the same batch corrects its own rows instead of doubling them:
  // the match is on the evidence, so the row it wrote last time is the row it
  // finds. A person's other project, being different evidence, is untouched.
  it('updates the row it already wrote rather than adding a second', async () => {
    const tx = mockTx([{ id: 'activity-old', score: 200, evidence: rows[1].evidence }]);
    expect(await batchUpsertDivisionActivity('type-ndr', rows)).toEqual({
      success: true,
      saved: 2,
    });
    // staff-2's row matches by evidence and is corrected; staff-1's is new
    expect(tx.activity.update).toHaveBeenCalledTimes(1);
    expect(tx.activity.create).toHaveBeenCalledTimes(1);
  });

  it('keeps the multiplier of a row it corrects', async () => {
    const tx = mockTx([
      { id: 'activity-old', score: 600, evidence: rows[1].evidence, multiplier: 3 },
    ]);
    await batchUpsertDivisionActivity('type-ndr', rows);
    expect(tx.activity.update).toHaveBeenCalledWith({
      where: { id: 'activity-old' },
      data: expect.objectContaining({ score: 600 }),
    });
  });

  it('adds a row for a person who already holds a different project', async () => {
    const tx = mockTx([
      { id: 'other-project', score: 300, evidence: { topic: 'Інша тема', option: 'lead' } },
    ]);
    expect(await batchUpsertDivisionActivity('type-ndr', rows)).toEqual({
      success: true,
      saved: 2,
    });
    expect(tx.activity.create).toHaveBeenCalledTimes(2);
    expect(tx.activity.update).not.toHaveBeenCalled();
  });
});

// A section closed before the year (owner, 2026-12-01): a division adds nothing
// to it, deletes nothing; ADMIN still does
describe('while the section is closed', () => {
  const lockedSection = { number: 3, lockedAt: new Date('2026-12-01T10:00:00Z') };
  const refusal = { error: expect.stringContaining('Розділ 3 рейтингу закрито') };

  beforeEach(() => {
    mockAuth.mockResolvedValue(kadryEditor);
    mockStaffFind.mockResolvedValue({ divisionId: 'div-kadry' });
  });

  it('refuses upsertDivisionActivity to the division', async () => {
    mockTypeFind.mockResolvedValue({ ...divisionType, section: lockedSection });
    expect(await upsertDivisionActivity('staff-1', 'type-1', { value: 20 })).toEqual(refusal);
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it('refuses batchUpsertDivisionActivity to the division', async () => {
    mockTypeFind.mockResolvedValue({ ...divisionType, section: lockedSection });
    mockStaffFindMany.mockResolvedValue([{ id: 'staff-1', ...npp }]);
    expect(
      await batchUpsertDivisionActivity('type-1', [{ staffId: 'staff-1', evidence: { value: 20 } }])
    ).toEqual(refusal);
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it('refuses clearDivisionActivity to the division', async () => {
    mockActivityFind.mockResolvedValue({
      id: 'activity-1',
      staffId: 'staff-1',
      year: 2026,
      score: 20,
      status: 'APPROVED',
      submittedByRole: 'DIVISION',
      activityType: {
        label: 'Науково-педагогічний стаж',
        verifyingDivisionId: 'div-kadry',
        template: { status: 'OPEN' },
        section: lockedSection,
      },
    });
    expect(await clearDivisionActivity('activity-1')).toEqual(refusal);
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it('lets ADMIN through', async () => {
    mockAuth.mockResolvedValue(adminSession);
    mockStaffFind.mockResolvedValue(npp);
    mockTx();
    mockTypeFind.mockResolvedValue({ ...divisionType, section: lockedSection });
    expect(await upsertDivisionActivity('staff-1', 'type-1', { value: 20 })).toMatchObject({
      success: true,
    });
  });
});

// ── 2.4: the programme from the list, points not split (owner, 2026-12-22) ───

describe('a programme picked from the list, on the two ordinary saves', () => {
  const selfAnalysis = {
    ...divisionType,
    id: 'type-24',
    code: 'accreditation_self_analysis',
    evidenceFields: catalogueType('accreditation_self_analysis').specs.evidenceFields,
    scoring: { kind: 'FIXED' },
  };
  const refusal = { error: 'Невірні дані форми' };

  beforeEach(() => {
    mockAuth.mockResolvedValue(adminSession);
    mockTypeFind.mockResolvedValue(selfAnalysis);
    mockStaffFind.mockResolvedValue({ id: 'staff-1', ...npp });
    mockStaffFindMany.mockResolvedValue([{ id: 'staff-1', ...npp }]);
  });

  it.each([
    ['not on the list', { level: 'master', program: 'Вигадана програма' }],
    ['with no level', { program: 'Психологія' }],
  ])('refuses a programme %s', async (_, evidence) => {
    expect(await upsertDivisionActivity('staff-1', 'type-24', evidence)).toEqual(refusal);
    expect(
      await batchUpsertDivisionActivity('type-24', [{ staffId: 'staff-1', evidence }])
    ).toEqual(refusal);
    expect(mockTransaction).not.toHaveBeenCalled();
  });
});

// ── 2.6: points split among a development group (owner, 2026-12-18) ─────────

const groupType = {
  id: 'type-26',
  code: 'curriculum_update',
  label: 'Оновлення навчального плану',
  coefficient: 80,
  inputSource: 'DIVISION_MANAGED',
  isActive: true,
  splitsAmongGroup: true,
  maxPerYear: null,
  verifyingDivisionId: 'div-navch',
  licencePositions: [],
  section: { number: 2, lockedAt: null },
  evidenceFields: [
    {
      kind: 'select',
      name: 'level',
      label: 'Рівень вищої освіти',
      options: [
        { value: 'bachelor', label: 'Б' },
        { value: 'master', label: 'М' },
      ],
    },
    { kind: 'text', name: 'specialty', label: 'Освітня програма', fromProgrammes: true },
  ],
  scoring: { kind: 'FIXED' },
  template: { year: 2026, isActive: true, status: 'OPEN' },
};
const ev = { level: 'master', specialty: 'Психологія' };

type Row = {
  id: string;
  staffId: string;
  score: number;
  evidence: unknown;
  multiplier: number;
  groupId: string | null;
};

/** A transaction over these rows: findMany answers by `groupId` or by `staffId` */
function groupTx(rows: Row[]) {
  const tx = {
    activity: {
      findMany: vi
        .fn()
        .mockImplementation(
          async (args: {
            where: { groupId?: string; staffId?: { in: string[] }; id?: { not: string } };
            select?: Record<string, unknown>;
          }) => {
            if (args.select?.activityType) return []; // the rating rollup
            const w = args.where;
            if (w.groupId) return rows.filter((r) => r.groupId === w.groupId && r.id !== w.id?.not);
            if (w.staffId) return rows.filter((r) => w.staffId!.in.includes(r.staffId));
            return rows;
          }
        ),
      create: vi.fn().mockImplementation(async (a: { data: { staffId: string } }) => ({
        id: `new-${a.data.staffId}`,
      })),
      update: vi.fn().mockResolvedValue({}),
      delete: vi.fn().mockResolvedValue({}),
    },
    auditLog: { create: vi.fn().mockResolvedValue({}) },
    activityType: { findMany: vi.fn().mockResolvedValue([]) },
    ratingEntry: { upsert: vi.fn().mockResolvedValue({}) },
  };
  mockTransaction.mockImplementation(async (fn: (t: unknown) => Promise<unknown>) => fn(tx));
  return tx;
}

const person = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  isNpp: true,
  isExternalPartTimer: false,
  archivedAt: null,
  lastName: `Прізвище-${id}`,
  firstName: 'І',
  patronymic: 'П',
  ...extra,
});

describe('saveGroupActivity', () => {
  beforeEach(() => {
    mockTypeFind.mockResolvedValue(groupType);
    mockStaffFindMany.mockImplementation(async (a: { where: { id: { in: string[] } } }) =>
      a.where.id.in.map((id) => person(id))
    );
  });

  it('gives each of three new members a third, linked by one group', async () => {
    const tx = groupTx([]);
    const result = await saveGroupActivity('a', 'type-26', ev, ['b', 'c']);
    expect(result).toEqual({ success: true, score: 26.67, members: 3 });
    const created = tx.activity.create.mock.calls.map((c) => c[0].data);
    expect(created.map((d) => d.staffId)).toEqual(['a', 'b', 'c']);
    expect(created.every((d) => d.score === 26.67)).toBe(true);
    const groups = new Set(created.map((d) => d.groupId));
    expect(groups.size).toBe(1);
    expect([...groups][0]).toEqual(expect.any(String));
  });

  it('re-splits when a member is taken out, deleting their entry', async () => {
    const rows: Row[] = ['a', 'b', 'c'].map((id) => ({
      id: `act-${id}`,
      staffId: id,
      score: 26.67,
      evidence: ev,
      multiplier: 1,
      groupId: 'g1',
    }));
    const tx = groupTx(rows);
    const result = await saveGroupActivity('a', 'type-26', ev, ['b'], 'act-a');
    expect(result).toEqual({ success: true, score: 40, members: 2 });
    expect(tx.activity.delete).toHaveBeenCalledWith({ where: { id: 'act-c' } });
    const updated = tx.activity.update.mock.calls.map((c) => [c[0].where.id, c[0].data.score]);
    expect(updated).toEqual([
      ['act-a', 40],
      ['act-b', 40],
    ]);
  });

  it("can be edited from another member's cell without doubling anyone", async () => {
    const rows: Row[] = ['a', 'b'].map((id) => ({
      id: `act-${id}`,
      staffId: id,
      score: 40,
      evidence: ev,
      multiplier: 1,
      groupId: 'g1',
    }));
    const tx = groupTx(rows);
    const result = await saveGroupActivity('b', 'type-26', ev, ['a', 'c'], 'act-b');
    expect(result).toEqual({ success: true, score: 26.67, members: 3 });
    expect(tx.activity.create.mock.calls.map((c) => c[0].data.staffId)).toEqual(['c']);
    expect(tx.activity.update).toHaveBeenCalledTimes(2);
  });

  it('a group left with one person gives them the whole points and no group', async () => {
    const rows: Row[] = ['a', 'b'].map((id) => ({
      id: `act-${id}`,
      staffId: id,
      score: 40,
      evidence: ev,
      multiplier: 1,
      groupId: 'g1',
    }));
    const tx = groupTx(rows);
    const result = await saveGroupActivity('a', 'type-26', ev, [], 'act-a');
    expect(result).toEqual({ success: true, score: 80, members: 1 });
    expect(tx.activity.update.mock.calls[0][0].data).toMatchObject({ score: 80, groupId: null });
  });

  it("keeps ADMIN's multiplier on the entry it was set on", async () => {
    const rows: Row[] = [
      { id: 'act-a', staffId: 'a', score: 80, evidence: ev, multiplier: 2, groupId: null },
    ];
    const tx = groupTx(rows);
    await saveGroupActivity('a', 'type-26', ev, ['b'], 'act-a');
    expect(tx.activity.update.mock.calls[0][0].data.score).toBe(80); // 40 × 2
    expect(tx.activity.create.mock.calls[0][0].data.score).toBe(40);
  });

  it('refuses the whole group when one member is archived, naming them', async () => {
    mockStaffFindMany.mockResolvedValue([person('a'), person('b', { archivedAt: new Date() })]);
    groupTx([]);
    const result = await saveGroupActivity('a', 'type-26', ev, ['b']);
    expect(result).toEqual({ error: 'Прізвище-b І П — запис архівовано' });
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it('keeps a member archived since, who is not on the grid, in the group', async () => {
    const rows: Row[] = ['a', 'b', 'c'].map((id) => ({
      id: `act-${id}`,
      staffId: id,
      score: 26.67,
      evidence: ev,
      multiplier: 1,
      groupId: 'g1',
    }));
    mockActivityFind.mockResolvedValue({ groupId: 'g1' });
    (db.activity.findMany as unknown as Mock).mockResolvedValue(rows);
    mockStaffFindMany.mockResolvedValue([
      person('a'),
      person('b'),
      person('c', { archivedAt: new Date() }),
    ]);
    const tx = groupTx(rows);
    const result = await saveGroupActivity('a', 'type-26', ev, ['b', 'c'], 'act-a');
    expect(result).toEqual({ success: true, score: 26.67, members: 3 });
    expect(tx.activity.delete).not.toHaveBeenCalled();
  });

  it('refuses a member added who already holds the same record', async () => {
    const tx = groupTx([
      { id: 'old-b', staffId: 'b', score: 80, evidence: ev, multiplier: 1, groupId: null },
    ]);
    const result = await saveGroupActivity('a', 'type-26', ev, ['b']);
    expect(result).toEqual({ error: 'У Прізвище-b І П уже є такий самий запис' });
    expect(tx.activity.create).not.toHaveBeenCalled();
  });

  it('refuses a programme of another level', async () => {
    groupTx([]);
    const result = await saveGroupActivity(
      'a',
      'type-26',
      { level: 'phd', specialty: 'Психологія' },
      []
    );
    expect(result).toEqual({ error: 'Невірні дані форми' });
  });

  it('refuses an indicator whose points are not split', async () => {
    mockTypeFind.mockResolvedValue({ ...groupType, splitsAmongGroup: false });
    expect(await saveGroupActivity('a', 'type-26', ev, [])).toEqual({
      error: 'Цей показник не ділиться між учасниками групи',
    });
  });

  it('the one-person and bulk saves refuse a split indicator', async () => {
    expect(await upsertDivisionActivity('a', 'type-26', ev)).toEqual({
      error: 'Бали цього показника діляться між учасниками групи — відкрийте запис НПП',
    });
    expect(await batchUpsertDivisionActivity('type-26', [{ staffId: 'a', evidence: ev }])).toEqual({
      error: 'Бали цього показника діляться між учасниками групи — відкрийте запис НПП',
    });
  });
});

describe('clearDivisionActivity on a group member', () => {
  it('re-splits the members left', async () => {
    mockActivityFind.mockResolvedValue({
      id: 'act-c',
      staffId: 'c',
      year: 2026,
      score: 26.67,
      status: 'APPROVED',
      submittedByRole: 'DIVISION',
      groupId: 'g1',
      activityType: { ...groupType },
    });
    const rows: Row[] = ['a', 'b', 'c'].map((id) => ({
      id: `act-${id}`,
      staffId: id,
      score: 26.67,
      evidence: ev,
      multiplier: 1,
      groupId: 'g1',
    }));
    const tx = groupTx(rows);
    expect(await clearDivisionActivity('act-c')).toEqual({ success: true });
    expect(tx.activity.delete).toHaveBeenCalledWith({ where: { id: 'act-c' } });
    const updated = tx.activity.update.mock.calls.map((c) => [c[0].where.id, c[0].data.score]);
    expect(updated).toEqual([
      ['act-a', 40],
      ['act-b', 40],
    ]);
  });
});
