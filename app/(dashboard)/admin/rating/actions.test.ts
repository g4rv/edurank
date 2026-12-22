import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: vi.fn(() => {
    throw new Error('redirected');
  }),
}));
vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/db', () => ({
  db: {
    ratingTemplate: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      // backfillProfileDerived: no active open template → sweep is a no-op
      findFirst: vi.fn().mockResolvedValue(null),
    },
    activityType: { findUnique: vi.fn() },
    division: { findUnique: vi.fn() },
    staff: { findMany: vi.fn().mockResolvedValue([]) },
    activity: { findMany: vi.fn().mockResolvedValue([]), count: vi.fn().mockResolvedValue(0) },
    $transaction: vi.fn(),
  },
}));

import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { Prisma } from '@/lib/generated/prisma/client';
import { catalogueType } from '@/lib/rating/db-specs';
import {
  closeYear,
  cloneTemplate,
  createActivityType,
  deleteActivityType,
  addActivityType,
  reopenYear,
  setDepartmentRatingLock,
  setSectionLock,
  updateActivityType,
} from './actions';

const mockAuth = auth as unknown as Mock;
const mockTemplateFind = db.ratingTemplate.findUnique as unknown as Mock;
const mockTypeFind = db.activityType.findUnique as unknown as Mock;
const mockTransaction = db.$transaction as unknown as Mock;

const adminSession = { user: { id: 'admin-1', role: 'ADMIN', staffId: 'admin-1' } };
const editorSession = { user: { id: 'e1', role: 'EDITOR', staffId: 'e1' } };

function mockTx() {
  const tx = {
    // 3.20 PDFs held by purged rows: none unless a test says so
    ratingFile: {
      findMany: vi.fn().mockResolvedValue([]),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    activity: {
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
      findMany: vi.fn().mockResolvedValue([]),
    },
    activityType: {
      // No gating indicator in the year — the rating is open (rating-gate.ts)
      findMany: vi.fn().mockResolvedValue([]),
      create: vi.fn().mockResolvedValue({ id: 'type-new' }),
      update: vi.fn().mockResolvedValue({}),
      delete: vi.fn().mockResolvedValue({}),
    },
    ratingTemplate: {
      create: vi.fn().mockResolvedValue({ id: 'tpl-new' }),
      update: vi.fn().mockResolvedValue({}),
      updateMany: vi.fn().mockResolvedValue({}),
    },
    ratingSection: { create: vi.fn().mockResolvedValue({ id: 'sec-new' }) },
    ratingEntry: {
      // Who has a total this year — read when the 5.1 gate itself changes
      findMany: vi.fn().mockResolvedValue([]),
      updateMany: vi.fn().mockResolvedValue({}),
      upsert: vi.fn().mockResolvedValue({}),
    },
    auditLog: { create: vi.fn().mockResolvedValue({}) },
    // Disciplines assigned for the year — none unless a test gives some (2026-11-19)
    assignedDiscipline: { findMany: vi.fn().mockResolvedValue([]) },
    // Newcomers (стаж 0), whom the 5.1 rule never judges — none unless a test says
    staff: { findMany: vi.fn().mockResolvedValue([]) },
    // «Не лектор» for the year (2026-11-30) — none unless a test says
    nonLecturer: { findMany: vi.fn().mockResolvedValue([]) },
    // Рейтинг кафедри's lines travel with the year (2026-10-20)
    departmentIndicator: {
      findMany: vi.fn().mockResolvedValue([]),
      createMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
  };
  mockTransaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => fn(tx));
  return tx;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue(adminSession);
});

describe('closeYear', () => {
  const openTemplate = {
    id: 'tpl-1',
    name: 'Рейтинг НПП 2026',
    status: 'OPEN',
    // Title deliberately unlike SECTION_TITLES[3] — the snapshot must freeze
    // what this year calls its розділ, not what the code catalogue calls it
    sections: [
      { number: 1, title: 'Розділ один' },
      { number: 2, title: 'Розділ два' },
      { number: 3, title: 'Наука цього року' },
      { number: 4, title: 'Розділ чотири' },
      { number: 5, title: "П'ятий розділ" },
    ],
  };

  it('rejects non-admin', async () => {
    mockAuth.mockResolvedValue(editorSession);
    expect(await closeYear(2026)).toEqual({ error: 'Недостатньо прав' });
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it('rejects an already closed year', async () => {
    mockTemplateFind.mockResolvedValue({ ...openTemplate, status: 'CLOSED' });
    expect(await closeYear(2026)).toEqual({ error: 'Рік вже закрито' });
  });

  it('purges REMOVED rows, snapshots entries and sets CLOSED', async () => {
    mockTemplateFind.mockResolvedValue(openTemplate);
    const tx = mockTx();
    tx.activity.findMany.mockResolvedValue([
      {
        id: 'a1',
        staffId: 'staff-1',
        score: 300,
        evidence: { option: 'leader', title: 'Тема' },
        activityType: {
          code: 'ndr_execution',
          label: 'Виконання НДР',
          section: { number: 3, title: 'Наука' },
        },
      },
    ]);

    expect(await closeYear(2026)).toEqual({ success: true, message: 'Рік 2026 закрито' });

    expect(tx.activity.deleteMany).toHaveBeenCalledWith({
      where: { year: 2026, status: 'REMOVED' },
    });
    // Last close's snapshots are wiped first, then the fresh ones written
    expect(tx.ratingEntry.updateMany.mock.calls[0][0]).toEqual({
      where: { year: 2026 },
      data: { snapshot: Prisma.DbNull },
    });
    // Snapshot written for the staff with approved rows
    expect(tx.ratingEntry.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { staffId: 'staff-1', year: 2026 } })
    );
    const staffWrite = tx.ratingEntry.updateMany.mock.calls.find(
      (call) => call[0].where.staffId === 'staff-1'
    )!;
    const snapshot = staffWrite[0].data.snapshot;
    expect(snapshot.total).toBe(300);
    expect(snapshot.sections).toHaveLength(5);
    expect(snapshot.sections[2].items[0].label).toBe('Виконання НДР');
    // Frozen under this template's own heading, not the code catalogue's
    expect(snapshot.sections[2].title).toBe('Наука цього року');
    // Authoritative flag flipped with the closer recorded
    expect(tx.ratingTemplate.update).toHaveBeenCalledWith({
      where: { id: 'tpl-1' },
      data: expect.objectContaining({ status: 'CLOSED', closedByUserId: 'admin-1' }),
    });
    expect(tx.auditLog.create).toHaveBeenCalled();
  });

  // The appeals path: close → reopen → an ННВ moderator discards everything one
  // person submitted → close again. Nothing is written for them the second time,
  // so the first close's snapshot has to be cleared or their rating page keeps
  // listing the discarded items while /rating already shows zero.
  it('clears the previous snapshots even for staff with nothing left', async () => {
    mockTemplateFind.mockResolvedValue(openTemplate);
    const tx = mockTx();
    tx.activity.findMany.mockResolvedValue([]);

    expect(await closeYear(2026)).toEqual({ success: true, message: 'Рік 2026 закрито' });

    expect(tx.ratingEntry.updateMany).toHaveBeenCalledTimes(1);
    expect(tx.ratingEntry.updateMany).toHaveBeenCalledWith({
      where: { year: 2026 },
      data: { snapshot: Prisma.DbNull },
    });
  });

  // 5.1 is judged here and nowhere else (owner, 2026-10-19)
  describe('5.1', () => {
    const GATING_51 = {
      id: 't51',
      itemNumber: '5.1',
      evidenceFields: [],
      section: { number: 5 },
    };
    const row = {
      id: 'a1',
      staffId: 'staff-1',
      score: 300,
      evidence: { option: 'leader', title: 'Тема' },
      activityType: {
        code: 'ndr_execution',
        label: 'Виконання НДР',
        section: { number: 3, title: 'Наука' },
      },
    };

    it('closes the year at 0 for a person with no entry — snapshot and totals', async () => {
      mockTemplateFind.mockResolvedValue(openTemplate);
      const tx = mockTx();
      tx.activityType.findMany.mockResolvedValue([GATING_51]);
      tx.activity.findMany
        // the year's counting rows
        .mockResolvedValueOnce([row])
        // …and no 5.1 entry among them
        .mockResolvedValueOnce([]);

      await closeYear(2026);

      const snapshot = tx.ratingEntry.updateMany.mock.calls.find(
        (c) => c[0].where.staffId === 'staff-1'
      )![0].data.snapshot;
      expect(snapshot).toMatchObject({ total: 0, blocked: true });
      expect(tx.ratingEntry.updateMany).toHaveBeenCalledWith({
        where: { year: 2026, staffId: { in: ['staff-1'] } },
        data: expect.objectContaining({ totalScore: 0, section3Score: 0 }),
      });
    });

    it('never zeroes a newcomer (стаж 0) with no entry', async () => {
      mockTemplateFind.mockResolvedValue(openTemplate);
      const tx = mockTx();
      tx.activityType.findMany.mockResolvedValue([GATING_51]);
      tx.activity.findMany.mockResolvedValueOnce([row]).mockResolvedValueOnce([]);
      tx.staff.findMany.mockResolvedValue([{ id: 'staff-1' }]);

      await closeYear(2026);

      const snapshot = tx.ratingEntry.updateMany.mock.calls.find(
        (c) => c[0].where.staffId === 'staff-1'
      )![0].data.snapshot;
      expect(snapshot.total).toBe(300);
      expect(snapshot).not.toHaveProperty('blocked');
    });

    it('closes the year as it stands for a person with an entry', async () => {
      mockTemplateFind.mockResolvedValue(openTemplate);
      const tx = mockTx();
      tx.activityType.findMany.mockResolvedValue([GATING_51]);
      tx.activity.findMany
        .mockResolvedValueOnce([row])
        .mockResolvedValueOnce([{ staffId: 'staff-1', activityTypeId: 't51', evidence: {} }]);

      await closeYear(2026);

      const snapshot = tx.ratingEntry.updateMany.mock.calls.find(
        (c) => c[0].where.staffId === 'staff-1'
      )![0].data.snapshot;
      expect(snapshot.total).toBe(300);
      expect(snapshot).not.toHaveProperty('blocked');
      // no totals zeroed: only the snapshot wipe and the snapshot itself
      expect(tx.ratingEntry.updateMany).toHaveBeenCalledTimes(2);
    });

    // Assigned disciplines (owner, 2026-11-19): one entry per discipline
    describe('with disciplines assigned', () => {
      const BY_DISCIPLINE = {
        ...GATING_51,
        evidenceFields: [
          { kind: 'checkbox', name: 'isLecturer', label: 'Я лектор' },
          { kind: 'text', name: 'discipline', label: 'Дисципліна', fromDisciplines: true },
        ],
      };
      const two = [
        { staffId: 'staff-1', name: 'Фізика', nameNormalised: 'фізика' },
        { staffId: 'staff-1', name: 'Хімія', nameNormalised: 'хімія' },
      ];

      it('closes at 0 while one of the disciplines has no entry', async () => {
        mockTemplateFind.mockResolvedValue(openTemplate);
        const tx = mockTx();
        tx.activityType.findMany.mockResolvedValue([BY_DISCIPLINE]);
        tx.assignedDiscipline.findMany.mockResolvedValue(two);
        tx.activity.findMany.mockResolvedValueOnce([row]).mockResolvedValueOnce([
          {
            staffId: 'staff-1',
            activityTypeId: 't51',
            evidence: { discipline: 'Фізика', isLecturer: true },
          },
        ]);

        await closeYear(2026);

        const snapshot = tx.ratingEntry.updateMany.mock.calls.find(
          (c) => c[0].where.staffId === 'staff-1'
        )![0].data.snapshot;
        expect(snapshot).toMatchObject({ total: 0, blocked: true });
      });

      it('keeps the year once every discipline has an entry, lecturer or not', async () => {
        mockTemplateFind.mockResolvedValue(openTemplate);
        const tx = mockTx();
        tx.activityType.findMany.mockResolvedValue([BY_DISCIPLINE]);
        tx.assignedDiscipline.findMany.mockResolvedValue(two);
        tx.activity.findMany.mockResolvedValueOnce([row]).mockResolvedValueOnce([
          {
            staffId: 'staff-1',
            activityTypeId: 't51',
            evidence: { discipline: 'Фізика', isLecturer: true },
          },
          {
            staffId: 'staff-1',
            activityTypeId: 't51',
            evidence: { discipline: 'Хімія', isLecturer: false },
          },
        ]);

        await closeYear(2026);

        const snapshot = tx.ratingEntry.updateMany.mock.calls.find(
          (c) => c[0].where.staffId === 'staff-1'
        )![0].data.snapshot;
        expect(snapshot.total).toBe(300);
        expect(snapshot).not.toHaveProperty('blocked');
      });
    });
  });
});

describe('reopenYear', () => {
  it('rejects a year that is not closed', async () => {
    mockTemplateFind.mockResolvedValue({ id: 'tpl-1', name: 'x', status: 'OPEN' });
    expect(await reopenYear(2026)).toEqual({ error: 'Рік не закрито' });
  });

  it('reopens: status OPEN, closedAt/By cleared, audited', async () => {
    mockTemplateFind.mockResolvedValue({ id: 'tpl-1', name: 'x', status: 'CLOSED' });
    const tx = mockTx();
    expect(await reopenYear(2026)).toEqual({ success: true, message: 'Рік 2026 знову відкрито' });
    expect(tx.ratingTemplate.update).toHaveBeenCalledWith({
      where: { id: 'tpl-1' },
      data: { status: 'OPEN', closedAt: null, closedByUserId: null },
    });
    expect(tx.auditLog.create).toHaveBeenCalled();
  });

  // Closing zeroed whoever had no 5.1; the open year adds up again. Only they
  // are recomputed — anybody else's total stays as closing left it.
  it('gives back the totals closing zeroed, and touches nobody else', async () => {
    mockTemplateFind.mockResolvedValue({ id: 'tpl-1', name: 'x', status: 'CLOSED' });
    const tx = mockTx();
    tx.ratingEntry.findMany.mockResolvedValue([{ staffId: 'staff-1' }]);
    tx.activity.findMany.mockResolvedValue([
      { staffId: 'staff-1', score: 300, activityType: { section: { number: 3 } } },
    ]);

    await reopenYear(2026);

    expect(tx.ratingEntry.findMany).toHaveBeenCalledWith({
      where: { year: 2026, snapshot: { path: ['blocked'], equals: true } },
      select: { staffId: true },
    });
    expect(tx.ratingEntry.upsert).toHaveBeenCalledTimes(1);
    expect(tx.ratingEntry.upsert.mock.calls[0][0].update.totalScore).toBe(300);
  });

  // The profile backfill runs after the transaction has committed. One indicator
  // with malformed spec JSON is enough to make it throw, and the year is
  // reopened either way — so the admin must be told what happened, not shown a
  // crash on an action that succeeded.
  it('still reports success when the profile backfill fails', async () => {
    mockTemplateFind.mockResolvedValue({ id: 'tpl-1', name: 'x', status: 'CLOSED' });
    const tx = mockTx();
    (db.ratingTemplate.findFirst as unknown as Mock).mockRejectedValueOnce(
      new Error('bad spec json')
    );

    expect(await reopenYear(2026)).toEqual({
      success: true,
      message:
        'Рік 2026 знову відкрито, але показники з профілю не оновлено — перевірте налаштування показників',
    });
    // The lifecycle change itself still committed
    expect(tx.ratingTemplate.update).toHaveBeenCalled();
  });
});

describe('updateActivityType', () => {
  // Form and scoring rule ride on the row now, so both the stored type and the
  // submitted payload carry them — the catalogue conversion supplies both.
  const ndrSpecs = catalogueType('ndr_execution').specs;
  const type = {
    id: 'type-1',
    label: 'Виконання НДР',
    itemNumber: '3.4',
    maxPerYear: null,
    coefficient: 1,
    coefficientNote: null,
    evidenceFields: ndrSpecs.evidenceFields,
    scoring: ndrSpecs.scoring,
    verifyingDivisionId: 'div-nnv',
    isActive: true,
    gatesRating: false,
    requiresVerification: false,
    entityFirstEntry: false,
    splitsAmongGroup: false,
    inputSource: 'DIVISION_MANAGED',
    section: { number: 3 },
    template: {
      status: 'OPEN',
      year: 2026,
      sections: [
        { id: 'sec-1', number: 1 },
        { id: 'sec-3', number: 3 },
      ],
    },
  };
  const valid = {
    label: 'Виконання НДР',
    itemNumber: '3.4',
    section: 3,
    coefficient: 2,
    coefficientNote: null,
    maxPerYear: undefined,
    evidenceFields: ndrSpecs.evidenceFields,
    scoring: ndrSpecs.scoring,
    verifyingDivisionId: 'div-nnv',
    isActive: true,
    requiresVerification: false,
    entityFirstEntry: false,
    splitsAmongGroup: false,
    gatesRating: false,
    licencePositions: [],
  };

  it('rejects non-admin', async () => {
    mockAuth.mockResolvedValue(editorSession);
    expect(await updateActivityType('type-1', valid)).toEqual({ error: 'Недостатньо прав' });
  });

  it('rejects when the year is closed', async () => {
    mockTypeFind.mockResolvedValue({ ...type, template: { status: 'CLOSED', year: 2026 } });
    expect(await updateActivityType('type-1', valid)).toEqual({
      error: 'Рейтинговий рік закрито',
    });
  });

  // A group's shares were divided by the split; one-person saves would then move
  // one member alone while the rest still read «Разом з» (2026-12-18)
  it('refuses to stop splitting while linked groups exist', async () => {
    mockTypeFind.mockResolvedValue({ ...type, splitsAmongGroup: true });
    (db.division.findUnique as unknown as Mock).mockResolvedValue({ id: 'div-nnv' });
    (db.activity.count as unknown as Mock).mockResolvedValueOnce(3);
    const result = await updateActivityType('type-1', { ...valid, splitsAmongGroup: false });
    expect('error' in result && result.error).toContain('групи учасників');
    expect(db.activity.count).toHaveBeenCalledWith({
      where: { activityTypeId: 'type-1', groupId: { not: null } },
    });
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it('stops splitting when no group is left', async () => {
    mockTypeFind.mockResolvedValue({ ...type, splitsAmongGroup: true });
    (db.division.findUnique as unknown as Mock).mockResolvedValue({ id: 'div-nnv' });
    mockTx();
    expect(await updateActivityType('type-1', { ...valid, splitsAmongGroup: false })).toEqual({
      success: true,
      message: 'Збережено',
    });
  });

  it('rejects a division-managed type without a division', async () => {
    mockTypeFind.mockResolvedValue(type);
    expect(await updateActivityType('type-1', { ...valid, verifyingDivisionId: null })).toEqual({
      error: 'Для показника відділу потрібно вказати відділ',
    });
  });

  // The number is printed on the official form, so «6.21» in розділ 1 would
  // misfile the indicator on paper as well as in the export ordering
  it('refuses an item number that belongs to another section', async () => {
    mockTypeFind.mockResolvedValue(type);
    const result = await updateActivityType('type-1', {
      ...valid,
      section: 1,
      itemNumber: '6.21',
    });
    expect('error' in result && result.error).toContain('починатися з 1');
  });

  it('moves the indicator when the section changes', async () => {
    mockTypeFind.mockResolvedValue(type);
    (db.division.findUnique as unknown as Mock).mockResolvedValue({ id: 'div-nnv' });
    const tx = mockTx();

    expect(await updateActivityType('type-1', { ...valid, section: 1, itemNumber: '1.7' })).toEqual(
      { success: true, message: 'Збережено' }
    );
    expect(tx.activityType.update).toHaveBeenCalledWith({
      where: { id: 'type-1' },
      data: expect.objectContaining({ sectionId: 'sec-1', itemNumber: '1.7' }),
    });
  });

  it('updates and audits the diff', async () => {
    mockTypeFind.mockResolvedValue(type);
    (db.division.findUnique as unknown as Mock).mockResolvedValue({ id: 'div-nnv' });
    const tx = mockTx();
    expect(await updateActivityType('type-1', valid)).toEqual({
      success: true,
      message: 'Збережено',
    });
    // section is pulled out only to exclude it from `columns` — the action
    // resolves it to a sectionId rather than writing the number
    const { section: _section, ...columns } = valid;
    expect(tx.activityType.update).toHaveBeenCalledWith({
      where: { id: 'type-1' },
      data: {
        ...columns,
        // the section number resolves to the row it names in this template…
        sectionId: 'sec-3',
        // …and «no cap» is stored as NULL, not as a missing column
        maxPerYear: null,
      },
    });
    expect(tx.auditLog.create).toHaveBeenCalled();
  });

  // The column and its validation shipped with the feature and nothing ever
  // wrote it, so a вчена рада that voted in a new publication indicator had no
  // way to point it at position 1. The picker is the missing half.
  it('writes which Характеристика positions the indicator closes', async () => {
    mockTypeFind.mockResolvedValue(type);
    (db.division.findUnique as unknown as Mock).mockResolvedValue({ id: 'div-nnv' });
    const tx = mockTx();

    await updateActivityType('type-1', {
      ...valid,
      licencePositions: [{ position: 1 }, { position: 3 }],
    });

    expect(tx.activityType.update.mock.calls[0][0].data.licencePositions).toEqual([
      { position: 1 },
      { position: 3 },
    ]);
  });

  // Clearing them is a real edit, not a no-op: an indicator that stops feeding
  // a position can drop somebody under the licence without their record moving.
  it('accepts an empty list, which is most indicators', async () => {
    mockTypeFind.mockResolvedValue(type);
    (db.division.findUnique as unknown as Mock).mockResolvedValue({ id: 'div-nnv' });
    const tx = mockTx();

    await updateActivityType('type-1', { ...valid, licencePositions: [] });

    expect(tx.activityType.update.mock.calls[0][0].data.licencePositions).toEqual([]);
  });

  // Twice against one threshold would let five publications satisfy a bar of ten
  it('refuses the same position twice', async () => {
    mockTypeFind.mockResolvedValue(type);
    const result = await updateActivityType('type-1', {
      ...valid,
      licencePositions: [{ position: 1 }, { position: 1 }],
    });
    expect(result).toHaveProperty('error');
  });

  // The log is the only place a changed link shows up — the indicator's own
  // screen shows the new state and says nothing about the old one.
  it('records the change in the audit log', async () => {
    mockTypeFind.mockResolvedValue(type);
    (db.division.findUnique as unknown as Mock).mockResolvedValue({ id: 'div-nnv' });
    const tx = mockTx();

    await updateActivityType('type-1', { ...valid, licencePositions: [{ position: 2 }] });

    const changes = tx.auditLog.create.mock.calls[0][0].data.changes;
    expect(changes.licencePositions).toEqual({ from: 'жодної', to: 'позиції: 2' });
  });

  // A save that touches nothing must log nothing — the three switches used to
  // read as «empty» before and «Ні» after, a change on every save
  it('logs no change for switches nobody touched', async () => {
    mockTypeFind.mockResolvedValue(type);
    (db.division.findUnique as unknown as Mock).mockResolvedValue({ id: 'div-nnv' });
    const tx = mockTx();

    await updateActivityType('type-1', { ...valid, coefficient: 1 });

    const changes = tx.auditLog.create.mock.calls[0][0].data.changes;
    expect(changes).not.toHaveProperty('requiresVerification');
    expect(changes).not.toHaveProperty('entityFirstEntry');
    expect(changes).not.toHaveProperty('gatesRating');
  });

  it('logs the switch when it really changes', async () => {
    mockTypeFind.mockResolvedValue(type);
    (db.division.findUnique as unknown as Mock).mockResolvedValue({ id: 'div-nnv' });
    const tx = mockTx();

    await updateActivityType('type-1', { ...valid, requiresVerification: true });

    const changes = tx.auditLog.create.mock.calls[0][0].data.changes;
    expect(changes.requiresVerification).toEqual({ from: false, to: true });
  });

  // 5.1 scores nothing — an editor that refused 0 could never save it again
  it('saves an indicator worth 0 points, and refuses a negative one', async () => {
    mockTypeFind.mockResolvedValue(type);
    (db.division.findUnique as unknown as Mock).mockResolvedValue({ id: 'div-nnv' });
    mockTx();

    expect(await updateActivityType('type-1', { ...valid, coefficient: 0 })).toHaveProperty(
      'success',
      true
    );
    expect(await updateActivityType('type-1', { ...valid, coefficient: -1 })).toEqual({
      error: 'Не може бути від’ємним',
    });
  });

  it('leaves ratings alone when isActive did not change', async () => {
    mockTypeFind.mockResolvedValue(type);
    (db.division.findUnique as unknown as Mock).mockResolvedValue({ id: 'div-nnv' });
    const tx = mockTx();
    await updateActivityType('type-1', valid);
    expect(tx.ratingEntry.upsert).not.toHaveBeenCalled();
  });

  // «Показник активний» = «counts this year»: switching it off must pull the
  // points out of every rating that holds the indicator, right away.
  it('deactivating recomputes every staff member holding the indicator', async () => {
    mockTypeFind.mockResolvedValue(type);
    (db.division.findUnique as unknown as Mock).mockResolvedValue({ id: 'div-nnv' });
    const tx = mockTx();
    tx.activity.findMany
      // 1st call: distinct holders of this type
      .mockResolvedValueOnce([{ staffId: 'staff-1' }, { staffId: 'staff-2' }])
      // 2nd call: their remaining counting rows (the type is now inactive → none)
      .mockResolvedValueOnce([]);

    expect(await updateActivityType('type-1', { ...valid, isActive: false })).toEqual({
      success: true,
      message: 'Збережено. Оновлено рейтинг: 2 НПП',
    });

    expect(tx.activity.findMany).toHaveBeenCalledWith({
      where: { activityTypeId: 'type-1', year: 2026 },
      select: { staffId: true },
      distinct: ['staffId'],
    });
    // Both holders zeroed
    expect(tx.ratingEntry.upsert).toHaveBeenCalledTimes(2);
    for (const call of tx.ratingEntry.upsert.mock.calls) {
      expect(call[0].update.totalScore).toBe(0);
    }
  });

  it('reactivating recomputes too, bringing the points back', async () => {
    mockTypeFind.mockResolvedValue({ ...type, isActive: false });
    (db.division.findUnique as unknown as Mock).mockResolvedValue({ id: 'div-nnv' });
    const tx = mockTx();
    tx.activity.findMany
      .mockResolvedValueOnce([{ staffId: 'staff-1' }])
      .mockResolvedValueOnce([
        { staffId: 'staff-1', score: 300, activityType: { section: { number: 3 } } },
      ]);

    expect(await updateActivityType('type-1', { ...valid, isActive: true })).toEqual({
      success: true,
      message: 'Збережено. Оновлено рейтинг: 1 НПП',
    });
    expect(tx.ratingEntry.upsert.mock.calls[0][0].update).toMatchObject({
      section3Score: 300,
      totalScore: 300,
    });
  });

  it('reports a plain message when nobody holds the indicator', async () => {
    mockTypeFind.mockResolvedValue(type);
    (db.division.findUnique as unknown as Mock).mockResolvedValue({ id: 'div-nnv' });
    const tx = mockTx();
    tx.activity.findMany.mockResolvedValueOnce([]);

    expect(await updateActivityType('type-1', { ...valid, isActive: false })).toEqual({
      success: true,
      message: 'Збережено',
    });
    expect(tx.ratingEntry.upsert).not.toHaveBeenCalled();
  });
});

// An indicator nobody wrote code for: this is the whole point of the editor.
describe('createActivityType', () => {
  const openTemplate = {
    id: 'tpl-1',
    year: 2026,
    status: 'OPEN',
    sections: [{ id: 'sec-3', number: 3 }],
    activityTypes: [{ code: 'ndr_execution', order: 4, sectionId: 'sec-3' }],
  };

  const jury = {
    code: 'startup_jury',
    section: 3,
    itemNumber: '3.25',
    label: 'Участь у журі стартап-конкурсу',
    coefficient: 1,
    coefficientNote: null,
    maxPerYear: undefined,
    inputSource: 'NPP_SUBMISSION' as const,
    verifyingDivisionId: null,
    isActive: true,
    requiresVerification: false,
    entityFirstEntry: false,
    splitsAmongGroup: false,
    gatesRating: false,
    scoring: { kind: 'SELECT' as const },
    evidenceFields: [
      {
        kind: 'select' as const,
        name: 'option',
        label: 'Роль',
        options: [
          { value: 'head', label: 'голова журі', points: 50 },
          { value: 'member', label: 'член журі', points: 20 },
        ],
      },
      { kind: 'url' as const, name: 'link', label: 'Підтвердження' },
    ],
    licencePositions: [],
  };

  it('rejects non-admin', async () => {
    mockAuth.mockResolvedValue(editorSession);
    expect(await createActivityType('tpl-1', jury)).toEqual({ error: 'Недостатньо прав' });
  });

  it('creates the indicator with its own form and scoring rule', async () => {
    mockTemplateFind.mockResolvedValue(openTemplate);
    const tx = mockTx();

    expect(await createActivityType('tpl-1', jury)).toEqual({
      success: true,
      message: 'Показник створено',
    });
    expect(tx.activityType.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        templateId: 'tpl-1',
        sectionId: 'sec-3',
        code: 'startup_jury',
        itemNumber: '3.25',
        // appended after the section's last indicator
        order: 5,
        maxPerYear: null,
        evidenceFields: jury.evidenceFields,
        scoring: { kind: 'SELECT' },
      }),
    });
    expect(tx.auditLog.create).toHaveBeenCalled();
  });

  it('refuses a rule its fields cannot support', async () => {
    mockTemplateFind.mockResolvedValue(openTemplate);
    mockTx();
    // SELECT with no scored option select — the engine would throw on submit
    const result = await createActivityType('tpl-1', {
      ...jury,
      evidenceFields: [{ kind: 'text' as const, name: 'title', label: 'Назва' }],
    });
    expect('error' in result && result.error).toContain('список вибору');
  });

  it('refuses an option with no points', async () => {
    mockTemplateFind.mockResolvedValue(openTemplate);
    mockTx();
    const result = await createActivityType('tpl-1', {
      ...jury,
      evidenceFields: [
        {
          kind: 'select' as const,
          name: 'option',
          label: 'Роль',
          options: [{ value: 'head', label: 'голова журі' }],
        },
      ],
    });
    expect('error' in result && result.error).toContain('бали');
  });

  it('refuses an item number from another section', async () => {
    mockTemplateFind.mockResolvedValue(openTemplate);
    const result = await createActivityType('tpl-1', { ...jury, itemNumber: '6.21' });
    expect('error' in result && result.error).toContain('починатися з 3');
  });

  it('refuses a duplicate code in the same year', async () => {
    mockTemplateFind.mockResolvedValue(openTemplate);
    expect(await createActivityType('tpl-1', { ...jury, code: 'ndr_execution' })).toEqual({
      error: 'Показник з таким кодом вже є в цьому році',
    });
  });

  it('refuses to invent a profile-derived indicator', async () => {
    mockTemplateFind.mockResolvedValue(openTemplate);
    expect(await createActivityType('tpl-1', { ...jury, inputSource: 'PROFILE_DERIVED' })).toEqual({
      error: 'Показники з профілю не створюються вручну',
    });
  });

  it('refuses when the year is closed', async () => {
    mockTemplateFind.mockResolvedValue({ ...openTemplate, status: 'CLOSED' });
    expect(await createActivityType('tpl-1', jury)).toEqual({
      error: 'Рейтинговий рік закрито',
    });
  });

  it('leaves totals alone for an ordinary indicator', async () => {
    mockTemplateFind.mockResolvedValue(openTemplate);
    const tx = mockTx();
    await createActivityType('tpl-1', jury);
    expect(tx.ratingEntry.findMany).not.toHaveBeenCalled();
  });
});

describe('deleteActivityType', () => {
  const unused = {
    id: 'type-1',
    code: 'startup_jury',
    label: 'Журі',
    isActive: true,
    gatesRating: false,
    template: { status: 'OPEN', year: 2026 },
    _count: { activities: 0 },
  };

  it('deletes an indicator nobody has used', async () => {
    mockTypeFind.mockResolvedValue(unused);
    const tx = mockTx();
    expect(await deleteActivityType('type-1')).toEqual({
      success: true,
      message: 'Показник видалено',
    });
    expect(tx.activityType.delete).toHaveBeenCalledWith({ where: { id: 'type-1' } });
  });

  // Those rows are somebody's rating history — deactivating is the honest path
  it('refuses once submissions exist, and says how many', async () => {
    mockTypeFind.mockResolvedValue({ ...unused, _count: { activities: 12 } });
    const tx = mockTx();
    const result = await deleteActivityType('type-1');
    expect('error' in result && result.error).toContain('12');
    expect(tx.activityType.delete).not.toHaveBeenCalled();
  });

  it('refuses when the year is closed', async () => {
    mockTypeFind.mockResolvedValue({ ...unused, template: { status: 'CLOSED' } });
    expect(await deleteActivityType('type-1')).toEqual({ error: 'Рейтинговий рік закрито' });
  });

  it('rejects non-admin', async () => {
    mockAuth.mockResolvedValue(editorSession);
    expect(await deleteActivityType('type-1')).toEqual({ error: 'Недостатньо прав' });
  });
});

describe('cloneTemplate', () => {
  it('rejects when the target year already exists', async () => {
    mockTemplateFind
      .mockResolvedValueOnce({
        id: 'tpl-1',
        year: 2026,
        sections: [],
        activityTypes: [],
      })
      .mockResolvedValueOnce({ id: 'tpl-2027' });
    expect(await cloneTemplate(2026)).toEqual({ error: 'Рік 2027 вже існує' });
  });

  it('copies sections and types into year+1', async () => {
    mockTemplateFind
      .mockResolvedValueOnce({
        id: 'tpl-1',
        year: 2026,
        sections: [{ id: 'sec-1', number: 1, title: 'Розділ 1' }],
        activityTypes: [
          {
            id: 'type-1',
            sectionId: 'sec-1',
            order: 1,
            code: 'pedagogical_experience',
            label: 'Стаж',
            coefficient: 1,
            coefficientNote: null,
            inputSource: 'DIVISION_MANAGED',
            verifyingDivisionId: 'div-kadry',
            isActive: true,
            requiresVerification: false,
          },
        ],
      })
      .mockResolvedValueOnce(null);
    const tx = mockTx();

    expect(await cloneTemplate(2026)).toEqual({ success: true, message: 'Створено рік 2027' });
    expect(tx.ratingTemplate.create).toHaveBeenCalledWith({
      data: { year: 2027, name: 'Рейтинг НПП 2027', isActive: false },
    });
    expect(tx.ratingSection.create).toHaveBeenCalledTimes(1);
    expect(tx.activityType.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        templateId: 'tpl-new',
        sectionId: 'sec-new',
        code: 'pedagogical_experience',
        verifyingDivisionId: 'div-kadry',
      }),
    });
  });

  it('copies Рейтинг кафедри’s lines into year+1', async () => {
    mockTemplateFind
      .mockResolvedValueOnce({ id: 'tpl-1', year: 2026, sections: [], activityTypes: [] })
      .mockResolvedValueOnce(null);
    const tx = mockTx();
    tx.departmentIndicator.findMany.mockResolvedValue([
      {
        id: 'ind-1',
        year: 2026,
        itemNumber: '3',
        order: 8,
        label: 'Платні послуги',
        kind: 'CHOICE',
        coefficient: 0,
        options: [{ label: '0-10 тис. грн.', points: 10 }],
        isActive: false,
      },
    ]);

    expect(await cloneTemplate(2026)).toEqual({ success: true, message: 'Створено рік 2027' });
    expect(tx.departmentIndicator.findMany).toHaveBeenCalledWith({ where: { year: 2026 } });
    expect(tx.departmentIndicator.createMany).toHaveBeenCalledWith({
      data: [
        {
          year: 2027,
          itemNumber: '3',
          order: 8,
          label: 'Платні послуги',
          kind: 'CHOICE',
          coefficient: 0,
          options: [{ label: '0-10 тис. грн.', points: 10 }],
          isActive: false,
        },
      ],
    });
  });
});

// Re-adding an indicator from the 2026 catalogue. The catalogue names the
// division that verifies it by short key (NNV, KADRY…); resolving that to a row
// used to match on the division's display name, which an admin can edit on
// /divisions. A rename left the re-added indicator with no verifying division —
// and a DIVISION_MANAGED type without one is refused by upsertDivisionActivity
// forever, with nothing anywhere to explain it.
describe('addActivityType', () => {
  const template = {
    id: 'tpl-1',
    year: 2026,
    status: 'OPEN',
    sections: [{ id: 'sec-3', number: 3 }],
    activityTypes: [],
  };

  it('resolves the verifying division by registry key, not by name', async () => {
    mockTemplateFind.mockResolvedValue(template);
    (db.division.findUnique as unknown as Mock).mockResolvedValue({ id: 'div-nnv' });
    const tx = mockTx();

    expect(await addActivityType('tpl-1', 'ndr_execution')).toEqual({
      success: true,
      message: 'Показник додано',
    });

    expect(db.division.findUnique).toHaveBeenCalledWith({ where: { registryKey: 'NNV' } });
    expect(tx.activityType.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ code: 'ndr_execution', verifyingDivisionId: 'div-nnv' }),
    });
  });

  it('refuses rather than creating an indicator no division can fill', async () => {
    mockTemplateFind.mockResolvedValue(template);
    (db.division.findUnique as unknown as Mock).mockResolvedValue(null);
    const tx = mockTx();

    expect(await addActivityType('tpl-1', 'ndr_execution')).toEqual({
      error: 'Відділ для цього показника не знайдено',
    });
    expect(tx.activityType.create).not.toHaveBeenCalled();
  });
});

// Parts of an open year closed before the year itself (owner, 2026-12-01)
describe('setSectionLock / setDepartmentRatingLock', () => {
  function lockTx() {
    const tx = {
      ratingSection: { update: vi.fn().mockResolvedValue({}) },
      ratingTemplate: { update: vi.fn().mockResolvedValue({}) },
      auditLog: { create: vi.fn().mockResolvedValue({}) },
    };
    mockTransaction.mockImplementation(async (fn: (t: unknown) => Promise<unknown>) => fn(tx));
    return tx;
  }
  const openTemplate = {
    id: 'tpl-2026',
    name: 'Рейтинг 2026',
    status: 'OPEN',
    departmentRatingLockedAt: null,
    sections: [{ id: 'sec-3', number: 3, title: 'Наукова діяльність', lockedAt: null }],
  };

  beforeEach(() => {
    mockAuth.mockResolvedValue(adminSession);
    mockTemplateFind.mockResolvedValue(openTemplate);
  });

  it('is ADMIN only', async () => {
    mockAuth.mockResolvedValue(editorSession);
    expect(await setSectionLock(2026, 3, true)).toEqual({ error: 'Недостатньо прав' });
    expect(await setDepartmentRatingLock(2026, true)).toEqual({ error: 'Недостатньо прав' });
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it('closes a section, stamping the time, with an audit entry', async () => {
    const tx = lockTx();
    expect(await setSectionLock(2026, 3, true)).toMatchObject({ success: true });
    expect(tx.ratingSection.update).toHaveBeenCalledWith({
      where: { id: 'sec-3' },
      data: { lockedAt: expect.any(Date) },
    });
    expect(tx.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        entity: 'RatingSection',
        entityId: 'sec-3',
        changes: { locked: { from: false, to: true } },
      }),
    });
  });

  it('opens a closed section again', async () => {
    mockTemplateFind.mockResolvedValue({
      ...openTemplate,
      sections: [{ ...openTemplate.sections[0], lockedAt: new Date() }],
    });
    const tx = lockTx();
    expect(await setSectionLock(2026, 3, false)).toMatchObject({ success: true });
    expect(tx.ratingSection.update).toHaveBeenCalledWith({
      where: { id: 'sec-3' },
      data: { lockedAt: null },
    });
  });

  it('refuses a closed year and a section that does not exist', async () => {
    mockTemplateFind.mockResolvedValue({ ...openTemplate, status: 'CLOSED' });
    expect(await setSectionLock(2026, 3, true)).toEqual({ error: 'Рейтинговий рік закрито' });
    expect(await setDepartmentRatingLock(2026, true)).toEqual({
      error: 'Рейтинговий рік закрито',
    });
    mockTemplateFind.mockResolvedValue({ ...openTemplate, sections: [] });
    expect(await setSectionLock(2026, 9, true)).toEqual({ error: 'Розділ не знайдено' });
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it('closes the department rating, with an audit entry', async () => {
    const tx = lockTx();
    expect(await setDepartmentRatingLock(2026, true)).toMatchObject({ success: true });
    expect(tx.ratingTemplate.update).toHaveBeenCalledWith({
      where: { id: 'tpl-2026' },
      data: { departmentRatingLockedAt: expect.any(Date) },
    });
    expect(tx.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        entity: 'RatingTemplate',
        changes: { departmentRatingLocked: { from: false, to: true } },
      }),
    });
  });
});
