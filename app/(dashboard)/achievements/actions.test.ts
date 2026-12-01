import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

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
// `NPP_RATING_OPEN` ships as false — the rating is temporarily closed to НПП —
// which would refuse every call in this file before it reaches the logic each
// test is about. The flag is made switchable here instead: the suite runs with
// the rating OPEN, and the two «закрито» tests flip it for themselves.
const access = vi.hoisted(() => ({ open: true }));
vi.mock('@/lib/rating/npp-access', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/rating/npp-access')>();
  return {
    ...actual,
    get NPP_RATING_OPEN() {
      return access.open;
    },
  };
});
// The science-plan gate has its own tests; here it is a switch, open unless a
// test says otherwise, so the rest of the file stays about the rating itself.
vi.mock('@/lib/queries/get-science-plan-gate', () => ({ getSciencePlanGate: vi.fn() }));
vi.mock('@/lib/db', () => ({
  db: {
    staff: { findUnique: vi.fn() },
    activityType: { findUnique: vi.fn() },
    activity: { findUnique: vi.fn(), findMany: vi.fn() },
    assignedDiscipline: { findMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));

import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { catalogueType } from '@/lib/rating/db-specs';
import { getSciencePlanGate } from '@/lib/queries/get-science-plan-gate';
import { createActivity, deleteActivity } from './actions';

const mockAuth = auth as unknown as Mock;
const mockStaffFind = db.staff.findUnique as unknown as Mock;
const mockTypeFind = db.activityType.findUnique as unknown as Mock;
const mockActivityFind = db.activity.findUnique as unknown as Mock;
const mockActivityFindMany = db.activity.findMany as unknown as Mock;
const mockTransaction = db.$transaction as unknown as Mock;
const mockAssigned = db.assignedDiscipline.findMany as unknown as Mock;
const mockPlanGate = getSciencePlanGate as unknown as Mock;

const userSession = { user: { id: 'user-1', role: 'USER', staffId: 'staff-1' } };
const nppStaff = { isNpp: true, lastName: 'Тест', firstName: 'Тест', patronymic: 'Тестович' };

// conf_ukraine: FIXED, coefficient 10, maxPerYear 5, evidence = title + optional link.
// Specs come from the catalogue conversion, exactly as the seed writes them to
// the row — the action reads the form and scoring rule off these columns.
const confUkraineSpecs = catalogueType('conf_ukraine').specs;
const confUkraineType = {
  id: 'type-1',
  code: 'conf_ukraine',
  label: 'Конференції в Україні',
  coefficient: 10,
  inputSource: 'NPP_SUBMISSION',
  isActive: true,
  maxPerYear: confUkraineSpecs.maxPerYear,
  evidenceFields: confUkraineSpecs.evidenceFields,
  scoring: confUkraineSpecs.scoring,
  template: { year: 2026, isActive: true, status: 'OPEN' },
};

function mockTx({ existingCount = 0 } = {}) {
  const tx = {
    activity: {
      count: vi.fn().mockResolvedValue(existingCount),
      create: vi.fn().mockResolvedValue({ id: 'activity-1' }),
      delete: vi.fn().mockResolvedValue({ id: 'activity-1' }),
      findMany: vi.fn().mockResolvedValue([]),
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
  access.open = true;
  mockAuth.mockResolvedValue(userSession);
  mockStaffFind.mockResolvedValue(nppStaff);
  mockTypeFind.mockResolvedValue(confUkraineType);
  mockPlanGate.mockResolvedValue({ open: true });
  mockAssigned.mockResolvedValue([]);
  mockActivityFindMany.mockResolvedValue([]);
});

describe('createActivity', () => {
  // The role decides what somebody may do to OTHER people. It has no say over
  // their own record — an ADMIN or EDITOR who also teaches is an НПП with a
  // rating like anyone else, and used to be shut out of it (2026-08-17).
  it('lets an EDITOR who is an НПП submit for themselves', async () => {
    mockTx();
    mockAuth.mockResolvedValue({ user: { id: 'u', role: 'EDITOR', staffId: 'staff-1' } });
    expect(await createActivity('type-1', { title: 'Конференція' })).toEqual({
      success: true,
      score: 10,
    });
  });

  // What actually keeps anybody out of somebody else's rating: the row is
  // written for `session.user.staffId`, and there is no parameter to say whose.
  it('writes against the signed-in person, never a staffId from the caller', async () => {
    const tx = mockTx();
    mockAuth.mockResolvedValue({ user: { id: 'u', role: 'ADMIN', staffId: 'staff-1' } });
    await createActivity('type-1', { title: 'Конференція' });
    expect(tx.activity.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ staffId: 'staff-1' }) })
    );
  });

  it('rejects a USER without a linked staff record', async () => {
    mockAuth.mockResolvedValue({ user: { id: 'u', role: 'USER', staffId: null } });
    const result = await createActivity('type-1', { title: 'X' });
    expect(result).toEqual({ error: 'Недостатньо прав' });
  });

  it('rejects non-НПП staff', async () => {
    mockStaffFind.mockResolvedValue({ ...nppStaff, isNpp: false });
    const result = await createActivity('type-1', { title: 'X' });
    expect(result).toEqual({ error: 'Подання досягнень доступне лише для НПП' });
  });

  it('rejects DIVISION_MANAGED activity types', async () => {
    mockTypeFind.mockResolvedValue({ ...confUkraineType, inputSource: 'DIVISION_MANAGED' });
    const result = await createActivity('type-1', { title: 'X' });
    expect(result).toEqual({ error: 'Цей показник недоступний для самостійного подання' });
  });

  it('rejects PROFILE_DERIVED activity types', async () => {
    mockTypeFind.mockResolvedValue({ ...confUkraineType, inputSource: 'PROFILE_DERIVED' });
    const result = await createActivity('type-1', { title: 'X' });
    expect(result).toEqual({ error: 'Цей показник недоступний для самостійного подання' });
  });

  it('rejects when the year is closed', async () => {
    mockTypeFind.mockResolvedValue({
      ...confUkraineType,
      template: { ...confUkraineType.template, status: 'CLOSED' },
    });
    const result = await createActivity('type-1', { title: 'X' });
    expect(result).toEqual({ error: 'Рейтинговий рік закрито для подання' });
  });

  it('rejects invalid evidence', async () => {
    mockTx();
    const result = await createActivity('type-1', { title: '' });
    expect(result).toEqual({ error: 'Невірні дані форми' });
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it('enforces the «не більше 5» cap', async () => {
    mockTx({ existingCount: 5 });
    const result = await createActivity('type-1', { title: 'Конференція' });
    expect(result).toEqual({ error: 'Не більше 5 подань цього показника на рік' });
  });

  it('creates an auto-approved activity for own staff, audits, and recomputes', async () => {
    const tx = mockTx();
    const result = await createActivity('type-1', { title: 'Конференція' });

    expect(result).toEqual({ success: true, score: 10 });
    expect(tx.activity.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        staffId: 'staff-1', // from the session, never from the client
        activityTypeId: 'type-1',
        year: 2026, // derived from the template
        status: 'APPROVED',
        submittedByRole: 'NPP',
        score: 10,
      }),
    });
    expect(tx.auditLog.create).toHaveBeenCalled();
    expect(tx.ratingEntry.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { staffId_year: { staffId: 'staff-1', year: 2026 } },
      })
    );
  });
});

// An APPROVED, own NPP self-report in an OPEN year — the deletable case
const ownActivity = {
  id: 'activity-1',
  staffId: 'staff-1',
  year: 2026,
  score: 10,
  status: 'APPROVED',
  submittedByRole: 'NPP',
  files: [] as { id: string }[],
  activityType: {
    code: 'conf_ukraine',
    label: 'Конференції в Україні',
    template: { status: 'OPEN' },
  },
};

describe('3.11 and the DOI rule (owner, 2026-10-27)', () => {
  const specs = catalogueType('doi_publication').specs;
  const doiType = {
    id: 'type-311',
    code: 'doi_publication',
    label: 'Наукові публікації з DOI',
    coefficient: 1,
    inputSource: 'NPP_SUBMISSION',
    isActive: true,
    maxPerYear: specs.maxPerYear,
    evidenceFields: specs.evidenceFields,
    scoring: specs.scoring,
    template: { year: 2026, isActive: true, status: 'OPEN' },
  };
  const article = (over: Record<string, unknown> = {}) => ({
    option: 'solo',
    bibliography: 'Шевченко О. П. Стаття. 2026.',
    doi: '10.32782/2409-1154.2025.75.27',
    publishedOn: '2026-03-15',
    ...over,
  });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-27T10:00:00Z'));
    mockTypeFind.mockResolvedValue(doiType);
    mockActivityFindMany.mockResolvedValue([]);
  });
  afterEach(() => vi.useRealTimers());

  it('scores the options as the owner set them: 100 / 50 / 40', async () => {
    mockTx();
    expect(await createActivity('type-311', article())).toEqual({ success: true, score: 100 });
    expect(await createActivity('type-311', article({ option: 'coauthored' }))).toEqual({
      success: true,
      score: 50,
    });
    expect(await createActivity('type-311', article({ option: 'conference' }))).toEqual({
      success: true,
      score: 40,
    });
  });

  it('requires the DOI or the ISBN (owner, 2026-11-17)', async () => {
    expect(await createActivity('type-311', article({ doi: '' }))).toEqual({
      error: 'Невірні дані форми',
    });
    mockTx();
    expect(
      await createActivity('type-311', article({ doi: '', isbn: '978-966-7230-41-8' }))
    ).toEqual({
      success: true,
      score: 100,
    });
  });

  it("refuses a publication date outside the template's year", async () => {
    expect(await createActivity('type-311', article({ publishedOn: '2025-12-30' }))).toEqual({
      error: 'Невірні дані форми',
    });
  });

  it('refuses a DOI this person already used in this point, in any year and any spelling', async () => {
    const tx = mockTx();
    mockActivityFindMany.mockResolvedValue([
      {
        year: 2025,
        evidence: { doi: 'https://doi.org/10.32782/2409-1154.2025.75.27' },
        activityType: { itemNumber: '3.11' },
      },
    ]);
    expect(
      await createActivity(
        'type-311',
        article({ doi: '10.32782/2409-1154.2025.75.27'.toUpperCase() })
      )
    ).toEqual({
      error:
        'Цей DOI ви вже подали у п. 3.11 (2025). Перевірте DOI — можливо, його скопійовано з іншої публікації',
    });
    expect(tx.activity.create).not.toHaveBeenCalled();
  });

  it("looks only at the person's own counting entries of THIS point", async () => {
    mockTx();
    await createActivity('type-311', article());
    // Another point may carry the same DOI; a discarded entry frees it
    expect(mockActivityFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          staffId: 'staff-1',
          status: { not: 'REMOVED' },
          activityType: { code: 'doi_publication' },
        },
      })
    );
  });

  it('accepts a different DOI', async () => {
    mockTx();
    mockActivityFindMany.mockResolvedValue([
      { year: 2026, evidence: { doi: '10.1000/other' }, activityType: { itemNumber: '3.11' } },
    ]);
    expect(await createActivity('type-311', article())).toEqual({ success: true, score: 100 });
  });

  it('never queries for an indicator with no DOI in the form', async () => {
    mockTx();
    mockTypeFind.mockResolvedValue(confUkraineType);
    await createActivity('type-1', { title: 'Конференція' });
    expect(mockActivityFindMany).not.toHaveBeenCalled();
  });
});

describe('deleteActivity', () => {
  beforeEach(() => {
    mockActivityFind.mockResolvedValue(ownActivity);
  });

  it('rejects a session with no linked staff record', async () => {
    mockAuth.mockResolvedValue({ user: { id: 'u', role: 'USER', staffId: null } });
    expect(await deleteActivity('activity-1')).toEqual({ error: 'Недостатньо прав' });
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  // Ownership is the whole rule; the role never was. An ADMIN who teaches must
  // be able to remove their own mistyped submission (2026-08-17).
  it('lets an ADMIN delete their own submission', async () => {
    mockTx();
    mockAuth.mockResolvedValue({ user: { id: 'u', role: 'ADMIN', staffId: 'staff-1' } });
    expect(await deleteActivity('activity-1')).toEqual({ success: true });
  });

  // …and the same ADMIN gets nowhere near anybody else's, because the lookup
  // is scoped to their own staffId.
  it("does not let an ADMIN delete another person's submission", async () => {
    mockAuth.mockResolvedValue({ user: { id: 'u', role: 'ADMIN', staffId: 'staff-2' } });
    expect(await deleteActivity('activity-1')).toEqual({ error: 'Досягнення не знайдено' });
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("rejects deleting another staff's activity", async () => {
    mockActivityFind.mockResolvedValue({ ...ownActivity, staffId: 'staff-999' });
    expect(await deleteActivity('activity-1')).toEqual({ error: 'Досягнення не знайдено' });
  });

  it('rejects deleting a division-entered value', async () => {
    mockActivityFind.mockResolvedValue({ ...ownActivity, submittedByRole: 'DIVISION' });
    expect(await deleteActivity('activity-1')).toEqual({
      error: 'Це досягнення не можна видалити',
    });
  });

  it('rejects deleting a discarded (REMOVED) entry', async () => {
    mockActivityFind.mockResolvedValue({ ...ownActivity, status: 'REMOVED' });
    expect(await deleteActivity('activity-1')).toEqual({
      error: 'Це досягнення не можна видалити',
    });
  });

  it('rejects deleting in a closed year', async () => {
    mockActivityFind.mockResolvedValue({
      ...ownActivity,
      activityType: { ...ownActivity.activityType, template: { status: 'CLOSED' } },
    });
    expect(await deleteActivity('activity-1')).toEqual({ error: 'Рейтинговий рік закрито' });
  });

  it('deletes own open-year self-report, audits, and recomputes', async () => {
    const tx = mockTx();
    expect(await deleteActivity('activity-1')).toEqual({ success: true });
    expect(tx.activity.delete).toHaveBeenCalledWith({ where: { id: 'activity-1' } });
    expect(tx.auditLog.create).toHaveBeenCalled();
    expect(tx.ratingEntry.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { staffId_year: { staffId: 'staff-1', year: 2026 } },
      })
    );
  });
});

// The temporary freeze, checked on the server and not only in the nav: a person
// with a tab still open, or one who types the URL, must not get a row in.
describe('while the rating is closed to НПП', () => {
  const closed = {
    error: 'Заповнення рейтингу та характеристики тимчасово закрито. Розділ буде відкрито пізніше.',
  };

  it('refuses createActivity', async () => {
    access.open = false;
    expect(await createActivity('type-1', { title: 'Конференція' })).toEqual(closed);
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it('refuses deleteActivity', async () => {
    access.open = false;
    expect(await deleteActivity('activity-1')).toEqual(closed);
    expect(mockTransaction).not.toHaveBeenCalled();
  });
});

// A section closed before the year (owner, 2026-12-01: «section 3 closes sooner»)
describe('while the section is closed', () => {
  const lockedSection = { number: 3, lockedAt: new Date('2026-12-01T10:00:00Z') };
  const refusal = { error: expect.stringContaining('Розділ 3 рейтингу закрито') };

  it('refuses createActivity to the НПП', async () => {
    mockTypeFind.mockResolvedValue({ ...confUkraineType, section: lockedSection });
    expect(await createActivity('type-1', { title: 'Конференція' })).toEqual(refusal);
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it('still lets an ADMIN who teaches add their own', async () => {
    mockTx();
    mockAuth.mockResolvedValue({ user: { id: 'u', role: 'ADMIN', staffId: 'staff-1' } });
    mockTypeFind.mockResolvedValue({ ...confUkraineType, section: lockedSection });
    expect(await createActivity('type-1', { title: 'Конференція' })).toEqual({
      success: true,
      score: 10,
    });
  });

  it('refuses deleteActivity to the НПП', async () => {
    mockActivityFind.mockResolvedValue({
      ...ownActivity,
      activityType: { ...ownActivity.activityType, section: lockedSection },
    });
    expect(await deleteActivity('activity-1')).toEqual(refusal);
    expect(mockTransaction).not.toHaveBeenCalled();
  });
});

// The rating waits for the science plan (owner, 2026-10-05). On the server too:
// the section page hides the form, but a tab left open still posts it.
describe('while the science plan is not saved', () => {
  const unsaved = {
    error: 'Спершу збережіть планування наукової роботи — після цього можна заповнювати рейтинг.',
  };

  beforeEach(() => {
    mockPlanGate.mockResolvedValue({
      open: false,
      unsaved: [{ id: 'd1', name: 'Історії' }],
    });
  });

  it('refuses createActivity', async () => {
    expect(await createActivity('type-1', { title: 'Конференція' })).toEqual(unsaved);
    expect(mockPlanGate).toHaveBeenCalledWith('staff-1');
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it('refuses deleteActivity', async () => {
    mockActivityFind.mockResolvedValue(ownActivity);
    expect(await deleteActivity('activity-1')).toEqual(unsaved);
    expect(mockTransaction).not.toHaveBeenCalled();
  });
});

// 5.1 is judged when the year closes, never before (owner, 2026-10-19, replacing
// 2026-10-16's «nothing else opens until 5.1 is filled»)
describe('while 5.1 is not filled', () => {
  it('still saves any other indicator', async () => {
    mockTx();
    expect(await createActivity('type-1', { title: 'Конференція' })).toHaveProperty(
      'success',
      true
    );
  });

  it('saves 5.1 itself, for no points', async () => {
    const moodle = catalogueType('moodle_course').specs;
    mockTypeFind.mockResolvedValue({
      ...confUkraineType,
      id: 'type-51',
      code: 'moodle_course',
      label: '5.1',
      coefficient: 0,
      maxPerYear: null,
      gatesRating: true,
      evidenceFields: moodle.evidenceFields,
      scoring: moodle.scoring,
    });
    mockTx();
    expect(await createActivity('type-51', { isLecturer: false })).toEqual({
      success: true,
      score: 0,
    });
  });

  // Assigned disciplines (owner, 2026-11-19): a person who has any answers 5.1
  // once for EACH of them, «Я лектор» being a per-entry answer
  describe('with disciplines assigned', () => {
    const moodle = () => {
      const m = catalogueType('moodle_course').specs;
      mockTypeFind.mockResolvedValue({
        ...confUkraineType,
        id: 'type-51',
        code: 'moodle_course',
        label: '5.1',
        coefficient: 0,
        maxPerYear: null,
        gatesRating: true,
        evidenceFields: m.evidenceFields,
        scoring: m.scoring,
      });
    };
    beforeEach(() => {
      moodle();
      mockAssigned.mockResolvedValue([
        { name: 'Фізика', nameNormalised: 'фізика' },
        { name: 'Хімія', nameNormalised: 'хімія' },
      ]);
    });

    it('takes «Не лектор» for one of their disciplines, with nothing else filled', async () => {
      mockTx();
      expect(await createActivity('type-51', { isLecturer: false, discipline: 'Фізика' })).toEqual({
        success: true,
        score: 0,
        disciplinesLeft: 1,
      });
    });

    it('refuses an entry with no discipline — «Не лектор» alone no longer settles the year', async () => {
      mockTx();
      expect(await createActivity('type-51', { isLecturer: false })).toEqual({
        error: 'Невірні дані форми',
      });
    });

    it('refuses a discipline that is not on their list', async () => {
      mockTx();
      expect(
        await createActivity('type-51', { isLecturer: false, discipline: 'Астрономія' })
      ).toEqual({ error: 'Невірні дані форми' });
    });

    // The department gave ONE name for several groups (owner, 2026-11-24), so a
    // discipline may hold several entries; only an exact repeat is refused
    it('refuses an exact repeat of an entry', async () => {
      mockActivityFindMany.mockResolvedValue([
        { evidence: { discipline: 'фізика ', isLecturer: false } },
      ]);
      mockTx();
      expect(await createActivity('type-51', { isLecturer: false, discipline: 'Фізика' })).toEqual({
        error: 'Такий запис для цієї дисципліни вже є',
      });
    });

    it('takes a second entry for a discipline that already has one — another group', async () => {
      mockActivityFindMany.mockResolvedValue([
        {
          evidence: {
            discipline: 'Фізика',
            isLecturer: true,
            link: 'https://moodle.uhsp.edu.ua/course/view.php?id=1',
          },
        },
      ]);
      mockTx();
      expect(
        await createActivity('type-51', {
          isLecturer: true,
          mode: 'update',
          discipline: 'Фізика',
          link: 'https://moodle.uhsp.edu.ua/course/view.php?id=2',
          workProgram: true,
        })
      ).toEqual({ success: true, score: 0, disciplinesLeft: 1 });
    });

    it('says how many disciplines still have no entry, counting the one just saved', async () => {
      mockActivityFindMany.mockResolvedValue([
        { evidence: { discipline: 'Фізика', isLecturer: false } },
      ]);
      mockTx();
      expect(await createActivity('type-51', { isLecturer: false, discipline: 'Хімія' })).toEqual({
        success: true,
        score: 0,
        disciplinesLeft: 0,
      });
    });

    it('a person with no list keeps the old form and rule', async () => {
      mockAssigned.mockResolvedValue([]);
      mockTx();
      expect(await createActivity('type-51', { isLecturer: false })).toEqual({
        success: true,
        score: 0,
      });
    });
  });

  it('still deletes an entry of another indicator', async () => {
    mockTx();
    mockActivityFind.mockResolvedValue(ownActivity);
    expect(await deleteActivity('activity-1')).toEqual({ success: true });
  });
});
