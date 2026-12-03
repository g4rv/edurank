import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: vi.fn(() => {
    throw new Error('redirected');
  }),
}));
vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/queries/scope', () => ({
  scopeOf: vi.fn(async (id: string) => (id === 'd1' ? ['dept-A'] : [])),
  headOf: vi.fn(async (id: string) => (id === 'h1' ? ['dept-A'] : [])),
  scienceDeputyOf: vi.fn(async () => []),
}));
vi.mock('@/lib/stake/writable-year', () => ({ closedYearProblem: vi.fn(async () => null) }));
vi.mock('@/lib/db', () => ({
  db: {
    ratingTemplate: { findFirst: vi.fn() },
    department: { findUnique: vi.fn() },
    departmentIndicator: { findUnique: vi.fn() },
    departmentReportWork: { findUnique: vi.fn() },
    staff: { findMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));

import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { closedYearProblem } from '@/lib/stake/writable-year';
import { addReportWork, hideReportWork, removeReportWork } from './actions';

const mockAuth = auth as unknown as Mock;
const mockClosedYear = closedYearProblem as unknown as Mock;
const mockTemplate = db.ratingTemplate.findFirst as unknown as Mock;
const mockDepartment = db.department.findUnique as unknown as Mock;
const mockIndicator = db.departmentIndicator.findUnique as unknown as Mock;
const mockWork = db.departmentReportWork.findUnique as unknown as Mock;
const mockStaff = db.staff.findMany as unknown as Mock;
const mockTransaction = db.$transaction as unknown as Mock;

const ADMIN = { user: { id: 'a1', role: 'ADMIN', staffId: 'a1' } };
const HEAD = { user: { id: 'h1', role: 'USER', staffId: 'h1' } };
const DEAN = { user: { id: 'd1', role: 'USER', staffId: 'd1' } };

const add = (over: Record<string, unknown> = {}) => ({
  departmentId: 'dept-A',
  year: 2026,
  indicatorId: 'ind-71',
  description: 'Іваненко І. (2026). Назва статті. Журнал, 1(1), 1-2.',
  authorIds: ['p1'],
  ...over,
});
const hide = (over: Record<string, unknown> = {}) => ({
  departmentId: 'dept-A',
  year: 2026,
  indicatorId: 'ind-71',
  workKey: 'doi:10.1000/one',
  title: 'Стаття про щось',
  reason: 'дублікат',
  ...over,
});

let tx: {
  departmentReportWork: { create: Mock; findFirst: Mock; delete: Mock };
  auditLog: { create: Mock };
};

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue(HEAD);
  mockClosedYear.mockResolvedValue(null);
  mockTemplate.mockResolvedValue({ status: 'OPEN', departmentRatingLockedAt: null });
  mockDepartment.mockResolvedValue({ name: 'Кафедра історії' });
  mockIndicator.mockResolvedValue({
    year: 2026,
    itemNumber: '7.1',
    isActive: true,
    kind: 'COUNT',
    derivation: { coverage: 'FULL', from: [] },
  });
  mockStaff.mockResolvedValue([
    { id: 'p1', lastName: 'Петренко', firstName: 'Петро', patronymic: 'Петрович' },
  ]);
  tx = {
    departmentReportWork: {
      create: vi.fn().mockResolvedValue({ id: 'w1' }),
      findFirst: vi.fn().mockResolvedValue(null),
      delete: vi.fn().mockResolvedValue({}),
    },
    auditLog: { create: vi.fn() },
  };
  mockTransaction.mockImplementation(async (fn: (t: typeof tx) => unknown) => fn(tx));
});

describe('addReportWork', () => {
  it('writes the work and one audit entry for the head', async () => {
    expect(await addReportWork(add())).toEqual({ success: true });
    expect(tx.departmentReportWork.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          kind: 'ADDED',
          departmentId: 'dept-A',
          indicatorId: 'ind-71',
          authorIds: ['p1'],
          createdById: 'h1',
        }),
      })
    );
    expect(tx.auditLog.create).toHaveBeenCalledTimes(1);
  });

  it('lets ADMIN credit a work to somebody who left, typed by name', async () => {
    mockAuth.mockResolvedValue(ADMIN);
    expect(
      await addReportWork(add({ authorIds: [], otherAuthors: ['Іваненко Іван Іванович'] }))
    ).toEqual({ success: true });
    expect(tx.departmentReportWork.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ authorIds: [], otherAuthors: ['Іваненко Іван Іванович'] }),
      })
    );
  });

  it('refuses a typed name from a head', async () => {
    expect(await addReportWork(add({ otherAuthors: ['Іваненко Іван Іванович'] }))).toEqual({
      error: 'Автора, якого немає в списку кафедри, додає лише адміністратор',
    });
    expect(tx.departmentReportWork.create).not.toHaveBeenCalled();
  });

  it('wants a full name, not a surname alone', async () => {
    mockAuth.mockResolvedValue(ADMIN);
    expect(await addReportWork(add({ authorIds: [], otherAuthors: ['Іван'] }))).toMatchObject({
      error: expect.any(String),
    });
  });

  it('refuses a декан, who reads and changes nothing', async () => {
    mockAuth.mockResolvedValue(DEAN);
    expect(await addReportWork(add())).toMatchObject({ error: expect.any(String) });
    expect(tx.departmentReportWork.create).not.toHaveBeenCalled();
  });

  it('refuses a closed rating year', async () => {
    mockTemplate.mockResolvedValue({ status: 'CLOSED', departmentRatingLockedAt: null });
    expect(await addReportWork(add())).toMatchObject({ error: expect.stringContaining('закрито') });
    expect(tx.departmentReportWork.create).not.toHaveBeenCalled();
  });

  it('refuses once Рейтинг кафедри is closed early, for all but ADMIN', async () => {
    mockTemplate.mockResolvedValue({ status: 'OPEN', departmentRatingLockedAt: new Date() });
    expect(await addReportWork(add())).toMatchObject({ error: expect.any(String) });
    mockAuth.mockResolvedValue(ADMIN);
    expect(await addReportWork(add())).toEqual({ success: true });
  });

  it('refuses a line that has no hint, or one of another year', async () => {
    mockIndicator.mockResolvedValue({
      year: 2026,
      itemNumber: '3',
      isActive: true,
      kind: 'COUNT',
      derivation: null,
    });
    expect(await addReportWork(add())).toMatchObject({ error: expect.any(String) });
    mockIndicator.mockResolvedValue({
      year: 2025,
      itemNumber: '7.1',
      isActive: true,
      kind: 'COUNT',
      derivation: {},
    });
    expect(await addReportWork(add())).toMatchObject({ error: expect.any(String) });
  });

  it('refuses an author who is not on the кафедра', async () => {
    mockStaff.mockResolvedValue([]);
    expect(await addReportWork(add())).toEqual({ error: 'Автор має працювати на цій кафедрі' });
    expect(tx.departmentReportWork.create).not.toHaveBeenCalled();
  });

  it('wants a description and at least one author', async () => {
    expect(await addReportWork(add({ description: 'коротко' }))).toMatchObject({
      error: expect.any(String),
    });
    expect(await addReportWork(add({ authorIds: [] }))).toMatchObject({
      error: expect.any(String),
    });
  });
});

describe('hideReportWork', () => {
  it('hides a found work with its reason', async () => {
    expect(await hideReportWork(hide())).toEqual({ success: true });
    expect(tx.departmentReportWork.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          kind: 'HIDDEN',
          workKey: 'doi:10.1000/one',
          reason: 'дублікат',
        }),
      })
    );
  });

  it('wants a reason', async () => {
    expect(await hideReportWork(hide({ reason: ' ' }))).toMatchObject({
      error: expect.any(String),
    });
    expect(tx.departmentReportWork.create).not.toHaveBeenCalled();
  });

  it('hides the same work only once', async () => {
    tx.departmentReportWork.findFirst.mockResolvedValue({ id: 'w0' });
    expect(await hideReportWork(hide())).toEqual({ success: true });
    expect(tx.departmentReportWork.create).not.toHaveBeenCalled();
  });
});

describe('removeReportWork', () => {
  const row = {
    id: 'w1',
    departmentId: 'dept-A',
    year: 2026,
    kind: 'HIDDEN',
    description: 'Стаття',
    indicator: { itemNumber: '7.1' },
    department: { name: 'Кафедра історії' },
  };

  it('puts a hidden work back by deleting the correction', async () => {
    mockWork.mockResolvedValue(row);
    expect(await removeReportWork({ id: 'w1' })).toEqual({ success: true });
    expect(tx.departmentReportWork.delete).toHaveBeenCalledWith({ where: { id: 'w1' } });
    expect(tx.auditLog.create).toHaveBeenCalledTimes(1);
  });

  it('judges the caller by the row’s own кафедра, not by anything they send', async () => {
    mockWork.mockResolvedValue({ ...row, departmentId: 'dept-B' });
    expect(await removeReportWork({ id: 'w1' })).toMatchObject({ error: expect.any(String) });
    expect(tx.departmentReportWork.delete).not.toHaveBeenCalled();
  });

  it('says so when the row is already gone', async () => {
    mockWork.mockResolvedValue(null);
    expect(await removeReportWork({ id: 'w1' })).toEqual({ error: 'Запис уже видалено' });
  });
});
